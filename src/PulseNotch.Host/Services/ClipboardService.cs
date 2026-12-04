using System.Collections.Specialized;
using System.Drawing.Imaging;
using System.Text.Json;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>
/// Clipboard history from WM_CLIPBOARDUPDATE (AddClipboardFormatListener). Event-driven.
/// Honours the "don't record me" formats password managers set, plus the user's exclude-by-process list.
/// Pinned items persist to %AppData%\PulseNotch\clipboard-pins.json (text and file lists only).
/// </summary>
public sealed class ClipboardService : NativeWindow, IDisposable
{
    private sealed class Entry
    {
        public string Id { get; set; } = Guid.NewGuid().ToString("N")[..12];
        public string Kind { get; set; } = "text";
        public string? Text { get; set; }
        public List<string>? Files { get; set; }
        public byte[]? Png { get; set; }
        public string? Thumb { get; set; }
        public string Source { get; set; } = "";
        public bool Pinned { get; set; }
        public long CopiedAt { get; set; }
    }

    private readonly EventHub _hub;
    private readonly List<Entry> _items = new();
    private readonly uint _fmtExclude = Win32.RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
    private readonly uint _fmtCanInclude = Win32.RegisterClipboardFormat("CanIncludeInClipboardHistory");
    private readonly string _pinsPath = Path.Combine(ConfigStore.Dir, "clipboard-pins.json");
    private bool _listening;
    private bool _selfWrite;
    private int _max = 50;
    private HashSet<string> _excluded = new(StringComparer.OrdinalIgnoreCase);

    public ClipboardService(EventHub hub)
    {
        _hub = hub;
        CreateHandle(new CreateParams { Parent = new IntPtr(-3) });
        LoadPins();
    }

    public void Configure(int max, IEnumerable<string> excluded)
    {
        _max = max;
        _excluded = new HashSet<string>(excluded, StringComparer.OrdinalIgnoreCase);
        Trim();
        Publish();
    }

    public void Start()
    {
        if (_listening) return;
        _listening = Win32.AddClipboardFormatListener(Handle);
        if (!_listening) Log.Warn("AddClipboardFormatListener failed");
        Publish();
    }

    public void Stop()
    {
        if (_listening) Win32.RemoveClipboardFormatListener(Handle);
        _listening = false;
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == Win32.WM_CLIPBOARDUPDATE)
        {
            if (_selfWrite) { _selfWrite = false; return; }
            // Read after the owner finishes; some apps update the clipboard in several steps.
            var t = new System.Windows.Forms.Timer { Interval = 40 };
            t.Tick += (_, _) => { t.Dispose(); Capture(); };
            t.Start();
            return;
        }
        base.WndProc(ref m);
    }

    private void Capture()
    {
        try
        {
            if (Win32.IsClipboardFormatAvailable(_fmtExclude)) return; // password managers
            if (Win32.IsClipboardFormatAvailable(_fmtCanInclude))
            {
                var d = Clipboard.GetDataObject();
                if (d?.GetData("CanIncludeInClipboardHistory") is MemoryStream ms && ms.Length >= 4 && BitConverter.ToInt32(ms.ToArray(), 0) == 0) return;
            }

            var source = OwnerProcess();
            if (_excluded.Contains(source)) return;

            Entry? e = null;
            if (Clipboard.ContainsFileDropList())
            {
                var files = Clipboard.GetFileDropList().Cast<string>().ToList();
                if (files.Count > 0) e = new Entry { Kind = "files", Files = files };
            }
            else if (Clipboard.ContainsText())
            {
                var text = Clipboard.GetText();
                if (!string.IsNullOrWhiteSpace(text)) e = new Entry { Kind = "text", Text = text };
            }
            else if (Clipboard.ContainsImage())
            {
                using var img = Clipboard.GetImage();
                if (img is not null)
                {
                    using var full = new MemoryStream();
                    img.Save(full, ImageFormat.Png);
                    e = new Entry { Kind = "image", Png = full.ToArray(), Thumb = Thumb(img) };
                }
            }
            if (e is null) return;
            e.Source = source;
            e.CopiedAt = Epoch.Now;

            // De-duplicate: copying the same thing again moves it to the top.
            var dup = _items.FirstOrDefault(x => x.Kind == e.Kind && x.Text == e.Text && SameFiles(x.Files, e.Files) && e.Png is null);
            if (dup is not null)
            {
                dup.CopiedAt = e.CopiedAt;
                dup.Source = e.Source;
                _items.Remove(dup);
                _items.Insert(0, dup);
            }
            else _items.Insert(0, e);

            Trim();
            Publish();
        }
        catch (Exception ex)
        {
            Log.Warn($"Clipboard read failed (another app may hold it open): {ex.Message}");
        }
    }

    private static bool SameFiles(List<string>? a, List<string>? b) => (a is null && b is null) || (a is not null && b is not null && a.SequenceEqual(b));

    private static string Thumb(System.Drawing.Image img)
    {
        const int max = 96;
        var scale = Math.Min(1.0, (double)max / Math.Max(img.Width, img.Height));
        using var bmp = new Bitmap(img, Math.Max(1, (int)(img.Width * scale)), Math.Max(1, (int)(img.Height * scale)));
        using var ms = new MemoryStream();
        bmp.Save(ms, ImageFormat.Png);
        return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
    }

    private static string OwnerProcess()
    {
        var hwnd = Win32.GetClipboardOwner();
        if (hwnd == IntPtr.Zero) hwnd = Win32.GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return "unknown";
        Win32.GetWindowThreadProcessId(hwnd, out var pid);
        var path = Win32.ProcessPath(pid);
        return path is null ? "unknown" : Path.GetFileName(path);
    }

    private void Trim()
    {
        var unpinned = _items.Where(i => !i.Pinned).Skip(_max).ToList();
        foreach (var x in unpinned) _items.Remove(x);
    }

    private void Publish()
    {
        _hub.State.Clipboard = _items.Select(ToDto).ToList();
        _hub.Publish("clipboard", _hub.State.Clipboard);
    }

    private static ClipItem ToDto(Entry e)
    {
        var preview = e.Kind switch
        {
            "text" => Excerpt(e.Text ?? ""),
            "files" => e.Files!.Count == 1 ? Path.GetFileName(e.Files[0]) : $"{Path.GetFileName(e.Files![0])} +{e.Files.Count - 1} more",
            _ => e.Thumb ?? "",
        };
        return new ClipItem(e.Id, e.Kind, preview, e.Source, e.Pinned, e.CopiedAt);
    }

    private static string Excerpt(string s)
    {
        var oneLine = string.Join(' ', s.Split(new[] { '\r', '\n', '\t' }, StringSplitOptions.RemoveEmptyEntries)).Trim();
        return oneLine.Length > 240 ? oneLine[..240] + "…" : oneLine;
    }

    public void Recopy(string id)
    {
        var e = _items.FirstOrDefault(x => x.Id == id);
        if (e is null) return;
        _selfWrite = true;
        try
        {
            switch (e.Kind)
            {
                case "text": Clipboard.SetText(e.Text!); break;
                case "files":
                    var sc = new StringCollection();
                    sc.AddRange(e.Files!.ToArray());
                    Clipboard.SetFileDropList(sc);
                    break;
                case "image":
                    using (var ms = new MemoryStream(e.Png!)) using (var img = System.Drawing.Image.FromStream(ms)) Clipboard.SetImage(img);
                    break;
            }
        }
        catch (Exception ex)
        {
            _selfWrite = false;
            Log.Warn($"Re-copy failed: {ex.Message}");
            return;
        }
        e.CopiedAt = Epoch.Now;
        _items.Remove(e);
        _items.Insert(0, e);
        Publish();
    }

    public void SetPinned(string id, bool pinned)
    {
        var e = _items.FirstOrDefault(x => x.Id == id);
        if (e is null) return;
        e.Pinned = pinned;
        SavePins();
        Trim();
        Publish();
    }

    public void Delete(string id)
    {
        _items.RemoveAll(x => x.Id == id);
        SavePins();
        Publish();
    }

    public void Clear()
    {
        _items.RemoveAll(x => !x.Pinned);
        Publish();
    }

    /// <summary>Drops unpinned history from a process just excluded.</summary>
    public void ForgetProcess(string process)
    {
        _items.RemoveAll(x => !x.Pinned && x.Source.Equals(process, StringComparison.OrdinalIgnoreCase));
        Publish();
    }

    private void SavePins()
    {
        try
        {
            Directory.CreateDirectory(ConfigStore.Dir);
            var pins = _items.Where(i => i.Pinned && i.Kind != "image").ToList();
            SecureFile.WriteText(_pinsPath, JsonSerializer.Serialize(pins, Json.Options));
        }
        catch (Exception ex) { Log.Warn($"Saving pins failed: {ex.Message}"); }
    }

    private void LoadPins()
    {
        try
        {
            if (SecureFile.ReadText(_pinsPath) is not { } text) return;
            var pins = JsonSerializer.Deserialize<List<Entry>>(text, Json.Options);
            if (pins is not null) _items.AddRange(pins.Where(p => p.Pinned));
            if (!SecureFile.IsEncrypted(_pinsPath)) SavePins();
        }
        catch (Exception ex) { Log.Warn($"Loading pins failed: {ex.Message}"); }
    }

    public void Dispose()
    {
        Stop();
        DestroyHandle();
    }
}
