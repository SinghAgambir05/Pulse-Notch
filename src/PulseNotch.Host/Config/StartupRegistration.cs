using System.Diagnostics;
using System.Security;
using System.Security.Principal;
using System.Text;
using System.Xml.Linq;
using Microsoft.Win32;

namespace PulseNotch.Config;

/// <summary>
/// "Start with Windows".
///
/// Primary: a Task Scheduler task "PulseNotch" that runs at sign-in with highest privileges. PulseNotch is
/// usually run as administrator (the FPS counter needs it), and Windows will not start an app that needs
/// elevation from the Run key: Explorer gives up silently (Shell-Core event 9708 "PID 0"), and a plain
/// logon task fails with 0x800702E4 (elevation required). A highest-privilege task starts it with no UAC
/// prompt, on battery too, with no time limit.
///
/// Creating that task needs administrator rights. When PulseNotch isn't elevated it asks once (UAC) by
/// running "PulseNotch.exe startup on|off" as administrator. If that's declined, it falls back to the
/// HKCU Run key, which works when the exe doesn't require elevation.
/// </summary>
public static class StartupRegistration
{
    public const string TaskName = "PulseNotch";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    private const string ValueName = "PulseNotch";

    public static string ExePath => Environment.ProcessPath ?? Application.ExecutablePath;

    /// <summary>
    /// An elevated sign-in task may only point at an exe that a normal user can't replace
    /// (Program Files). Otherwise any program running as the user could swap the exe and be
    /// started as administrator at the next sign-in. Elsewhere the task runs with normal rights.
    /// </summary>
    public static bool InProtectedFolder(string exe)
    {
        foreach (var f in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
        {
            var root = Environment.GetFolderPath(f);
            if (root.Length > 0 && Path.GetFullPath(exe).StartsWith(root.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    private static string RunLevel => InProtectedFolder(ExePath) ? "HighestAvailable" : "LeastPrivilege";

    public static bool IsElevated
    {
        get
        {
            using var id = WindowsIdentity.GetCurrent();
            return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }
    }

    // Microsoft Store (MSIX) build: Windows owns the sign-in entry (manifest StartupTask), so no
    // scheduled task, Run key or admin prompt is involved.
    private const string PackagedTaskId = "PulseNotchStartup";
    private static bool Packaged => Services.NotificationService.HasPackageIdentity();

    private static Windows.ApplicationModel.StartupTaskState PackagedState() =>
        Windows.ApplicationModel.StartupTask.GetAsync(PackagedTaskId).AsTask().GetAwaiter().GetResult().State;

    public static bool IsRegistered()
    {
        if (Packaged)
        {
            try { var st = PackagedState(); return st is Windows.ApplicationModel.StartupTaskState.Enabled or Windows.ApplicationModel.StartupTaskState.EnabledByPolicy; }
            catch (Exception ex) { Log.Warn($"Startup state unavailable: {ex.Message}"); return false; }
        }
        return TaskEnabled() || RunKeyEnabled();
    }

    public static bool Set(bool enabled, bool allowPrompt = true)
    {
        if (Packaged)
        {
            try
            {
                var t = Windows.ApplicationModel.StartupTask.GetAsync(PackagedTaskId).AsTask().GetAwaiter().GetResult();
                if (enabled) t.RequestEnableAsync().AsTask().GetAwaiter().GetResult(); else t.Disable();
            }
            catch (Exception ex) { Log.Error("Startup registration failed", ex); }
            return IsRegistered();
        }
        try
        {
            if (enabled)
            {
                if (IsElevated ? CreateTask() : allowPrompt && RunElevated("on"))
                    RemoveRunKey(); // one mechanism only: the Run entry can't start an elevated app anyway
                else
                    SetRunKey();
            }
            else
            {
                if (TaskExists() && !(IsElevated ? DeleteTask() : allowPrompt && RunElevated("off")))
                    Log.Warn("Couldn't remove the PulseNotch startup task (administrator approval declined)");
                RemoveRunKey();
            }
        }
        catch (Exception ex)
        {
            Log.Error("Startup registration failed", ex);
        }
        return IsRegistered();
    }

    /// <summary>
    /// On launch: if startup is on but registered the old way (Run key) or for a different exe path,
    /// move it to the task when we can do so without a prompt (already elevated).
    /// </summary>
    public static void RepairIfRegistered()
    {
        if (Packaged) return;
        try
        {
            var doc = TaskXml();
            if (doc is not null)
            {
                // Also fixes a task made by hand: it must run elevated, on battery, with no time limit.
                if (TaskNeedsRepair(doc) && IsElevated && CreateTask()) Log.Info("Startup task repaired (elevated, runs on battery)");
                if (RunKeyEnabled()) RemoveRunKey(); // the task starts it; the Run entry would only fail (needs elevation)
                return;
            }
            if (RunKeyEnabled())
            {
                if (IsElevated && CreateTask()) { RemoveRunKey(); Log.Info("Startup moved to a Task Scheduler task (runs elevated at sign-in)"); }
                else SetRunKey(); // keep the path current
            }
        }
        catch (Exception ex) { Log.Warn($"Startup repair skipped: {ex.Message}"); }
    }

    /// <summary>"PulseNotch.exe startup on|off", run elevated by <see cref="RunElevated"/>. Exit 0 on success.</summary>
    public static int RunCli(string[] args)
    {
        var on = args.Length > 1 && args[1] == "on";
        var ok = on ? CreateTask() : DeleteTask();
        return ok ? 0 : 1;
    }

    // ---- Task Scheduler ----

    private static bool CreateTask()
    {
        var user = WindowsIdentity.GetCurrent().Name;
        var exe = ExePath;
        var dir = Path.GetDirectoryName(exe) ?? "";
        string X(string s) => SecurityElement.Escape(s);
        var xml = $"""
            <?xml version="1.0" encoding="UTF-16"?>
            <Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
              <RegistrationInfo><Author>PulseNotch</Author><Description>Starts PulseNotch when you sign in.</Description></RegistrationInfo>
              <Triggers>
                <LogonTrigger><Enabled>true</Enabled><UserId>{X(user)}</UserId><Delay>PT3S</Delay></LogonTrigger>
              </Triggers>
              <Principals>
                <Principal id="Author"><UserId>{X(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>{RunLevel}</RunLevel></Principal>
              </Principals>
              <Settings>
                <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
                <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
                <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
                <AllowHardTerminate>true</AllowHardTerminate>
                <StartWhenAvailable>false</StartWhenAvailable>
                <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
                <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
                <AllowStartOnDemand>true</AllowStartOnDemand>
                <Enabled>true</Enabled>
                <Hidden>false</Hidden>
                <RunOnlyIfIdle>false</RunOnlyIfIdle>
                <WakeToRun>false</WakeToRun>
                <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
                <Priority>4</Priority>
              </Settings>
              <Actions Context="Author">
                <Exec><Command>"{X(exe)}"</Command><WorkingDirectory>{X(dir)}</WorkingDirectory></Exec>
              </Actions>
            </Task>
            """;
        var file = Path.Combine(Path.GetTempPath(), "pulsenotch-task.xml");
        File.WriteAllText(file, xml, Encoding.Unicode);
        try
        {
            var (code, output) = Schtasks($"/Create /TN \"{TaskName}\" /XML \"{file}\" /F");
            if (code != 0) Log.Warn($"Startup task not created ({code}): {output.Trim()}");
            return code == 0;
        }
        finally { try { File.Delete(file); } catch { } }
    }

    private static bool DeleteTask() => !TaskExists() || Schtasks($"/Delete /TN \"{TaskName}\" /F").Code == 0;

    private static bool TaskExists() => TaskXml() is not null;

    private static bool TaskEnabled()
    {
        var doc = TaskXml();
        if (doc is null) return false;
        var ns = doc.Root!.Name.Namespace;
        var enabled = doc.Root.Element(ns + "Settings")?.Element(ns + "Enabled")?.Value;
        return enabled is null || enabled.Equals("true", StringComparison.OrdinalIgnoreCase);
    }

    private static bool TaskNeedsRepair(XDocument doc)
    {
        var ns = doc.Root!.Name.Namespace;
        string? V(params string[] path)
        {
            XElement? e = doc.Root;
            foreach (var p in path) e = e?.Element(ns + p);
            return e?.Value;
        }
        var command = doc.Root.Element(ns + "Actions")?.Elements(ns + "Exec").FirstOrDefault()?.Element(ns + "Command")?.Value ?? "";
        return !command.Trim('"').Equals(ExePath, StringComparison.OrdinalIgnoreCase)
            || V("Principals", "Principal", "RunLevel") != RunLevel
            || V("Settings", "DisallowStartIfOnBatteries") != "false"
            || V("Settings", "StopIfGoingOnBatteries") != "false"
            || V("Settings", "ExecutionTimeLimit") != "PT0S";
    }

    private static XDocument? TaskXml()
    {
        var (code, output) = Schtasks($"/Query /TN \"{TaskName}\" /XML");
        if (code != 0 || string.IsNullOrWhiteSpace(output)) return null;
        try { return XDocument.Parse(output); } catch { return null; }
    }

    private static (int Code, string Output) Schtasks(string args)
    {
        using var p = Process.Start(new ProcessStartInfo("schtasks.exe", args)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        })!;
        var stdout = p.StandardOutput.ReadToEndAsync();
        var stderr = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(15000)) { try { p.Kill(); } catch { } return (-1, "timed out"); }
        return (p.ExitCode, stdout.Result + stderr.Result);
    }

    /// <summary>Ask for administrator approval (UAC) once and let an elevated copy create or remove the task.</summary>
    private static bool RunElevated(string onOff)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo(ExePath, $"startup {onOff}") { UseShellExecute = true, Verb = "runas" });
            if (p is null) return false;
            p.WaitForExit(20000);
            return p.HasExited && p.ExitCode == 0;
        }
        catch (System.ComponentModel.Win32Exception) { return false; } // UAC declined
    }

    // ---- Run key (fallback) ----

    private static bool RunKeyEnabled()
    {
        using var run = Registry.CurrentUser.OpenSubKey(RunKey);
        if (run?.GetValue(ValueName) is not string cmd || string.IsNullOrWhiteSpace(cmd)) return false;
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey);
        // First byte 0x02/0x06 = enabled, 0x03/0x07 = disabled by the user in Task Manager.
        if (approved?.GetValue(ValueName) is byte[] { Length: > 0 } b && (b[0] & 0x1) == 1) return false;
        return true;
    }

    private static void SetRunKey()
    {
        using var run = Registry.CurrentUser.CreateSubKey(RunKey, writable: true);
        run.SetValue(ValueName, $"\"{ExePath}\"", RegistryValueKind.String);
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, writable: true);
        approved?.DeleteValue(ValueName, throwOnMissingValue: false);
    }

    private static void RemoveRunKey()
    {
        using var run = Registry.CurrentUser.OpenSubKey(RunKey, writable: true);
        run?.DeleteValue(ValueName, throwOnMissingValue: false);
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, writable: true);
        approved?.DeleteValue(ValueName, throwOnMissingValue: false);
    }
}
