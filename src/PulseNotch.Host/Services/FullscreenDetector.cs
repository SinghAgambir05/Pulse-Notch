using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>
/// The single source of "is a fullscreen app in the foreground?", shared by the game strip and the
/// video wallpaper (which pauses on it). Event-driven via the foreground-change WinEvent, plus a
/// 2 s re-check while anyone is listening (catches a window going fullscreen without a focus change).
/// Logic is what the game strip has always used: the foreground window covers its whole monitor
/// (or Windows reports a D3D fullscreen app), ignoring PulseNotch's own windows and the shell.
/// </summary>
public sealed class FullscreenDetector : IDisposable
{
    public sealed record Info(IntPtr Hwnd, uint Pid, string Exe);

    private readonly Func<IntPtr[]> _ownWindows;
    private readonly System.Windows.Forms.Timer _check = new() { Interval = 2000 };
    private Win32.WinEventDelegate? _proc;
    private IntPtr _hook;
    private int _users;

    public Info? Current { get; private set; }
    public event Action<Info?>? Changed;

    /// <summary>One of PulseNotch's own windows became the foreground window while a fullscreen app was current.
    /// The fullscreen app stays Current (so the game strip doesn't flicker); the game service hands focus back.</summary>
    public event Action<IntPtr>? OwnForeground;

    public FullscreenDetector(Func<IntPtr[]> ownWindows)
    {
        _ownWindows = ownWindows;
        _check.Tick += (_, _) => Evaluate();
    }

    /// <summary>Reference-counted: the hook and timer only run while at least one feature needs them.</summary>
    public void Acquire()
    {
        if (_users++ > 0) { return; }
        _proc ??= (_, _, _, _, _, _, _) => Evaluate();
        _hook = Win32.SetWinEventHook(Win32.EVENT_SYSTEM_FOREGROUND, Win32.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _proc, 0, 0, Win32.WINEVENT_OUTOFCONTEXT);
        _check.Start();
        Evaluate();
    }

    public void Release()
    {
        if (_users == 0 || --_users > 0) return;
        _check.Stop();
        if (_hook != IntPtr.Zero) { Win32.UnhookWinEvent(_hook); _hook = IntPtr.Zero; }
        if (Current is not null) { Current = null; Changed?.Invoke(null); }
    }

    public void Evaluate()
    {
        if (Current is not null)
        {
            var fg = Win32.GetForegroundWindow();
            if (fg != Current.Hwnd && fg != IntPtr.Zero && _ownWindows().Contains(fg))
            {
                OwnForeground?.Invoke(fg);
                return;
            }
        }
        var next = Detect();
        if (next?.Hwnd == Current?.Hwnd && next?.Pid == Current?.Pid) return;
        Current = next;
        Changed?.Invoke(next);
    }

    private Info? Detect()
    {
        var fg = Win32.GetForegroundWindow();
        if (fg == IntPtr.Zero || _ownWindows().Contains(fg)) return null;
        if (fg == Win32.GetShellWindow() || fg == Win32.GetDesktopWindow()) return null;
        var cls = Win32.ClassName(fg);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd") return null;
        if (!Win32.GetWindowRect(fg, out var wr)) return null;
        var mi = new Win32.MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Win32.MONITORINFO>() };
        if (!Win32.GetMonitorInfo(Win32.MonitorFromWindow(fg, Win32.MONITOR_DEFAULTTONEAREST), ref mi)) return null;
        var m = mi.rcMonitor;
        bool covers = wr.Left <= m.Left && wr.Top <= m.Top && wr.Right >= m.Right && wr.Bottom >= m.Bottom;
        Win32.SHQueryUserNotificationState(out var quns);
        if (!covers && quns != Win32.QUNS_RUNNING_D3D_FULL_SCREEN) return null;

        Win32.GetWindowThreadProcessId(fg, out var pid);
        var exe = Path.GetFileName(Win32.ProcessPath(pid) ?? "");
        return string.IsNullOrEmpty(exe) ? null : new Info(fg, pid, exe);
    }

    public void Dispose()
    {
        _check.Stop();
        _check.Dispose();
        if (_hook != IntPtr.Zero) Win32.UnhookWinEvent(_hook);
    }
}
