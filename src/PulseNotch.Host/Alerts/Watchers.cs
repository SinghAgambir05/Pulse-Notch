using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Alerts;

/// <summary>
/// Apps asking for attention. When any app flashes its taskbar button (Claude, Antigravity, chat apps,
/// installers…), Windows tells shell-hook windows; we turn that into "Claude needs you" with a click
/// that brings the window forward. Works for any app, no setup.
/// </summary>
public sealed class AttentionWatcher : NativeWindow, IDisposable
{
    private const int HSHELL_FLASH = 0x8006;
    [DllImport("user32.dll")] private static extern bool RegisterShellHookWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool DeregisterShellHookWindow(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint RegisterWindowMessage(string s);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();

    private readonly AlertService _alerts;
    private readonly uint _msg;
    private readonly Dictionary<IntPtr, long> _recent = new();
    private bool _on;

    public AttentionWatcher(AlertService alerts)
    {
        _alerts = alerts;
        _msg = RegisterWindowMessage("SHELLHOOK");
        CreateHandle(new CreateParams { Caption = "PulseNotch.Attention", Parent = new IntPtr(-3) /* HWND_MESSAGE */ });
    }

    public void SetEnabled(bool on)
    {
        if (on == _on) return;
        _on = on;
        if (on) RegisterShellHookWindow(Handle); else DeregisterShellHookWindow(Handle);
    }

    protected override void WndProc(ref Message m)
    {
        if (_on && m.Msg == (int)_msg && (int)m.WParam == HSHELL_FLASH) OnFlash(m.LParam);
        base.WndProc(ref m);
    }

    private void OnFlash(IntPtr hwnd)
    {
        try
        {
            if (hwnd == IntPtr.Zero || hwnd == GetForegroundWindow()) return;
            GetWindowThreadProcessId(hwnd, out var pid);
            if (pid == Environment.ProcessId) return;
            var now = Environment.TickCount64;
            if (_recent.TryGetValue(hwnd, out var at) && now - at < 20_000) return; // flashing repeats; one alert is enough
            _recent[hwnd] = now;
            var p = Process.GetProcessById((int)pid);
            var name = AppName(p);
            var sb = new StringBuilder(256);
            GetWindowText(hwnd, sb, sb.Capacity);
            var title = sb.ToString();
            _alerts.Notify(name, $"{name} needs you", title == name ? "" : title, "needs-input", IconFor(name), $"flash-{hwnd}", null, $"focus:{hwnd.ToInt64()}");
        }
        catch (Exception ex) { Log.Warn($"Attention alert failed: {ex.Message}"); }
    }

    private static string AppName(Process p)
    {
        try
        {
            var desc = p.MainModule?.FileVersionInfo.FileDescription;
            if (!string.IsNullOrWhiteSpace(desc) && desc.Length <= 40) return desc.Trim();
        }
        catch { }
        return char.ToUpperInvariant(p.ProcessName[0]) + p.ProcessName[1..];
    }

    public static string IconFor(string name)
    {
        var n = name.ToLowerInvariant();
        if (n.Contains("claude")) return "claude";
        if (n.Contains("antigravity")) return "antigravity";
        if (n.Contains("codex") || n.Contains("chatgpt")) return "codex";
        if (n.Contains("terminal") || n.Contains("powershell") || n.Contains("cmd")) return "terminal";
        return "app";
    }

    public void Dispose()
    {
        SetEnabled(false);
        DestroyHandle();
    }
}

/// <summary>
/// Finished downloads and exports. Downloads: a browser's temporary file (.crdownload, .part, …) renamed
/// to its real name means it's done. Other folders: a new file that stops growing for 4 s is done.
/// </summary>
public sealed class FolderWatcher : IDisposable
{
    private static readonly string[] TempExt = { ".crdownload", ".part", ".partial", ".download", ".tmp", ".opdownload" };
    private readonly AlertService _alerts;
    private readonly List<FileSystemWatcher> _watchers = new();
    private readonly Dictionary<string, (long Size, long At, string Folder)> _growing = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 2000 };

    public FolderWatcher(AlertService alerts)
    {
        _alerts = alerts;
        _timer.Tick += (_, _) => CheckStable();
    }

    [DllImport("shell32.dll")] private static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);
    public static string Downloads
    {
        get
        {
            try
            {
                if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out var p) == 0)
                {
                    var s = Marshal.PtrToStringUni(p)!;
                    Marshal.FreeCoTaskMem(p);
                    return s;
                }
            }
            catch { }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
        }
    }

    public void Configure(bool downloads, IEnumerable<string> folders)
    {
        foreach (var w in _watchers) w.Dispose();
        _watchers.Clear();
        _growing.Clear();
        if (downloads && Directory.Exists(Downloads))
        {
            var w = new FileSystemWatcher(Downloads) { IncludeSubdirectories = false, EnableRaisingEvents = true };
            w.Renamed += (_, e) =>
            {
                var oldExt = Path.GetExtension(e.OldFullPath).ToLowerInvariant();
                if (!TempExt.Contains(oldExt) || TempExt.Contains(Path.GetExtension(e.FullPath).ToLowerInvariant())) return;
                _alerts.Notify("Downloads", "Download finished", Path.GetFileName(e.FullPath), "done", "download", null, null, $"reveal:{e.FullPath}");
            };
            _watchers.Add(w);
        }
        foreach (var f in folders.Where(Directory.Exists).Distinct(StringComparer.OrdinalIgnoreCase).Take(8))
        {
            var w = new FileSystemWatcher(f) { IncludeSubdirectories = false, EnableRaisingEvents = true };
            void Track(string path)
            {
                if (TempExt.Contains(Path.GetExtension(path).ToLowerInvariant()) || Directory.Exists(path)) return;
                Ui.Post(() => _growing[path] = (Size(path), Environment.TickCount64, f));
            }
            w.Created += (_, e) => Track(e.FullPath);
            w.Renamed += (_, e) => Track(e.FullPath);
            _watchers.Add(w);
        }
        if (_watchers.Count > 0) _timer.Start(); else _timer.Stop();
    }

    private static long Size(string p)
    {
        try { return new FileInfo(p).Length; } catch { return -1; }
    }

    private void CheckStable()
    {
        foreach (var (path, info) in _growing.ToList())
        {
            var size = Size(path);
            if (size < 0) { _growing.Remove(path); continue; }
            if (size != info.Size) { _growing[path] = (size, Environment.TickCount64, info.Folder); continue; }
            if (Environment.TickCount64 - info.At < 4000) continue;
            _growing.Remove(path);
            _alerts.Notify(Path.GetFileName(info.Folder), $"Saved in {Path.GetFileName(info.Folder)}", $"{Path.GetFileName(path)} · {Human(size)}", "done", "download", null, null, $"reveal:{path}");
        }
    }

    private static string Human(long b) => b switch
    {
        > 1L << 30 => $"{b / (double)(1L << 30):0.0} GB",
        > 1L << 20 => $"{b / (double)(1L << 20):0.0} MB",
        > 1L << 10 => $"{b / 1024.0:0} KB",
        _ => $"{b} B",
    };

    public void Dispose()
    {
        foreach (var w in _watchers) w.Dispose();
        _timer.Dispose();
    }
}
