using System.Text.Json;
using System.Text.Json.Nodes;
using PulseNotch.Config;

namespace PulseNotch.Services;

/// <summary>
/// Small key/value store for things the user writes in widgets (to-dos, notes). Lives next to
/// config.json as data.json so typing never rewrites settings. Values are JSON documents.
/// </summary>
public sealed class DataStore
{
    private readonly string _path = Path.Combine(ConfigStore.Dir, "data.json");
    private readonly JsonObject _root;
    private System.Windows.Forms.Timer? _save;

    public DataStore()
    {
        try { _root = SecureFile.ReadText(_path) is { } t ? JsonNode.Parse(t) as JsonObject ?? new() : new(); if (File.Exists(_path) && !SecureFile.IsEncrypted(_path)) Flush(); }
        catch (Exception ex) { Log.Error("data.json unreadable; starting empty", ex); _root = new(); }
    }

    public string Get(string key) => _root[key]?.ToJsonString() ?? "null";

    public void Set(string key, string json)
    {
        _root[key] = JsonNode.Parse(json);
        _save ??= new System.Windows.Forms.Timer { Interval = 800 };
        _save.Stop();
        _save.Tick -= OnSave;
        _save.Tick += OnSave;
        _save.Start();
    }

    private void OnSave(object? s, EventArgs e)
    {
        _save!.Stop();
        Flush();
    }

    public void Flush()
    {
        try
        {
            Directory.CreateDirectory(ConfigStore.Dir);
            var tmp = _path + ".tmp";
            SecureFile.WriteText(tmp, _root.ToJsonString());
            File.Move(tmp, _path, true);
        }
        catch (Exception ex) { Log.Error("Saving data.json failed", ex); }
    }
}
