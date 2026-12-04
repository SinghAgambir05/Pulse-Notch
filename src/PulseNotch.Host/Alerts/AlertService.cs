using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Alerts;

/// <summary>An alert from any source: an agent finishing, an app asking for attention, a download.</summary>
/// <param name="Kind">"done", "needs-input", "progress" or "info".</param>
/// <param name="Icon">A known source key ("claude", "codex", "antigravity", "download", "terminal", "app") for the UI.</param>
/// <param name="Progress">0–1 for "progress" alerts.</param>
/// <param name="Action">"focus:&lt;hwnd&gt;", "open:&lt;path&gt;", "reveal:&lt;path&gt;", "url:&lt;https url&gt;" or empty.</param>
public sealed record Alert(string Id, string Source, string Title, string Body, string Kind, string Icon, long At, double? Progress, string Action);

/// <summary>
/// Collects alerts, shows the newest on the island and keeps a short history for the bell tab.
/// Alerts with the same id replace each other (so a progress alert updates in place).
/// </summary>
public sealed class AlertService
{
    private readonly EventHub _hub;
    private readonly Func<AppConfig> _config;
    private readonly List<Alert> _history = new();
    private readonly Action<Action> _post;
    /// <param name="post">How to reach the UI thread (the self-test runs it inline).</param>
    public AlertService(EventHub hub, Func<AppConfig> config, Action<Action>? post = null)
    {
        _hub = hub;
        _config = config;
        _post = post ?? Ui.Post;
    }

    public void Notify(string source, string title, string body, string kind = "done", string icon = "app", string? id = null, double? progress = null, string action = "")
    {
        if (!_config().Alerts.Enabled) return;
        title = Trim(title, 120);
        body = Trim(body, 400);
        if (title.Length == 0) return;
        if (kind is not ("done" or "needs-input" or "progress" or "info")) kind = "info";
        var a = new Alert(id ?? Guid.NewGuid().ToString("n")[..12], Trim(source, 60), title, body, kind, Trim(icon, 24), Epoch.Now, progress, action);
        _post(() =>
        {
            _history.RemoveAll(x => x.Id == a.Id);
            _history.Insert(0, a);
            if (_history.Count > 60) _history.RemoveRange(60, _history.Count - 60);
            _hub.State.Alerts = _history.ToList();
            _hub.Publish("alert", a);
            _hub.Publish("alerts", _hub.State.Alerts);
        });
    }

    public void Dismiss(string id) => _post(() =>
    {
        _history.RemoveAll(x => x.Id == id);
        _hub.State.Alerts = _history.ToList();
        _hub.Publish("alerts", _hub.State.Alerts);
    });

    public void Clear() => _post(() =>
    {
        _history.Clear();
        _hub.State.Alerts = new();
        _hub.Publish("alerts", _hub.State.Alerts);
    });

    /// <summary>The alert's click action: focus the window it came from, or open/reveal a file.</summary>
    public void Run(string id)
    {
        var a = _history.FirstOrDefault(x => x.Id == id);
        if (a is null || string.IsNullOrEmpty(a.Action)) return;
        try
        {
            var (verb, arg) = (a.Action.Split(':', 2)[0], a.Action.Contains(':') ? a.Action.Split(':', 2)[1] : "");
            switch (verb)
            {
                case "focus" when long.TryParse(arg, out var h):
                    var hwnd = new IntPtr(h);
                    if (Native.Win32.IsIconic(hwnd)) Native.Win32.ShowWindow(hwnd, 9);
                    Native.Win32.SetForegroundWindow(hwnd);
                    break;
                case "open" when (File.Exists(arg) && !IsRunnable(arg)) || Directory.Exists(arg):
                    OpenAsUser(arg);
                    break;
                case "reveal" when File.Exists(arg):
                    Native.ShellLaunch.Reveal(arg);
                    break;
                case "url" when Uri.TryCreate(arg, UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttps || u.Scheme == Uri.UriSchemeHttp):
                    OpenAsUser(u.AbsoluteUri);
                    break;
                default:
                    Log.Warn($"Alert action refused: {verb}");
                    break;
            }
        }
        catch (Exception ex) { Log.Warn($"Alert action failed: {ex.Message}"); }
    }

    private static void OpenAsUser(string target) => Native.ShellLaunch.AsUser(target);

    // Alerts come from other programs. They may open documents and folders, never start programs or scripts.
    private static readonly HashSet<string> Runnable = new(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".com", ".scr", ".pif", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh",
        ".hta", ".msi", ".msp", ".msix", ".appx", ".appinstaller", ".lnk", ".url", ".reg", ".cpl", ".jar", ".application", ".scf", ".inf", ".dll", ".sys",
    };
    internal static bool IsRunnable(string path) => Runnable.Contains(Path.GetExtension(path));

    private static string Trim(string? s, int max)
    {
        s = (s ?? "").Replace("\r", " ").Trim();
        return s.Length <= max ? s : s[..(max - 1)].TrimEnd() + "…";
    }
}
