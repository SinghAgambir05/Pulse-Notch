namespace PulseNotch.Native;

/// <summary>
/// PulseNotch usually runs as administrator (the FPS counter needs it). Anything it opens with
/// ShellExecute would inherit that: a browser, a pinned app or a document's viewer started as
/// administrator. Passing the target to explorer.exe instead makes the already-running shell open
/// it, so it starts with the user's normal rights.
/// </summary>
public static class ShellLaunch
{
    private static string Explorer => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");

    public static void AsUser(string target)
    {
        if (string.IsNullOrWhiteSpace(target)) return;
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Explorer) { ArgumentList = { target }, UseShellExecute = false });
    }

    public static void Reveal(string file) =>
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Explorer, $"/select,\"{file}\"") { UseShellExecute = false });
}
