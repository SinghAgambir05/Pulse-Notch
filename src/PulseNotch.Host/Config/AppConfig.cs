using System.Text.Json;
using System.Text.Json.Serialization;

namespace PulseNotch.Config;

// Mirrors frontend/src/bridge/types.ts › Config. JSON is camelCase (JsonSerializerDefaults.Web).
public sealed class AppConfig
{
    public int Version { get; set; } = 1;
    public NotchSection Notch { get; set; } = new();
    public MediaSection Media { get; set; } = new();
    public WidgetsSection Widgets { get; set; } = new();
    public AlertsSection Alerts { get; set; } = new();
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
        /// <summary>How the island opens: "smart" (hover, but push to the top edge when a maximized window
        /// is underneath), "hover", "edge" (push the cursor to the top edge) or "click".</summary>
        public string OpenTrigger { get; set; } = "smart";
        /// <summary>How long the cursor rests on the pill before it opens. Clicks pass through until then.</summary>
        public int HoverDelayMs { get; set; } = 300;
        /// <summary>"island" floats below the top edge; "notch" hangs from it.</summary>
        public string Shape { get; set; } = "island";
        /// <summary>"center", "left" or "right" along the top of the chosen screen.</summary>
        public string Position { get; set; } = "center";
        /// <summary>Screen device name (e.g. \\.\DISPLAY2); empty = the primary screen.</summary>
        public string Monitor { get; set; } = "";
        /// <summary>Gap between the screen's top edge and a floating island, in DIPs.</summary>
        public int TopOffset { get; set; } = 6;
        /// <summary>"round", "soft" or "square" corners for the card and its tiles.</summary>
        public string Corners { get; set; } = "round";
        /// <summary>"compact", "regular" or "large": the pill and the open card scale together.</summary>
        public string Size { get; set; } = "regular";
        /// <summary>Glass themes: "off" (perfectly clear), "light" or "strong" frosting behind the open card.</summary>
        public string Blur { get; set; } = "light";
        /// <summary>Theme preset; the frontend maps it to a material and palette.</summary>
        public string Theme { get; set; } = "glass";
        /// <summary>What the closed pill shows: "auto" (music when playing, else time), "time", "date",
        /// "battery", "cpu", "temperature" or "none".</summary>
        public string RestingFace { get; set; } = "auto";
        /// <summary>Show the playing song on the pill even when another resting face is chosen.</summary>
        public bool MusicOnPill { get; set; } = true;
        /// <summary>"system" follows Windows' time format; "12" or "24" force it.</summary>
        public string ClockFormat { get; set; } = "system";
        public bool RememberTab { get; set; } = true;
        public string LastTab { get; set; } = "media";
        /// <summary>Card tabs in display order; Visible = false hides a tab.</summary>
        public List<TabEntry> Tabs { get; set; } = DefaultTabs();
        /// <summary>Keep PulseNotch out of screenshots and recordings even when live glass is off.</summary>
        public bool HideFromCapture { get; set; }
        /// <summary>Strength of the dark tint over the glass, 0–100 %. 0 = no tint.</summary>
        public int GlassTint { get; set; } = 100;
        public string ToggleHotkey { get; set; } = "Ctrl+Alt+N";
        public string HideHotkey { get; set; } = "Ctrl+Alt+H";
        public string PlayPauseHotkey { get; set; } = "Ctrl+Alt+P";

        public static List<TabEntry> DefaultTabs() => TabIds.Select(id => new TabEntry { Id = id, Visible = true }).ToList();
        /// <summary>Capture the desktop behind the island so Glass/Acrylic show it. Hides PulseNotch from screen capture.</summary>
        public bool LiveGlass { get; set; } = true;
        /// <summary>"native" = Windows' compositor blurs the desktop behind the island live; "captured" = the older screenshot + shader glass.</summary>
        public string GlassEngine { get; set; } = "native";
        /// <summary>Raindrops rippling behind the open card.</summary>
        public bool Rain { get; set; } = true;
        /// <summary>How often drops fall, 0–100 (0 = only where you press).</summary>
        public int RainAmount { get; set; } = 40;
        /// <summary>How strongly the ripples catch the light, 0–100.</summary>
        public int RainStrength { get; set; } = 50;
    }
    public sealed class MediaSection
    {
        public bool Enabled { get; set; } = true;
        /// <summary>Synced lyrics from LRCLIB. Off until turned on; lookups only happen while on.</summary>
        public bool Lyrics { get; set; }
        /// <summary>Apps whose media never shows on the island (by display name, e.g. "Microsoft Edge").</summary>
        public List<string> HiddenApps { get; set; } = new();
        /// <summary>"line", "bar" or "dots".</summary>
        public string ProgressStyle { get; set; } = "line";
        /// <summary>Album colours glow behind the open card and along the pill's edge.</summary>
        public bool ArtGlow { get; set; } = true;
        /// <summary>Scroll the song title across the closed pill (otherwise just art + equaliser).</summary>
        public bool PillTitle { get; set; }
    }
    public sealed class AlertsSection
    {
        public bool Enabled { get; set; } = true;
        /// <summary>Any app flashing its taskbar button becomes "&lt;App&gt; needs you".</summary>
        public bool Attention { get; set; } = true;
        public bool Downloads { get; set; } = true;
        /// <summary>Extra folders (exports, renders): a new file that stops growing raises "Saved in …".</summary>
        public List<string> WatchFolders { get; set; } = new();
        /// <summary>Seconds a "done" alert stays out before tucking away.</summary>
        public int Seconds { get; set; } = 6;
        public int ApiPort { get; set; } = 47615;
    }
    public sealed class WidgetsSection
    {
        /// <summary>Widgets in the card's Widgets tab, in order. Kind + per-instance options.</summary>
        public List<WidgetInstance> Items { get; set; } = new()
        {
            new() { Id = "w-clock", Kind = "clock" },
            new() { Id = "w-weather", Kind = "weather" },
            new() { Id = "w-focus", Kind = "focus" },
            new() { Id = "w-todo", Kind = "todo" },
        };
        /// <summary>Place for weather, air quality and sun times. Empty = not set yet.</summary>
        public string LocationName { get; set; } = "";
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        /// <summary>"c" or "f".</summary>
        public string TempUnit { get; set; } = "c";
        public int FocusMinutes { get; set; } = 25;
        public int BreakMinutes { get; set; } = 5;
    }
    public sealed class WidgetInstance
    {
        public string Id { get; set; } = "";
        public string Kind { get; set; } = "";
        /// <summary>Free-form options for the kind (time zones, target date, host to ping, currencies…).</summary>
        public Dictionary<string, string> Options { get; set; } = new();
    }
    public static readonly string[] WidgetKinds =
    {
        "clock", "worldclock", "weather", "air", "sun", "todo", "note", "countdown", "focus",
        "calculator", "progress", "pcstats", "battery", "ping", "website", "currency", "uptime",
    };
    public sealed class TabEntry { public string Id { get; set; } = ""; public bool Visible { get; set; } = true; }
    public static readonly string[] TabIds = { "media", "widgets", "clipboard", "shelf", "alerts", "levels" };
    public static readonly string[] Themes = { "glass", "candy", "acrylic", "black", "graphite", "white", "rose", "lavender", "peach", "sakura" };
    public sealed class ToggleSection { public bool Enabled { get; set; } = true; }
    public sealed class MicSection { public bool Enabled { get; set; } = true; public string Hotkey { get; set; } = "Ctrl+Alt+M"; public bool ShowCallTimer { get; set; } = true; }
    public sealed class ClipboardSection { public bool Enabled { get; set; } = true; public int MaxItems { get; set; } = 50; public List<string> ExcludedProcesses { get; set; } = new(); }
    public sealed class ShelfSection { public bool Enabled { get; set; } = true; public int PhoneShareMinutes { get; set; } = 10; }
    public sealed class GameSection { public bool Enabled { get; set; } = true; public string DefaultMode { get; set; } = "full"; public List<GameRule> Rules { get; set; } = new(); }
    /// <summary>Mode: "full", "slim", "hidden", or "none" (not a game: never show the game strip).</summary>
    public sealed class GameRule { public string Process { get; set; } = ""; public string Mode { get; set; } = "full"; }
    public sealed class HudSection { public bool Enabled { get; set; } = true; public string BrightnessUpHotkey { get; set; } = "Ctrl+Alt+PageUp"; public string BrightnessDownHotkey { get; set; } = "Ctrl+Alt+PageDown"; }
    public sealed class WallpaperSection { public bool Enabled { get; set; } public string Path { get; set; } = ""; }
    public sealed class DetachedTile { public string Module { get; set; } = ""; public int X { get; set; } public int Y { get; set; } }

    public static readonly string[] TileModules = { "media", "mic", "clipboard", "levels" };
    /// <summary>A pop-out tile: one of the island modules, or a single widget ("widget:&lt;id&gt;").</summary>
    public bool IsTileModule(string m) => TileModules.Contains(m) || (m.StartsWith("widget:") && Widgets.Items.Any(w => "widget:" + w.Id == m));

    public AppConfig Clone() => JsonSerializer.Deserialize<AppConfig>(JsonSerializer.Serialize(this, Json.Options), Json.Options)!;

    public void Normalize()
    {
        Clipboard.MaxItems = Math.Clamp(Clipboard.MaxItems, 5, 500);
        if (Notch.OpenTrigger is not ("smart" or "hover" or "edge" or "click")) Notch.OpenTrigger = "smart";
        Notch.HoverDelayMs = Math.Clamp(Notch.HoverDelayMs, 0, 1500);
        if (Notch.Shape is not ("island" or "notch")) Notch.Shape = "island";
        if (Notch.Position is not ("center" or "left" or "right")) Notch.Position = "center";
        Notch.TopOffset = Math.Clamp(Notch.TopOffset, 0, 48);
        Notch.GlassTint = Math.Clamp(Notch.GlassTint, 0, 100);
        Notch.RainAmount = Math.Clamp(Notch.RainAmount, 0, 100);
        Notch.RainStrength = Math.Clamp(Notch.RainStrength, 0, 100);
        if (Notch.Corners is not ("round" or "soft" or "square")) Notch.Corners = "round";
        if (Notch.Size is not ("compact" or "regular" or "large")) Notch.Size = "regular";
        if (Notch.Blur is not ("off" or "light" or "strong")) Notch.Blur = "light";
        if (Notch.GlassEngine is not ("native" or "captured")) Notch.GlassEngine = "native";
        if (!Themes.Contains(Notch.Theme)) Notch.Theme = "glass";
        if (Notch.RestingFace is not ("auto" or "time" or "date" or "battery" or "cpu" or "temperature" or "none")) Notch.RestingFace = "auto";
        if (Notch.ClockFormat is not ("system" or "12" or "24")) Notch.ClockFormat = "system";
        if (!TabIds.Contains(Notch.LastTab)) Notch.LastTab = "media";
        // Keep every known tab exactly once, in the saved order, appending any new ones.
        var tabs = Notch.Tabs.Where(t => TabIds.Contains(t.Id)).GroupBy(t => t.Id).Select(g => g.First()).ToList();
        foreach (var id in TabIds) if (tabs.All(t => t.Id != id)) tabs.Add(new TabEntry { Id = id, Visible = true });
        if (tabs.All(t => !t.Visible)) tabs[0].Visible = true;
        Notch.Tabs = tabs;
        if (Media.ProgressStyle is not ("line" or "bar" or "dots")) Media.ProgressStyle = "line";
        Widgets.Items = Widgets.Items.Where(w => WidgetKinds.Contains(w.Kind) && w.Id != "").GroupBy(w => w.Id).Select(g => g.First()).Take(24).ToList();
        if (Widgets.TempUnit is not ("c" or "f")) Widgets.TempUnit = "c";
        Alerts.Seconds = Math.Clamp(Alerts.Seconds, 2, 60);
        Alerts.ApiPort = Math.Clamp(Alerts.ApiPort, 1024, 65535);
        Alerts.WatchFolders = Alerts.WatchFolders.Where(f => !string.IsNullOrWhiteSpace(f)).Distinct(StringComparer.OrdinalIgnoreCase).Take(8).ToList();
        Widgets.FocusMinutes = Math.Clamp(Widgets.FocusMinutes, 1, 180);
        Widgets.BreakMinutes = Math.Clamp(Widgets.BreakMinutes, 1, 60);
        Shelf.PhoneShareMinutes = Math.Clamp(Shelf.PhoneShareMinutes, 1, 60);
        if (Game.DefaultMode is not ("full" or "slim" or "hidden")) Game.DefaultMode = "full";
        foreach (var r in Game.Rules) if (r.Mode is not ("full" or "slim" or "hidden" or "none")) r.Mode = Game.DefaultMode;
        Game.Rules = Game.Rules.Where(r => !string.IsNullOrWhiteSpace(r.Process)).GroupBy(r => r.Process.ToLowerInvariant()).Select(g => g.First()).ToList();
        Clipboard.ExcludedProcesses = Clipboard.ExcludedProcesses.Where(p => !string.IsNullOrWhiteSpace(p)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (string.IsNullOrWhiteSpace(Mic.Hotkey)) Mic.Hotkey = "Ctrl+Alt+M";
        if (RenderMode is not ("composition" or "windowed")) RenderMode = "composition";
        if (AppearanceMaterial is not ("glass" or "acrylic" or "solid")) AppearanceMaterial = "glass";
        DetachedTiles = DetachedTiles.Where(t => IsTileModule(t.Module)).GroupBy(t => t.Module).Select(g => g.Last()).ToList();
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
