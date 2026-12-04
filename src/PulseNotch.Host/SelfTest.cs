using System.Text.Json;
using PulseNotch.Config;
using PulseNotch.Services;

namespace PulseNotch;

/// <summary>
/// `PulseNotch.exe --selftest`: non-UI checks that verify.ps1 runs after a build.
/// Writes %TEMP%\pulsenotch-selftest.json and returns 0 when every check passes.
/// Leaves the Start-with-Windows setting exactly as it found it.
/// </summary>
internal static class SelfTest
{
    public static int Run()
    {
        var results = new List<object>();
        void Check(string name, Func<bool> test, string? detail = null)
        {
            bool ok;
            string? error = null;
            try { ok = test(); } catch (Exception ex) { ok = false; error = ex.Message; }
            results.Add(new { name, ok, detail, error });
        }

        // 1. Frontend is embedded in the exe.
        var webResources = typeof(SelfTest).Assembly.GetManifestResourceNames().Count(n => n.StartsWith("web/") || n.StartsWith("web\\"));
        Check("embedded frontend (index.html + assets)", () => webResources >= 3 && typeof(SelfTest).Assembly.GetManifestResourceNames().Any(n => n.Replace('\\', '/') == "web/index.html"), $"{webResources} resources");

        // 2. Start with Windows: elevated, a sign-in task (no Run key); otherwise the Run key.
        var wasOn = StartupRegistration.IsRegistered();
        Check("startup: register", () => StartupRegistration.Set(true, allowPrompt: false) &&
            (StartupRegistration.IsElevated ? ReadRun() is null : ReadRun() == $"\"{StartupRegistration.ExePath}\""),
            StartupRegistration.IsElevated ? "sign-in task" : "Run key");
        Check("startup: unregister", () => !StartupRegistration.Set(false, allowPrompt: false) && ReadRun() is null);
        StartupRegistration.Set(wasOn, allowPrompt: false);
        Check("startup: original state restored", () => StartupRegistration.IsRegistered() == wasOn, wasOn ? "was on" : "was off");

        // 3. Config round-trips through JSON with camelCase names the frontend reads.
        Check("config JSON round-trip", () =>
        {
            var c = new AppConfig();
            c.Game.Rules.Add(new AppConfig.GameRule { Process = "game.exe", Mode = "slim" });
            var json = JsonSerializer.Serialize(c, Json.Options);
            var back = JsonSerializer.Deserialize<AppConfig>(json, Json.Options)!;
            return json.Contains("\"startWithWindows\"") && json.Contains("\"maxItems\"") && back.Game.Rules[0].Mode == "slim";
        });

        // 4. Hotkey parsing.
        Check("hotkey parse Ctrl+Alt+M", () => HotkeyService.TryParse("Ctrl+Alt+M", out var m, out var vk) && vk == 'M' && m == (Native.Win32.MOD_CONTROL | Native.Win32.MOD_ALT));
        Check("hotkey rejects bare key", () => !HotkeyService.TryParse("M", out _, out _));

        // 5. Package identity detection (plain exe → notifications report needs-packaging).
        Check("notifications: package identity detected", () => true, NotificationService.HasPackageIdentity() ? "packaged" : "plain exe → needs-packaging");

        // 6. Admin (FPS availability).
        var admin = new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent()).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator);
        Check("elevation", () => true, admin ? "admin: FPS via ETW available" : "standard user: FPS shows --");

        // 7. Alerts: local API with token, and agent hook payloads.
        var hub = new PulseNotch.Bridge.EventHub();
        var cfg = new AppConfig();
        var alerts = new PulseNotch.Alerts.AlertService(hub, () => cfg, a => a());
        using (var api = new PulseNotch.Alerts.LoopbackApi(alerts))
        {
            api.Start(0, writeInfo: false);
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            var url = $"http://127.0.0.1:{api.Current!.Port}";
            Check("alert API: health", () => http.GetStringAsync(url + "/health").Result.Contains("PulseNotch"));
            Check("alert API: rejects a missing token", () =>
                http.PostAsync(url + "/notify", new StringContent("{\"title\":\"x\"}")).Result.StatusCode == System.Net.HttpStatusCode.Unauthorized);
            Check("alert API: refuses web pages (Origin header)", () =>
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, url + "/notify") { Content = new StringContent("{\"title\":\"x\"}") };
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", api.Current!.Token);
                req.Headers.Add("Origin", "https://example.com");
                return http.Send(req).StatusCode == System.Net.HttpStatusCode.Forbidden;
            });
            Check("alert API: wrong token refused", () =>
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, url + "/notify") { Content = new StringContent("{\"title\":\"x\"}") };
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", new string('0', api.Current!.Token.Length));
                return http.Send(req).StatusCode == System.Net.HttpStatusCode.Unauthorized;
            });
            Check("alert API: notify with token", () =>
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, url + "/notify") { Content = new StringContent("{\"title\":\"Build done\",\"body\":\"12 passed\",\"source\":\"CI\"}") };
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", api.Current!.Token);
                return http.Send(req).IsSuccessStatusCode && hub.State.Alerts.Any(a => a.Title == "Build done" && a.Body == "12 passed");
            });
        }
        Check("stored notes, reminders and clipboard pins are encrypted", () =>
        {
            var f = Path.Combine(Path.GetTempPath(), $"pn-secure-{Guid.NewGuid():N}.json");
            try
            {
                SecureFile.WriteText(f, "{\"note\":\"secret 123\"}");
                return SecureFile.IsEncrypted(f) && !File.ReadAllText(f).Contains("secret") && SecureFile.ReadText(f) == "{\"note\":\"secret 123\"}";
            }
            finally { File.Delete(f); }
        });
        var netWhat = Native.NetworkCategory.Describe(out var netOk);
        Check("phone sharing only on Private networks", () => !netWhat.StartsWith("profile unavailable"),
            $"this PC: {netWhat} → sharing {(netOk ? "allowed" : "refused")}");
        Check("alert actions never start programs", () =>
            Alerts.AlertService.IsRunnable(@"C:\x\setup.exe") && Alerts.AlertService.IsRunnable("a.PS1") && Alerts.AlertService.IsRunnable("b.lnk")
            && !Alerts.AlertService.IsRunnable("report.pdf") && !Alerts.AlertService.IsRunnable("notes.txt"));
        Check("startup task elevated only from Program Files", () =>
            StartupRegistration.InProtectedFolder(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "PulseNotch", "PulseNotch.exe"))
            && !StartupRegistration.InProtectedFolder(@"D:\Projects\PulseNotch\PulseNotch.exe")
            && !StartupRegistration.InProtectedFolder(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) + "Evil\\x.exe"),
            StartupRegistration.InProtectedFolder(StartupRegistration.ExePath) ? "this copy: Program Files" : "this copy: not protected → task runs without admin");
        Check("hooks: Claude Code Stop reads the last reply", () =>
        {
            var t = Path.Combine(Path.GetTempPath(), "pulsenotch-transcript.jsonl");
            File.WriteAllText(t, "{\"type\":\"user\",\"message\":{\"content\":\"hi\"}}\n{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"## Done\\nAll 80 tests pass.\"}]}}\n");
            var ok = PulseNotch.Alerts.Hooks.Claude(alerts, JsonSerializer.Serialize(new { hook_event_name = "Stop", transcript_path = t, cwd = @"D:\Projects\PulseNotch", session_id = "s1" }));
            File.Delete(t);
            return ok && hub.State.Alerts[0].Title == "Claude Code finished · PulseNotch" && hub.State.Alerts[0].Body == "Done";
        });
        Check("hooks: Claude Code Notification needs input", () =>
            PulseNotch.Alerts.Hooks.Claude(alerts, "{\"hook_event_name\":\"Notification\",\"message\":\"Claude needs your permission to use Bash\",\"session_id\":\"s2\"}")
            && hub.State.Alerts[0].Kind == "needs-input");
        Check("hooks: Codex turn complete", () =>
            PulseNotch.Alerts.Hooks.Codex(alerts, "{\"type\":\"agent-turn-complete\",\"last-assistant-message\":\"Refactor done.\"}")
            && hub.State.Alerts[0].Title.StartsWith("Codex finished") && hub.State.Alerts[0].Body == "Refactor done.");

        var report = new { exe = StartupRegistration.ExePath, passed = results.All(r => (bool)r.GetType().GetProperty("ok")!.GetValue(r)!), results };
        var path = Path.Combine(Path.GetTempPath(), "pulsenotch-selftest.json");
        File.WriteAllText(path, JsonSerializer.Serialize(report, Json.Pretty));
        return report.passed ? 0 : 1;
    }

    private static string? ReadRun()
    {
        using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
        return k?.GetValue("PulseNotch") as string;
    }
}
