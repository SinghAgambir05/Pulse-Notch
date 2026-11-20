using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Web;

/// <summary>Shared WebView2 environment + per-view wiring (assets, host object, messages).</summary>
public static class WebHost
{
    private static Task<CoreWebView2Environment>? _env;

    public static Task<CoreWebView2Environment> Environment()
    {
        return _env ??= Create();

        static async Task<CoreWebView2Environment> Create()
        {
            var dataDir = Path.Combine(System.Environment.GetFolderPath(System.Environment.SpecialFolder.LocalApplicationData), "PulseNotch", "WebView2");
            var options = new CoreWebView2EnvironmentOptions
            {
                // Keep the renderer lean: no background networking, no extensions, no spellcheck.
                AdditionalBrowserArguments = "--disable-background-networking --disable-component-update --disable-features=msSmartScreenProtection,SpareRendererForSitePerProcess --renderer-process-limit=1",
            };
            return await CoreWebView2Environment.CreateAsync(null, dataDir, options);
        }
    }

    /// <summary>Wire a freshly created CoreWebView2 to the app: assets, bridge, messages, hardening.</summary>
    public static void Wire(CoreWebView2 view, CoreWebView2Environment env, HostApi api, EventHub hub, Action<JsonElement, CoreWebView2WebMessageReceivedEventArgs>? onMessage = null)
    {
        var s = view.Settings;
        s.AreDevToolsEnabled = !string.IsNullOrEmpty(WebAssets.DevUrl);
        s.AreDefaultContextMenusEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = false;
        s.IsPinchZoomEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        s.AreHostObjectsAllowed = true;

        WebAssets.Attach(view, env);
        view.AddHostObjectToScript("pulse", api);
        hub.Attach(view);
        RegisterMaterialScript(view);

        // Only our own origin (or the dev server) may load; anything else opens in the default browser.
        view.NavigationStarting += (_, e) =>
        {
            if (IsTrusted(e.Uri)) return;
            e.Cancel = true;
            OpenExternal(e.Uri);
        };
        view.NewWindowRequested += (_, e) => { e.Handled = true; OpenExternal(e.Uri); };

        view.WebMessageReceived += (_, e) =>
        {
            if (!IsTrusted(e.Source)) return;
            try
            {
                using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                onMessage?.Invoke(doc.RootElement.Clone(), e);
            }
            catch (Exception ex) { Log.Warn($"Bad web message: {ex.Message}"); }
        };
        view.ProcessFailed += (_, e) => Log.Error($"WebView2 process failed: {e.ProcessFailedKind} ({e.Reason})");
    }

    // ---- Appearance material, applied before first paint ----
    // A document-created script sets <html data-material> before any page script or style runs,
    // so a reload never flashes the wrong material. Re-registered on every change.
    private static string _material = "glass";
    private static readonly Dictionary<CoreWebView2, string> MaterialScripts = new();

    private static string MaterialScript() =>
        $"document.documentElement.dataset.material = {JsonSerializer.Serialize(_material)};";

    private static async void RegisterMaterialScript(CoreWebView2 view)
    {
        try
        {
            if (MaterialScripts.TryGetValue(view, out var old)) view.RemoveScriptToExecuteOnDocumentCreated(old);
            MaterialScripts[view] = await view.AddScriptToExecuteOnDocumentCreatedAsync(MaterialScript());
        }
        catch (Exception ex) { Log.Warn($"Material script failed: {ex.Message}"); }
    }

    public static void SetMaterial(string material, IEnumerable<CoreWebView2> views)
    {
        _material = material;
        foreach (var v in views) RegisterMaterialScript(v);
    }

    public static string Material => _material;

    public static bool IsTrusted(string uri)
    {
        if (uri.StartsWith(WebAssets.Origin + "/", StringComparison.OrdinalIgnoreCase)) return true;
        var dev = WebAssets.DevUrl;
        return !string.IsNullOrEmpty(dev) && uri.StartsWith(dev, StringComparison.OrdinalIgnoreCase);
    }

    private static void OpenExternal(string uri)
    {
        if (!Uri.TryCreate(uri, UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http")) return;
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(u.ToString()) { UseShellExecute = true }); } catch { }
    }
}
