using System.Drawing;
using Microsoft.Web.WebView2.WinForms;
using PulseNotch.Native;
using PulseNotch.Web;

namespace PulseNotch.Shell;

/// <summary>
/// Settings: a second, ordinary window hosting the same frontend (?view=settings) in WebView2.
/// (Not WinUI 3: it doesn't work reliably inside a single-file self-contained publish.)
/// Created on demand and disposed on close so it costs nothing while closed.
/// </summary>
public sealed class SettingsWindow : Form
{
    private readonly AppHost _app;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };

    public SettingsWindow(AppHost app)
    {
        _app = app;
        Text = "PulseNotch Settings";
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(940, 680);
        MinimumSize = new Size(720, 520);
        BackColor = Color.FromArgb(17, 19, 24);
        try { Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!); } catch { }
        _web.DefaultBackgroundColor = BackColor;
        Controls.Add(_web);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = 1;
        Win32.DwmSetWindowAttribute(Handle, Win32.DWMWA_USE_IMMERSIVE_DARK_MODE, ref on, sizeof(int));
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            var env = await WebHost.Environment();
            await _web.EnsureCoreWebView2Async(env);
            var view = _web.CoreWebView2;
            WebHost.Wire(view, env, _app.Api, _app.Hub, (msg, _) =>
            {
                if (msg.GetProperty("type").GetString() == "ready") _app.OnViewReady(view, "settings");
            });
            view.Navigate(WebAssets.UrlFor("settings"));
        }
        catch (Exception ex)
        {
            Config.Log.Error("Settings window failed to load WebView2", ex);
            MessageBox.Show(this, "PulseNotch couldn't start its settings view. Is the Microsoft Edge WebView2 Runtime installed?", "PulseNotch", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        if (_web.CoreWebView2 is { } v) _app.Hub.Detach(v);
        _web.Dispose();
        base.OnFormClosed(e);
    }
}
