using System.Text.Json;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// Reminders that slide in over anything, fullscreen games included. Stored in reminders.json.
/// A due reminder rings until it's snoozed or marked done; repeating ones roll forward on Done.
/// </summary>
public sealed class ReminderService : IDisposable
{
    public sealed record Reminder(string Id, string Text, long Due, string Repeat, bool Ringing);

    private readonly EventHub _hub;
    private readonly string _path = Path.Combine(ConfigStore.Dir, "reminders.json");
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 5000 };
    private List<Reminder> _items = new();

    public ReminderService(EventHub hub)
    {
        _hub = hub;
        try
        {
            if (File.Exists(_path)) _items = JsonSerializer.Deserialize<List<Reminder>>(File.ReadAllText(_path), Json.Options) ?? new();
        }
        catch (Exception ex) { Log.Error("reminders.json unreadable", ex); }
        _timer.Tick += (_, _) => Check();
        _timer.Start();
        Publish(save: false);
        Check();
    }

    public void Add(string text, long due, string repeat)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        if (repeat is not ("none" or "daily" or "weekdays" or "weekly")) repeat = "none";
        _items.Add(new Reminder(Guid.NewGuid().ToString("n")[..10], text.Trim(), due, repeat, false));
        Publish();
        Check();
    }

    public void Snooze(string id, int minutes) =>
        Update(id, r => r with { Due = Epoch.Now + Math.Clamp(minutes, 1, 24 * 60) * 60_000L, Ringing = false });

    /// <summary>Done: a one-off reminder goes away; a repeating one moves to its next time.</summary>
    public void Done(string id)
    {
        var r = _items.FirstOrDefault(x => x.Id == id);
        if (r is null) return;
        if (r.Repeat == "none") _items.Remove(r);
        else Update(id, x => x with { Due = Next(x), Ringing = false }, publish: false);
        Publish();
    }

    public void Delete(string id)
    {
        _items.RemoveAll(x => x.Id == id);
        Publish();
    }

    private static long Next(Reminder r)
    {
        var due = DateTimeOffset.FromUnixTimeMilliseconds(r.Due).ToLocalTime();
        var now = DateTimeOffset.Now;
        do
        {
            due = r.Repeat switch
            {
                "weekly" => due.AddDays(7),
                "weekdays" => due.AddDays(due.DayOfWeek switch { DayOfWeek.Friday => 3, DayOfWeek.Saturday => 2, _ => 1 }),
                _ => due.AddDays(1),
            };
        } while (due <= now);
        return due.ToUnixTimeMilliseconds();
    }

    private void Update(string id, Func<Reminder, Reminder> f, bool publish = true)
    {
        var i = _items.FindIndex(x => x.Id == id);
        if (i < 0) return;
        _items[i] = f(_items[i]);
        if (publish) Publish();
    }

    private void Check()
    {
        var now = Epoch.Now;
        var rang = false;
        for (var i = 0; i < _items.Count; i++)
            if (!_items[i].Ringing && _items[i].Due <= now) { _items[i] = _items[i] with { Ringing = true }; rang = true; }
        if (rang) Publish();
    }

    private void Publish(bool save = true)
    {
        _items = _items.OrderBy(x => x.Due).ToList();
        _hub.State.Reminders = _items.ToList();
        _hub.Publish("reminders", _hub.State.Reminders);
        if (!save) return;
        try
        {
            Directory.CreateDirectory(ConfigStore.Dir);
            File.WriteAllText(_path, JsonSerializer.Serialize(_items, Json.Options));
        }
        catch (Exception ex) { Log.Error("Saving reminders failed", ex); }
    }

    public void Dispose() => _timer.Dispose();
}
