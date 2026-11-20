using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using PulseNotch.Bridge;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// System-wide mic mute: mutes the default capture endpoint itself (IAudioEndpointVolume), so every
/// app hears silence. Both default roles (Console and Communications) are muted when they differ.
/// "In use" = any active capture session from another process; polled at 1 Hz (one COM call).
/// </summary>
public sealed class MicService : IDisposable, IMMNotificationClient
{
    private readonly EventHub _hub;
    private readonly MMDeviceEnumerator _enum = new();
    private MMDevice? _console;
    private MMDevice? _comms;
    private System.Windows.Forms.Timer? _poll;
    private long? _inUseSince;
    private string _hotkey = "Ctrl+Alt+M";
    private readonly int _ownPid = Environment.ProcessId;

    public MicService(EventHub hub)
    {
        _hub = hub;
        try { _enum.RegisterEndpointNotificationCallback(this); }
        catch (Exception ex) { Log.Warn($"Endpoint notifications unavailable: {ex.Message}"); }
    }

    public void Start(string hotkey)
    {
        _hotkey = hotkey;
        BindDevices();
        _poll ??= new System.Windows.Forms.Timer { Interval = 1000 };
        _poll.Tick -= OnPoll;
        _poll.Tick += OnPoll;
        _poll.Start();
        Publish();
    }

    public void Stop()
    {
        _poll?.Stop();
        Unbind();
        _hub.State.Mic = new MicState(false, false, false, null, "", _hotkey);
        _hub.Publish("mic", _hub.State.Mic);
    }

    public void SetHotkeyLabel(string hotkey)
    {
        _hotkey = hotkey;
        Publish();
    }

    private void BindDevices()
    {
        Unbind();
        try
        {
            _console = _enum.HasDefaultAudioEndpoint(DataFlow.Capture, Role.Console) ? _enum.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Console) : null;
            _comms = _enum.HasDefaultAudioEndpoint(DataFlow.Capture, Role.Communications) ? _enum.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Communications) : null;
            if (_comms is not null && _console is not null && _comms.ID == _console.ID) { _comms.Dispose(); _comms = null; }
            if (_console is not null) _console.AudioEndpointVolume.OnVolumeNotification += OnVolume;
            if (_comms is not null) _comms.AudioEndpointVolume.OnVolumeNotification += OnVolume;
        }
        catch (Exception ex)
        {
            Log.Warn($"No capture device: {ex.Message}");
            _console = _comms = null;
        }
    }

    private void Unbind()
    {
        try
        {
            if (_console is not null) { _console.AudioEndpointVolume.OnVolumeNotification -= OnVolume; _console.Dispose(); }
            if (_comms is not null) { _comms.AudioEndpointVolume.OnVolumeNotification -= OnVolume; _comms.Dispose(); }
        }
        catch { }
        _console = _comms = null;
    }

    private void OnVolume(AudioVolumeNotificationData data) => Ui.Post(Publish); // external mute changes (e.g. hardware button)

    public bool ToggleMute()
    {
        var primary = _comms ?? _console;
        if (primary is null) { BindDevices(); primary = _comms ?? _console; }
        if (primary is null) return false;
        var target = !primary.AudioEndpointVolume.Mute;
        try
        {
            if (_console is not null) _console.AudioEndpointVolume.Mute = target;
            if (_comms is not null) _comms.AudioEndpointVolume.Mute = target;
        }
        catch (COMException ex) { Log.Error("Mute failed", ex); }
        Publish();
        return target;
    }

    private void OnPoll(object? sender, EventArgs e)
    {
        var inUse = DetectInUse();
        var changed = inUse != _inUseSince.HasValue;
        if (inUse && !_inUseSince.HasValue) _inUseSince = Epoch.Now;
        if (!inUse) _inUseSince = null;
        if (changed) Publish();
    }

    private bool DetectInUse()
    {
        foreach (var dev in new[] { _console, _comms })
        {
            if (dev is null) continue;
            try
            {
                var mgr = dev.AudioSessionManager;
                mgr.RefreshSessions();
                var sessions = mgr.Sessions;
                for (int i = 0; i < sessions.Count; i++)
                {
                    var s = sessions[i];
                    if (s.State == NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateActive && s.GetProcessID != _ownPid && !s.IsSystemSoundsSession)
                        return true;
                }
            }
            catch (Exception ex) { Log.Warn($"Session poll failed: {ex.Message}"); }
        }
        return false;
    }

    private void Publish()
    {
        var dev = _comms ?? _console;
        bool muted = false;
        string name = "";
        try
        {
            muted = dev?.AudioEndpointVolume.Mute ?? false;
            name = dev?.FriendlyName ?? "";
        }
        catch { }
        _hub.State.Mic = new MicState(dev is not null, muted, _inUseSince.HasValue, _inUseSince, name, _hotkey);
        _hub.Publish("mic", _hub.State.Mic);
    }

    // IMMNotificationClient — default device changed etc. Callbacks arrive on a COM worker thread.
    public void OnDefaultDeviceChanged(DataFlow flow, Role role, string defaultDeviceId)
    {
        if (flow == DataFlow.Capture) Ui.Post(() => { BindDevices(); Publish(); });
    }
    public void OnDeviceStateChanged(string deviceId, DeviceState newState) => Ui.Post(() => { BindDevices(); Publish(); });
    public void OnDeviceAdded(string pwstrDeviceId) { }
    public void OnDeviceRemoved(string deviceId) => Ui.Post(() => { BindDevices(); Publish(); });
    public void OnPropertyValueChanged(string pwstrDeviceId, PropertyKey key) { }

    public void Dispose()
    {
        _poll?.Dispose();
        try { _enum.UnregisterEndpointNotificationCallback(this); } catch { }
        Unbind();
        _enum.Dispose();
    }
}
