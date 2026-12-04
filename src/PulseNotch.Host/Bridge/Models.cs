using PulseNotch.Config;

namespace PulseNotch.Bridge;

// Mirrors frontend/src/bridge/types.ts. Serialized camelCase.

public sealed record NowPlaying(
    string Title, string Artist, string Album, string App, string? Artwork,
    bool IsPlaying, double Position, double Duration, long UpdatedAt,
    bool CanSeek, bool CanNext, bool CanPrev,
    string? Accent = null, string SessionId = "");

/// <summary>A media session Windows knows about (one per app or browser tab group).</summary>
public sealed record MediaSessionInfo(string Id, string App, string Title, bool Playing);

public sealed record MicState(bool Available, bool Muted, bool InUse, long? InUseSince, string DeviceName, string Hotkey);

public sealed record ClipItem(string Id, string Kind, string Preview, string SourceProcess, bool Pinned, long CopiedAt);

public sealed record ShelfItem(string Id, string Name, string Path, long Size, string Ext);

/// <summary>Kind: "file" (send to phone) or "trackpad". Status adds "connected" for the trackpad.</summary>
public sealed record PhoneShare(string Status, string? Url, string? FileName, long? ExpiresAt, double Progress, string? Error, string Kind = "file")
{
    public static readonly PhoneShare Idle = new("idle", null, null, null, 0, null);
}

/// <summary>Volume (0..1) of the default playback device; brightness 0..100 or null when the display can't be set (external monitors).</summary>
public sealed record LevelsState(double Volume, bool Muted, int? Brightness, bool BrightnessSupported)
{
    public static readonly LevelsState Unknown = new(0, false, null, false);
}

public sealed record MirroredNotification(string Id, string App, string Title, string Body, long Time);
public sealed record NotificationsState(string Access, IReadOnlyList<MirroredNotification> Items);

public sealed record GameState(
    bool Active, string App, string Mode, double? Fps, string? FpsUnavailableReason,
    double? Cpu, double? Gpu, double? RamUsedGb, double? RamTotalGb, double? CpuTempC = null, double? GpuTempC = null, string? CpuTempSource = null)
{
    public static readonly GameState Inactive = new(false, "", "full", null, null, null, null, null, null);
}

public sealed record TaskbarApp(string Id, string Name, string? Icon, bool Open, bool Active, bool Pinned);

public sealed class AppState
{
    public NowPlaying? Media { get; set; }
    public MicState Mic { get; set; } = new(false, false, false, null, "", "Ctrl+Alt+M");
    public List<ClipItem> Clipboard { get; set; } = new();
    public List<ShelfItem> Shelf { get; set; } = new();
    public PhoneShare Phone { get; set; } = PhoneShare.Idle;
    public NotificationsState Notifications { get; set; } = new("needs-packaging", Array.Empty<MirroredNotification>());
    public GameState Game { get; set; } = GameState.Inactive;
    public List<TaskbarApp> Taskbar { get; set; } = new();
    public AppConfig Config { get; set; } = new();
    public LevelsState Levels { get; set; } = LevelsState.Unknown;
    public bool IsAdmin { get; set; }
    public bool StartupRegistered { get; set; }
    /// <summary>Windows' own time format uses a 24-hour clock.</summary>
    public bool Clock24 { get; set; } = global::System.Globalization.CultureInfo.CurrentCulture.DateTimeFormat.ShortTimePattern.Contains('H');
    public SystemStats System { get; set; } = SystemStats.Unknown;
    public List<PulseNotch.Services.ReminderService.Reminder> Reminders { get; set; } = new();
    /// <summary>Apps seen reporting media this session (for the "hide these apps" picker).</summary>
    public List<string> MediaApps { get; set; } = new();
    public List<MediaSessionInfo> MediaSessions { get; set; } = new();
    public List<PulseNotch.Alerts.Alert> Alerts { get; set; } = new();
    public int AlertApiPort { get; set; }
    /// <summary>The notch window got the Windows compositor backdrop (live native blur).</summary>
    public bool NativeGlass { get; set; }
}

/// <summary>Live readings for the pill's resting face. Null = not available on this PC.</summary>
public sealed record SystemStats(double? Cpu, int? Battery, bool Charging, double? TempC, double? Ram = null, long UptimeMinutes = 0)
{
    public static readonly SystemStats Unknown = new(null, null, false, null);
}

public static class Epoch
{
    public static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public static long Of(DateTimeOffset t) => t.ToUnixTimeMilliseconds();
}
