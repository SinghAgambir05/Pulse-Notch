using System.Drawing;
using System.Drawing.Imaging;
using PulseNotch.Bridge;
using PulseNotch.Config;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace PulseNotch.Services;

/// <summary>
/// Now playing via GlobalSystemMediaTransportControlsSessionManager (any app or browser tab that
/// reports to Windows' media overlay). Event-driven: no polling.
/// </summary>
public sealed class MediaService : IDisposable
{
    private readonly EventHub _hub;
    private GlobalSystemMediaTransportControlsSessionManager? _manager;
    private GlobalSystemMediaTransportControlsSession? _session;
    private int _refreshQueued;
    public bool Enabled { get; private set; }

    public MediaService(EventHub hub) => _hub = hub;

    public async Task StartAsync()
    {
        if (Enabled) return;
        Enabled = true;
        try
        {
            _manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            _manager.CurrentSessionChanged += OnSessionChanged;
            _manager.SessionsChanged += OnSessionsChanged;
            Attach(Pick());
            await RefreshAsync();
        }
        catch (Exception ex)
        {
            Log.Error("Media controls unavailable", ex);
        }
    }

    public void Stop()
    {
        Enabled = false;
        if (_manager is not null)
        {
            _manager.CurrentSessionChanged -= OnSessionChanged;
            _manager.SessionsChanged -= OnSessionsChanged;
        }
        Attach(null);
        _manager = null;
        Ui.Post(() => { _hub.State.Media = null; _hub.Publish("media", null); });
    }

    private void OnSessionChanged(GlobalSystemMediaTransportControlsSessionManager sender, CurrentSessionChangedEventArgs args)
    {
        Attach(Pick());
        QueueRefresh();
    }

    private void OnSessionsChanged(GlobalSystemMediaTransportControlsSessionManager sender, SessionsChangedEventArgs args)
    {
        Attach(Pick());
        QueueRefresh();
    }

    // ---- which app's media to show ----
    private HashSet<string> _hidden = new(StringComparer.OrdinalIgnoreCase);
    private readonly SortedSet<string> _seen = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Apps the user chose not to show. The island falls back to another app that's playing.</summary>
    public void SetHiddenApps(IEnumerable<string> names)
    {
        _hidden = new HashSet<string>(names, StringComparer.OrdinalIgnoreCase);
        if (_manager is null) return;
        Attach(Pick());
        QueueRefresh();
    }

    /// <summary>Windows' current session unless its app is hidden; otherwise a playing session from an allowed app.</summary>
    private GlobalSystemMediaTransportControlsSession? Pick()
    {
        if (_manager is null) return null;
        IReadOnlyList<GlobalSystemMediaTransportControlsSession> all;
        try { all = _manager.GetSessions(); } catch { all = Array.Empty<GlobalSystemMediaTransportControlsSession>(); }
        var before = _seen.Count;
        foreach (var s in all) _seen.Add(AppName(s.SourceAppUserModelId));
        if (_seen.Count != before)
        {
            var apps = _seen.ToList();
            Ui.Post(() => { _hub.State.MediaApps = apps; _hub.Publish("mediaApps", apps); });
        }
        if (_pinned is not null)
        {
            var pin = all.FirstOrDefault(x => x.SourceAppUserModelId == _pinned);
            if (pin is not null) return pin;
            _pinned = null; // that app closed its session
        }
        var cur = _manager.GetCurrentSession();
        // Prefer whatever is actually playing over Windows' "current" (which can be a paused tab).
        var curPlaying = false;
        try { curPlaying = cur?.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; } catch { }
        if (cur is not null && curPlaying && !_hidden.Contains(AppName(cur.SourceAppUserModelId))) return cur;
        var playingOther = all.FirstOrDefault(x =>
        {
            if (_hidden.Contains(AppName(x.SourceAppUserModelId))) return false;
            try { return x.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; } catch { return false; }
        });
        if (playingOther is not null) return playingOther;
        if (cur is not null && !_hidden.Contains(AppName(cur.SourceAppUserModelId))) return cur;
        var allowed = all.Where(s => !_hidden.Contains(AppName(s.SourceAppUserModelId))).ToList();
        return allowed.FirstOrDefault(s =>
        {
            try { return s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; }
            catch { return false; }
        }) ?? allowed.FirstOrDefault();
    }

    private readonly object _attachLock = new();
    private void Attach(GlobalSystemMediaTransportControlsSession? s)
    {
        lock (_attachLock) AttachLocked(s);
    }

    private void AttachLocked(GlobalSystemMediaTransportControlsSession? s)
    {
        if (ReferenceEquals(s, _session)) return;
        if (_session is not null)
        {
            _session.MediaPropertiesChanged -= OnMediaProps;
            _session.PlaybackInfoChanged -= OnPlayback;
            _session.TimelinePropertiesChanged -= OnTimeline;
        }
        _session = s;
        if (s is not null)
        {
            s.MediaPropertiesChanged += OnMediaProps;
            s.PlaybackInfoChanged += OnPlayback;
            s.TimelinePropertiesChanged += OnTimeline;
        }
    }

    // Apps often raise this before the new track's metadata is readable; read again a moment later.
    private void OnMediaProps(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs e)
    {
        QueueRefresh();
        _ = Task.Delay(450).ContinueWith(_ => QueueRefresh());
    }
    private void OnPlayback(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs e)
    {
        QueueRefresh();
        // Another app may have started playing: Windows' choice of "current" lags, so re-pick.
        Attach(Pick());
    }
    private void OnTimeline(GlobalSystemMediaTransportControlsSession s, TimelinePropertiesChangedEventArgs e) => QueueRefresh();

    // Coalesce bursts of WinRT events (apps fire 3–5 at once on track change).
    private void QueueRefresh()
    {
        if (Interlocked.Exchange(ref _refreshQueued, 1) == 1) return;
        _ = Task.Delay(60).ContinueWith(async _ =>
        {
            Interlocked.Exchange(ref _refreshQueued, 0);
            await RefreshAsync();
        });
    }

    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly Dictionary<string, (string? Art, string? Accent)> _artCache = new();
    private NowPlaying? _last;

    /// <summary>Is this exe the app whose media session we're showing? (Spotify.exe → AUMID "Spotify.exe".)</summary>
    public bool IsMediaApp(string exe)
    {
        var s = _session;
        if (s is null || string.IsNullOrEmpty(exe)) return false;
        var stem = Path.GetFileNameWithoutExtension(exe);
        try { return s.SourceAppUserModelId.Contains(stem, StringComparison.OrdinalIgnoreCase); }
        catch { return false; }
    }

    /// <summary>
    /// Reads the session and publishes it. Runs one at a time so a slow read (artwork) can never
    /// publish an older snapshot after a newer one.
    /// </summary>
    private async Task RefreshAsync()
    {
        await _gate.WaitAsync();
        try
        {
            var s = _session;
            NowPlaying? np = null;
            if (s is not null && Enabled)
            {
                try
                {
                    var props = await s.TryGetMediaPropertiesAsync();
                    var info = s.GetPlaybackInfo();
                    var tl = s.GetTimelineProperties();
                    var key = $"{s.SourceAppUserModelId}|{props?.Title}|{props?.AlbumTitle}|{props?.Artist}";
                    if (!_artCache.TryGetValue(key, out var art))
                    {
                        art = props?.Thumbnail is { } thumb ? await ReadArtworkAsync(thumb) : (null, null);
                        if (art.Art is not null)
                        {
                            if (_artCache.Count > 24) _artCache.Clear();
                            _artCache[key] = art;
                        }
                    }
                    var duration = (tl.EndTime - tl.StartTime).TotalSeconds;
                    var position = (tl.Position - tl.StartTime).TotalSeconds;
                    var playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                    // Timeline position is a snapshot taken at LastUpdatedTime; the frontend extrapolates.
                    var updatedAt = tl.LastUpdatedTime.Year > 2000 ? Epoch.Of(tl.LastUpdatedTime) : Epoch.Now;
                    // Many apps don't refresh the timeline on pause: carry the extrapolated position over so
                    // the bar doesn't jump back.
                    if (!playing && _last is { IsPlaying: true } prev && prev.Title == props?.Title && prev.UpdatedAt == updatedAt)
                    {
                        position = Math.Min(prev.Duration > 0 ? prev.Duration : double.MaxValue, prev.Position + (Epoch.Now - prev.UpdatedAt) / 1000.0);
                        updatedAt = Epoch.Now;
                    }
                    if (!string.IsNullOrEmpty(props?.Title))
                    {
                        np = new NowPlaying(
                            props!.Title, props.Artist ?? "", props.AlbumTitle ?? "", AppName(s.SourceAppUserModelId), art.Art,
                            playing, Math.Max(0, position), Math.Max(0, duration), updatedAt,
                            info.Controls.IsPlaybackPositionEnabled && duration > 0,
                            info.Controls.IsNextEnabled, info.Controls.IsPreviousEnabled,
                            art.Accent, s.SourceAppUserModelId);
                    }
                }
                catch (Exception ex) { Log.Warn($"Media refresh failed: {ex.Message}"); }
            }
            _last = np;
            var sessions = await ListSessionsAsync();
            Ui.Post(() =>
            {
                _hub.State.Media = np;
                _hub.State.MediaSessions = sessions;
                _hub.Publish("media", np);
                _hub.Publish("mediaSessions", sessions);
            });
        }
        finally { _gate.Release(); }
    }

    private async Task<List<MediaSessionInfo>> ListSessionsAsync()
    {
        var list = new List<MediaSessionInfo>();
        if (_manager is null) return list;
        try
        {
            foreach (var x in _manager.GetSessions())
            {
                if (_hidden.Contains(AppName(x.SourceAppUserModelId))) continue;
                string title = "";
                try { title = (await x.TryGetMediaPropertiesAsync())?.Title ?? ""; } catch { }
                bool playing = false;
                try { playing = x.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; } catch { }
                list.Add(new MediaSessionInfo(x.SourceAppUserModelId, AppName(x.SourceAppUserModelId), title, playing));
            }
        }
        catch { }
        return list;
    }

    // ---- picking a session by hand (when several apps are playing) ----
    private string? _pinned;

    /// <summary>Show this session until it goes away; null returns to Windows' own choice.</summary>
    public void SelectSession(string? id)
    {
        _pinned = string.IsNullOrEmpty(id) ? null : id;
        Attach(Pick());
        QueueRefresh();
    }

    // ---- the player app itself ----
    private static string? ProcessNameFor(string app) => app switch
    {
        "Spotify" => "Spotify",
        "Google Chrome" => "chrome",
        "Microsoft Edge" => "msedge",
        "Firefox" => "firefox",
        "Brave" => "brave",
        "VLC" => "vlc",
        _ => null,
    };

    /// <summary>Bring the playing app's window to the front.</summary>
    public void FocusPlayer()
    {
        var name = _last is null ? null : ProcessNameFor(_last.App) ?? _last.App;
        if (name is null) return;
        try
        {
            var p = System.Diagnostics.Process.GetProcessesByName(name).FirstOrDefault(x => x.MainWindowHandle != IntPtr.Zero);
            if (p is null) return;
            if (Native.Win32.IsIconic(p.MainWindowHandle)) Native.Win32.ShowWindow(p.MainWindowHandle, 9); // SW_RESTORE
            Native.Win32.SetForegroundWindow(p.MainWindowHandle);
        }
        catch (Exception ex) { Log.Warn($"Couldn't focus the player: {ex.Message}"); }
    }

    /// <summary>Change the playing app's own volume (Windows volume mixer) by delta (0–1). Returns the new level.</summary>
    public double? NudgeAppVolume(double delta)
    {
        var name = _last is null ? null : ProcessNameFor(_last.App) ?? _last.App;
        if (name is null) return null;
        try
        {
            using var en = new NAudio.CoreAudioApi.MMDeviceEnumerator();
            using var dev = en.GetDefaultAudioEndpoint(NAudio.CoreAudioApi.DataFlow.Render, NAudio.CoreAudioApi.Role.Multimedia);
            var sessions = dev.AudioSessionManager.Sessions;
            double? level = null;
            for (var i = 0; i < sessions.Count; i++)
            {
                var sc = sessions[i];
                string proc;
                try { proc = System.Diagnostics.Process.GetProcessById((int)sc.GetProcessID).ProcessName; } catch { continue; }
                if (!proc.Equals(name, StringComparison.OrdinalIgnoreCase)) continue;
                var v = Math.Clamp(sc.SimpleAudioVolume.Volume + (float)delta, 0f, 1f);
                sc.SimpleAudioVolume.Volume = v;
                level = v;
            }
            return level;
        }
        catch (Exception ex)
        {
            Log.Warn($"App volume change failed: {ex.Message}");
            return null;
        }
    }

    private static async Task<(string? Art, string? Accent)> ReadArtworkAsync(IRandomAccessStreamReference reference)
    {
        try
        {
            using IRandomAccessStreamWithContentType stream = await reference.OpenReadAsync();
            using var net = stream.AsStream();
            using var ms = new MemoryStream();
            await net.CopyToAsync(ms);
            ms.Position = 0;
            // Downscale to 256px PNG: plenty for 168 DIP art at 1.5× and keeps messages small.
            using var src = Image.FromStream(ms);
            const int max = 256;
            var scale = Math.Min(1.0, (double)max / Math.Max(src.Width, src.Height));
            using var bmp = new Bitmap(Math.Max(1, (int)(src.Width * scale)), Math.Max(1, (int)(src.Height * scale)));
            using (var g = Graphics.FromImage(bmp))
            {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, 0, 0, bmp.Width, bmp.Height);
            }
            using var outMs = new MemoryStream();
            bmp.Save(outMs, ImageFormat.Jpeg);
            return ("data:image/jpeg;base64," + Convert.ToBase64String(outMs.ToArray()), Accent(bmp));
        }
        catch (Exception ex)
        {
            Log.Warn($"Artwork read failed: {ex.Message}");
            return (null, null);
        }
    }

    /// <summary>
    /// The artwork's most vivid colour: sample a 16×16 grid and weight each pixel by saturation and
    /// brightness, so a muddy average never wins. Falls back to the average for greyscale art.
    /// </summary>
    private static string? Accent(Bitmap bmp)
    {
        double bestScore = -1, r0 = 0, g0 = 0, b0 = 0, sr = 0, sg = 0, sb = 0;
        int n = 0;
        for (var y = 0; y < 16; y++)
            for (var x = 0; x < 16; x++)
            {
                var c = bmp.GetPixel(x * (bmp.Width - 1) / 15, y * (bmp.Height - 1) / 15);
                sr += c.R; sg += c.G; sb += c.B; n++;
                var max = Math.Max(c.R, Math.Max(c.G, c.B)) / 255.0;
                var min = Math.Min(c.R, Math.Min(c.G, c.B)) / 255.0;
                var sat = max == 0 ? 0 : (max - min) / max;
                var score = sat * sat * (0.35 + max) * (max > 0.15 ? 1 : 0);
                if (score > bestScore) { bestScore = score; r0 = c.R; g0 = c.G; b0 = c.B; }
            }
        if (bestScore < 0.04) { r0 = sr / n; g0 = sg / n; b0 = sb / n; }
        return $"#{(int)r0:x2}{(int)g0:x2}{(int)b0:x2}";
    }

    private static string AppName(string aumid)
    {
        if (string.IsNullOrEmpty(aumid)) return "Media";
        var a = aumid.ToLowerInvariant();
        if (a.Contains("spotify")) return "Spotify";
        if (a.Contains("msedge")) return "Microsoft Edge";
        if (a.Contains("chrome")) return "Google Chrome";
        if (a.Contains("firefox") || a.Contains("308046b0af4a39cb")) return "Firefox";
        if (a.Contains("brave")) return "Brave";
        if (a.Contains("zunemusic") || a.Contains("media player")) return "Media Player";
        if (a.Contains("vlc")) return "VLC";
        var name = aumid.Split('!')[0].Split('\\').Last();
        if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name[..^4];
        var underscore = name.IndexOf('_');
        if (underscore > 0) name = name[..underscore];
        var dot = name.LastIndexOf('.');
        if (dot > 0 && dot < name.Length - 1) name = name[(dot + 1)..];
        return name.Length > 0 ? char.ToUpperInvariant(name[0]) + name[1..] : "Media";
    }

    public async Task PlayPause() { if (_session is not null) await _session.TryTogglePlayPauseAsync(); }
    public async Task Next() { if (_session is not null) await _session.TrySkipNextAsync(); }
    public async Task Previous() { if (_session is not null) await _session.TrySkipPreviousAsync(); }
    public async Task Seek(double seconds)
    {
        if (_session is null) return;
        var tl = _session.GetTimelineProperties();
        var target = tl.StartTime + TimeSpan.FromSeconds(Math.Max(0, seconds));
        await _session.TryChangePlaybackPositionAsync(target.Ticks);
    }

    public void Dispose() => Stop();
}
