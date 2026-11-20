using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Shell;

/// <summary>
/// Puts a window on the desktop layer: behind the desktop icons, in front of the wallpaper.
/// Classic WorkerW handshake: send 0x052C to Progman so Explorer spawns a WorkerW behind the icon
/// layer (SHELLDLL_DefView), then parent our window into it.
///
/// Windows 11 24H2+ changed the layout: the WorkerW is now a child of Progman, next to
/// SHELLDLL_DefView. There we parent into Progman and order our window just below SHELLDLL_DefView.
/// Explorer restarts (TaskbarCreated) destroy these windows' parent; call Attach again then.
/// </summary>
public static class DesktopLayer
{
    public static readonly uint TaskbarCreatedMessage = Win32.RegisterWindowMessage("TaskbarCreated");

    /// <summary>Parents <paramref name="hwnd"/> into the desktop layer and returns the parent's screen origin.</summary>
    public static bool Attach(IntPtr hwnd, out Point parentOrigin)
    {
        parentOrigin = Point.Empty;
        var progman = Win32.FindWindow("Progman", null);
        if (progman == IntPtr.Zero) { Log.Warn("DesktopLayer: Progman not found"); return false; }

        // Ask Explorer to create the WorkerW (both commonly used parameter forms).
        Win32.SendMessageTimeout(progman, 0x052C, IntPtr.Zero, IntPtr.Zero, Win32.SMTO_NORMAL, 1000, out _);
        Win32.SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(0x1), Win32.SMTO_NORMAL, 1000, out _);

        // Windows 11 24H2+: WorkerW and SHELLDLL_DefView are children of Progman.
        var defViewInProgman = Win32.FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        var workerInProgman = Win32.FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
        if (defViewInProgman != IntPtr.Zero && workerInProgman != IntPtr.Zero)
        {
            MakeChild(hwnd, progman);
            Win32.SetWindowPos(hwnd, defViewInProgman, 0, 0, 0, 0, Win32.SWP_NOMOVE | Win32.SWP_NOSIZE | Win32.SWP_NOACTIVATE);
            Win32.GetWindowRect(progman, out var pr);
            parentOrigin = new Point(pr.Left, pr.Top);
            Log.Info("DesktopLayer: attached under Progman (24H2 layout)");
            return true;
        }

        // Classic: the WorkerW that follows the top-level window holding SHELLDLL_DefView.
        IntPtr worker = IntPtr.Zero;
        Win32.EnumWindows((top, _) =>
        {
            if (Win32.FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                worker = Win32.FindWindowEx(IntPtr.Zero, top, "WorkerW", null);
            return worker == IntPtr.Zero;
        }, IntPtr.Zero);

        if (worker == IntPtr.Zero) { Log.Warn("DesktopLayer: no WorkerW found"); return false; }
        MakeChild(hwnd, worker);
        Win32.GetWindowRect(worker, out var wr);
        parentOrigin = new Point(wr.Left, wr.Top);
        Log.Info("DesktopLayer: attached to WorkerW");
        return true;
    }

    private static void MakeChild(IntPtr hwnd, IntPtr parent)
    {
        var style = Win32.GetWindowLong(hwnd, Win32.GWL_STYLE);
        style = (style & ~Win32.WS_POPUP) | Win32.WS_CHILD | Win32.WS_CLIPSIBLINGS | Win32.WS_VISIBLE;
        Win32.SetWindowLong(hwnd, Win32.GWL_STYLE, style);
        Win32.SetParent(hwnd, parent);
    }

    /// <summary>Primary monitor bounds and work area, in screen pixels.</summary>
    public static (Rectangle bounds, Rectangle work, double scale) Primary()
    {
        var mi = new Win32.MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Win32.MONITORINFO>() };
        var mon = Win32.MonitorFromPoint(new Win32.POINT(), Win32.MONITOR_DEFAULTTOPRIMARY);
        Win32.GetMonitorInfo(mon, ref mi);
        Win32.GetDpiForMonitor(mon, 0, out var dpi, out _);
        var m = mi.rcMonitor; var w = mi.rcWork;
        return (new Rectangle(m.Left, m.Top, m.Width, m.Height), new Rectangle(w.Left, w.Top, w.Width, w.Height), (dpi == 0 ? 96 : dpi) / 96.0);
    }
}
