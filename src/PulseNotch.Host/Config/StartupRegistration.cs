using Microsoft.Win32;

namespace PulseNotch.Config;

/// <summary>
/// "Start with Windows": HKCU\Software\Microsoft\Windows\CurrentVersion\Run\PulseNotch → "&lt;exe&gt;".
/// Windows' Startup Apps page (Settings › Apps › Startup, and Task Manager) reads this key and records
/// user overrides under Explorer\StartupApproved\Run. We clear that override when enabling so the
/// entry really runs, and treat "disabled there" as not registered.
/// </summary>
public static class StartupRegistration
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    private const string ValueName = "PulseNotch";

    public static string ExePath => Environment.ProcessPath ?? Application.ExecutablePath;

    public static bool IsRegistered()
    {
        using var run = Registry.CurrentUser.OpenSubKey(RunKey);
        if (run?.GetValue(ValueName) is not string cmd || string.IsNullOrWhiteSpace(cmd)) return false;
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey);
        // First byte 0x02/0x06 = enabled, 0x03/0x07 = disabled by the user.
        if (approved?.GetValue(ValueName) is byte[] { Length: > 0 } b && (b[0] & 0x1) == 1) return false;
        return true;
    }

    public static bool Set(bool enabled)
    {
        try
        {
            if (enabled)
            {
                using var run = Registry.CurrentUser.CreateSubKey(RunKey, writable: true);
                run.SetValue(ValueName, $"\"{ExePath}\"", RegistryValueKind.String);
                using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, writable: true);
                approved?.DeleteValue(ValueName, throwOnMissingValue: false);
            }
            else
            {
                using var run = Registry.CurrentUser.OpenSubKey(RunKey, writable: true);
                run?.DeleteValue(ValueName, throwOnMissingValue: false);
                using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, writable: true);
                approved?.DeleteValue(ValueName, throwOnMissingValue: false);
            }
        }
        catch (Exception ex)
        {
            Log.Error("Startup registration failed", ex);
        }
        return IsRegistered();
    }

    /// <summary>If the exe moved since it was registered, point the entry at the new path.</summary>
    public static void RepairPathIfRegistered()
    {
        try
        {
            using var run = Registry.CurrentUser.OpenSubKey(RunKey, writable: true);
            if (run?.GetValue(ValueName) is string cmd && !cmd.Trim('"').Equals(ExePath, StringComparison.OrdinalIgnoreCase))
                run.SetValue(ValueName, $"\"{ExePath}\"", RegistryValueKind.String);
        }
        catch (Exception ex) { Log.Warn($"Startup path repair skipped: {ex.Message}"); }
    }
}
