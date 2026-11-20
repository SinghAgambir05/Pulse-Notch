using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using PulseNotch.Config;

namespace PulseNotch.Bridge;

/// <summary>
/// Holds the authoritative AppState and pushes changes to every attached WebView
/// with PostWebMessageAsJson({ type, payload }). Always called on the UI thread
/// (services marshal through <see cref="Ui"/>).
/// </summary>
public sealed class EventHub
{
    private readonly List<CoreWebView2> _views = new();
    public AppState State { get; } = new();

    public void Attach(CoreWebView2 view) => _views.Add(view);
    public IReadOnlyList<CoreWebView2> Views => _views;
    public void Detach(CoreWebView2 view) => _views.Remove(view);

    public string StateJson() => JsonSerializer.Serialize(State, Json.Options);

    public void Publish(string type, object? payload)
    {
        var json = JsonSerializer.Serialize(new { type, payload }, Json.Options);
        foreach (var v in _views.ToArray())
        {
            try { v.PostWebMessageAsJson(json); }
            catch (Exception ex) when (ex is InvalidOperationException or System.Runtime.InteropServices.COMException)
            {
                _views.Remove(v); // closed window
            }
        }
    }

    public void PublishTo(CoreWebView2 view, string type, object? payload)
    {
        try { view.PostWebMessageAsJson(JsonSerializer.Serialize(new { type, payload }, Json.Options)); }
        catch (Exception ex) { Log.Warn($"PublishTo failed: {ex.Message}"); }
    }
}

/// <summary>UI-thread marshalling for services whose callbacks arrive on worker threads.</summary>
public static class Ui
{
    private static SynchronizationContext? _ctx;
    public static void Init()
    {
        if (SynchronizationContext.Current is not WindowsFormsSynchronizationContext)
            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        _ctx = SynchronizationContext.Current;
    }

    public static void Post(Action a)
    {
        if (_ctx is null) { a(); return; }
        _ctx.Post(_ =>
        {
            try { a(); }
            catch (Exception ex) { Log.Error("UI callback failed", ex); }
        }, null);
    }
}
