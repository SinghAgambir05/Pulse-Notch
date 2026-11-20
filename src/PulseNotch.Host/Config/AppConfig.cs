using System.Text.Json;
using System.Text.Json.Serialization;

namespace PulseNotch.Config;

// Mirrors frontend/src/bridge/types.ts › Config. JSON is camelCase (JsonSerializerDefaults.Web).
public sealed class AppConfig
{
    public int Version { get; set; } = 1;
    public NotchSection Notch { get; set; } = new();
    public ToggleSection Media { get; set; } = new();
    public MicSection Mic { get; set; } = new();
    public ClipboardSection Clipboard { get; set; } = new();
    public ShelfSection Shelf { get; set; } = new();
    public ToggleSection Notifications { get; set; } = new();
    public GameSection Game { get; set; } = new();
    public ToggleSection Taskbar { get; set; } = new() { Enabled = false };
    public bool StartWithWindows { get; set; }
    public bool FirstRunPromptShown { get; set; }
    // ---- v2 ----
    public HudSection Hud { get; set; } = new();
    public WallpaperSection Wallpaper { get; set; } = new();
    public ToggleSection DeskClock { get; set; } = new() { Enabled = false };
    /// <summary>Island modules popped out into their own windows. Positions are physical screen pixels.</summary>
    public List<DetachedTile> DetachedTiles { get; set; } = new();
    /// <summary>"glass" (LiquidGL/WebGL), "acrylic" (CSS blur only), "solid" (flat, no blur or shader).</summary>
    public string AppearanceMaterial { get; set; } = "glass";

    /// <summary>"composition" (true transparency, default) or "windowed" (fallback if DirectComposition fails).</summary>
    public string RenderMode { get; set; } = "composition";

    public sealed class NotchSection
    {
        public bool Enabled { get; set; } = true;
        public bool ExpandOnHover { get; set; } = true;
        /// <summary>Capture the desktop behind the island so Glass/Acrylic show it. Hides PulseNotch from screen capture.</summary>
        public bool LiveGlass { get; set; } = true;
    }
    public sealed class ToggleSection { public bool Enabled { get; set; } = true; }
    public sealed class MicSection { public bool Enabled { get; set; } = true; public string Hotkey { get; set; } = "Ctrl+Alt+M"; public bool ShowCallTimer { get; set; } = true; }
    public sealed class ClipboardSection { public bool Enabled { get; set; } = true; public int MaxItems { get; set; } = 50; public List<string> ExcludedProcesses { get; set; } = new(); }
    public sealed class ShelfSection { public bool Enabled { get; set; } = true; public int PhoneShareMinutes { get; set; } = 10; }
    public sealed class GameSection { public bool Enabled { get; set; } = true; public string DefaultMode { get; set; } = "full"; public List<GameRule> Rules { get; set; } = new(); }
    public sealed class GameRule { public string Process { get; set; } = ""; public string Mode { get; set; } = "full"; }
    public sealed class HudSection { public bool Enabled { get; set; } = true; public string BrightnessUpHotkey { get; set; } = "Ctrl+Alt+PageUp"; public string BrightnessDownHotkey { get; set; } = "Ctrl+Alt+PageDown"; }
    public sealed class WallpaperSection { public bool Enabled { get; set; } public string Path { get; set; } = ""; }
    public sealed class DetachedTile { public string Module { get; set; } = ""; public int X { get; set; } public int Y { get; set; } }

    public static readonly string[] TileModules = { "media", "mic", "clipboard", "levels" };

    public AppConfig Clone() => JsonSerializer.Deserialize<AppConfig>(JsonSerializer.Serialize(this, Json.Options), Json.Options)!;

    public void Normalize()
    {
        Clipboard.MaxItems = Math.Clamp(Clipboard.MaxItems, 5, 500);
        Shelf.PhoneShareMinutes = Math.Clamp(Shelf.PhoneShareMinutes, 1, 60);
        if (Game.DefaultMode is not ("full" or "slim" or "hidden")) Game.DefaultMode = "full";
        foreach (var r in Game.Rules) if (r.Mode is not ("full" or "slim" or "hidden")) r.Mode = Game.DefaultMode;
        Game.Rules = Game.Rules.Where(r => !string.IsNullOrWhiteSpace(r.Process)).GroupBy(r => r.Process.ToLowerInvariant()).Select(g => g.First()).ToList();
        Clipboard.ExcludedProcesses = Clipboard.ExcludedProcesses.Where(p => !string.IsNullOrWhiteSpace(p)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (string.IsNullOrWhiteSpace(Mic.Hotkey)) Mic.Hotkey = "Ctrl+Alt+M";
        if (RenderMode is not ("composition" or "windowed")) RenderMode = "composition";
        if (AppearanceMaterial is not ("glass" or "acrylic" or "solid")) AppearanceMaterial = "glass";
        DetachedTiles = DetachedTiles.Where(t => TileModules.Contains(t.Module)).GroupBy(t => t.Module).Select(g => g.Last()).ToList();
        Wallpaper.Path ??= "";
    }
}

public static class Json
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = false,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
    };
    public static readonly JsonSerializerOptions Pretty = new(Options) { WriteIndented = true };
}

public static class ConfigStore
{
    public static string Dir { get; } = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PulseNotch");
    public static string FilePath { get; } = Path.Combine(Dir, "config.json");

    public static AppConfig Load()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                var raw = File.ReadAllText(FilePath);
                if (!System.Text.RegularExpressions.Regex.IsMatch(raw, "\"version\"\\s*:"))
                {
                    // A config.json from something else (e.g. an earlier prototype). Keep it, start clean.
                    var backup = Path.Combine(Dir, "config.pre-pulsenotch.json");
                    File.Copy(FilePath, backup, overwrite: true);
                    Log.Warn($"config.json wasn't written by this PulseNotch; backed it up to {backup} and started fresh.");
                    var fresh0 = new AppConfig();
                    fresh0.Normalize();
                    return fresh0;
                }
                var cfg = JsonSerializer.Deserialize<AppConfig>(raw, Json.Options) ?? new AppConfig();
                cfg.Normalize();
                return cfg;
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"config.json unreadable, keeping a copy and starting fresh: {ex.Message}");
            try { File.Copy(FilePath, FilePath + ".broken", overwrite: true); } catch { }
        }
        var fresh = new AppConfig();
        fresh.Normalize();
        return fresh;
    }

    public static void Save(AppConfig cfg)
    {
        Directory.CreateDirectory(Dir);
        var tmp = FilePath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(cfg, Json.Pretty));
        File.Move(tmp, FilePath, overwrite: true); // atomic replace
    }
}

public static class Log
{
    private static readonly object Gate = new();
    private static readonly string FilePath = Path.Combine(ConfigStore.Dir, "pulsenotch.log");

    public static void Info(string msg) => Write("INFO", msg);
    public static void Warn(string msg) => Write("WARN", msg);
    public static void Error(string msg, Exception? ex = null) => Write("ERROR", ex is null ? msg : $"{msg}: {ex}");

    private static void Write(string level, string msg)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(ConfigStore.Dir);
                var fi = new FileInfo(FilePath);
                if (fi.Exists && fi.Length > 1_000_000) File.Move(FilePath, FilePath + ".1", overwrite: true);
                File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {level} {msg}{Environment.NewLine}");
            }
        }
        catch { /* logging must never crash the app */ }
        System.Diagnostics.Debug.WriteLine($"[PulseNotch] {level} {msg}");
    }
}
