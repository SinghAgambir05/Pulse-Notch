using LibreHardwareMonitor.Hardware;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Session;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>
/// Fullscreen game strip.
///  • Detection: the shared FullscreenDetector, filtered to games (not shell/browser/player unless a rule says so).
///  • CPU: GetSystemTimes deltas. RAM: GlobalMemoryStatusEx. GPU: LibreHardwareMonitorLib (GPU only;
///    CPU/motherboard sensors stay off so no kernel driver is loaded).
///  • FPS: ETW Present events (DXGI Present_Start id 42, D3D9 Present_Start id 1) for the game's PID.
///    No hooking or injection into the game. Real-time ETW sessions need administrator rights;
///    without them FPS reports null with reason "needs-admin".
/// Metrics are sampled at 1 Hz only while a game is active.
/// </summary>
public sealed class GameService : IDisposable
{
    private static readonly Guid DxgiProvider = new("CA11C036-0102-4A2D-A6AD-F03CFED5D3C9");
    private static readonly Guid D3D9Provider = new("783ACA0A-790E-4D7F-8451-AA850511C6B9");
    private const string SessionName = "PulseNotch-FPS";

    private static readonly HashSet<string> NotGames = new(StringComparer.OrdinalIgnoreCase)
    {
        "explorer.exe", "msedge.exe", "chrome.exe", "firefox.exe", "brave.exe", "opera.exe", "vivaldi.exe", "arc.exe",
        "vlc.exe", "mpc-hc64.exe", "mpc-be64.exe", "mpv.exe", "potplayermini64.exe", "video.ui.exe", "microsoft.media.player.exe",
        "powerpnt.exe", "applicationframehost.exe", "searchhost.exe", "startmenuexperiencehost.exe", "shellexperiencehost.exe",
        "lockapp.exe", "textinputhost.exe", "msedgewebview2.exe", "obs64.exe", "zoom.exe", "teams.exe", "ms-teams.exe",
        // Music and video players, and desktop apps people fullscreen for reading or work.
        "spotify.exe", "applemusic.exe", "itunes.exe", "foobar2000.exe", "aimp.exe", "musicbee.exe", "wmplayer.exe",
        "tidal.exe", "deezer.exe", "amazon music.exe", "youtube music.exe", "wwahost.exe", "netflix.exe", "plex.exe",
        "kodi.exe", "stremio.exe", "discord.exe", "slack.exe", "claude.exe", "chatgpt.exe", "code.exe", "cursor.exe",
        "antigravity.exe", "notion.exe", "obsidian.exe", "acrobat.exe", "acrord32.exe", "sumatrapdf.exe", "photos.exe",
        "winword.exe", "excel.exe", "onenote.exe", "davinci resolve.exe", "resolve.exe",
    };

    /// <summary>True when this exe is the app currently playing media (Spotify, a video player…): never a game.</summary>
    private readonly Func<string, bool> _isMediaApp;

    private readonly EventHub _hub;
    private readonly FullscreenDetector _fullscreen;
    private AppConfig.GameSection _cfg = new();
    private readonly System.Windows.Forms.Timer _sample = new() { Interval = 1000 };
    private bool _started;

    private uint _gamePid;
    private string _gameExe = "";
    private ulong _lastIdle, _lastTotal;
    private Computer? _lhm;
    private bool _lhmFailed;

    private TraceEventSession? _etw;
    private long _presents;
    private DateTime _lastPresentAt;
    private bool _etwFailed;
    private readonly bool _isAdmin;

    public GameService(EventHub hub, FullscreenDetector fullscreen, bool isAdmin, Func<string, bool>? isMediaApp = null)
    {
        _isMediaApp = isMediaApp ?? (_ => false);
        _hub = hub;
        _fullscreen = fullscreen;
        _isAdmin = isAdmin;
        _sample.Tick += (_, _) => Sample();
    }

    public void Configure(AppConfig.GameSection cfg)
    {
        _cfg = cfg;
        if (_gamePid != 0) Publish(fullRefresh: false);
    }

    public void Start()
    {
        if (_started) return;
        _started = true;
        _fullscreen.Changed += OnFullscreen;
        _fullscreen.Acquire();
        OnFullscreen(_fullscreen.Current);
    }

    public void Stop()
    {
        if (_started)
        {
            _started = false;
            _fullscreen.Changed -= OnFullscreen;
            _fullscreen.Release();
        }
        EndGame();
    }

    /// <summary>Fullscreen detection is shared (FullscreenDetector); the game strip adds its own filter:
    /// browsers, video players and shell apps don't count unless a per-game rule names them.</summary>
    private void OnFullscreen(FullscreenDetector.Info? info)
    {
        if (info is null) { EndGame(); return; }
        var rule = _cfg.Rules.FirstOrDefault(r => r.Process.Equals(info.Exe, StringComparison.OrdinalIgnoreCase));
        // "Not a game" rule, a known non-game, or the app that's playing media: fullscreen video/music isn't a game.
        if (rule?.Mode == "none" || (rule is null && (NotGames.Contains(info.Exe) || _isMediaApp(info.Exe)))) { EndGame(); return; }
        if (info.Pid == _gamePid) return;
        BeginGame(info.Pid, info.Exe);
    }

    private void BeginGame(uint pid, string exe)
    {
        _gamePid = pid;
        _gameExe = exe;
        Interlocked.Exchange(ref _presents, 0);
        _lastPresentAt = DateTime.MinValue;
        Win32.GetSystemTimes(out var idle, out var kernel, out var user);
        _lastIdle = idle.Value;
        _lastTotal = kernel.Value + user.Value;
        StartEtw();
        _sample.Start();
        Log.Info($"Game strip on for {exe} ({pid})");
        Publish(fullRefresh: true);
    }

    private void EndGame()
    {
        if (_gamePid == 0 && !_hub.State.Game.Active) return;
        _gamePid = 0;
        _gameExe = "";
        _sample.Stop();
        StopEtw();
        _hub.State.Game = GameState.Inactive;
        _hub.Publish("game", _hub.State.Game);
    }

    private string ModeFor(string exe) =>
        _cfg.Rules.FirstOrDefault(r => r.Process.Equals(exe, StringComparison.OrdinalIgnoreCase))?.Mode ?? _cfg.DefaultMode;

    private double? _cpu, _gpu, _ramUsed, _ramTotal, _fps;
    private string? _fpsReason;

    private void Sample()
    {
        if (_gamePid == 0) return;
        // CPU
        if (Win32.GetSystemTimes(out var idle, out var kernel, out var user))
        {
            var total = kernel.Value + user.Value;
            var dIdle = idle.Value - _lastIdle;
            var dTotal = total - _lastTotal;
            _lastIdle = idle.Value;
            _lastTotal = total;
            _cpu = dTotal > 0 ? Math.Clamp(100.0 * (1.0 - (double)dIdle / dTotal), 0, 100) : null;
        }
        // RAM
        var mem = new Win32.MEMORYSTATUSEX();
        if (Win32.GlobalMemoryStatusEx(mem))
        {
            _ramTotal = mem.ullTotalPhys / 1073741824.0;
            _ramUsed = (mem.ullTotalPhys - mem.ullAvailPhys) / 1073741824.0;
        }
        // GPU
        _gpu = ReadGpu();
        // FPS
        var frames = Interlocked.Exchange(ref _presents, 0);
        if (!_isAdmin || _etwFailed) { _fps = null; _fpsReason = "needs-admin"; }
        else if (frames > 0) { _fps = frames; _fpsReason = null; }
        else { _fps = null; _fpsReason = (DateTime.UtcNow - _lastPresentAt).TotalSeconds > 3 ? "no-present" : _fpsReason; }

        Publish(fullRefresh: false);
    }

    private void Publish(bool fullRefresh)
    {
        if (_gamePid == 0) return;
        if (fullRefresh) { _fps = null; _fpsReason = _isAdmin ? null : "needs-admin"; }
        _hub.State.Game = new GameState(true, _gameExe, ModeFor(_gameExe), _fps, _fpsReason, _cpu, _gpu, _ramUsed, _ramTotal);
        _hub.Publish("game", _hub.State.Game);
    }

    private double? ReadGpu()
    {
        if (_lhmFailed) return null;
        try
        {
            if (_lhm is null)
            {
                _lhm = new Computer { IsGpuEnabled = true };
                _lhm.Open();
            }
            double? best = null;
            var ordered = _lhm.Hardware.OrderBy(h => h.HardwareType == HardwareType.GpuIntel ? 1 : 0);
            foreach (var hw in ordered)
            {
                hw.Update();
                var load = hw.Sensors.FirstOrDefault(s => s.SensorType == SensorType.Load && s.Name == "GPU Core")
                           ?? hw.Sensors.FirstOrDefault(s => s.SensorType == SensorType.Load && s.Name.StartsWith("D3D 3D", StringComparison.Ordinal));
                if (load?.Value is float v) { best = v; break; }
            }
            return best;
        }
        catch (Exception ex)
        {
            Log.Warn($"GPU sensors unavailable: {ex.Message}");
            _lhmFailed = true;
            return null;
        }
    }

    private void StartEtw()
    {
        if (!_isAdmin || _etw is not null) return;
        try
        {
            if (TraceEventSession.GetActiveSessionNames().Contains(SessionName))
                using (var stale = new TraceEventSession(SessionName, TraceEventSessionOptions.Attach)) stale.Stop();

            var session = new TraceEventSession(SessionName) { StopOnDispose = true };
            session.EnableProvider(DxgiProvider, TraceEventLevel.Informational);
            session.EnableProvider(D3D9Provider, TraceEventLevel.Informational);
            var pid = (int)_gamePid;
            session.Source.AllEvents += data =>
            {
                if (data.ProcessID != pid) return;
                var id = (int)data.ID;
                if ((data.ProviderGuid == DxgiProvider && id == 42) || (data.ProviderGuid == D3D9Provider && id == 1))
                {
                    Interlocked.Increment(ref _presents);
                    _lastPresentAt = DateTime.UtcNow;
                }
            };
            _etw = session;
            var t = new Thread(() =>
            {
                try { session.Source.Process(); }
                catch (Exception ex) { Log.Warn($"ETW processing stopped: {ex.Message}"); }
            }) { IsBackground = true, Name = "PulseNotch ETW" };
            t.Start();
        }
        catch (Exception ex)
        {
            Log.Warn($"ETW FPS session failed: {ex.Message}");
            _etwFailed = true;
            StopEtw();
        }
    }

    private void StopEtw()
    {
        try { _etw?.Dispose(); } catch { }
        _etw = null;
    }

    public void Dispose()
    {
        Stop();
        _sample.Dispose();
        try { _lhm?.Close(); } catch { }
    }
}
