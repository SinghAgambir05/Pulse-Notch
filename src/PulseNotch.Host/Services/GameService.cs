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
    // Present timestamps (ms, from the event itself). Real-time ETW hands events over in bursts, about once
    // a second, so counting arrivals per timer tick swings wildly (0, 40, 200…). The event's own timestamp
    // says when the game presented, so the rate is measured over the frames' real spacing instead.
    private readonly List<double> _presentTimes = new();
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
        if (_gamePid != 0) { Publish(fullRefresh: false); ActiveChanged?.Invoke(true, ModeFor(_gameExe)); }
    }

    public void Start()
    {
        if (_started) return;
        _started = true;
        _fullscreen.Changed += OnFullscreen;
        _fullscreen.OwnForeground += OnOwnForeground;
        _fullscreen.Acquire();
        OnFullscreen(_fullscreen.Current);
    }

    public void Stop()
    {
        if (_started)
        {
            _started = false;
            _fullscreen.Changed -= OnFullscreen;
            _fullscreen.OwnForeground -= OnOwnForeground;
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

    /// <summary>When a click on the island was the user's, it may keep focus; otherwise PulseNotch never keeps it.</summary>
    public static DateTime LastIslandClickUtc;

    /// <summary>
    /// A PulseNotch window became the foreground window while a game is running. Windows (and the NVIDIA
    /// driver's "Background Application Max Frame Rate") then treat the game as a background app and cap it.
    /// Unless the user just clicked the island, give focus straight back to the game.
    /// </summary>
    private void OnOwnForeground(IntPtr own)
    {
        var game = _fullscreen.Current;
        if (game is null || _gamePid == 0) return;
        if ((DateTime.UtcNow - LastIslandClickUtc).TotalSeconds < 2) return;
        var ok = Win32.SetForegroundWindow(game.Hwnd);
        if ((DateTime.UtcNow - _lastFocusLog).TotalSeconds > 10)
        {
            _lastFocusLog = DateTime.UtcNow;
            Log.Warn($"PulseNotch window ({Win32.ClassName(own)}) took focus during {game.Exe}; gave it back: {ok}");
        }
    }
    private DateTime _lastFocusLog;

    /// <summary>Game on/off and its strip mode ("full", "slim", "hidden"), for the island window.</summary>
    public event Action<bool, string>? ActiveChanged;

    private void BeginGame(uint pid, string exe)
    {
        _gamePid = pid;
        _gameExe = exe;
        lock (_presentTimes) _presentTimes.Clear();
        _lastPresentAt = DateTime.MinValue;
        Win32.GetSystemTimes(out var idle, out var kernel, out var user);
        _lastIdle = idle.Value;
        _lastTotal = kernel.Value + user.Value;
        StartEtw();
        _sample.Start();
        Log.Info($"Game strip on for {exe} ({pid})");
        Publish(fullRefresh: true);
        ActiveChanged?.Invoke(true, ModeFor(exe));
    }

    private void EndGame()
    {
        if (_gamePid == 0 && !_hub.State.Game.Active) return;
        // Say what took the screen, so focus problems show up in the log.
        var fg = Win32.GetForegroundWindow();
        Win32.GetWindowThreadProcessId(fg, out var fgPid);
        Log.Info($"Game strip off for {_gameExe} (foreground now {Path.GetFileName(Win32.ProcessPath(fgPid) ?? "?")} / {Win32.ClassName(fg)})");
        _gamePid = 0;
        _gameExe = "";
        _sample.Stop();
        StopEtw();
        _hub.State.Game = GameState.Inactive;
        _hub.Publish("game", _hub.State.Game);
        ActiveChanged?.Invoke(false, "");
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
        // GPU load and temperatures (worker thread; the values land on the next tick)
        ReadSensorsInBackground();
        // FPS
        double? measured;
        lock (_presentTimes) measured = FpsFromPresents(_presentTimes);
        if (!_isAdmin || _etwFailed) { _fps = null; _fpsReason = "needs-admin"; }
        else if ((DateTime.UtcNow - _lastPresentAt).TotalSeconds > 3) { _fps = null; _fpsReason = "no-present"; }
        else if (measured is not null) { _fps = Math.Round(measured.Value); _fpsReason = null; }

        // Diagnostics: a line every 5 s so frame-rate problems can be matched to what PulseNotch was doing.
        if (++_samples % 5 == 0)
        {
            var fg = Win32.GetForegroundWindow();
            Win32.GetWindowThreadProcessId(fg, out var fgPid);
            Log.Info($"Game {_gameExe}: {(_fps is null ? _fpsReason ?? "no fps" : $"{_fps:0} fps")}, game has focus: {fgPid == _gamePid}, CPU {_cpuTemp?.ToString() ?? "-"}°C, GPU {_gpuTemp?.ToString() ?? "-"}°C");
        }
        Publish(fullRefresh: false);
    }
    private int _samples;

    /// <summary>
    /// Frames per second over the last second of presents, from their timestamps (ms, ascending):
    /// (frames − 1) ÷ time between the first and last of them. Null until there are two frames.
    /// </summary>
    public static double? FpsFromPresents(IReadOnlyList<double> times)
    {
        if (times.Count < 2) return null;
        var last = times[^1];
        var i = times.Count - 1;
        while (i > 0 && times[i - 1] >= last - 1000) i--;
        var span = last - times[i];
        var frames = times.Count - 1 - i;
        if (frames < 1 || span <= 0) return null;
        return frames * 1000.0 / span;
    }

    private void Publish(bool fullRefresh)
    {
        if (_gamePid == 0) return;
        if (fullRefresh) { _fps = null; _fpsReason = _isAdmin ? null : "needs-admin"; }
        _hub.State.Game = new GameState(true, _gameExe, ModeFor(_gameExe), _fps, _fpsReason, _cpu, _gpu, _ramUsed, _ramTotal, _cpuTemp, _gpuTemp, _cpuTempSource);
        _hub.Publish("game", _hub.State.Game);
    }

    // Sensors (GPU load, GPU and CPU temperature) are read on a worker thread: opening LibreHardwareMonitor
    // and updating the CPU can take a moment, and the UI thread must never wait on it.
    private double? _gpuTemp, _cpuTemp;
    private string? _cpuTempSource;
    private int _fallbackTick;
    private int _sensorBusy;
    private bool _cpuTempMissingLogged;

    private void ReadSensorsInBackground()
    {
        if (_lhmFailed || Interlocked.Exchange(ref _sensorBusy, 1) == 1) return;
        Task.Run(() =>
        {
            try { ReadSensors(); }
            finally { Interlocked.Exchange(ref _sensorBusy, 0); }
        });
    }

    private void ReadSensors()
    {
        try
        {
            var lhm = _lhm;
            if (lhm is null)
            {
                // CPU temperatures need the PawnIO driver (installed by tools like LibreHardwareMonitor and
                // Fan Control, or by Settings › Game strip › Set up). Without it, CpuTempFallback is used.
                lhm = new Computer { IsGpuEnabled = true, IsCpuEnabled = true };
                lhm.Open();
                _lhm = lhm;
            }
            double? load = null, gpuTemp = null, cpuTemp = null;
            // Discrete GPUs first: that's the one the game runs on.
            foreach (var hw in lhm.Hardware.Where(IsGpu).OrderBy(h => h.HardwareType == HardwareType.GpuIntel ? 1 : 0))
            {
                hw.Update();
                var l = hw.Sensors.FirstOrDefault(s => s.SensorType == SensorType.Load && s.Name == "GPU Core")
                        ?? hw.Sensors.FirstOrDefault(s => s.SensorType == SensorType.Load && s.Name.StartsWith("D3D 3D", StringComparison.Ordinal));
                var t = Temp(hw, "GPU Core", "GPU Hot Spot");
                if (l?.Value is null && t is null) continue;
                load = l?.Value;
                gpuTemp = t;
                break;
            }
            foreach (var hw in lhm.Hardware.Where(h => h.HardwareType == HardwareType.Cpu))
            {
                hw.Update();
                // Intel: "CPU Package"; AMD: "Core (Tctl/Tdie)"; else the hottest core.
                cpuTemp = Temp(hw, "CPU Package", "Core (Tctl/Tdie)", "Core (Tctl)", "Core Max", "Core Average")
                          ?? hw.Sensors.Where(s => s.SensorType == SensorType.Temperature && s.Value is > 0).Select(s => (double?)s.Value).Max();
                if (cpuTemp is not null) break;
            }
            string? source = cpuTemp is null ? null : "sensor";
            if (cpuTemp is null && _fallbackTick++ % 2 == 0)
            {
                // No PawnIO driver: HWiNFO's shared memory if it's running, else the ACPI thermal zone.
                (cpuTemp, source) = CpuTempFallback.Read();
            }
            else if (cpuTemp is null) { cpuTemp = _cpuTemp; source = _cpuTempSource; } // keep last fallback reading between polls
            if (cpuTemp is null && !_cpuTempMissingLogged)
            {
                _cpuTempMissingLogged = true;
                Log.Info("CPU temperature unavailable: no PawnIO driver, HWiNFO shared memory or ACPI thermal zone");
            }
            else if (source is not null && source != _cpuTempSource) Log.Info($"CPU temperature from {source}");
            _gpu = load;
            _gpuTemp = gpuTemp;
            _cpuTemp = cpuTemp;
            _cpuTempSource = source;
        }
        catch (Exception ex)
        {
            Log.Warn($"Hardware sensors unavailable: {ex.Message}");
            _lhmFailed = true;
        }
    }

    /// <summary>
    /// One-click CPU temperature: installs the PawnIO driver (signed, the one LibreHardwareMonitor uses) with
    /// winget in a visible window, only when the user presses the button. Sensors reopen when it finishes.
    /// </summary>
    public string SetUpCpuTemperature()
    {
        try
        {
            var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = "winget",
                Arguments = "install --id namazso.PawnIO -e --source winget",
                UseShellExecute = true,
            });
            if (p is null) return "Couldn't start winget.";
            p.EnableRaisingEvents = true;
            p.Exited += (_, _) =>
            {
                Log.Info($"PawnIO install finished (exit {p.ExitCode})");
                ResetSensors();
            };
            Log.Info("PawnIO install started (winget)");
            return "started";
        }
        catch (Exception ex)
        {
            Log.Warn($"PawnIO install couldn't start: {ex.Message}");
            return "winget isn't available. Install PawnIO from pawnio.eu, then restart PulseNotch.";
        }
    }

    /// <summary>Reopen the hardware sensors (after a driver install), so the CPU temperature can appear.</summary>
    public void ResetSensors()
    {
        var old = Interlocked.Exchange(ref _lhm, null);
        try { old?.Close(); } catch { }
        _lhmFailed = false;
        _cpuTempMissingLogged = false;
    }

    private static bool IsGpu(IHardware h) => h.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel;

    private static double? Temp(IHardware hw, params string[] names)
    {
        foreach (var n in names)
        {
            var s = hw.Sensors.FirstOrDefault(x => x.SensorType == SensorType.Temperature && x.Name == n);
            if (s?.Value is float v && v > 0 && v < 150) return Math.Round(v);
        }
        return null;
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
                    var ts = data.TimeStampRelativeMSec;
                    lock (_presentTimes)
                    {
                        _presentTimes.Add(ts);
                        // Keep the last 2 s of frames.
                        var cut = 0;
                        while (cut < _presentTimes.Count && _presentTimes[cut] < ts - 2000) cut++;
                        if (cut > 0) _presentTimes.RemoveRange(0, cut);
                    }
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
