using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using PulseNotch.Config;
using PulseNotch.Native;
using PulseNotch.Web;

namespace PulseNotch.Shell;

/// <summary>
/// Borderless window hosting one frontend view (?view=…) in the standard WinForms WebView2 control,
/// wired to the same bridge as every other view. Base for the wallpaper, desktop clock and tiles.
/// </summary>
public class WebPaneForm : Form
{
    protected readonly AppHost App;
    protected readonly WebView2 Web = new() { Dock = DockStyle.Fill };
    private readonly string _view;
    private readonly string _query;
    public CoreWebView2? View => Web.CoreWebView2;

    protected WebPaneForm(AppHost app, string view, string query = "")
    {
        App = app;
        _view = view;
        _query = query;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Color.FromArgb(21, 24, 31);
        Web.DefaultBackgroundColor = BackColor;
        Controls.Add(Web);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= Win32.WS_EX_TOOLWINDOW; // no taskbar button, not in Alt+Tab
            return cp;
        }
    }

    protected override bool ShowWithoutActivation => true;

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            var env = await WebHost.Environment();
            await Web.EnsureCoreWebView2Async(env);
            var view = Web.CoreWebView2;
            WebHost.Wire(view, env, App.Api, App.Hub, (msg, _) =>
            {
                if (msg.GetProperty("type").GetString() == "ready") { App.OnViewReady(view, _view); OnViewReady(); }
            });
            OnWebViewCreated(view, env);
            view.Navigate(WebAssets.UrlFor(_view) + _query);
        }
        catch (Exception ex)
        {
            Log.Error($"{_view} view failed to load", ex);
            Close();
        }
    }

    protected virtual void OnWebViewCreated(CoreWebView2 view, CoreWebView2Environment env) { }
    protected virtual void OnViewReady() { }

    /// <summary>Rounded window shape (the region also clips hit-testing).</summary>
    protected void Round(int radiusDip)
    {
        var r = (int)Math.Round(radiusDip * DeviceDpi / 96.0) * 2;
        Win32.SetWindowRgn(Handle, Win32.CreateRoundRectRgn(0, 0, Width + 1, Height + 1, r, r), true);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        if (Web.CoreWebView2 is { } v) App.Hub.Detach(v);
        Web.Dispose();
        base.OnFormClosed(e);
    }
}

/// <summary>Live video wallpaper: a muted, looping &lt;video&gt; in WebView2, on the desktop layer.</summary>
public sealed class WallpaperWindow : WebPaneForm
{
    public const string Host = "wallpaper.pulsenotch.app";
    private string _path;
    private bool _playing = true;

    public WallpaperWindow(AppHost app, string path) : base(app, "wallpaper")
    {
        _path = path;
        BackColor = Color.Black;
        Web.DefaultBackgroundColor = Color.Black;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Place();
    }

    public void Place()
    {
        var (bounds, _, _) = DesktopLayer.Primary();
        if (DesktopLayer.Attach(Handle, out var origin))
            Win32.SetWindowPos(Handle, IntPtr.Zero, bounds.Left - origin.X, bounds.Top - origin.Y, bounds.Width, bounds.Height, Win32.SWP_NOZORDER | Win32.SWP_NOACTIVATE);
        else
            Log.Warn("Wallpaper: couldn't reach the desktop layer");
    }

    protected override void OnWebViewCreated(CoreWebView2 view, CoreWebView2Environment env) => MapFolder(view);

    private void MapFolder(CoreWebView2 view)
    {
        var dir = Path.GetDirectoryName(_path);
        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
        try { view.ClearVirtualHostNameToFolderMapping(Host); } catch { }
        view.SetVirtualHostNameToFolderMapping(Host, dir, CoreWebView2HostResourceAccessKind.Allow);
    }

    protected override void OnViewReady() => Push();

    public void SetSource(string path)
    {
        _path = path;
        if (View is { } v) { MapFolder(v); Push(); }
    }

    public void SetPlaying(bool playing)
    {
        if (_playing == playing) return;
        _playing = playing;
        Push();
    }

    private void Push()
    {
        if (View is null) return;
        var src = File.Exists(_path) ? $"https://{Host}/{Uri.EscapeDataString(Path.GetFileName(_path))}" : null;
        App.Hub.PublishTo(View, "wallpaper", new { src, playing = _playing });
    }
}

/// <summary>Day/date/time widget on the desktop layer, top-right of the primary work area.</summary>
public sealed class DeskClockWindow : WebPaneForm
{
    private const int W = 260, H = 112;
    public DeskClockWindow(AppHost app) : base(app, "clock") { }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Place();
    }

    public void Place()
    {
        var (_, work, scale) = DesktopLayer.Primary();
        int w = (int)(W * scale), h = (int)(H * scale), margin = (int)(24 * scale);
        int x = work.Right - w - margin, y = work.Top + margin;
        if (DesktopLayer.Attach(Handle, out var origin))
        {
            Win32.SetWindowPos(Handle, IntPtr.Zero, x - origin.X, y - origin.Y, w, h, Win32.SWP_NOZORDER | Win32.SWP_NOACTIVATE);
            Round(18);
        }
        else Log.Warn("Desk clock: couldn't reach the desktop layer");
    }
}

/// <summary>
/// An island module popped out into its own small always-on-top window. Drag it by its handle
/// (the page calls BeginTileMove); drop it on the island to fold it back in.
/// </summary>
public sealed class TileWindow : WebPaneForm
{
    public static readonly Dictionary<string, Size> Sizes = new()
    {
        ["media"] = new Size(440, 200),
        ["mic"] = new Size(260, 76),
        ["clipboard"] = new Size(380, 360),
        ["levels"] = new Size(320, 156),
    };

    public string Module { get; }

    public TileWindow(AppHost app, string module, Point screenPos) : base(app, "tile", $"&module={Uri.EscapeDataString(module)}")
    {
        Module = module;
        TopMost = true;
        var dip = Sizes.TryGetValue(module, out var s) ? s : module.StartsWith("widget:") ? new Size(240, 160) : new Size(320, 200);
        var scale = DesktopLayer.Primary().scale;
        Bounds = new Rectangle(screenPos, new Size((int)(dip.Width * scale), (int)(dip.Height * scale)));
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= Win32.WS_EX_TOPMOST;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Round(16);
    }

    /// <summary>Start the system move loop (as if the title bar were dragged). Returns after the mouse is released.</summary>
    public void BeginMove()
    {
        Win32.ReleaseCapture();
        Win32.SendMessage(Handle, Win32.WM_NCLBUTTONDOWN, new IntPtr(Win32.HTCAPTION), IntPtr.Zero);
        App.OnTileMoved(this);
    }
}
