using PulseNotch.Bridge;

namespace PulseNotch.Services;

/// <summary>
/// File shelf: holds references to dropped files (nothing is copied). Dragging an item back out
/// runs an OLE drag with the file path; a completed drop removes it from the shelf.
/// </summary>
public sealed class ShelfService
{
    private readonly EventHub _hub;
    private readonly List<ShelfItem> _items = new();

    public ShelfService(EventHub hub) => _hub = hub;

    public IReadOnlyList<ShelfItem> Items => _items;

    public void Add(IEnumerable<string> paths)
    {
        foreach (var p in paths)
        {
            try
            {
                if (_items.Any(i => i.Path.Equals(p, StringComparison.OrdinalIgnoreCase))) continue;
                var isDir = Directory.Exists(p);
                if (!isDir && !File.Exists(p)) continue;
                long size = isDir ? 0 : new FileInfo(p).Length;
                var name = Path.GetFileName(p.TrimEnd(Path.DirectorySeparatorChar));
                var ext = isDir ? "folder" : Path.GetExtension(p).TrimStart('.').ToLowerInvariant();
                _items.Add(new ShelfItem(Guid.NewGuid().ToString("N")[..10], name, p, size, ext));
            }
            catch (Exception ex) { Config.Log.Warn($"Shelf add skipped {p}: {ex.Message}"); }
        }
        Publish();
    }

    public void Remove(string id)
    {
        _items.RemoveAll(i => i.Id == id);
        Publish();
    }

    public ShelfItem? Find(string id) => _items.FirstOrDefault(i => i.Id == id);

    /// <summary>Runs the OS drag for one item. Must be called on the UI thread while a mouse button is down.</summary>
    public void DragOut(Control source, string id)
    {
        var item = Find(id);
        if (item is null) return;
        if (!File.Exists(item.Path) && !Directory.Exists(item.Path))
        {
            Remove(id); // file was moved or deleted meanwhile
            return;
        }
        var data = new DataObject(DataFormats.FileDrop, new[] { item.Path });
        var result = source.DoDragDrop(data, DragDropEffects.Copy | DragDropEffects.Move | DragDropEffects.Link);
        if (result != DragDropEffects.None) Remove(id);
    }

    private void Publish()
    {
        _hub.State.Shelf = _items.ToList();
        _hub.Publish("shelf", _hub.State.Shelf);
    }
}
