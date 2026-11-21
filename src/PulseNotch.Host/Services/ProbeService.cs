using System.Net.NetworkInformation;
using PulseNotch.Bridge;

namespace PulseNotch.Services;

/// <summary>Ping and website checks for widgets. Results arrive as "probe" events keyed by request id.</summary>
public sealed class ProbeService
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private readonly EventHub _hub;
    public ProbeService(EventHub hub) => _hub = hub;

    public void Run(string requestId, string kind, string target)
    {
        target = target.Trim();
        if (target.Length == 0) return;
        _ = Task.Run(async () =>
        {
            bool ok = false; long? ms = null; int? status = null;
            try
            {
                if (kind == "ping")
                {
                    using var p = new Ping();
                    var r = await p.SendPingAsync(target, 3000);
                    ok = r.Status == IPStatus.Success;
                    if (ok) ms = r.RoundtripTime;
                }
                else
                {
                    var url = target.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? target : "https://" + target;
                    var sw = System.Diagnostics.Stopwatch.StartNew();
                    using var req = new HttpRequestMessage(HttpMethod.Head, url);
                    using var res = await Http.SendAsync(req);
                    ms = sw.ElapsedMilliseconds;
                    status = (int)res.StatusCode;
                    ok = status < 400 || status == 405; // some sites refuse HEAD but are up
                }
            }
            catch { ok = false; }
            Ui.Post(() => _hub.Publish("probe", new { id = requestId, ok, ms, status }));
        });
    }
}
