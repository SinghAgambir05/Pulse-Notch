using System.Security.Cryptography;
using System.Text;

namespace PulseNotch.Config;

/// <summary>
/// Files holding the user's own content (pinned clipboard items, notes and to-dos, reminders) are
/// encrypted with Windows DPAPI for the signed-in user. A copied disk, a backup or another account
/// on the PC sees only ciphertext. Old plain files are still read, and are encrypted on next save.
/// </summary>
public static class SecureFile
{
    private const string Magic = "PNENC1:";
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("PulseNotch.v1");

    public static string? ReadText(string path)
    {
        if (!File.Exists(path)) return null;
        var text = File.ReadAllText(path);
        if (!text.StartsWith(Magic, StringComparison.Ordinal)) return text; // written by an older version
        var plain = ProtectedData.Unprotect(Convert.FromBase64String(text[Magic.Length..]), Entropy, DataProtectionScope.CurrentUser);
        return Encoding.UTF8.GetString(plain);
    }

    public static void WriteText(string path, string text)
    {
        var cipher = ProtectedData.Protect(Encoding.UTF8.GetBytes(text), Entropy, DataProtectionScope.CurrentUser);
        File.WriteAllText(path, Magic + Convert.ToBase64String(cipher));
    }

    public static bool IsEncrypted(string path) =>
        File.Exists(path) && File.ReadAllText(path).StartsWith(Magic, StringComparison.Ordinal);
}
