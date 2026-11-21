using System.Net.Http.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// Synced lyrics from LRCLIB (lrclib.net, a free lyrics database). Called only while lyrics are on.
/// Results are cached per song for the session. Publishes "lyrics" with the song key it answers.
/// </summary>
public sealed partial class LyricsService
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private readonly EventHub _hub;
    private readonly Dictionary<string, Lyrics> _cache = new();
    private string _inFlight = "";

    static LyricsService() => Http.DefaultRequestHeaders.UserAgent.ParseAdd("PulseNotch (https://github.com/SinghAgambir05/Pulse-Notch)");

    public LyricsService(EventHub hub) => _hub = hub;

    public sealed record Line(double T, string Text);
    public sealed record Lyrics(string Key, Line[]? Synced, string? Plain, bool Instrumental, bool NotFound);

    private sealed record LrcLibTrack(
        [property: JsonPropertyName("syncedLyrics")] string? SyncedLyrics,
        [property: JsonPropertyName("plainLyrics")] string? PlainLyrics,
        [property: JsonPropertyName("instrumental")] bool Instrumental,
        [property: JsonPropertyName("duration")] double Duration);

    public static string KeyFor(string title, string artist) => $"{artist}\u0001{title}".ToLowerInvariant();

    public void Request(string title, string artist, string album, double duration)
    {
        if (string.IsNullOrWhiteSpace(title)) return;
        var key = KeyFor(title, artist);
        if (_cache.TryGetValue(key, out var hit)) { Publish(hit); return; }
        if (_inFlight == key) return;
        _inFlight = key;
        _ = Task.Run(async () =>
        {
            Lyrics result;
            try { result = await FetchAsync(key, title, artist, album, duration); }
            catch (Exception ex)
            {
                Log.Warn($"Lyrics lookup failed: {ex.Message}");
                result = new Lyrics(key, null, null, false, true);
            }
            Ui.Post(() =>
            {
                _cache[key] = result;
                if (_inFlight == key) _inFlight = "";
                Publish(result);
            });
        });
    }

    private void Publish(Lyrics l) => _hub.Publish("lyrics", l);

    private static async Task<Lyrics> FetchAsync(string key, string title, string artist, string album, double duration)
    {
        LrcLibTrack? track = null;
        var q = $"track_name={Uri.EscapeDataString(title)}&artist_name={Uri.EscapeDataString(artist)}";
        if (!string.IsNullOrWhiteSpace(album)) q += $"&album_name={Uri.EscapeDataString(album)}";
        if (duration > 0) q += $"&duration={Math.Round(duration)}";
        using (var res = await Http.GetAsync($"https://lrclib.net/api/get?{q}"))
            if (res.IsSuccessStatusCode) track = await res.Content.ReadFromJsonAsync<LrcLibTrack>();
        if (track is null || (track.SyncedLyrics is null && track.PlainLyrics is null && !track.Instrumental))
        {
            // Fall back to a search, preferring a synced result close to the song's length.
            var found = await Http.GetFromJsonAsync<LrcLibTrack[]>(
                $"https://lrclib.net/api/search?track_name={Uri.EscapeDataString(title)}&artist_name={Uri.EscapeDataString(artist)}") ?? Array.Empty<LrcLibTrack>();
            track = found
                .OrderByDescending(t => t.SyncedLyrics is not null)
                .ThenBy(t => duration > 0 ? Math.Abs(t.Duration - duration) : 0)
                .FirstOrDefault();
        }
        if (track is null) return new Lyrics(key, null, null, false, true);
        return new Lyrics(key, Parse(track.SyncedLyrics), track.PlainLyrics, track.Instrumental, false);
    }

    [GeneratedRegex(@"^\[(\d+):(\d+(?:\.\d+)?)\](.*)$")]
    private static partial Regex LrcLine();

    /// <summary>"[mm:ss.xx] text" lines → time-ordered lines. Empty text keeps instrumental gaps.</summary>
    public static Line[]? Parse(string? lrc)
    {
        if (string.IsNullOrWhiteSpace(lrc)) return null;
        var lines = new List<Line>();
        foreach (var raw in lrc.Split('\n'))
        {
            var m = LrcLine().Match(raw.Trim());
            if (!m.Success) continue;
            var t = int.Parse(m.Groups[1].Value) * 60 + double.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
            lines.Add(new Line(Math.Round(t, 2), m.Groups[3].Value.Trim()));
        }
        return lines.Count == 0 ? null : lines.OrderBy(l => l.T).ToArray();
    }
}
