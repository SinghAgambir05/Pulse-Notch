using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// The one LAN server behind "Send to phone" and "Use phone as trackpad". Both features register a
/// route under an unguessable token; the listener starts when the first route is added and stops
/// when the last is removed. LAN peers only (private IPv4 ranges).
///
/// Built on TcpListener, not HttpListener: HttpListener needs an admin URL reservation
/// (netsh http add urlacl) to listen on a LAN address. Supports plain GET/HEAD responses and
/// WebSocket upgrades (System.Net.WebSockets over the accepted stream).
/// </summary>
public sealed class LanServer : IDisposable
{
    public sealed record Request(string Method, string Path, Dictionary<string, string> Headers, NetworkStream Stream, CancellationToken Ct, IPAddress? Remote)
    {
        public bool IsWebSocket => Headers.TryGetValue("upgrade", out var u) && u.Equals("websocket", StringComparison.OrdinalIgnoreCase);
    }

    private readonly Dictionary<string, Func<Request, string, Task>> _routes = new();
    private readonly object _gate = new();
    private TcpListener? _listener;
    private CancellationTokenSource? _cts;
    private IPAddress? _ip;
    private int _port;

    /// <summary>Registers a route; returns its base URL (http://ip:port/{prefix}/{token}/) or null when there's no LAN.</summary>
    public string? AddRoute(string prefix, Func<Request, string, Task> handler, out string token)
    {
        token = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
        lock (_gate)
        {
            if (_listener is null && !StartListener()) return null;
            _routes[$"{prefix}/{token}"] = handler;
            return $"http://{_ip}:{_port}/{prefix}/{token}/";
        }
    }

    public void RemoveRoute(string prefix, string? token)
    {
        if (token is null) return;
        lock (_gate)
        {
            _routes.Remove($"{prefix}/{token}");
            if (_routes.Count == 0) StopListener();
        }
    }

    /// <summary>Why the last AddRoute returned null, in words for the user.</summary>
    public string LastError { get; private set; } = "No Wi-Fi or Ethernet connection found.";

    private bool StartListener()
    {
        // Phone links are plain HTTP on the local network. On a network Windows marks Public
        // (café, hotel, airport), anyone else on it could read or replay them, so refuse.
        if (!Native.NetworkCategory.IsTrusted())
        {
            LastError = "This Wi-Fi is set to Public in Windows, so phone sharing is off to keep your files private. On your home network, set it to Private in Settings > Network & internet.";
            Log.Warn("LAN server refused: network profile is Public (or unknown)");
            return false;
        }
        _ip = LanAddress();
        if (_ip is null) { LastError = "No Wi-Fi or Ethernet connection found."; return false; }
        try
        {
            _listener = new TcpListener(_ip, 0);
            _listener.Start();
            _port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _cts = new CancellationTokenSource();
            var l = _listener;
            var ct = _cts.Token;
            _ = Task.Run(() => AcceptLoop(l, ct));
            Log.Info($"LAN server listening on {_ip}:{_port}");
            return true;
        }
        catch (Exception ex)
        {
            Log.Error("LAN server failed to start", ex);
            _listener = null;
            return false;
        }
    }

    private void StopListener()
    {
        try { _cts?.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        _listener = null;
        _cts = null;
        Log.Info("LAN server stopped");
    }

    private async Task AcceptLoop(TcpListener listener, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TcpClient client;
            try { client = await listener.AcceptTcpClientAsync(ct); }
            catch { return; }
            _ = Task.Run(() => Handle(client, ct), ct);
        }
    }

    private async Task Handle(TcpClient client, CancellationToken ct)
    {
        using var _ = client;
        var stream = client.GetStream();
        try
        {
            if (client.Client.RemoteEndPoint is not IPEndPoint rep || !IsPrivate(rep.Address) || !SameSubnet(rep.Address)) return;
            // A device that connects and then sends nothing would hold the connection open forever.
            string head;
            using (var headerTimeout = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                headerTimeout.CancelAfter(TimeSpan.FromSeconds(10));
                head = await ReadHeaderAsync(stream, headerTimeout.Token);
            }
            var lines = head.Split("\r\n");
            var first = lines[0].Split(' ');
            if (first.Length < 2) return;
            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var l in lines.Skip(1))
            {
                var i = l.IndexOf(':');
                if (i > 0) headers[l[..i].Trim()] = l[(i + 1)..].Trim();
            }
            var path = Uri.UnescapeDataString(first[1].Split('?')[0]);
            var parts = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2) { await Respond(stream, 404, "Not Found", ct); return; }

            Func<Request, string, Task>? handler;
            lock (_gate) _routes.TryGetValue($"{parts[0]}/{parts[1]}", out handler);
            if (handler is null) { await Respond(stream, 404, "Not Found", ct); return; }

            var rest = string.Join('/', parts.Skip(2));
            // "/t/{token}" without the trailing slash: redirect so relative asset URLs resolve.
            if (rest.Length == 0 && !path.EndsWith('/'))
            {
                await stream.WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 301 Moved Permanently\r\nLocation: {path}/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"), ct);
                return;
            }
            await handler(new Request(first[0], path, headers, stream, ct, (client.Client.RemoteEndPoint as IPEndPoint)?.Address), rest);
        }
        catch (Exception ex) when (ex is IOException or OperationCanceledException or SocketException or WebSocketException) { }
        catch (Exception ex) { Log.Warn($"LAN request failed: {ex.Message}"); }
    }

    // ---------------- helpers for route handlers ----------------

    public static Task Respond(NetworkStream s, int code, string text, CancellationToken ct)
        => s.WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 {code} {text}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"), ct).AsTask();

    public static async Task RespondBytes(NetworkStream s, string contentType, byte[] body, CancellationToken ct, bool head = false)
    {
        var header = $"HTTP/1.1 200 OK\r\nContent-Type: {contentType}\r\nContent-Length: {body.Length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        await s.WriteAsync(Encoding.ASCII.GetBytes(header), ct);
        if (!head) await s.WriteAsync(body, ct);
    }

    /// <summary>Completes the RFC 6455 handshake and wraps the connection as a server WebSocket.</summary>
    public static async Task<WebSocket?> AcceptWebSocket(Request r)
    {
        if (!r.IsWebSocket || !r.Headers.TryGetValue("sec-websocket-key", out var key)) { await Respond(r.Stream, 400, "Bad Request", r.Ct); return null; }
        var accept = Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
        var resp = $"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n";
        await r.Stream.WriteAsync(Encoding.ASCII.GetBytes(resp), r.Ct);
        return WebSocket.CreateFromStream(r.Stream, new WebSocketCreationOptions { IsServer = true, KeepAliveInterval = TimeSpan.FromSeconds(15) });
    }

    private static async Task<string> ReadHeaderAsync(NetworkStream s, CancellationToken ct)
    {
        // Read byte-by-byte up to the blank line so nothing past the header is consumed
        // (a WebSocket client may send its first frame right behind the handshake).
        var buf = new List<byte>(1024);
        var one = new byte[1];
        while (buf.Count < 16384)
        {
            var n = await s.ReadAsync(one, ct);
            if (n == 0) break;
            buf.Add(one[0]);
            int c = buf.Count;
            if (c >= 4 && buf[c - 4] == '\r' && buf[c - 3] == '\n' && buf[c - 2] == '\r' && buf[c - 1] == '\n') break;
        }
        return Encoding.ASCII.GetString(buf.ToArray());
    }

    private static IPAddress? LanAddress()
    {
        var candidates = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up
                        && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                        && !n.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase)
                        && !n.Description.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase))
            .Select(n => (nic: n, props: n.GetIPProperties()))
            .Where(x => x.props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any)))
            .SelectMany(x => x.props.UnicastAddresses.Select(u => (x.nic, addr: u.Address)))
            .Where(x => x.addr.AddressFamily == AddressFamily.InterNetwork && IsPrivate(x.addr))
            .OrderBy(x => x.nic.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ? 0 : 1)
            .ToList();
        return candidates.FirstOrDefault().addr;
    }

    // Only devices on the same local network segment as this PC (VPN peers and routed networks are refused).
    private bool SameSubnet(IPAddress remote)
    {
        if (remote.IsIPv4MappedToIPv6) remote = remote.MapToIPv4();
        var ip = _ip;
        if (ip is null) return false;
        var mask = NetworkInterface.GetAllNetworkInterfaces()
            .SelectMany(n => n.GetIPProperties().UnicastAddresses)
            .FirstOrDefault(u => u.Address.Equals(ip))?.IPv4Mask;
        if (mask is null) return false;
        var m = mask.GetAddressBytes(); var a = ip.GetAddressBytes(); var b = remote.GetAddressBytes();
        for (var i = 0; i < 4; i++) if ((a[i] & m[i]) != (b[i] & m[i])) return false;
        return true;
    }

    public static bool IsPrivate(IPAddress a)
    {
        if (a.IsIPv4MappedToIPv6) a = a.MapToIPv4();
        if (a.AddressFamily != AddressFamily.InterNetwork) return false;
        var b = a.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
    }

    public void Dispose()
    {
        lock (_gate) { _routes.Clear(); StopListener(); }
    }
}
