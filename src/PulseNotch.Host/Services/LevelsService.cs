using System.Management;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// Volume and brightness for the HUD and the Levels module.
///  • Volume: IAudioEndpointVolume on the default playback device (NAudio). Its change notification
///    fires for every change, including the keyboard's volume keys and the OS flyout, so the HUD
///    shows alongside the OS indicator with no keyboard hook.
///  • Brightness: WMI root\WMI WmiMonitorBrightness / WmiMonitorBrightnessMethods. Works on laptop
///    panels; external monitors usually don't expose it (DDC/CI isn't WMI), so we report
///    BrightnessSupported = false and the UI says "unsupported on this display".
///    WmiMonitorBrightnessEvent catches changes from the brightness keys.
/// Pushes "volume-changed" and "brightness-changed" the same way media pushes "media".
/// </summary>
public sealed class LevelsService : IDisposable, IMMNotificationClient
{
    private readonly EventHub _hub;
    private readonly MMDeviceEnumerator _enum = new();
    private MMDevice? _render;
    private ManagementEventWatcher? _brightnessWatcher;
    private readonly object _brightnessLock = new();
    private int? _pendingBrightness;
    private bool _brightnessWorker;

    public LevelsService(EventHub hub)
    {
        _hub = hub;
        try { _enum.RegisterEndpointNotificationCallback(this); } catch { }
    }

    public void Start()
    {
        BindRender();
        _ = Task.Run(() =>
        {
            var (level, supported) = ReadBrightness();
            Ui.Post(() => PublishBrightness(level, supported));
            if (supported) StartBrightnessWatcher();
        });
    }

    public void Stop()
    {
        UnbindRender();
        try { _brightnessWatcher?.Stop(); } catch { }
        _brightnessWatcher?.Dispose();
        _brightnessWatcher = null;
    }

    // ---------------- volume ----------------

    private void BindRender()
    {
        UnbindRender();
        try
        {
            if (!_enum.HasDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)) return;
            _render = _enum.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            _render.AudioEndpointVolume.OnVolumeNotification += OnVolume;
            PublishVolume();
        }
        catch (Exception ex) { Log.Warn($"No playback device: {ex.Message}"); }
    }

    private void UnbindRender()
    {
        try
        {
            if (_render is not null) { _render.AudioEndpointVolume.OnVolumeNotification -= OnVolume; _render.Dispose(); }
        }
        catch { }
        _render = null;
    }

    private void OnVolume(AudioVolumeNotificationData d) => Ui.Post(PublishVolume);

    public double GetVolume() => _render?.AudioEndpointVolume.MasterVolumeLevelScalar ?? 0;

    public void SetVolume(double level)
    {
        if (_render is null) return;
        var v = (float)Math.Clamp(level, 0, 1);
        _render.AudioEndpointVolume.MasterVolumeLevelScalar = v;
        if (v > 0 && _render.AudioEndpointVolume.Mute) _render.AudioEndpointVolume.Mute = false;
        // OnVolume publishes.
    }

    private void PublishVolume()
    {
        double level = 0; bool muted = false;
        try { level = _render?.AudioEndpointVolume.MasterVolumeLevelScalar ?? 0; muted = _render?.AudioEndpointVolume.Mute ?? false; } catch { }
        _hub.State.Levels = _hub.State.Levels with { Volume = Math.Round(level, 3), Muted = muted };
        _hub.Publish("volume-changed", new { level = _hub.State.Levels.Volume, muted });
    }

    // ---------------- brightness ----------------

    private static (int? level, bool supported) ReadBrightness()
    {
        try
        {
            using var searcher = new ManagementObjectSearcher(new ManagementScope(@"root\WMI"), new SelectQuery("WmiMonitorBrightness"));
            foreach (ManagementObject o in searcher.Get())
                using (o) return (Convert.ToInt32(o["CurrentBrightness"]), true);
        }
        catch (Exception ex) { Log.Info($"Brightness not available via WMI: {ex.Message}"); }
        return (null, false);
    }

    public (int? level, bool supported) GetBrightness() => (_hub.State.Levels.Brightness, _hub.State.Levels.BrightnessSupported);

    /// <summary>Coalesces rapid slider updates: only the latest value is written; WMI calls run off the UI thread.</summary>
    public void SetBrightness(int level)
    {
        if (!_hub.State.Levels.BrightnessSupported) { PublishBrightness(null, false); return; }
        var clamped = Math.Clamp(level, 0, 100);
        PublishBrightness(clamped, true); // optimistic; the WMI event confirms
        lock (_brightnessLock)
        {
            _pendingBrightness = clamped;
            if (_brightnessWorker) return;
            _brightnessWorker = true;
        }
        _ = Task.Run(() =>
        {
            while (true)
            {
                int target;
                lock (_brightnessLock)
                {
                    if (_pendingBrightness is not int t) { _brightnessWorker = false; return; }
                    target = t;
                    _pendingBrightness = null;
                }
                try
                {
                    using var searcher = new ManagementObjectSearcher(new ManagementScope(@"root\WMI"), new SelectQuery("WmiMonitorBrightnessMethods"));
                    foreach (ManagementObject o in searcher.Get())
                        using (o) o.InvokeMethod("WmiSetBrightness", new object[] { (uint)1, (byte)target });
                }
                catch (Exception ex)
                {
                    Log.Warn($"Setting brightness failed: {ex.Message}");
                    Ui.Post(() => PublishBrightness(null, false));
                    lock (_brightnessLock) { _pendingBrightness = null; _brightnessWorker = false; }
                    return;
                }
            }
        });
    }

    public void StepBrightness(int delta)
    {
        var cur = _hub.State.Levels.Brightness ?? 50;
        SetBrightness(cur + delta);
    }

    private void StartBrightnessWatcher()
    {
        try
        {
            _brightnessWatcher = new ManagementEventWatcher(new ManagementScope(@"root\WMI"), new EventQuery("SELECT * FROM WmiMonitorBrightnessEvent"));
            _brightnessWatcher.EventArrived += (_, e) =>
            {
                try
                {
                    var level = Convert.ToInt32(e.NewEvent["Brightness"]);
                    Ui.Post(() => PublishBrightness(level, true));
                }
                catch { }
            };
            _brightnessWatcher.Start();
        }
        catch (Exception ex) { Log.Info($"Brightness events unavailable: {ex.Message}"); }
    }

    private void PublishBrightness(int? level, bool supported)
    {
        _hub.State.Levels = _hub.State.Levels with { Brightness = supported ? level : null, BrightnessSupported = supported };
        _hub.Publish("brightness-changed", new { level = _hub.State.Levels.Brightness, supported });
    }

    // IMMNotificationClient: follow the default playback device.
    public void OnDefaultDeviceChanged(DataFlow flow, Role role, string defaultDeviceId)
    {
        if (flow == DataFlow.Render && role == Role.Multimedia) Ui.Post(BindRender);
    }
    public void OnDeviceStateChanged(string deviceId, DeviceState newState) { }
    public void OnDeviceAdded(string pwstrDeviceId) { }
    public void OnDeviceRemoved(string deviceId) { }
    public void OnPropertyValueChanged(string pwstrDeviceId, PropertyKey key) { }

    public void Dispose()
    {
        Stop();
        try { _enum.UnregisterEndpointNotificationCallback(this); } catch { }
        _enum.Dispose();
    }
}
