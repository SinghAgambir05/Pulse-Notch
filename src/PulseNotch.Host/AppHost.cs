using System.Security.Principal;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;
using PulseNotch.Services;
using PulseNotch.Shell;
using PulseNotch.Web;

namespace PulseNotch;

/// <summary>Owns config, services and windows; applies config changes; routes host-object calls.</summary>
public sealed class AppHost : ApplicationContext
{
    public EventHub Hub { get; } = new();
    public HostApi Api { get; }
    public AppConfig Config { get; private set; }
    public MediaService Media { get; }
    public MicService Mic { get; }
    public ClipboardService Clipboard { get; }
    public ShelfService Shelf { get; }
    public PhoneShareService Phone { get; }
    public NotificationService Notifications { get; }
    public GameService Game { get; }
    public TaskbarAppsService TaskbarApps { get; }
    public NotchWindow? Notch { get; private set; }
    public LevelsService Levels { get; }
    public FullscreenDetector Fullscreen { get; }
    public SystemStatsService Stats { get; }
    public LyricsService Lyrics { get; }
    public ReminderService Reminders { get; }
    public ProbeService Probes { get; }
    public DataStore Data { get; } = new();
    public PulseNotch.Alerts.AlertService Alerts { get; }
    private PulseNotch.Alerts.LoopbackApi? _api;
    private PulseNotch.Alerts.AttentionWatcher? _attention;
    private PulseNotch.Alerts.FolderWatcher? _folders;

    private readonly LanServer _lan = new();
    private WallpaperWindow? _wallpaper;
    private bool _wallpaperUsesDetector;
    private bool _sessionLocked;
    private DeskClockWindow? _clock;
    private readonly Dictionary<string, TileWindow> _tiles = new();
    private int? _brightUpId, _brightDownId;

    private readonly HotkeyService _hotkeys = new();
    private int? _micHotkeyId;
    private readonly List<int> _islandKeys = new();
    private System.Windows.Forms.Timer? _saveSoon;
    private SettingsWindow? _settings;
    private TaskbarWindow? _taskbar;
    private readonly NotifyIcon _tray;
    private readonly bool _isAdmin;

    public AppHost()
    {
        Ui.Init();
        Config = ConfigStore.Load();
        _isAdmin = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
        Api = new HostApi(this);

        Media = new MediaService(Hub);
        Mic = new MicService(Hub);
        Clipboard = new ClipboardService(Hub);
        Shelf = new ShelfService(Hub);
        Phone = new PhoneShareService(Hub, _lan);
        Notifications = new NotificationService(Hub);
        Fullscreen = new FullscreenDetector(OwnWindows);
        Game = new GameService(Hub, Fullscreen, _isAdmin, exe => Media.IsMediaApp(exe));
        Stats = new SystemStatsService(s => { Hub.State.System = s; Hub.Publish("system", s); });
        Lyrics = new LyricsService(Hub);
        Reminders = new ReminderService(Hub);
        Probes = new ProbeService(Hub);
        Alerts = new PulseNotch.Alerts.AlertService(Hub, () => Config);
        Levels = new LevelsService(Hub);
        TaskbarApps = new TaskbarAppsService(Hub, OwnWindows);

        Hub.State.Config = Config;
        Hub.State.IsAdmin = _isAdmin;
        StartupRegistration.RepairIfRegistered();
        Hub.State.StartupRegistered = StartupRegistration.IsRegistered();

        _tray = new NotifyIcon
        {
            Text = "PulseNotch",
            Visible = true,
            ContextMenuStrip = new ContextMenuStrip(),
        };
        try { _tray.Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!); } catch { _tray.Icon = SystemIcons.Application; }
        _tray.ContextMenuStrip.Items.Add("Settings", null, (_, _) => ShowSettings());
        _tray.ContextMenuStrip.Items.Add("Quit PulseNotch", null, (_, _) => Quit());
        _tray.DoubleClick += (_, _) => ShowSettings();

        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += (_, _) => Ui.Post(() =>
        {
            Notch?.Redock();
            _wallpaper?.Place();
            _clock?.Place();
        });
        // Pause the video wallpaper while the session is locked.
        Microsoft.Win32.SystemEvents.SessionSwitch += (_, e) => Ui.Post(() =>
        {
            if (e.Reason is Microsoft.Win32.SessionSwitchReason.SessionLock or Microsoft.Win32.SessionSwitchReason.ConsoleDisconnect or Microsoft.Win32.SessionSwitchReason.RemoteDisconnect) _sessionLocked = true;
            if (e.Reason is Microsoft.Win32.SessionSwitchReason.SessionUnlock or Microsoft.Win32.SessionSwitchReason.ConsoleConnect or Microsoft.Win32.SessionSwitchReason.RemoteConnect) _sessionLocked = false;
            UpdateWallpaperPlayback();
        });
        Fullscreen.Changed += _ => UpdateWallpaperPlayback();
        WebHost.SetMaterial(Config.AppearanceMaterial, Array.Empty<CoreWebView2>());

        _ = StartAsync();
    }

    private IntPtr[] OwnWindows()
    {
        var list = new List<IntPtr>(8);
        if (Notch is { IsHandleCreated: true }) list.Add(Notch.Handle);
        if (_settings is { IsHandleCreated: true }) list.Add(_settings.Handle);
        if (_taskbar is { IsHandleCreated: true }) list.Add(_taskbar.Handle);
        if (_wallpaper is { IsHandleCreated: true }) list.Add(_wallpaper.Handle);
        if (_clock is { IsHandleCreated: true }) list.Add(_clock.Handle);
        foreach (var t in _tiles.Values) if (t.IsHandleCreated) list.Add(t.Handle);
        return list.ToArray();
    }

    private async Task StartAsync()
    {
        try
        {
            await ApplyServices(previous: null);

            var composition = Config.RenderMode == "composition";
            Notch = new NotchWindow(this, composition);
            Game.ActiveChanged += (on, mode) => Notch?.SetGameMode(on, mode);
            Notch.Show();
            try
            {
                await Notch.InitAsync();
            }
            catch (Exception ex) when (composition)
            {
                // DirectComposition hosting failed on this machine: switch to the windowed fallback and restart once.
                Log.Error("Composition hosting failed; switching to windowed mode", ex);
                Config.RenderMode = "windowed";
                ConfigStore.Save(Config);
                System.Diagnostics.Process.Start(Environment.ProcessPath!, "--after-restart");
                Quit();
                return;
            }
            if (!Config.Notch.Enabled) Notch.Hide();

            // Detached tiles from last time, at their saved positions.
            SyncTiles();

            if (!Config.FirstRunPromptShown) ShowSettings(); // one-time "Start with Windows?" prompt lives there

            // The host's own startup allocations are done; hand them back.
            _ = Task.Delay(8000).ContinueWith(_ => Ui.Post(TrimWorkingSet));
        }
        catch (Exception ex)
        {
            Log.Error("Startup failed", ex);
            MessageBox.Show($"PulseNotch couldn't start: {ex.Message}\n\nIs the Microsoft Edge WebView2 Runtime installed?", "PulseNotch", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Quit();
        }
    }

    private static void TrimWorkingSet()
    {
        GC.Collect(2, GCCollectionMode.Optimized, blocking: false, compacting: true);
        Win32.SetProcessWorkingSetSize(System.Diagnostics.Process.GetCurrentProcess().Handle, new IntPtr(-1), new IntPtr(-1));
    }

    /// <summary>Start/stop/reconfigure services so they match Config. previous = null on first run.</summary>
    private async Task ApplyServices(AppConfig? previous)
    {
        // Media
        if (Config.Media.Enabled && (previous is null || !previous.Media.Enabled)) await Media.StartAsync();
        else if (!Config.Media.Enabled && Media.Enabled) Media.Stop();

        // Mic + hotkey
        if (Config.Mic.Enabled)
        {
            if (previous is null || !previous.Mic.Enabled) Mic.Start(Config.Mic.Hotkey);
            if (previous is null || !previous.Mic.Enabled || previous.Mic.Hotkey != Config.Mic.Hotkey)
            {
                _hotkeys.Unregister(_micHotkeyId);
                _micHotkeyId = _hotkeys.Register(Config.Mic.Hotkey, () => Mic.ToggleMute());
                if (_micHotkeyId is null) _tray.ShowBalloonTip(4000, "PulseNotch", $"{Config.Mic.Hotkey} is taken by another app. Pick another mute shortcut in Settings.", ToolTipIcon.Warning);
                Mic.SetHotkeyLabel(Config.Mic.Hotkey);
            }
        }
        else if (previous is null || previous.Mic.Enabled)
        {
            _hotkeys.Unregister(_micHotkeyId);
            _micHotkeyId = null;
            Mic.Stop();
        }

        // Clipboard
        Clipboard.Configure(Config.Clipboard.MaxItems, Config.Clipboard.ExcludedProcesses);
        if (Config.Clipboard.Enabled) Clipboard.Start(); else Clipboard.Stop();

        // Notifications
        if (Config.Notifications.Enabled && (previous is null || !previous.Notifications.Enabled)) await Notifications.StartAsync();
        else if (!Config.Notifications.Enabled && previous is { Notifications.Enabled: true }) Notifications.Stop();
        else if (previous is null) await Notifications.StartAsync(); // still report access state when off

        // Game strip
        Game.Configure(Config.Game);
        if (Config.Game.Enabled && (previous is null || !previous.Game.Enabled)) Game.Start();
        else if (!Config.Game.Enabled && previous is { Game.Enabled: true }) Game.Stop();

        // Taskbar
        if (Config.Taskbar.Enabled && _taskbar is null)
        {
            _taskbar = new TaskbarWindow(this);
            _taskbar.FormClosed += (_, _) => { _taskbar = null; TaskbarApps.Stop(); };
            _taskbar.Show();
            TaskbarApps.Start();
        }
        else if (!Config.Taskbar.Enabled && _taskbar is not null)
        {
            _taskbar.Close(); // restores the native taskbar
        }

        // Volume & brightness (event-driven; the HUD setting only controls whether the island shows it)
        if (previous is null) Levels.Start();
        if (previous is null || previous.Hud.BrightnessUpHotkey != Config.Hud.BrightnessUpHotkey || previous.Hud.BrightnessDownHotkey != Config.Hud.BrightnessDownHotkey || previous.Hud.Enabled != Config.Hud.Enabled)
        {
            _hotkeys.Unregister(_brightUpId);
            _hotkeys.Unregister(_brightDownId);
            _brightUpId = _brightDownId = null;
            if (Config.Hud.Enabled)
            {
                _brightUpId = _hotkeys.Register(Config.Hud.BrightnessUpHotkey, () => Levels.StepBrightness(+10));
                _brightDownId = _hotkeys.Register(Config.Hud.BrightnessDownHotkey, () => Levels.StepBrightness(-10));
            }
        }

        // Video wallpaper
        var wantWallpaper = Config.Wallpaper.Enabled && File.Exists(Config.Wallpaper.Path);
        if (wantWallpaper && _wallpaper is null)
        {
            _wallpaper = new WallpaperWindow(this, Config.Wallpaper.Path);
            _wallpaper.FormClosed += (_, _) => _wallpaper = null;
            _wallpaper.Show();
        }
        else if (wantWallpaper && previous is not null && previous.Wallpaper.Path != Config.Wallpaper.Path) _wallpaper!.SetSource(Config.Wallpaper.Path);
        else if (!wantWallpaper && _wallpaper is not null) _wallpaper.Close();
        if (wantWallpaper != _wallpaperUsesDetector)
        {
            _wallpaperUsesDetector = wantWallpaper;
            if (wantWallpaper) Fullscreen.Acquire(); else Fullscreen.Release();
        }
        UpdateWallpaperPlayback();

        // Desktop clock
        if (Config.DeskClock.Enabled && _clock is null)
        {
            _clock = new DeskClockWindow(this);
            _clock.FormClosed += (_, _) => _clock = null;
            _clock.Show();
        }
        else if (!Config.DeskClock.Enabled && _clock is not null) _clock.Close();

        // Appearance material: re-register the before-first-paint script; open views switch live from the config event.
        if (previous is not null && previous.AppearanceMaterial != Config.AppearanceMaterial)
            WebHost.SetMaterial(Config.AppearanceMaterial, Hub.Views);
        if (previous is not null && (previous.AppearanceMaterial != Config.AppearanceMaterial || previous.Notch.LiveGlass != Config.Notch.LiveGlass))
            Notch?.ApplyLiveGlass();

        // Tiles removed from config (e.g. "Return all to island" in Settings) close here.
        if (previous is not null) SyncTiles();

        // Island shortcuts: open/close, hide, play/pause
        var n = Config.Notch;
        if (previous is null || previous.Notch.ToggleHotkey != n.ToggleHotkey || previous.Notch.HideHotkey != n.HideHotkey || previous.Notch.PlayPauseHotkey != n.PlayPauseHotkey)
        {
            foreach (var id in _islandKeys) _hotkeys.Unregister(id);
            _islandKeys.Clear();
            var taken = new List<string>();
            void Bind(string combo, Action a)
            {
                if (string.IsNullOrWhiteSpace(combo)) return;
                if (_hotkeys.Register(combo, a) is int id) _islandKeys.Add(id); else taken.Add(combo);
            }
            Bind(n.ToggleHotkey, () => Notch?.ToggleOpen());
            Bind(n.HideHotkey, () => Notch?.ToggleHidden());
            Bind(n.PlayPauseHotkey, () => _ = Media.PlayPause());
            if (taken.Count > 0) _tray.ShowBalloonTip(4000, "PulseNotch", $"{string.Join(", ", taken)} {(taken.Count == 1 ? "is" : "are")} taken by another app. Pick another shortcut in Settings.", ToolTipIcon.Warning);
        }

        // Live readings for the pill's resting face
        Stats.Configure(n.RestingFace, Config.Widgets.Items.Any(w => w.Kind is "pcstats" or "battery" or "uptime"));
        Media.SetHiddenApps(Config.Media.HiddenApps);

        // System-wide alerts: local API (scripts, agent hooks), apps asking for attention, finished downloads.
        var al = Config.Alerts;
        if (previous is null || previous.Alerts.ApiPort != al.ApiPort)
        {
            _api ??= new PulseNotch.Alerts.LoopbackApi(Alerts);
            _api.Start(al.ApiPort);
            Hub.State.AlertApiPort = _api.Current?.Port ?? 0;
        }
        _attention ??= new PulseNotch.Alerts.AttentionWatcher(Alerts);
        _attention.SetEnabled(al.Enabled && al.Attention);
        _folders ??= new PulseNotch.Alerts.FolderWatcher(Alerts);
        if (previous is null || previous.Alerts.Downloads != al.Downloads || previous.Alerts.Enabled != al.Enabled
            || !previous.Alerts.WatchFolders.SequenceEqual(al.WatchFolders))
            _folders.Configure(al.Enabled && al.Downloads, al.Enabled ? al.WatchFolders : Array.Empty<string>());

        // Placement and capture
        if (previous is not null && (previous.Notch.Position != n.Position || previous.Notch.Monitor != n.Monitor))
            Notch?.Redock();
        if (previous is not null && (previous.Notch.HideFromCapture != n.HideFromCapture || previous.Notch.Blur != n.Blur || previous.Notch.GlassEngine != n.GlassEngine))
            Notch?.ApplyLiveGlass();

        // Notch visibility
        if (Notch is not null && previous is not null && previous.Notch.Enabled != Config.Notch.Enabled)
        {
            if (Config.Notch.Enabled) Notch.Show(); else Notch.Hide();
        }
    }

    public void ApplyConfig(string json)
    {
        var next = JsonSerializer.Deserialize<AppConfig>(json, Json.Options);
        if (next is null) return;
        next.RenderMode = Config.RenderMode; // not user-editable from the UI
        next.Normalize();
        var previous = Config;
        Config = next;
        Hub.State.Config = next;
        try { ConfigStore.Save(next); } catch (Exception ex) { Log.Error("Saving config failed", ex); }
        _ = ApplyServices(previous);
        Hub.Publish("config", next);
    }

    /// <summary>The card's current tab, so it reopens there (even after a restart). Saved quietly a moment later.</summary>
    public void SetLastTab(string id)
    {
        if (!Config.Notch.RememberTab || Config.Notch.LastTab == id || !AppConfig.TabIds.Contains(id)) return;
        Config.Notch.LastTab = id;
        _saveSoon ??= new System.Windows.Forms.Timer { Interval = 1500 };
        _saveSoon.Stop();
        _saveSoon.Tick -= SaveSoonTick;
        _saveSoon.Tick += SaveSoonTick;
        _saveSoon.Start();
    }

    private void SaveSoonTick(object? sender, EventArgs e)
    {
        _saveSoon!.Stop();
        try { ConfigStore.Save(Config); } catch (Exception ex) { Log.Error("Saving config failed", ex); }
    }

    /// <summary>Screens for the Settings picker: device name, a readable label, and whether it's the primary.</summary>
    public object[] ListScreens() => Screen.AllScreens.Select((s, i) => (object)new
    {
        id = s.DeviceName,
        label = $"Screen {i + 1}{(s.Primary ? " (main)" : "")} · {s.Bounds.Width}×{s.Bounds.Height}",
        primary = s.Primary,
    }).ToArray();

    public bool SetStartWithWindows(bool enabled)
    {
        var registered = StartupRegistration.Set(enabled);
        Hub.State.StartupRegistered = registered;
        if (Config.StartWithWindows != registered || !Config.FirstRunPromptShown)
        {
            Config.StartWithWindows = registered;
            Config.FirstRunPromptShown = true;
            ConfigStore.Save(Config);
            Hub.Publish("config", Config);
        }
        Hub.Publish("startup", new { registered });
        return registered;
    }

    public void ExcludeClipboardProcess(string process)
    {
        if (!Config.Clipboard.ExcludedProcesses.Contains(process, StringComparer.OrdinalIgnoreCase))
        {
            var next = Config.Clone();
            next.Clipboard.ExcludedProcesses.Add(process);
            ApplyConfig(JsonSerializer.Serialize(next, Json.Options));
        }
        Clipboard.ForgetProcess(process);
    }

    public void BeginShelfDragOut(string id)
    {
        // Return to JS first, then run the (modal) OS drag while the button is still held.
        if (Notch is null) return;
        Notch.BeginInvoke(new Action(() => Shelf.DragOut(Notch, id)));
    }

    public void OnViewReady(CoreWebView2 view, string kind)
    {
        // Fresh full state for a view that just (re)loaded.
        Hub.State.StartupRegistered = StartupRegistration.IsRegistered();
        Hub.PublishTo(view, "state", Hub.State);
        if (kind == "taskbar") TaskbarApps.Refresh();
    }

    // ---------------- v2: wallpaper ----------------

    private void UpdateWallpaperPlayback() => _wallpaper?.SetPlaying(!_sessionLocked && Fullscreen.Current is null);

    public string PickWallpaperFile()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "Choose a video wallpaper",
            Filter = "Videos (*.mp4;*.webm;*.mov;*.m4v)|*.mp4;*.webm;*.mov;*.m4v|All files (*.*)|*.*",
            CheckFileExists = true,
        };
        var owner = (IWin32Window?)_settings ?? Notch;
        return dlg.ShowDialog(owner) == DialogResult.OK ? dlg.FileName : "";
    }

    public void OnExplorerRestarted()
    {
        _wallpaper?.Place();
        _clock?.Place();
    }

    // ---------------- v2: detachable tiles ----------------

    /// <summary>Opens/closes tile windows so they match Config.DetachedTiles.</summary>
    private void SyncTiles()
    {
        foreach (var module in _tiles.Keys.ToList())
            if (Config.DetachedTiles.All(t => t.Module != module)) { var w = _tiles[module]; _tiles.Remove(module); w.Close(); }
        foreach (var t in Config.DetachedTiles)
            if (!_tiles.ContainsKey(t.Module)) OpenTile(t.Module, new Point(t.X, t.Y));
    }

    private void OpenTile(string module, Point pos)
    {
        // Keep it on a visible screen even if monitors changed since it was saved.
        var screen = Screen.FromPoint(pos).WorkingArea;
        pos = new Point(Math.Clamp(pos.X, screen.Left, Math.Max(screen.Left, screen.Right - 120)), Math.Clamp(pos.Y, screen.Top, Math.Max(screen.Top, screen.Bottom - 60)));
        var w = new TileWindow(this, module, pos);
        w.FormClosed += (_, _) => { if (_tiles.TryGetValue(module, out var cur) && cur == w) _tiles.Remove(module); };
        _tiles[module] = w;
        w.Show();
    }

    public void DetachTile(string module)
    {
        if (!Config.IsTileModule(module) || _tiles.ContainsKey(module)) return;
        Win32.GetCursorPos(out var c);
        var scale = DesktopLayer.Primary().scale;
        var size = TileWindow.Sizes[module];
        var pos = new Point(c.X - (int)(size.Width * scale / 2), c.Y - (int)(20 * scale));
        var next = Config.Clone();
        next.DetachedTiles.Add(new AppConfig.DetachedTile { Module = module, X = pos.X, Y = pos.Y });
        ApplyConfig(JsonSerializer.Serialize(next, Json.Options)); // persists + SyncTiles opens it
    }

    public void AttachTile(string module)
    {
        var next = Config.Clone();
        next.DetachedTiles.RemoveAll(t => t.Module == module);
        ApplyConfig(JsonSerializer.Serialize(next, Json.Options)); // persists + SyncTiles closes it
    }

    public void BeginTileMove(string module)
    {
        // Return to JS first, then run the system move loop while the button is still held.
        if (_tiles.TryGetValue(module, out var w)) w.BeginInvoke(new Action(w.BeginMove));
    }

    public void OnTileMoved(TileWindow w)
    {
        // Dropped onto the island: fold it back in. Otherwise remember where it now lives.
        var tile = w.Bounds;
        var center = new Point(tile.Left + tile.Width / 2, tile.Top + Math.Min(tile.Height / 2, 40));
        var island = Notch?.ScreenBounds ?? Rectangle.Empty;
        island.Inflate(24, 24);
        if (island.Contains(center) || island.Contains(new Point(tile.Left + tile.Width / 2, tile.Top)))
        {
            AttachTile(w.Module);
            return;
        }
        var next = Config.Clone();
        var entry = next.DetachedTiles.FirstOrDefault(t => t.Module == w.Module);
        if (entry is null) return;
        entry.X = tile.Left;
        entry.Y = tile.Top;
        ApplyConfig(JsonSerializer.Serialize(next, Json.Options));
    }

    public void ShowSettings()
    {
        if (_settings is { IsDisposed: false })
        {
            if (_settings.WindowState == FormWindowState.Minimized) _settings.WindowState = FormWindowState.Normal;
            _settings.Activate();
            return;
        }
        _settings = new SettingsWindow(this);
        _settings.FormClosed += (_, _) => _settings = null;
        _settings.Show();
        _settings.Activate();
    }

    private bool _quitting;
    public void Quit()
    {
        if (_quitting) return;
        _quitting = true;
        try
        {
            _taskbar?.Close();
            TaskbarWindow.RestoreNativeTaskbar();
            _settings?.Close();
            Phone.Dispose();
            _lan.Dispose();
            Data.Flush();
            _api?.Dispose();
            _attention?.Dispose();
            _folders?.Dispose();
            Reminders.Dispose();
            Stats.Dispose();
            foreach (var t in _tiles.Values.ToList()) t.Close();
            _wallpaper?.Close();
            _clock?.Close();
            Levels.Dispose();
            Game.Dispose();
            Fullscreen.Dispose();
            TaskbarApps.Dispose();
            Notifications.Dispose();
            Media.Dispose();
            Mic.Dispose();
            Clipboard.Dispose();
            _hotkeys.Dispose();
            _tray.Visible = false;
            _tray.Dispose();
            Notch?.Close();
        }
        catch (Exception ex) { Log.Error("Shutdown error", ex); }
        ExitThread();
    }
}
