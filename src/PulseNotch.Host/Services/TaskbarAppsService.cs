using System.Drawing.Imaging;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>
/// Data for the optional custom taskbar: pinned shortcuts (the user's taskbar pin folder) merged with
/// open top-level app windows. Refreshes on window show/hide/foreground WinEvents, debounced.
/// Only runs while the custom taskbar is on.
/// </summary>
public sealed class TaskbarAppsService : IDisposable
{
    private static readonly string PinDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");

    private readonly EventHub _hub;
    private readonly Func<IntPtr[]> _ownWindows;
    private readonly Dictionary<string, string?> _iconCache = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, string> _lnkTargets = new(StringComparer.OrdinalIgnoreCase);
    private readonly System.Windows.Forms.Timer _debounce = new() { Interval = 150 };
    private Win32.WinEventDelegate? _proc;
    private readonly List<IntPtr> _hooks = new();

    public TaskbarAppsService(EventHub hub, Func<IntPtr[]> ownWindows)
    {
        _hub = hub;
        _ownWindows = ownWindows;
        _debounce.Tick += (_, _) => { _debounce.Stop(); Refresh(); };
    }

    public void Start()
    {
        _proc ??= (_, _, hwnd, idObject, _, _, _) => { if (idObject == 0) { _debounce.Stop(); _debounce.Start(); } };
        if (_hooks.Count == 0)
        {
            foreach (var (a, b) in new[] { (Win32.EVENT_SYSTEM_FOREGROUND, Win32.EVENT_SYSTEM_FOREGROUND), (Win32.EVENT_SYSTEM_MINIMIZESTART, Win32.EVENT_SYSTEM_MINIMIZEEND), (Win32.EVENT_OBJECT_DESTROY, Win32.EVENT_OBJECT_HIDE), (Win32.EVENT_OBJECT_NAMECHANGE, Win32.EVENT_OBJECT_NAMECHANGE) })
                _hooks.Add(Win32.SetWinEventHook(a, b, IntPtr.Zero, _proc, 0, 0, Win32.WINEVENT_OUTOFCONTEXT | Win32.WINEVENT_SKIPOWNPROCESS));
        }
        Refresh();
    }

    public void Stop()
    {
        foreach (var h in _hooks) if (h != IntPtr.Zero) Win32.UnhookWinEvent(h);
        _hooks.Clear();
        _debounce.Stop();
    }

    public void Refresh()
    {
        var fg = Win32.GetForegroundWindow();
        var open = OpenWindows();
        var apps = new List<TaskbarApp>();
        var usedWindows = new HashSet<IntPtr>();

        foreach (var lnk in PinnedShortcuts())
        {
            var target = LnkTarget(lnk);
            var name = Path.GetFileNameWithoutExtension(lnk);
            var match = target is null ? default : open.FirstOrDefault(w => w.exe.Equals(target, StringComparison.OrdinalIgnoreCase));
            if (match.hwnd != IntPtr.Zero) usedWindows.Add(match.hwnd);
            apps.Add(new TaskbarApp(
                match.hwnd != IntPtr.Zero ? $"w:{match.hwnd}" : $"p:{lnk}",
                name, Icon(target ?? lnk), match.hwnd != IntPtr.Zero, match.hwnd == fg && fg != IntPtr.Zero, true));
        }
        foreach (var w in open)
        {
            if (usedWindows.Contains(w.hwnd)) continue;
            apps.Add(new TaskbarApp($"w:{w.hwnd}", string.IsNullOrEmpty(w.title) ? Path.GetFileNameWithoutExtension(w.exe) : w.title, Icon(w.exe), true, w.hwnd == fg, false));
        }

        _hub.State.Taskbar = apps;
        _hub.Publish("taskbar", apps);
    }

    public void Activate(string id)
    {
        try
        {
            if (id.StartsWith("w:") && long.TryParse(id[2..], out var h))
            {
                var hwnd = new IntPtr(h);
                if (hwnd == Win32.GetForegroundWindow() && !Win32.IsIconic(hwnd))
                {
                    Win32.ShowWindow(hwnd, 6 /* SW_MINIMIZE */);
                }
                else
                {
                    if (Win32.IsIconic(hwnd)) Win32.ShowWindow(hwnd, Win32.SW_RESTORE);
                    Win32.SetForegroundWindow(hwnd);
                }
            }
            else if (id.StartsWith("p:"))
            {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(id[2..]) { UseShellExecute = true });
            }
        }
        catch (Exception ex) { Log.Warn($"Taskbar activate failed: {ex.Message}"); }
        _debounce.Stop();
        _debounce.Start();
    }

    private List<(IntPtr hwnd, string title, string exe)> OpenWindows()
    {
        var own = _ownWindows();
        var list = new List<(IntPtr, string, string)>();
        Win32.EnumWindows((hwnd, _) =>
        {
            if (!Win32.IsWindowVisible(hwnd) || own.Contains(hwnd)) return true;
            if (Win32.GetWindow(hwnd, Win32.GW_OWNER) != IntPtr.Zero) return true;
            var ex = Win32.GetWindowLong(hwnd, Win32.GWL_EXSTYLE);
            if ((ex & Win32.WS_EX_TOOLWINDOW) != 0 && (ex & Win32.WS_EX_APPWINDOW) == 0) return true;
            if (Win32.DwmGetWindowAttribute(hwnd, Win32.DWMWA_CLOAKED, out var cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            var title = Win32.WindowTitle(hwnd);
            if (string.IsNullOrWhiteSpace(title)) return true;
            var cls = Win32.ClassName(hwnd);
            if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd") return true;
            Win32.GetWindowThreadProcessId(hwnd, out var pid);
            var exe = Win32.ProcessPath(pid) ?? "";
            list.Add((hwnd, title, exe));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    private static IEnumerable<string> PinnedShortcuts()
    {
        try { return Directory.Exists(PinDir) ? Directory.GetFiles(PinDir, "*.lnk").OrderBy(f => f) : Enumerable.Empty<string>(); }
        catch { return Enumerable.Empty<string>(); }
    }

    private string? LnkTarget(string lnk)
    {
        if (_lnkTargets.TryGetValue(lnk, out var t)) return t;
        try
        {
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType is null) return null;
            dynamic shell = Activator.CreateInstance(shellType)!;
            dynamic sc = shell.CreateShortcut(lnk);
            string target = sc.TargetPath;
            if (!string.IsNullOrEmpty(target)) _lnkTargets[lnk] = target;
            return string.IsNullOrEmpty(target) ? null : target;
        }
        catch { return null; }
    }

    private string? Icon(string path)
    {
        if (string.IsNullOrEmpty(path)) return null;
        if (_iconCache.TryGetValue(path, out var cached)) return cached;
        string? data = null;
        try
        {
            using var ico = System.Drawing.Icon.ExtractAssociatedIcon(path);
            if (ico is not null)
            {
                using var bmp = ico.ToBitmap();
                using var ms = new MemoryStream();
                bmp.Save(ms, ImageFormat.Png);
                data = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
            }
        }
        catch { }
        _iconCache[path] = data;
        return data;
    }

    public void Dispose()
    {
        Stop();
        _debounce.Dispose();
    }
}
