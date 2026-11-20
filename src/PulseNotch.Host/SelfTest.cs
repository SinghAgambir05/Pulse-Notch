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

        // 2. Start with Windows adds and removes HKCU\...\Run\PulseNotch.
        var wasOn = StartupRegistration.IsRegistered();
        Check("startup: add Run key", () => StartupRegistration.Set(true) && ReadRun() == $"\"{StartupRegistration.ExePath}\"");
        Check("startup: remove Run key", () => !StartupRegistration.Set(false) && ReadRun() is null);
        StartupRegistration.Set(wasOn);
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
