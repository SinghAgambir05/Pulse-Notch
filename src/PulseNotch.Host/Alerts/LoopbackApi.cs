using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using PulseNotch.Config;

namespace PulseNotch.Alerts;

/// <summary>
/// A tiny HTTP endpoint on 127.0.0.1 so scripts and agents can raise alerts:
///   POST /notify  {"title","body","source","kind","icon","id","progress","action"}
///   POST /hook/claude | /hook/codex | /hook/antigravity   (the tool's own hook JSON)
///   GET  /health
/// Every POST needs the token from %AppData%\PulseNotch\api.json (header "Authorization: Bearer …").
/// Loopback only: nothing on the network can reach it.
/// </summary>
public sealed class LoopbackApi : IDisposable
{
    public static string InfoPath => Path.Combine(ConfigStore.Dir, "api.json");
    public sealed record Info(int Port, string Token);

    private readonly AlertService _alerts;
    private TcpListener? _listener;
    private CancellationTokenSource? _cts;
    public Info? Current { get; private set; }

    public LoopbackApi(AlertService alerts) => _alerts = alerts;

    public void Start(int preferredPort, bool writeInfo = true)
    {
        Stop();
        // A new token every launch: a token copied or leaked earlier stops working at the next start.
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        foreach (var port in new[] { preferredPort, 0 })
        {
            try
            {
                _listener = new TcpListener(IPAddress.Loopback, port);
                _listener.Start();
                break;
            }
            catch (SocketException) { _listener = null; }
        }
        if (_listener is null) { Log.Error("Alert API couldn't start", null); return; }
        Current = new Info(((IPEndPoint)_listener.LocalEndpoint).Port, token);
        if (writeInfo) try
        {
            Directory.CreateDirectory(ConfigStore.Dir);
            File.WriteAllText(InfoPath, JsonSerializer.Serialize(new { port = Current.Port, token }));
        }
        catch (Exception ex) { Log.Error("Writing api.json failed", ex); }
        _cts = new CancellationTokenSource();
        _ = AcceptLoop(_listener, _cts.Token);
        Log.Info($"Alert API on 127.0.0.1:{Current.Port}");
    }

    private static string? ExistingToken()
    {
        try
        {
            if (!File.Exists(InfoPath)) return null;
            using var d = JsonDocument.Parse(File.ReadAllText(InfoPath));
            var t = d.RootElement.GetProperty("token").GetString();
            return t is { Length: >= 16 } ? t : null;
        }
        catch { return null; }
    }

    private async Task AcceptLoop(TcpListener l, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TcpClient c;
            try { c = await l.AcceptTcpClientAsync(ct); }
            catch { break; }
            _ = Task.Run(() => Handle(c), ct);
        }
    }

    private async Task Handle(TcpClient client)
    {
        using var _ = client;
        // Async reads ignore ReceiveTimeout, so a client that connects and goes quiet is cut off here.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var stream = client.GetStream();
        try
        {
            // Request line + headers
            var head = new StringBuilder();
            var buf = new byte[1];
            while (head.Length < 16_384 && !head.ToString().EndsWith("\r\n\r\n"))
            {
                if (await stream.ReadAsync(buf, timeout.Token) == 0) return;
                head.Append((char)buf[0]);
            }
            var lines = head.ToString().Split("\r\n");
            var parts = lines[0].Split(' ');
            if (parts.Length < 2) { await Reply(stream, 400, "{}"); return; }
            var (method, path) = (parts[0], parts[1].Split('?')[0]);
            var headers = lines.Skip(1).Where(x => x.Contains(':'))
                .ToDictionary(x => x[..x.IndexOf(':')].Trim().ToLowerInvariant(), x => x[(x.IndexOf(':') + 1)..].Trim());
            if (method == "GET" && path == "/health") { await Reply(stream, 200, "{\"ok\":true,\"app\":\"PulseNotch\"}"); return; }
            if (method != "POST") { await Reply(stream, 405, "{}"); return; }
            var len = headers.TryGetValue("content-length", out var cl) && int.TryParse(cl, out var n) ? Math.Clamp(n, 0, 1_000_000) : 0;
            var body = new byte[len];
            var read = 0;
            while (read < len)
            {
                var r = await stream.ReadAsync(body.AsMemory(read), timeout.Token);
                if (r == 0) break;
                read += r;
            }
            var json = Encoding.UTF8.GetString(body, 0, read);
            // Checked after the body is read: closing a socket with unread bytes resets the connection,
            // and the caller would see a dropped connection instead of the 401.
            // Web pages can reach 127.0.0.1 too. Hooks and scripts never send an Origin header; browsers always do.
            if (headers.ContainsKey("origin")) { await Reply(stream, 403, "{\"error\":\"browsers are not allowed\"}"); return; }
            if (!headers.TryGetValue("authorization", out var auth) || !TokenMatches(auth))
            {
                await Reply(stream, 401, "{\"error\":\"missing or wrong token (see api.json)\"}");
                return;
            }
            var ok = path switch
            {
                "/notify" => Hooks.Generic(_alerts, json),
                "/hook/claude" => Hooks.Claude(_alerts, json),
                "/hook/codex" => Hooks.Codex(_alerts, json),
                "/hook/antigravity" => Hooks.Antigravity(_alerts, json),
                _ => (bool?)null,
            };
            await Reply(stream, ok is null ? 404 : ok.Value ? 200 : 400, ok is null ? "{\"error\":\"unknown path\"}" : $"{{\"ok\":{(ok.Value ? "true" : "false")}}}");
        }
        catch (Exception ex) { Log.Warn($"Alert API request failed: {ex.Message}"); }
    }

    private bool TokenMatches(string header)
    {
        var expected = Encoding.UTF8.GetBytes($"Bearer {Current?.Token}");
        var given = Encoding.UTF8.GetBytes(header);
        return Current is not null && CryptographicOperations.FixedTimeEquals(expected, given);
    }

    private static async Task Reply(NetworkStream s, int code, string json)
    {
        var bytes = Encoding.UTF8.GetBytes(json);
        var head = $"HTTP/1.1 {code} {(code == 200 ? "OK" : "Error")}\r\nContent-Type: application/json\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\n\r\n";
        await s.WriteAsync(Encoding.ASCII.GetBytes(head));
        await s.WriteAsync(bytes);
        await s.FlushAsync();
        // Finish our side cleanly so the caller reads the whole response before the socket closes.
        try { s.Socket.Shutdown(System.Net.Sockets.SocketShutdown.Send); } catch { }
    }

    public void Stop()
    {
        _cts?.Cancel();
        try { _listener?.Stop(); } catch { }
        _listener = null;
    }

    public void Dispose() => Stop();
}
