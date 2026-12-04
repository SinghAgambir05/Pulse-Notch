using PulseNotch.Config;
using PulseNotch.Shell;

namespace PulseNotch;

internal static class Program
{
    private const string MutexName = @"Local\PulseNotch.SingleInstance";
    private const string ShowSettingsEvent = @"Local\PulseNotch.ShowSettings";

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Contains("--selftest")) return SelfTest.Run();
        // Alerts from scripts and agent hooks: post to the running app and exit (no UI, no single-instance lock).
        if (args.Length > 0 && args[0] is "notify" or "hook") return PulseNotch.Alerts.Cli.Run(args);
        // Elevated helper for Settings › Start with Windows: creates or removes the sign-in task.
        if (args.Length > 0 && args[0] == "startup") return StartupRegistration.RunCli(args);

        using var mutex = new Mutex(initiallyOwned: true, MutexName, out var isFirst);
        if (!isFirst && args.Contains("--after-restart"))
        {
            // We relaunched ourselves (e.g. switching render mode): wait for the old instance to exit.
            try { isFirst = mutex.WaitOne(TimeSpan.FromSeconds(10)); }
            catch (AbandonedMutexException) { isFirst = true; }
        }
        if (!isFirst)
        {
            // Already running: double-clicking the exe again opens Settings in the running copy.
            try { using var ev = EventWaitHandle.OpenExisting(ShowSettingsEvent); ev.Set(); } catch { }
            return 0;
        }

        // Whatever happens, never leave the user without their taskbar.
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            Log.Error("Unhandled exception", e.ExceptionObject as Exception);
            TaskbarWindow.RestoreNativeTaskbar();
        };
        AppDomain.CurrentDomain.ProcessExit += (_, _) => TaskbarWindow.RestoreNativeTaskbar();
        Application.ThreadException += (_, e) => Log.Error("UI thread exception", e.Exception);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);

        TaskbarWindow.RecoverIfNeeded();

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        if (!WebView2Available()) return 1;

        Log.Info($"Starting PulseNotch {typeof(Program).Assembly.GetName().Version} from {Environment.ProcessPath}");
        // WinForms only installs its UI SynchronizationContext once a control exists or the loop starts.
        // AppHost needs it in its constructor (Ui.Init), so install it explicitly first.
        SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        var host = new AppHost();

        using var showSettings = new EventWaitHandle(false, EventResetMode.AutoReset, ShowSettingsEvent);
        var waiter = ThreadPool.RegisterWaitForSingleObject(showSettings, (_, _) => Bridge.Ui.Post(host.ShowSettings), null, Timeout.Infinite, executeOnlyOnce: false);

        Application.Run(host);
        waiter.Unregister(null);
        Log.Info("PulseNotch exited");
        return 0;
    }

    /// The whole UI runs in WebView2. Windows 11 ships it; some Windows 10 installs don't.
    /// Without it, say so plainly and offer Microsoft's installer instead of failing silently.
    private static bool WebView2Available()
    {
        try
        {
            var v = Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString();
            if (!string.IsNullOrEmpty(v)) return true;
        }
        catch (Exception ex) { Log.Error("WebView2 runtime check failed", ex); }

        var answer = MessageBox.Show(
            "PulseNotch needs the Microsoft Edge WebView2 Runtime, which isn't installed on this PC.\n\n" +
            "Open Microsoft's download page now? Install it, then start PulseNotch again.",
            "PulseNotch", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
        if (answer == DialogResult.Yes)
        {
            try
            {
                Native.ShellLaunch.AsUser("https://developer.microsoft.com/microsoft-edge/webview2/#download");
            }
            catch (Exception ex) { Log.Error("Couldn't open the WebView2 download page", ex); }
        }
        return false;
    }
}
