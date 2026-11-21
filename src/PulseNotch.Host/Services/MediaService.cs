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
    private string? _artworkKey;
    private string? _artwork;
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
        var cur = _manager.GetCurrentSession();
        if (cur is not null && !_hidden.Contains(AppName(cur.SourceAppUserModelId))) return cur;
        var allowed = all.Where(s => !_hidden.Contains(AppName(s.SourceAppUserModelId))).ToList();
        return allowed.FirstOrDefault(s =>
        {
            try { return s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; }
            catch { return false; }
        }) ?? allowed.FirstOrDefault();
    }

    private void Attach(GlobalSystemMediaTransportControlsSession? s)
    {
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

    private void OnMediaProps(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs e) => QueueRefresh();
    private void OnPlayback(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs e) => QueueRefresh();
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

    private async Task RefreshAsync()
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
                if (key != _artworkKey)
                {
                    _artworkKey = key;
                    _artwork = props?.Thumbnail is { } thumb ? await ReadArtworkAsync(thumb) : null;
                }
                var duration = (tl.EndTime - tl.StartTime).TotalSeconds;
                var position = (tl.Position - tl.StartTime).TotalSeconds;
                var playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                // Timeline position is a snapshot taken at LastUpdatedTime; the frontend extrapolates.
                var updatedAt = tl.LastUpdatedTime.Year > 2000 ? Epoch.Of(tl.LastUpdatedTime) : Epoch.Now;
                if (!string.IsNullOrEmpty(props?.Title))
                {
                    np = new NowPlaying(
                        props!.Title, props.Artist ?? "", props.AlbumTitle ?? "", AppName(s.SourceAppUserModelId), _artwork,
                        playing, Math.Max(0, position), Math.Max(0, duration), updatedAt,
                        info.Controls.IsPlaybackPositionEnabled && duration > 0,
                        info.Controls.IsNextEnabled, info.Controls.IsPreviousEnabled);
                }
            }
            catch (Exception ex) { Log.Warn($"Media refresh failed: {ex.Message}"); }
        }
        Ui.Post(() =>
        {
            _hub.State.Media = np;
            _hub.Publish("media", np);
        });
    }

    private static async Task<string?> ReadArtworkAsync(IRandomAccessStreamReference reference)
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
            return "data:image/jpeg;base64," + Convert.ToBase64String(outMs.ToArray());
        }
        catch (Exception ex)
        {
            Log.Warn($"Artwork read failed: {ex.Message}");
            return null;
        }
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
