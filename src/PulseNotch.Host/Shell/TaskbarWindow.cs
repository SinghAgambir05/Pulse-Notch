using System.Drawing;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.WinForms;
using PulseNotch.Config;
using PulseNotch.Native;
using PulseNotch.Web;

namespace PulseNotch.Shell;

/// <summary>
/// Optional custom taskbar. Turning it on:
///   1. remembers the native taskbar's auto-hide state and writes a recovery marker,
///   2. sets the native taskbar to auto-hide (frees its work-area space) and hides its windows,
///   3. docks this window as a bottom app bar (SHAppBarMessage) so maximised windows stop above it.
/// Turning it off, quitting, or a crash (marker found on next start) reverses all three.
/// </summary>
public sealed class TaskbarWindow : Form
{
    private const int LogicalHeight = 48;
    private static readonly string Marker = Path.Combine(ConfigStore.Dir, "taskbar-replaced.json");

    private readonly AppHost _app;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    private readonly System.Windows.Forms.Timer _keepHidden = new() { Interval = 2000 };
    private bool _appBarRegistered;

    public TaskbarWindow(AppHost app)
    {
        _app = app;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        TopMost = true;
        BackColor = Color.FromArgb(21, 24, 31);
        _web.DefaultBackgroundColor = BackColor;
        Controls.Add(_web);
        _keepHidden.Tick += (_, _) => HideNativeTaskbars(); // Explorer re-shows it on some events
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= Win32.WS_EX_TOOLWINDOW | Win32.WS_EX_TOPMOST;
            return cp;
        }
    }

    protected override bool ShowWithoutActivation => true;

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        ReplaceNativeTaskbar();
        try
        {
            var env = await WebHost.Environment();
            await _web.EnsureCoreWebView2Async(env);
            var view = _web.CoreWebView2;
            WebHost.Wire(view, env, _app.Api, _app.Hub, (msg, _) =>
            {
                if (msg.GetProperty("type").GetString() == "ready") _app.OnViewReady(view, "taskbar");
            });
            view.Navigate(WebAssets.UrlFor("taskbar"));
        }
        catch (Exception ex)
        {
            Log.Error("Taskbar view failed; restoring the native taskbar", ex);
            Close();
        }
    }

    private void ReplaceNativeTaskbar()
    {
        var original = GetNativeAutoHide();
        try { File.WriteAllText(Marker, $"{{\"autoHide\":{(original ? "true" : "false")}}}"); } catch { }
        SetNativeAutoHide(true);
        HideNativeTaskbars();
        RegisterAppBar();
        _keepHidden.Start();
    }

    private void RegisterAppBar()
    {
        var mi = new Win32.MONITORINFO { cbSize = Marshal.SizeOf<Win32.MONITORINFO>() };
        var mon = Win32.MonitorFromPoint(new Win32.POINT(), Win32.MONITOR_DEFAULTTOPRIMARY);
        Win32.GetMonitorInfo(mon, ref mi);
        Win32.GetDpiForMonitor(mon, 0, out var dpi, out _);
        var h = (int)Math.Round(LogicalHeight * (dpi == 0 ? 96 : dpi) / 96.0);

        var abd = new Win32.APPBARDATA { cbSize = Marshal.SizeOf<Win32.APPBARDATA>(), hWnd = Handle, uEdge = Win32.ABE_BOTTOM };
        Win32.SHAppBarMessage(Win32.ABM_NEW, ref abd);
        _appBarRegistered = true;
        abd.rc = new Win32.RECT { Left = mi.rcMonitor.Left, Right = mi.rcMonitor.Right, Top = mi.rcMonitor.Bottom - h, Bottom = mi.rcMonitor.Bottom };
        Win32.SHAppBarMessage(Win32.ABM_QUERYPOS, ref abd);
        abd.rc.Top = abd.rc.Bottom - h;
        Win32.SHAppBarMessage(Win32.ABM_SETPOS, ref abd);
        Win32.SetWindowPos(Handle, Win32.HWND_TOPMOST, abd.rc.Left, abd.rc.Top, abd.rc.Width, abd.rc.Height, Win32.SWP_NOACTIVATE | Win32.SWP_SHOWWINDOW);
    }

    private static IEnumerable<IntPtr> NativeTaskbars()
    {
        var list = new List<IntPtr>();
        var main = Win32.FindWindow("Shell_TrayWnd", null);
        if (main != IntPtr.Zero) list.Add(main);
        Win32.EnumWindows((h, _) =>
        {
            if (Win32.ClassName(h) == "Shell_SecondaryTrayWnd") list.Add(h);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    private static void HideNativeTaskbars()
    {
        foreach (var h in NativeTaskbars()) if (Win32.IsWindowVisible(h)) Win32.ShowWindow(h, Win32.SW_HIDE);
    }

    private static void ShowNativeTaskbars()
    {
        foreach (var h in NativeTaskbars()) Win32.ShowWindow(h, Win32.SW_SHOWNOACTIVATE);
    }

    private static bool GetNativeAutoHide()
    {
        var abd = new Win32.APPBARDATA { cbSize = Marshal.SizeOf<Win32.APPBARDATA>(), hWnd = Win32.FindWindow("Shell_TrayWnd", null) };
        var state = (int)Win32.SHAppBarMessage(Win32.ABM_GETSTATE, ref abd).ToUInt32();
        return (state & Win32.ABS_AUTOHIDE) != 0;
    }

    private static void SetNativeAutoHide(bool on)
    {
        var abd = new Win32.APPBARDATA { cbSize = Marshal.SizeOf<Win32.APPBARDATA>(), hWnd = Win32.FindWindow("Shell_TrayWnd", null), lParam = new IntPtr(on ? Win32.ABS_AUTOHIDE : Win32.ABS_ALWAYSONTOP) };
        Win32.SHAppBarMessage(Win32.ABM_SETSTATE, ref abd);
    }

    /// <summary>Puts the native taskbar back exactly as it was. Safe to call any number of times.</summary>
    public static void RestoreNativeTaskbar()
    {
        try
        {
            bool autoHide = false;
            if (File.Exists(Marker))
            {
                autoHide = File.ReadAllText(Marker).Contains("\"autoHide\":true");
                SetNativeAutoHide(autoHide);
                File.Delete(Marker);
            }
            ShowNativeTaskbars();
        }
        catch (Exception ex) { Log.Error("Restoring the native taskbar failed", ex); }
    }

    /// <summary>Called at startup: a marker means the last run ended without restoring (crash, power loss).</summary>
    public static void RecoverIfNeeded()
    {
        if (File.Exists(Marker)) { Log.Warn("Previous run left the taskbar replaced; restoring."); RestoreNativeTaskbar(); }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _keepHidden.Dispose();
        if (_appBarRegistered)
        {
            var abd = new Win32.APPBARDATA { cbSize = Marshal.SizeOf<Win32.APPBARDATA>(), hWnd = Handle };
            Win32.SHAppBarMessage(Win32.ABM_REMOVE, ref abd);
            _appBarRegistered = false;
        }
        RestoreNativeTaskbar();
        if (_web.CoreWebView2 is { } v) _app.Hub.Detach(v);
        _web.Dispose();
        base.OnFormClosed(e);
    }
}
