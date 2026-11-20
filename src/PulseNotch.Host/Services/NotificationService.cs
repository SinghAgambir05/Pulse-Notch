using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace PulseNotch.Services;

/// <summary>
/// Notification mirror via UserNotificationListener.
/// Windows only grants this API to apps with package identity (MSIX). A plain exe has none, so we
/// detect that up front and report access = "needs-packaging" instead of failing silently.
/// </summary>
public sealed class NotificationService : IDisposable
{
    private readonly EventHub _hub;
    private UserNotificationListener? _listener;
    private System.Windows.Forms.Timer? _poll;
    private readonly List<MirroredNotification> _items = new();

    public NotificationService(EventHub hub) => _hub = hub;

    public static bool HasPackageIdentity()
    {
        int len = 0;
        var rc = Win32.GetCurrentPackageFullName(ref len, null);
        return rc != Win32.APPMODEL_ERROR_NO_PACKAGE;
    }

    public async Task StartAsync()
    {
        if (!HasPackageIdentity())
        {
            Publish("needs-packaging");
            return;
        }
        try
        {
            if (!Windows.Foundation.Metadata.ApiInformation.IsTypePresent("Windows.UI.Notifications.Management.UserNotificationListener"))
            {
                Publish("unsupported");
                return;
            }
            _listener = UserNotificationListener.Current;
            var status = await _listener.RequestAccessAsync();
            if (status != UserNotificationListenerAccessStatus.Allowed)
            {
                Publish("denied");
                return;
            }
            try { _listener.NotificationChanged += (_, _) => Ui.Post(() => _ = RefreshAsync()); }
            catch { /* event needs a background registration on some builds; the poll covers it */ }
            _poll ??= new System.Windows.Forms.Timer { Interval = 5000 };
            _poll.Tick += async (_, _) => await RefreshAsync();
            _poll.Start();
            await RefreshAsync();
        }
        catch (Exception ex)
        {
            Log.Warn($"Notification listener unavailable: {ex.Message}");
            Publish("needs-packaging");
        }
    }

    public void Stop()
    {
        _poll?.Stop();
        _items.Clear();
        Publish(_hub.State.Notifications.Access);
    }

    private async Task RefreshAsync()
    {
        if (_listener is null) return;
        try
        {
            var list = await _listener.GetNotificationsAsync(NotificationKinds.Toast);
            _items.Clear();
            foreach (var n in list.OrderByDescending(n => n.CreationTime))
            {
                string app = "App";
                try { app = n.AppInfo?.DisplayInfo?.DisplayName ?? "App"; } catch { }
                var binding = n.Notification?.Visual?.GetBinding(KnownNotificationBindings.ToastGeneric);
                var texts = binding?.GetTextElements().Select(t => t.Text).Where(t => !string.IsNullOrWhiteSpace(t)).ToList() ?? new List<string>();
                _items.Add(new MirroredNotification(n.Id.ToString(), app, texts.FirstOrDefault() ?? app, string.Join(" ", texts.Skip(1)), Epoch.Of(n.CreationTime)));
            }
            Publish("ok");
        }
        catch (Exception ex) { Log.Warn($"Reading notifications failed: {ex.Message}"); }
    }

    public void Dismiss(string id)
    {
        if (_listener is null || !uint.TryParse(id, out var nid)) return;
        try { _listener.RemoveNotification(nid); } catch (Exception ex) { Log.Warn($"Dismiss failed: {ex.Message}"); }
        _items.RemoveAll(i => i.Id == id);
        Publish("ok");
    }

    public void ClearAll()
    {
        if (_listener is null) return;
        try { _listener.ClearNotifications(); } catch (Exception ex) { Log.Warn($"Clear failed: {ex.Message}"); }
        _items.Clear();
        Publish("ok");
    }

    private void Publish(string access)
    {
        _hub.State.Notifications = new NotificationsState(access, _items.ToList());
        _hub.Publish("notifications", _hub.State.Notifications);
    }

    public void Dispose() => _poll?.Dispose();
}
