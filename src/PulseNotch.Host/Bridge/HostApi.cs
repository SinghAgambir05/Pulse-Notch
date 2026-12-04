using System.Runtime.InteropServices;
using System.Text.Json;
using PulseNotch.Config;

namespace PulseNotch.Bridge;

/// <summary>
/// Native methods exposed to JS as chrome.webview.hostObjects.pulse (AddHostObjectToScript).
/// Calls arrive on the UI thread. Complex values cross as JSON strings.
/// Keep in sync with frontend/src/bridge/types.ts › NativeApi.
/// </summary>
[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDual)]
public sealed class HostApi
{
    private readonly AppHost _app;
    internal HostApi(AppHost app) => _app = app;

    public string GetState() => _app.Hub.StateJson();
    public string GetNowPlaying() => JsonSerializer.Serialize(_app.Hub.State.Media, Json.Options);

    public void MediaPlayPause() => Fire(_app.Media.PlayPause());
    public void MediaNext() => Fire(_app.Media.Next());
    public void MediaPrevious() => Fire(_app.Media.Previous());
    public void MediaSeek(double seconds) => Fire(_app.Media.Seek(seconds));
    public void MediaSelectSession(string id) => _app.Media.SelectSession(id);
    public void MediaFocusPlayer() => _app.Media.FocusPlayer();
    /// <summary>Returns the app's new volume 0–1, or -1 when its audio session can't be found.</summary>
    public double MediaAppVolume(double delta) => _app.Media.NudgeAppVolume(delta) ?? -1;

    public bool ToggleMicMute() => _app.Mic.ToggleMute();

    public string GetClipboardHistory() => JsonSerializer.Serialize(_app.Hub.State.Clipboard, Json.Options);
    public void ClipboardRecopy(string id) => _app.Clipboard.Recopy(id);
    public void ClipboardSetPinned(string id, bool pinned) => _app.Clipboard.SetPinned(id, pinned);
    public void ClipboardDelete(string id) => _app.Clipboard.Delete(id);
    public void ClipboardExcludeProcess(string process) => _app.ExcludeClipboardProcess(process);
    public void ClipboardClear() => _app.Clipboard.Clear();

    public void ShelfRemove(string id) => _app.Shelf.Remove(id);
    public void ShelfBeginDragOut(string id) => _app.BeginShelfDragOut(id);
    public string SendFileToPhone(string path) => JsonSerializer.Serialize(_app.Phone.Start(path, _app.Config.Shelf.PhoneShareMinutes), Json.Options);
    public void StopPhoneShare() => _app.Phone.Stop();

    public void DismissNotification(string id) => _app.Notifications.Dismiss(id);
    public void ClearNotifications() => _app.Notifications.ClearAll();

    public string GetConfig() => JsonSerializer.Serialize(_app.Config, Json.Options);
    public void SetConfig(string json) => _app.ApplyConfig(json);
    public bool SetStartWithWindows(bool enabled) => _app.SetStartWithWindows(enabled);

    public void SetExpanded(bool expanded) => _app.Notch?.SetExpanded(expanded);
    public void SetLastTab(string id) => _app.SetLastTab(id);

    // ---- Phase 2: lyrics, reminders, widget data, probes ----
    public void RequestLyrics(string title, string artist, string album, double duration)
    {
        if (_app.Config.Media.Lyrics) _app.Lyrics.Request(title, artist, album, duration);
    }
    public void AddReminder(string text, double dueMs, string repeat) => _app.Reminders.Add(text, (long)dueMs, repeat);
    public void SnoozeReminder(string id, int minutes) => _app.Reminders.Snooze(id, minutes);
    public void DoneReminder(string id) => _app.Reminders.Done(id);
    public void DeleteReminder(string id) => _app.Reminders.Delete(id);
    public string GetData(string key) => _app.Data.Get(key);
    public void SetData(string key, string json) => _app.Data.Set(key, json);
    public void RunProbe(string requestId, string kind, string target) => _app.Probes.Run(requestId, kind, target);

    // ---- system-wide alerts ----
    public void AlertRun(string id) => _app.Alerts.Run(id);
    public void AlertDismiss(string id) => _app.Alerts.Dismiss(id);
    public void AlertClear() => _app.Alerts.Clear();
    public void AlertTest() => _app.Alerts.Notify("PulseNotch", "This is a test alert", "Agents, scripts and apps will show up like this.", "done", "app");
    public string ConnectionStatus() => JsonSerializer.Serialize(PulseNotch.Alerts.Hooks.Statuses(), Json.Options);
    public string ConnectionPreview(string tool, bool connect) => PulseNotch.Alerts.Hooks.Preview(tool, connect);
    public string ConnectionApply(string tool, bool connect) => PulseNotch.Alerts.Hooks.Apply(tool, connect);
    /// <summary>Starts the PawnIO driver install (winget, visible window). Returns "started" or a reason it couldn't.</summary>
    public string GameSetupCpuTemp() => _app.Game.SetUpCpuTemperature();
    public string PickFolder()
    {
        using var dlg = new FolderBrowserDialog { Description = "Pick a folder to watch for new files", UseDescriptionForTitle = true };
        return dlg.ShowDialog() == DialogResult.OK ? dlg.SelectedPath : "";
    }
    public string ListScreens() => JsonSerializer.Serialize(_app.ListScreens(), Json.Options);
    public void OpenSettings() => _app.ShowSettings();
    public void Quit() => _app.Quit();

    public void TaskbarActivate(string id) => _app.TaskbarApps.Activate(id);
    public void TaskbarOpenStart() => Native.Win32.SendChord(Native.Win32.VK_LWIN);
    public void TaskbarOpenQuickSettings() => Native.Win32.SendChord(Native.Win32.VK_LWIN, (ushort)Keys.A);
    public void TaskbarOpenTray() => Native.Win32.SendChord(Native.Win32.VK_LWIN, (ushort)Keys.B);

    // ---- v2: volume & brightness ----
    public double GetVolume() => _app.Levels.GetVolume();
    public void SetVolume(double level) => _app.Levels.SetVolume(level);
    public string GetBrightness()
    {
        var (level, supported) = _app.Levels.GetBrightness();
        return JsonSerializer.Serialize(new { level, supported }, Json.Options);
    }
    public void SetBrightness(int level) => _app.Levels.SetBrightness(level);

    // ---- v2: phone as trackpad (same LAN server as Send to phone) ----
    public string StartTrackpad() => JsonSerializer.Serialize(_app.Phone.StartTrackpad(_app.Config.Shelf.PhoneShareMinutes), Json.Options);
    public void InjectPointerMove(double dx, double dy) => Services.InputInjector.Move(dx, dy);
    public void InjectClick() => Services.InputInjector.Click();

    // ---- v2: wallpaper ----
    public string PickWallpaperFile() => _app.PickWallpaperFile();

    // ---- v2: detachable tiles ----
    public void DetachTile(string module) => _app.DetachTile(module);
    public void AttachTile(string module) => _app.AttachTile(module);
    public void BeginTileMove(string module) => _app.BeginTileMove(module);

    private static void Fire(Task t) => t.ContinueWith(x => Log.Warn($"Host call failed: {x.Exception?.GetBaseException().Message}"), TaskContinuationOptions.OnlyOnFaulted);
}
