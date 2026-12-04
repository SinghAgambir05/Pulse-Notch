using System.Net.WebSockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// Phone handoff over the shared <see cref="LanServer"/>, in two modes that share one QR flow:
///  • "Send to phone" (route /d/{token}/name): one file, closes after the first complete download
///    or when the timer runs out (default 10 min).
///  • "Use phone as trackpad" (route /t/{token}/): serves the touch-surface page (trackpad.html,
///    embedded with the rest of the frontend) and a WebSocket at /t/{token}/ws. Touch deltas, taps
///    and scrolls are injected with SendInput (<see cref="InputInjector"/>). Closes after the same
///    timeout of inactivity, or when stopped.
/// Only one phone session at a time; starting one ends the other.
/// </summary>
public sealed class PhoneShareService : IDisposable
{
    private readonly EventHub _hub;
    private readonly LanServer _server;
    private string? _prefix;
    private string? _token;
    private CancellationTokenSource? _timer;
    private string? _path;
    private string? _fileName;
    private int _minutes = 10;

    public PhoneShareService(EventHub hub, LanServer server)
    {
        _hub = hub;
        _server = server;
    }

    // ---------------- send a file ----------------

    public PhoneShare Start(string path, int minutes)
    {
        Stop(publish: false);
        if (!File.Exists(path)) return Set(new PhoneShare("error", null, Path.GetFileName(path), null, 0, "That file isn't there anymore."));
        _path = path;
        _fileName = Path.GetFileName(path);
        _minutes = minutes;
        var url = _server.AddRoute("d", HandleFile, out var token);
        if (url is null) return Set(new PhoneShare("error", null, _fileName, null, 0, _server.LastError));
        _prefix = "d";
        _token = token;
        ArmTimer();
        return Set(new PhoneShare("waiting", url + Uri.EscapeDataString(_fileName), _fileName, ExpiresAt(), 0, null, "file"));
    }

    private async Task HandleFile(LanServer.Request r, string rest)
    {
        if (r.Method is not ("GET" or "HEAD")) { await LanServer.Respond(r.Stream, 405, "Method Not Allowed", r.Ct); return; }
        var path = _path;
        if (path is null || !File.Exists(path)) { await LanServer.Respond(r.Stream, 410, "Gone", r.Ct); return; }
        var fi = new FileInfo(path);
        var name = _fileName ?? fi.Name;
        var ascii = new string(name.Select(c => c < 128 && c != '"' ? c : '_').ToArray());
        var header =
            "HTTP/1.1 200 OK\r\n" +
            $"Content-Type: application/octet-stream\r\nContent-Length: {fi.Length}\r\n" +
            $"Content-Disposition: attachment; filename=\"{ascii}\"; filename*=UTF-8''{Uri.EscapeDataString(name)}\r\n" +
            "Cache-Control: no-store\r\nConnection: close\r\n\r\n";
        await r.Stream.WriteAsync(Encoding.ASCII.GetBytes(header), r.Ct);
        if (r.Method == "HEAD") return;

        Ui.Post(() => Set(_hub.State.Phone with { Status = "downloading", Progress = 0 }));
        long sent = 0;
        try
        {
            await using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 16, useAsync: true);
            var buffer = new byte[1 << 16];
            var lastReport = 0.0;
            int n;
            while ((n = await fs.ReadAsync(buffer, r.Ct)) > 0)
            {
                await r.Stream.WriteAsync(buffer.AsMemory(0, n), r.Ct);
                sent += n;
                var p = fi.Length == 0 ? 1 : (double)sent / fi.Length;
                if (p - lastReport >= 0.05) { lastReport = p; Ui.Post(() => Set(_hub.State.Phone with { Status = "downloading", Progress = p })); }
            }
            await r.Stream.FlushAsync(r.Ct);
        }
        finally
        {
            if (sent == fi.Length)
                Ui.Post(() => { Stop(publish: false); Set(_hub.State.Phone with { Status = "done", Progress = 1, Url = null }); });
            else
                Ui.Post(() => { if (_hub.State.Phone.Status == "downloading") Set(_hub.State.Phone with { Status = "waiting", Progress = 0 }); });
        }
    }

    // ---------------- phone as trackpad ----------------

    public PhoneShare StartTrackpad(int minutes)
    {
        Stop(publish: false);
        _minutes = minutes;
        lock (_padGate) { _padOwner = null; _padOpen = false; }
        var url = _server.AddRoute("t", HandleTrackpad, out var token);
        if (url is null) return Set(new PhoneShare("error", null, null, null, 0, _server.LastError, "trackpad"));
        _prefix = "t";
        _token = token;
        ArmTimer();
        return Set(new PhoneShare("waiting", url, null, ExpiresAt(), 0, null, "trackpad"));
    }

    private readonly object _padGate = new();
    private System.Net.IPAddress? _padOwner;
    private bool _padOpen;

    private async Task HandleTrackpad(LanServer.Request r, string rest)
    {
        if (rest == "ws")
        {
            // This socket moves the mouse and clicks as PulseNotch (administrator). The first phone to
            // connect owns the session: other devices, and a second socket, are turned away.
            bool refused;
            lock (_padGate)
            {
                refused = _padOpen || (_padOwner is not null && !_padOwner.Equals(r.Remote));
                if (!refused) { _padOwner = r.Remote; _padOpen = true; }
            }
            if (refused)
            {
                Log.Warn($"Trackpad: refused {r.Remote} (session belongs to {_padOwner})");
                await LanServer.Respond(r.Stream, 403, "Forbidden", r.Ct);
                return;
            }
            var ws = await LanServer.AcceptWebSocket(r);
            if (ws is null) { lock (_padGate) _padOpen = false; return; }
            Ui.Post(() => { ArmTimer(); Set(_hub.State.Phone with { Status = "connected", ExpiresAt = ExpiresAt() }); });
            var buf = new byte[4096];
            try
            {
                while (ws.State == WebSocketState.Open && !r.Ct.IsCancellationRequested)
                {
                    var res = await ws.ReceiveAsync(new ArraySegment<byte>(buf), r.Ct);
                    if (res.MessageType == WebSocketMessageType.Close) break;
                    if (res.MessageType == WebSocketMessageType.Text && res.EndOfMessage) Apply(buf.AsSpan(0, res.Count));
                }
            }
            finally
            {
                lock (_padGate) _padOpen = false;
                Ui.Post(() => { if (_hub.State.Phone is { Kind: "trackpad", Status: "connected" }) Set(_hub.State.Phone with { Status = "waiting" }); });
            }
            return;
        }

        // Page and its assets, from the same embedded frontend build the app uses.
        var file = rest.Length == 0 ? "trackpad.html" : rest;
        var bytes = EmbeddedWeb(file);
        if (bytes is null) { await LanServer.Respond(r.Stream, 404, "Not Found", r.Ct); return; }
        await LanServer.RespondBytes(r.Stream, ContentType(file), bytes, r.Ct, head: r.Method == "HEAD");
    }

    private long _lastActivityTicks;
    private void Apply(ReadOnlySpan<byte> json)
    {
        try
        {
            var reader = new Utf8JsonReader(json);
            using var doc = JsonDocument.ParseValue(ref reader);
            var m = doc.RootElement;
            switch (m.GetProperty("t").GetString())
            {
                case "m": InputInjector.Move(m.GetProperty("x").GetDouble(), m.GetProperty("y").GetDouble()); break;
                case "c": InputInjector.Click(m.TryGetProperty("b", out var b) && b.GetString() == "r"); break;
                case "s": InputInjector.Scroll(m.GetProperty("y").GetDouble(), m.TryGetProperty("x", out var sx) ? sx.GetDouble() : 0); break;
                case "d": InputInjector.Hold(m.GetProperty("down").GetBoolean()); break;
            }
            // Re-arm the inactivity timer at most once a second.
            var now = Environment.TickCount64;
            if (now - Interlocked.Read(ref _lastActivityTicks) > 1000)
            {
                Interlocked.Exchange(ref _lastActivityTicks, now);
                Ui.Post(() => { ArmTimer(); if (_hub.State.Phone.Kind == "trackpad") Set(_hub.State.Phone with { ExpiresAt = ExpiresAt() }); });
            }
        }
        catch (Exception ex) { Log.Warn($"Bad trackpad message: {ex.Message}"); }
    }

    // ---------------- shared ----------------

    private long ExpiresAt() => Epoch.Now + _minutes * 60_000L;

    private void ArmTimer()
    {
        _timer?.Cancel();
        _timer = new CancellationTokenSource();
        var ct = _timer.Token;
        _ = Task.Delay(TimeSpan.FromMinutes(_minutes), ct).ContinueWith(t =>
        {
            if (t.IsCanceled) return;
            Ui.Post(() =>
            {
                if (_hub.State.Phone.Status is "waiting" or "downloading" or "connected")
                {
                    var kind = _hub.State.Phone.Kind;
                    Stop(publish: false);
                    Set(_hub.State.Phone with { Status = "expired", Url = null, Kind = kind });
                }
            });
        }, TaskScheduler.Default);
    }

    public void Stop(bool publish = true)
    {
        _timer?.Cancel();
        _timer = null;
        if (_prefix is not null) _server.RemoveRoute(_prefix, _token);
        _prefix = null;
        _token = null;
        InputInjector.Hold(false);
        if (publish) Set(PhoneShare.Idle);
    }

    private PhoneShare Set(PhoneShare p)
    {
        _hub.State.Phone = p;
        _hub.Publish("phone", p);
        return p;
    }

    private static byte[]? EmbeddedWeb(string file)
    {
        if (file.Contains("..")) return null;
        var asm = Assembly.GetExecutingAssembly();
        var name = asm.GetManifestResourceNames().FirstOrDefault(n => n.Replace('\\', '/').Equals("web/" + file, StringComparison.OrdinalIgnoreCase));
        if (name is null) return null;
        using var s = asm.GetManifestResourceStream(name)!;
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        return ms.ToArray();
    }

    private static string ContentType(string f) => Path.GetExtension(f).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".woff2" => "font/woff2",
        _ => "application/octet-stream",
    };

    public void Dispose() => Stop(publish: false);
}

/// <summary>Mouse injection for the phone trackpad (SendInput). Relative moves, clicks, wheel, drag-hold.</summary>
public static class InputInjector
{
    private static double _rx, _ry; // sub-pixel remainders so slow drags still move
    private static bool _held;

    public static void Move(double dx, double dy)
    {
        _rx += dx; _ry += dy;
        int ix = (int)Math.Truncate(_rx), iy = (int)Math.Truncate(_ry);
        if (ix == 0 && iy == 0) return;
        _rx -= ix; _ry -= iy;
        Native.Win32.SendMouse((Native.Win32.MOUSEEVENTF_MOVE, ix, iy, 0));
    }

    public static void Click(bool right = false)
    {
        if (right) Native.Win32.SendMouse((Native.Win32.MOUSEEVENTF_RIGHTDOWN, 0, 0, 0), (Native.Win32.MOUSEEVENTF_RIGHTUP, 0, 0, 0));
        else Native.Win32.SendMouse((Native.Win32.MOUSEEVENTF_LEFTDOWN, 0, 0, 0), (Native.Win32.MOUSEEVENTF_LEFTUP, 0, 0, 0));
    }

    public static void Scroll(double dy, double dx = 0)
    {
        // Phone pixels → wheel units (120 = one notch). Natural scrolling: content follows the fingers.
        if (dy != 0) Native.Win32.SendMouse((Native.Win32.MOUSEEVENTF_WHEEL, 0, 0, (int)Math.Round(dy * 4)));
        if (dx != 0) Native.Win32.SendMouse((Native.Win32.MOUSEEVENTF_HWHEEL, 0, 0, (int)Math.Round(-dx * 4)));
    }

    public static void Hold(bool down)
    {
        if (down == _held) return;
        _held = down;
        Native.Win32.SendMouse((down ? Native.Win32.MOUSEEVENTF_LEFTDOWN : Native.Win32.MOUSEEVENTF_LEFTUP, 0, 0, 0));
    }
}
