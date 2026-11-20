using System.Reflection;
using Microsoft.Web.WebView2.Core;
using PulseNotch.Config;

namespace PulseNotch.Web;

/// <summary>
/// Serves the embedded frontend build (frontend/dist, compiled into the exe as "web/…" resources)
/// at https://pulsenotch.app/ through WebResourceRequested. Nothing touches disk or the network.
/// Set PULSENOTCH_DEV_URL=http://localhost:5173 to load the Vite dev server instead.
/// </summary>
public static class WebAssets
{
    public const string Origin = "https://pulsenotch.app";
    private static readonly Assembly Asm = typeof(WebAssets).Assembly;
    private static readonly Dictionary<string, string> Index = Asm.GetManifestResourceNames()
        .Where(n => n.StartsWith("web/", StringComparison.Ordinal) || n.StartsWith("web\\", StringComparison.Ordinal))
        .ToDictionary(n => n[4..].Replace('\\', '/'), n => n, StringComparer.OrdinalIgnoreCase);

    public static string? DevUrl => Environment.GetEnvironmentVariable("PULSENOTCH_DEV_URL");

    public static string UrlFor(string view)
    {
        var dev = DevUrl;
        return string.IsNullOrEmpty(dev) ? $"{Origin}/index.html?view={view}" : $"{dev.TrimEnd('/')}/?view={view}";
    }

    public static void Attach(CoreWebView2 view, CoreWebView2Environment env)
    {
        if (Index.Count == 0) Log.Error("No embedded web assets found. Was frontend/dist built before dotnet publish?");
        view.AddWebResourceRequestedFilter($"{Origin}/*", CoreWebView2WebResourceContext.All);
        view.WebResourceRequested += (_, e) =>
        {
            var uri = new Uri(e.Request.Uri);
            if (!uri.GetLeftPart(UriPartial.Authority).Equals(Origin, StringComparison.OrdinalIgnoreCase)) return;
            var path = Uri.UnescapeDataString(uri.AbsolutePath).TrimStart('/');
            if (path.Length == 0) path = "index.html";
            if (Index.TryGetValue(path, out var res) && Asm.GetManifestResourceStream(res) is { } stream)
            {
                e.Response = env.CreateWebResourceResponse(stream, 200, "OK",
                    $"Content-Type: {ContentType(path)}\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: {Origin}");
            }
            else
            {
                e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Content-Type: text/plain");
            }
        };
    }

    private static string ContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".woff2" => "font/woff2",
        ".woff" => "font/woff",
        ".json" => "application/json",
        ".ico" => "image/x-icon",
        _ => "application/octet-stream",
    };
}
