using System.Drawing;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;
using PulseNotch.Web;

namespace PulseNotch.Shell;

/// <summary>
/// The notch: a borderless, top-most, tool window docked top-centre of the primary monitor.
///
/// Composition mode (default): WS_EX_LAYERED | WS_EX_NOREDIRECTIONBITMAP window whose only content is
/// a DirectComposition visual that WebView2 renders into (CoreWebView2CompositionController), so the
/// page's transparent pixels really are transparent. Mouse input is forwarded with SendMouseInput.
///
/// Click-through: the page reports the notch's rendered bounds (CSS px) on every change. A 40 ms cursor
/// poll (GetCursorPos only) toggles WS_EX_TRANSPARENT so clicks outside those bounds fall through to
/// whatever is underneath: a game, a video, the desktop.
///
/// Windowed mode (fallback, config renderMode = "windowed"): a normal WebView2 child with an opaque
/// background, clipped to the notch shape with SetWindowRgn (which also makes the outside click-through).
/// </summary>
public sealed class NotchWindow : Form
{
    private const int LogicalWidth = 780;   // DIPs: largest card (680) + shadow room
    private const int LogicalHeight = 480;  // DIPs: largest card (352) + top offset (48) + shadow room
    private const int HitSlop = 4;          // px tolerance around the reported bounds

    private readonly AppHost _app;
    private readonly bool _composition;
    private CoreWebView2Environment? _env;
    private CoreWebView2Controller? _controller;
    private CoreWebView2CompositionController? _comp;
    private DComp? _dcomp;
    private NativeGlass? _glass;
    private CoreWebView2? _view;
    private IntPtr _cursor;
    private bool _trackingLeave;

    private Rectangle _bounds = Rectangle.Empty; // client px
    private Rectangle _lastRegion = Rectangle.Empty;
    private bool _interactive;
    private bool _hoverInside;
    private bool _expanded;
    private bool _dragOver;
    private readonly System.Windows.Forms.Timer _hoverPoll = new() { Interval = 25 };
    private BackdropCapture? _backdrop;

    public CoreWebView2? View => _view;

    /// <summary>The notch's drawn bounds in screen pixels (for dropping tiles back onto it).</summary>
    public Rectangle ScreenBounds
    {
        get
        {
            Win32.GetWindowRect(Handle, out var wr);
            var b = _bounds;
            if (b.Width == 0) b = new Rectangle(ClientSize.Width / 2 - 100, 0, 200, 40);
            b.Offset(wr.Left, wr.Top);
            return b;
        }
    }

    public NotchWindow(AppHost app, bool composition)
    {
        _app = app;
        _composition = composition;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        TopMost = true;
        AllowDrop = true;
        Text = "PulseNotch";
        BackColor = Color.FromArgb(21, 24, 31);
        _hoverPoll.Tick += (_, _) => PollHover();
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style = Win32.WS_POPUP;
            cp.ExStyle |= Win32.WS_EX_TOOLWINDOW | Win32.WS_EX_TOPMOST | Win32.WS_EX_NOACTIVATE;
            if (_composition) cp.ExStyle |= Win32.WS_EX_LAYERED | Win32.WS_EX_TRANSPARENT | Win32.WS_EX_NOREDIRECTIONBITMAP;
            return cp;
        }
    }

    protected override bool ShowWithoutActivation => true;

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (_composition) Win32.SetLayeredWindowAttributes(Handle, 0, 255, Win32.LWA_ALPHA);
        DockToTop();
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        if (!_composition) base.OnPaintBackground(e); // nothing to paint: DirectComposition owns the pixels
    }

    public async Task InitAsync()
    {
        _env = await WebHost.Environment();
        if (_composition)
        {
            _comp = await _env.CreateCoreWebView2CompositionControllerAsync(Handle);
            _controller = _comp;
            // Native glass (Windows compositor blur) when this PC supports it; plain DirectComposition otherwise.
            try
            {
                _glass = new NativeGlass(Handle);
                _comp.RootVisualTarget = _glass.WebTarget;
                Log.Info("Native glass ready (Windows compositor backdrop)");
            }
            catch (Exception ex)
            {
                Log.Warn($"Native glass unavailable, using captured glass: {ex.Message}");
                _glass?.Dispose();
                _glass = null;
                _dcomp = new DComp(Handle);
                _comp.RootVisualTarget = _dcomp.RootVisual;
            }
            _app.Hub.State.NativeGlass = _glass is not null;
            _comp.CursorChanged += (_, _) => _cursor = SystemCursor(_comp.SystemCursorId);
            _cursor = SystemCursor(_comp.SystemCursorId);
        }
        else
        {
            _controller = await _env.CreateCoreWebView2ControllerAsync(Handle);
        }
        _controller.DefaultBackgroundColor = _composition ? Color.Transparent : Color.FromArgb(255, 21, 24, 31);
        _controller.Bounds = new Rectangle(Point.Empty, ClientSize);
        _controller.IsVisible = true;
        _dcomp?.Commit();

        _view = _controller.CoreWebView2;
        WebHost.Wire(_view, _env, _app.Api, _app.Hub, OnWebMessage);
        _view.Navigate(WebAssets.UrlFor("notch"));
        _hoverPoll.Start();

        // Live glass: feed the page the desktop behind the island (see BackdropCapture).
        var view = _view;
        _backdrop = new BackdropCapture(this,
            fast: () => _expanded || _hoverInside,
            paused: () => _app.Hub.State.Game.Active,
            send: (src, lum) => _app.Hub.PublishTo(view, "backdrop", new { src, lum }));
        ApplyLiveGlass();
        if (!_composition) ApplyRegion(Rectangle.Empty);
    }

    private static IntPtr SystemCursor(uint id) => Win32.LoadCursor(IntPtr.Zero, new IntPtr(id == 0 ? 32512 /* IDC_ARROW */ : id));

    // ---------------- placement ----------------

    private void DockToTop()
    {
        var mi = new Win32.MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Win32.MONITORINFO>() };
        // The chosen screen (by device name), else the primary.
        var target = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == _app.Config.Notch.Monitor) ?? Screen.PrimaryScreen!;
        var mon = Win32.MonitorFromPoint(new Win32.POINT { X = target.Bounds.Left + 1, Y = target.Bounds.Top + 1 }, Win32.MONITOR_DEFAULTTOPRIMARY);
        Win32.GetMonitorInfo(mon, ref mi);
        Win32.GetDpiForMonitor(mon, 0, out var dpi, out _);
        var scale = (dpi == 0 ? 96 : dpi) / 96.0;
        // In a fullscreen game the window shrinks to the strip, so as little of the game as possible sits under it.
        int w = (int)Math.Round(LogicalWidth * scale), h = (int)Math.Round((_gameMode ? GameLogicalHeight : LogicalHeight) * scale);
        // Left/right: the page pins the island to that side of this window, so the window hugs the edge.
        int margin = (int)Math.Round(16 * scale);
        int x = _app.Config.Notch.Position switch
        {
            "left" => mi.rcMonitor.Left + margin,
            "right" => mi.rcMonitor.Right - w - margin,
            _ => mi.rcMonitor.Left + (mi.rcMonitor.Width - w) / 2,
        };
        int y = mi.rcMonitor.Top;
        Win32.SetWindowPos(Handle, Win32.HWND_TOPMOST, x, y, w, h, Win32.SWP_NOACTIVATE);
        if (_controller is not null) _controller.Bounds = new Rectangle(0, 0, w, h);
    }

    public void Redock() => DockToTop();

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == (int)DesktopLayer.TaskbarCreatedMessage)
        {
            // Explorer restarted: the desktop layer windows lost their parent.
            base.WndProc(ref m);
            _app.OnExplorerRestarted();
            return;
        }
        switch (m.Msg)
        {
            case Win32.WM_DPICHANGED:
            case Win32.WM_DISPLAYCHANGE:
                base.WndProc(ref m);
                DockToTop();
                return;
            case Win32.WM_MOUSEACTIVATE:
                // Hovering or clicking the pill never steals focus from a game. The expanded card may take focus (Esc, Tab).
                // During a game it never activates at all: an active PulseNotch window makes the game a "background"
                // app, and drivers cap background apps (NVIDIA's Background Application Max Frame Rate).
                m.Result = new IntPtr(_expanded && !_app.Hub.State.Game.Active ? Win32.MA_ACTIVATE : Win32.MA_NOACTIVATE);
                return;
            case Win32.WM_SETCURSOR when _comp is not null && (Win32.LoWord(m.LParam) == Win32.HTCLIENT):
                Win32.SetCursor(_cursor);
                m.Result = new IntPtr(1);
                return;
        }

        if (_comp is not null && ((m.Msg >= Win32.WM_MOUSEFIRST && m.Msg <= Win32.WM_MOUSEHWHEEL) || m.Msg == Win32.WM_MOUSELEAVE))
        {
            ForwardMouse(ref m);
            return;
        }
        base.WndProc(ref m);
    }

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        _controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
    }

    private void ForwardMouse(ref Message m)
    {
        var msg = m.Msg;
        var vkeys = (CoreWebView2MouseEventVirtualKeys)((long)m.WParam & 0xFFFF);
        uint mouseData = 0;
        var pt = new Point(Win32.LoWord(m.LParam), Win32.HiWord(m.LParam));

        switch (msg)
        {
            case Win32.WM_MOUSEWHEEL:
            case Win32.WM_MOUSEHWHEEL:
                mouseData = unchecked((uint)Win32.HiWord(m.WParam));
                var p = new Win32.POINT { X = pt.X, Y = pt.Y };
                Win32.ScreenToClient(Handle, ref p); // wheel coordinates are screen-relative
                pt = new Point(p.X, p.Y);
                break;
            case Win32.WM_XBUTTONDOWN:
            case Win32.WM_XBUTTONUP:
            case Win32.WM_XBUTTONDBLCLK:
                mouseData = unchecked((uint)Win32.HiWord(m.WParam));
                break;
            case Win32.WM_MOUSELEAVE:
                _trackingLeave = false;
                pt = Point.Empty;
                break;
        }

        if (msg == Win32.WM_MOUSEMOVE && !_trackingLeave)
        {
            var tme = new Win32.TRACKMOUSEEVENT { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Win32.TRACKMOUSEEVENT>(), dwFlags = Win32.TME_LEAVE, hwndTrack = Handle };
            _trackingLeave = Win32.TrackMouseEvent(ref tme);
        }
        if (msg is Win32.WM_LBUTTONDOWN or Win32.WM_RBUTTONDOWN or Win32.WM_MBUTTONDOWN or Win32.WM_XBUTTONDOWN)
        {
            Win32.SetCapture(Handle);
            PulseNotch.Services.GameService.LastIslandClickUtc = DateTime.UtcNow;
        }
        if (msg is Win32.WM_LBUTTONUP or Win32.WM_RBUTTONUP or Win32.WM_MBUTTONUP or Win32.WM_XBUTTONUP) Win32.ReleaseCapture();

        try { _comp!.SendMouseInput((CoreWebView2MouseEventKind)msg, vkeys, mouseData, pt); }
        catch (Exception ex) { Log.Warn($"SendMouseInput failed: {ex.Message}"); }
        m.Result = IntPtr.Zero;
    }

    // ---------------- click-through & hover ----------------

    private void OnWebMessage(JsonElement msg, CoreWebView2WebMessageReceivedEventArgs e)
    {
        switch (msg.GetProperty("type").GetString())
        {
            case "bounds":
                var dpr = msg.GetProperty("dpr").GetDouble();
                _bounds = new Rectangle(
                    (int)Math.Floor(msg.GetProperty("x").GetDouble() * dpr),
                    (int)Math.Floor(msg.GetProperty("y").GetDouble() * dpr),
                    (int)Math.Ceiling(msg.GetProperty("w").GetDouble() * dpr),
                    (int)Math.Ceiling(msg.GetProperty("h").GetDouble() * dpr));
                if (!_composition) ApplyRegion(_bounds);
                if (_glass is not null)
                {
                    var rad = msg.TryGetProperty("r", out var rv) ? rv.GetDouble() * dpr : 0;
                    var op = msg.TryGetProperty("o", out var ov) ? ov.GetDouble() : 1;
                    _glass.SetShape(new RectangleF(
                        (float)(msg.GetProperty("x").GetDouble() * dpr), (float)(msg.GetProperty("y").GetDouble() * dpr),
                        (float)(msg.GetProperty("w").GetDouble() * dpr), (float)(msg.GetProperty("h").GetDouble() * dpr)), (float)rad, (float)op);
                }
                PollHover();
                break;
            case "shelfAdd":
                // Windowed mode: the page received the OS drop and forwards File objects with real paths.
                var paths = new List<string>();
                if (e.AdditionalObjects is { } objs)
                    foreach (var o in objs) if (o is CoreWebView2File f && !string.IsNullOrEmpty(f.Path)) paths.Add(f.Path);
                _app.Shelf.Add(paths);
                break;
            case "ready":
                _app.OnViewReady(_view!, "notch");
                _backdrop?.Now(); // a (re)loaded page needs a fresh backdrop
                break;
        }
    }

    // Intent gate for the closed pill. The pill sits over other apps' title bars and tab strips, so
    // touching it must not steal clicks: it stays click-through until the user clearly means to open it.
    private enum Intent { Idle, Arming, Open, Yield }
    private Intent _intent = Intent.Idle;
    private long _armedAt;
    private bool _buttonWasDown;
    private bool _peek;

    private static bool AnyButtonDown() =>
        (Win32.GetAsyncKeyState(Win32.VK_LBUTTON) & 0x8000) != 0 ||
        (Win32.GetAsyncKeyState(Win32.VK_RBUTTON) & 0x8000) != 0 ||
        (Win32.GetAsyncKeyState(Win32.VK_MBUTTON) & 0x8000) != 0;

    /// True when a maximized or fullscreen app window lies under the cursor (we're click-through, so
    /// WindowFromPoint sees past us). Its title bar or tabs live where the pill is.
    private bool MaximizedAppUnder(Win32.POINT screen)
    {
        var w = Win32.GetAncestor(Win32.WindowFromPoint(screen), Win32.GA_ROOT);
        if (w == IntPtr.Zero || w == Handle) return false;
        var cls = Win32.ClassName(w);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd") return false;
        if (Win32.IsZoomed(w)) return true;
        return Win32.GetWindowRect(w, out var r) && r.Top <= Screen.FromHandle(Handle).Bounds.Top
            && r.Bottom - r.Top > Screen.FromHandle(Handle).Bounds.Height / 2;
    }

    private void PollHover()
    {
        if (!Win32.GetCursorPos(out var sp)) return;
        var p = new Win32.POINT { X = sp.X, Y = sp.Y };
        Win32.ScreenToClient(Handle, ref p);
        var hit = _bounds;
        hit.Inflate(HitSlop, HitSlop);
        var inside = _bounds.Width > 0 && hit.Contains(p.X, p.Y);
        var captured = Win32.GetCapture() == Handle;
        var down = AnyButtonDown();
        var pressed = down && !_buttonWasDown;
        _buttonWasDown = down;

        bool interactive, hover;
        if (_expanded || captured || _dragOver)
        {
            // An open card is ours: it takes input across its whole footprint.
            _intent = inside ? Intent.Open : Intent.Idle;
            interactive = inside || captured || _dragOver;
            hover = inside;
        }
        else if (!inside)
        {
            _intent = Intent.Idle;
            interactive = false;
            hover = false;
        }
        else
        {
            var trigger = _app.Config.Notch.OpenTrigger;
            if (_intent == Intent.Idle)
            {
                // Arriving with a button already held is a drag (a file for the shelf, or a window): let it in
                // so the drop target sees it. Anything else starts the hover timer.
                _intent = down ? Intent.Open : Intent.Arming;
                _armedAt = Environment.TickCount64;
            }
            if (_intent == Intent.Arming && pressed) _intent = Intent.Yield; // the click was for what's underneath
            if (_intent == Intent.Arming)
            {
                var screen = new Win32.POINT { X = sp.X, Y = sp.Y };
                var atEdge = sp.Y <= Screen.FromHandle(Handle).Bounds.Top + 1;
                var rested = Environment.TickCount64 - _armedAt >= _app.Config.Notch.HoverDelayMs;
                var open = trigger switch
                {
                    "edge" => atEdge,
                    "click" => true, // the pill itself takes the click
                    "hover" => rested || atEdge,
                    _ => atEdge || (rested && !MaximizedAppUnder(screen)),
                };
                if (open) _intent = Intent.Open;
            }
            interactive = _intent == Intent.Open;
            hover = _intent == Intent.Open && trigger != "click";
        }

        SetInteractive(interactive);
        SetPeek(inside && !_expanded && (_intent == Intent.Yield || (_intent == Intent.Arming && down)));

        if (hover != _hoverInside)
        {
            _hoverInside = hover;
            if (!hover && _comp is not null && !captured)
            {
                // The window stops receiving input once click-through; give the page its pointerleave.
                try { _comp.SendMouseInput(CoreWebView2MouseEventKind.Leave, CoreWebView2MouseEventVirtualKeys.None, 0, Point.Empty); } catch { }
                _trackingLeave = false;
            }
            if (hover) _backdrop?.Now(); // fresh pixels before the card opens
            if (_view is not null) _app.Hub.PublishTo(_view, "hover", new { inside = hover });
        }
    }

    /// While a click goes through to the app underneath, fade the pill so the user sees what they're clicking.
    private void SetPeek(bool on)
    {
        if (on == _peek) return;
        _peek = on;
        if (_view is not null) _app.Hub.PublishTo(_view, "peek", new { on });
    }

    private void SetInteractive(bool on)
    {
        if (!_composition || on == _interactive) return;
        _interactive = on;
        var ex = Win32.GetWindowLong(Handle, Win32.GWL_EXSTYLE);
        ex = on ? ex & ~Win32.WS_EX_TRANSPARENT : ex | Win32.WS_EX_TRANSPARENT;
        Win32.SetWindowLong(Handle, Win32.GWL_EXSTYLE, ex);
    }

    private void ApplyRegion(Rectangle r)
    {
        if (r == _lastRegion) return;
        _lastRegion = r;
        var radius = (int)Math.Round(Math.Min(r.Height, 26 * DeviceDpi / 96.0) * 2);
        var rgn = r.Width > 0 ? Win32.CreateRoundRectRgn(r.Left, r.Top, r.Right + 1, r.Bottom + 1, radius, radius) : Win32.CreateRoundRectRgn(0, 0, 0, 0, 0, 0);
        Win32.SetWindowRgn(Handle, rgn, true); // the system owns rgn after this call
    }

    // ---------------- state from the page ----------------

    /// <summary>Live glass runs for Glass and Acrylic when enabled in Settings; Solid needs no backdrop.</summary>
    private bool _gameMode;
    private bool _gameHidden;
    private const int GameLogicalHeight = 96;

    /// <summary>
    /// Fullscreen game on/off. Any window covering a game can make the graphics driver treat the game as a
    /// background app (NVIDIA's Background Application Max Frame Rate caps it hard), and a live blur over it
    /// makes Windows compose every game frame. So during a game: no blur or capture, a window only as tall as
    /// the strip, and no window at all when the strip is set to hidden.
    /// </summary>
    public void SetGameMode(bool on, string mode)
    {
        var hide = on && mode == "hidden";
        if (on == _gameMode && hide == _gameHidden) return;
        _gameMode = on;
        if (hide != _gameHidden)
        {
            _gameHidden = hide;
            if (hide) Hide();
            else if (_app.Config.Notch.Enabled) Show();
        }
        ApplyLiveGlass();
        DockToTop();
        Log.Info(on ? $"Game mode: {(hide ? "island off" : "strip only, no glass")}" : "Game mode off");
    }

    public void ApplyLiveGlass()
    {
        _backdrop?.SetHideAlways(_app.Config.Notch.HideFromCapture);
        // Clear glass (blur off) needs no capture: the transparent window already shows the live desktop.
        var n = _app.Config.Notch;
        var material = _app.Config.AppearanceMaterial;
        var clear = material == "glass" && n.Blur == "off";
        // Native glass: Windows draws the blur live behind the island, so nothing needs capturing.
        var native = UsesNativeGlass;
        _glass?.SetEnabled(native && !clear && !_gameMode, material == "acrylic" || n.Blur == "strong" ? 1f : 0.62f);
        _backdrop?.SetEnabled(n.LiveGlass && material != "solid" && !clear && !native && !_gameMode);
    }

    /// <summary>True when the Windows compositor draws the glass blur (supported, chosen in Settings, and a see-through material).</summary>
    public bool UsesNativeGlass => _glass is not null && _app.Config.Notch.GlassEngine == "native"
        && _app.Config.Notch.LiveGlass && _app.Config.AppearanceMaterial != "solid";

    /// <summary>Open/close shortcut: the page owns the open state, so ask it to flip.</summary>
    public void ToggleOpen()
    {
        if (!Visible && _app.Config.Notch.Enabled) Show();
        if (_view is not null) _app.Hub.PublishTo(_view, "command", new { cmd = "toggle" });
    }

    /// <summary>Hide shortcut: tucks the island away until pressed again (not saved).</summary>
    public void ToggleHidden()
    {
        if (Visible) { Hide(); Log.Info("Island hidden (shortcut)"); }
        else if (_app.Config.Notch.Enabled) { Show(); DockToTop(); Log.Info("Island shown (shortcut)"); }
    }

    public void SetExpanded(bool expanded)
    {
        _expanded = expanded;
        if (expanded) _backdrop?.Now();
        // Allow keyboard focus (Esc, Tab) only while the card is open; the pill never takes focus.
        var style = Win32.GetWindowLong(Handle, Win32.GWL_EXSTYLE);
        var focusable = expanded && !_app.Hub.State.Game.Active;
        Win32.SetWindowLong(Handle, Win32.GWL_EXSTYLE, focusable ? style & ~Win32.WS_EX_NOACTIVATE : style | Win32.WS_EX_NOACTIVATE);
        if (_view is null) return;
        try
        {
            // Collapsed pill: ask WebView2 to trim renderer memory. Expanded: normal.
            _view.MemoryUsageTargetLevel = expanded ? CoreWebView2MemoryUsageTargetLevel.Normal : CoreWebView2MemoryUsageTargetLevel.Low;
        }
        catch (Exception ex) { Log.Warn($"MemoryUsageTargetLevel unsupported: {ex.Message}"); }
    }

    // ---------------- native file drop (composition mode) ----------------

    protected override void OnDragEnter(DragEventArgs e)
    {
        if (e.Data?.GetDataPresent(DataFormats.FileDrop) == true && _app.Config.Shelf.Enabled)
        {
            e.Effect = DragDropEffects.Copy;
            _dragOver = true;
            if (_view is not null) _app.Hub.PublishTo(_view, "drag", new { state = "enter" });
        }
        else e.Effect = DragDropEffects.None;
    }

    protected override void OnDragOver(DragEventArgs e)
    {
        if (_dragOver) e.Effect = DragDropEffects.Copy;
    }

    protected override void OnDragLeave(EventArgs e)
    {
        _dragOver = false;
        if (_view is not null) _app.Hub.PublishTo(_view, "drag", new { state = "leave" });
    }

    protected override void OnDragDrop(DragEventArgs e)
    {
        _dragOver = false;
        if (e.Data?.GetData(DataFormats.FileDrop) is string[] files) _app.Shelf.Add(files);
        if (_view is not null) _app.Hub.PublishTo(_view, "drag", new { state = "drop" });
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _hoverPoll.Dispose();
        _backdrop?.Dispose();
        _controller?.Close();
        _dcomp?.Dispose();
        _glass?.Dispose();
        base.OnFormClosed(e);
    }
}
