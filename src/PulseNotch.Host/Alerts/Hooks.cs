using System.Text.Json;
using System.Text.Json.Nodes;
using PulseNotch.Config;

namespace PulseNotch.Alerts;

/// <summary>
/// Turns each tool's hook payload into an alert, and connects/disconnects PulseNotch from those tools.
///
/// Claude Code: "Stop" (finished replying) and "Notification" (waiting for you) hooks in
/// %USERPROFILE%\.claude\settings.json run `PulseNotch.exe hook claude` with the hook JSON on stdin.
/// Codex CLI: `notify = [PulseNotch.exe, "hook", "codex"]` in %USERPROFILE%\.codex\config.toml runs
/// after each finished turn with the JSON as the last argument.
/// Antigravity and anything else can POST to /notify (or /hook/antigravity) directly.
/// </summary>
public static class Hooks
{
    private static string Str(JsonNode? n, string key) => n?[key]?.GetValueKind() == JsonValueKind.String ? n[key]!.GetValue<string>() : "";
    private static string Folder(string cwd) => string.IsNullOrWhiteSpace(cwd) ? "" : Path.GetFileName(cwd.TrimEnd('\\', '/'));

    public static bool Generic(AlertService alerts, string json)
    {
        try
        {
            var n = JsonNode.Parse(json);
            double? progress = n?["progress"]?.GetValueKind() == JsonValueKind.Number ? n["progress"]!.GetValue<double>() : null;
            var title = Str(n, "title");
            if (title.Length == 0) return false;
            alerts.Notify(Str(n, "source") is { Length: > 0 } s ? s : "Script", title, Str(n, "body"),
                Str(n, "kind") is { Length: > 0 } k ? k : "done", Str(n, "icon") is { Length: > 0 } i ? i : "terminal",
                Str(n, "id") is { Length: > 0 } id ? id : null, progress, Str(n, "action"));
            return true;
        }
        catch { return false; }
    }

    public static bool Claude(AlertService alerts, string json)
    {
        try
        {
            var n = JsonNode.Parse(json);
            var ev = Str(n, "hook_event_name");
            var project = Folder(Str(n, "cwd"));
            var where = project.Length > 0 ? $" · {project}" : "";
            if (ev == "Notification")
            {
                alerts.Notify("Claude Code", $"Claude Code needs you{where}", Str(n, "message"), "needs-input", "claude", $"claude-{Str(n, "session_id")}");
                return true;
            }
            // Stop / SubagentStop: the reply is done. Show its first line.
            var last = LastAssistantText(Str(n, "transcript_path"));
            alerts.Notify("Claude Code", $"Claude Code finished{where}", FirstLine(last), "done", "claude", $"claude-{Str(n, "session_id")}");
            return true;
        }
        catch { return false; }
    }

    public static bool Codex(AlertService alerts, string json)
    {
        try
        {
            var n = JsonNode.Parse(json);
            var type = Str(n, "type");
            var project = Folder(Str(n, "cwd"));
            var where = project.Length > 0 ? $" · {project}" : "";
            if (type.Contains("approval", StringComparison.OrdinalIgnoreCase))
                alerts.Notify("Codex", $"Codex needs approval{where}", Str(n, "message"), "needs-input", "codex");
            else
                alerts.Notify("Codex", $"Codex finished{where}", FirstLine(Str(n, "last-assistant-message")), "done", "codex", $"codex-{Str(n, "turn-id")}");
            return true;
        }
        catch { return false; }
    }

    public static bool Antigravity(AlertService alerts, string json)
    {
        try
        {
            var n = JsonNode.Parse(json);
            var ev = Str(n, "hook_event_name") is { Length: > 0 } e ? e : Str(n, "event");
            var needs = ev.Contains("Notification", StringComparison.OrdinalIgnoreCase) || ev.Contains("Permission", StringComparison.OrdinalIgnoreCase);
            alerts.Notify("Antigravity", needs ? "Antigravity needs you" : "Antigravity finished",
                Str(n, "message") is { Length: > 0 } m ? m : FirstLine(Str(n, "prompt_response")), needs ? "needs-input" : "done", "antigravity");
            return true;
        }
        catch { return false; }
    }

    private static string FirstLine(string s)
    {
        foreach (var raw in s.Split('\n'))
        {
            var line = raw.Trim().TrimStart('#', '*', '-', ' ').Trim();
            if (line.Length > 0) return line;
        }
        return "";
    }

    /// <summary>Last assistant text in a Claude Code transcript (JSON lines); reads only the file's tail.</summary>
    private static string LastAssistantText(string path)
    {
        try
        {
            if (!File.Exists(path)) return "";
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            var take = (int)Math.Min(fs.Length, 512 * 1024);
            fs.Seek(-take, SeekOrigin.End);
            var buf = new byte[take];
            fs.ReadExactly(buf);
            var lines = System.Text.Encoding.UTF8.GetString(buf).Split('\n');
            for (var i = lines.Length - 1; i >= 0; i--)
            {
                if (!lines[i].Contains("\"assistant\"")) continue;
                try
                {
                    var n = JsonNode.Parse(lines[i]);
                    if (Str(n, "type") != "assistant") continue;
                    if (n?["message"]?["content"] is JsonArray content)
                    {
                        var text = string.Join("\n", content.Where(c => Str(c, "type") == "text").Select(c => Str(c, "text")));
                        if (text.Trim().Length > 0) return text;
                    }
                }
                catch { }
            }
        }
        catch { }
        return "";
    }

    /* ---------------- connecting tools ---------------- */

    public sealed record Status(string Tool, bool Installed, bool Connected, string File, string Note);
    private static string Home => Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    private static string Exe => Environment.ProcessPath ?? "PulseNotch.exe";
    private static string ClaudeFile => Path.Combine(Home, ".claude", "settings.json");
    private static string CodexFile => Path.Combine(Home, ".codex", "config.toml");
    private static string ClaudeCommand => $"\"{Exe}\" hook claude";

    public static Status[] Statuses() => new[] { ClaudeStatus(), CodexStatus() };

    private static Status ClaudeStatus()
    {
        var installed = Directory.Exists(Path.GetDirectoryName(ClaudeFile));
        var connected = File.Exists(ClaudeFile) && File.ReadAllText(ClaudeFile).Contains("hook claude", StringComparison.Ordinal) && File.ReadAllText(ClaudeFile).Contains("PulseNotch", StringComparison.OrdinalIgnoreCase);
        return new Status("claude", installed, connected, ClaudeFile, installed ? "" : "Claude Code isn't set up on this PC (no .claude folder).");
    }

    private static Status CodexStatus()
    {
        var installed = Directory.Exists(Path.GetDirectoryName(CodexFile));
        var text = File.Exists(CodexFile) ? File.ReadAllText(CodexFile) : "";
        var notify = TopLevelNotify(text);
        var connected = notify is not null && notify.Contains("PulseNotch", StringComparison.OrdinalIgnoreCase);
        var note = !installed ? "Codex isn't set up on this PC (no .codex folder)."
            : notify is not null && !connected ? "Codex already runs another notify program; PulseNotch won't replace it." : "";
        return new Status("codex", installed, connected, CodexFile, note);
    }

    /// <summary>What connecting or disconnecting would change, shown before anything is written.</summary>
    public static string Preview(string tool, bool connect) => (tool, connect) switch
    {
        ("claude", true) => $"In {ClaudeFile}, add two hooks:\n  Stop → {ClaudeCommand}\n  Notification → {ClaudeCommand}\nYour other settings and hooks stay as they are. A backup is saved next to the file.",
        ("claude", false) => $"In {ClaudeFile}, remove the PulseNotch Stop and Notification hooks. Nothing else changes.",
        ("codex", true) => $"In {CodexFile}, add at the top:\n  notify = ['{Exe}', 'hook', 'codex']\nA backup is saved next to the file.",
        ("codex", false) => $"In {CodexFile}, remove the PulseNotch notify line.",
        _ => "",
    };

    public static string Apply(string tool, bool connect)
    {
        try
        {
            return tool switch
            {
                "claude" => ApplyClaude(connect),
                "codex" => ApplyCodex(connect),
                _ => "Unknown tool.",
            };
        }
        catch (Exception ex)
        {
            Log.Error($"Connecting {tool} failed", ex);
            return $"Couldn't change the file: {ex.Message}";
        }
    }

    private static void Backup(string file)
    {
        if (File.Exists(file)) File.Copy(file, file + ".pulsenotch-backup", true);
    }

    private static string ApplyClaude(bool connect)
    {
        if (!Directory.Exists(Path.GetDirectoryName(ClaudeFile))) return "Claude Code isn't set up on this PC.";
        var root = File.Exists(ClaudeFile) ? JsonNode.Parse(File.ReadAllText(ClaudeFile)) as JsonObject ?? new JsonObject() : new JsonObject();
        Backup(ClaudeFile);
        var hooks = root["hooks"] as JsonObject ?? new JsonObject();
        root["hooks"] = hooks;
        foreach (var ev in new[] { "Stop", "Notification" })
        {
            var list = hooks[ev] as JsonArray ?? new JsonArray();
            hooks[ev] = list;
            // Drop any earlier PulseNotch entry so reconnecting never duplicates it.
            for (var i = list.Count - 1; i >= 0; i--)
            {
                var inner = list[i]?["hooks"] as JsonArray;
                if (inner is null) continue;
                for (var j = inner.Count - 1; j >= 0; j--)
                    if (Str(inner[j], "command").Contains("hook claude") && Str(inner[j], "command").Contains("PulseNotch", StringComparison.OrdinalIgnoreCase)) inner.RemoveAt(j);
                if (inner.Count == 0) list.RemoveAt(i);
            }
            if (connect) list.Add(new JsonObject { ["hooks"] = new JsonArray(new JsonObject { ["type"] = "command", ["command"] = ClaudeCommand }) });
            if (list.Count == 0) hooks.Remove(ev);
        }
        if (hooks.Count == 0) root.Remove("hooks");
        File.WriteAllText(ClaudeFile, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        return connect ? "Connected. Claude Code will tell PulseNotch when it finishes or needs you." : "Disconnected.";
    }

    private static string? TopLevelNotify(string toml)
    {
        foreach (var raw in toml.Split('\n'))
        {
            var line = raw.Trim();
            if (line.StartsWith('[')) return null; // past the top-level keys
            if (line.StartsWith("notify") && line.Contains('=')) return line;
        }
        return null;
    }

    private static string ApplyCodex(bool connect)
    {
        if (!Directory.Exists(Path.GetDirectoryName(CodexFile))) return "Codex isn't set up on this PC.";
        var text = File.Exists(CodexFile) ? File.ReadAllText(CodexFile) : "";
        var existing = TopLevelNotify(text);
        if (connect && existing is not null && !existing.Contains("PulseNotch", StringComparison.OrdinalIgnoreCase))
            return "Codex already runs another notify program, so PulseNotch left it alone.";
        Backup(CodexFile);
        var lines = text.Split('\n').Where(l => !(l.Trim().StartsWith("notify") && l.Contains("PulseNotch", StringComparison.OrdinalIgnoreCase))).ToList();
        if (connect) lines.Insert(0, $"notify = ['{Exe}', 'hook', 'codex']");
        File.WriteAllText(CodexFile, string.Join('\n', lines));
        return connect ? "Connected. Codex will tell PulseNotch when a turn finishes." : "Disconnected.";
    }
}
