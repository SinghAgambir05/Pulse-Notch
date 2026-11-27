using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace PulseNotch.Alerts;

/// <summary>
/// Command-line side of the alert API, so the same exe can be called from scripts and agent hooks:
///   PulseNotch.exe notify "Build done" "12 tests passed" [--source CI] [--kind done|needs-input|progress|info]
///                         [--icon terminal] [--progress 0.4] [--id build-42]
///   PulseNotch.exe hook claude|antigravity   (hook JSON on stdin)
///   PulseNotch.exe hook codex '{json}'        (Codex passes the JSON as the last argument)
/// Posts to the running PulseNotch and exits. Never fails loudly: a hook must not break the tool calling it.
/// </summary>
public static class Cli
{
    public static int Run(string[] args)
    {
        try
        {
            var info = JsonDocument.Parse(File.ReadAllText(LoopbackApi.InfoPath)).RootElement;
            var port = info.GetProperty("port").GetInt32();
            var token = info.GetProperty("token").GetString();
            string path, body;
            if (args[0] == "hook" && args.Length > 1)
            {
                var tool = args[1].ToLowerInvariant();
                path = $"/hook/{tool}";
                body = tool == "codex" && args.Length > 2 ? args[^1] : Console.In.ReadToEnd();
            }
            else
            {
                path = "/notify";
                var positional = new List<string>();
                var opts = new Dictionary<string, string>();
                for (var i = 1; i < args.Length; i++)
                {
                    if (args[i].StartsWith("--") && i + 1 < args.Length) opts[args[i][2..]] = args[++i];
                    else positional.Add(args[i]);
                }
                var o = new Dictionary<string, object?>
                {
                    ["title"] = positional.ElementAtOrDefault(0) ?? "",
                    ["body"] = positional.ElementAtOrDefault(1) ?? "",
                    ["source"] = opts.GetValueOrDefault("source", "Script"),
                    ["kind"] = opts.GetValueOrDefault("kind", "done"),
                    ["icon"] = opts.GetValueOrDefault("icon", "terminal"),
                    ["id"] = opts.GetValueOrDefault("id"),
                    ["action"] = opts.GetValueOrDefault("action", ""),
                };
                if (opts.TryGetValue("progress", out var pr) && double.TryParse(pr, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var pv)) o["progress"] = pv;
                body = JsonSerializer.Serialize(o);
            }
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            using var req = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{port}{path}") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var res = http.Send(req);
            return res.IsSuccessStatusCode ? 0 : 0;
        }
        catch
        {
            return 0; // PulseNotch not running, or no api.json yet
        }
    }
}
