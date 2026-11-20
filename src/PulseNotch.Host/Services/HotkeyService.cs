using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>Global hotkeys via RegisterHotKey on a message-only window. Zero cost while idle.</summary>
public sealed class HotkeyService : NativeWindow, IDisposable
{
    private readonly Dictionary<int, Action> _actions = new();
    private int _nextId = 0xB000;

    public HotkeyService()
    {
        CreateHandle(new CreateParams { Parent = new IntPtr(-3) /* HWND_MESSAGE */ });
    }

    /// <summary>Registers "Ctrl+Alt+M"-style combos. Returns the id, or null if the combo is taken or invalid.</summary>
    public int? Register(string combo, Action action)
    {
        if (!TryParse(combo, out var mods, out var vk)) { Log.Warn($"Hotkey not understood: {combo}"); return null; }
        var id = _nextId++;
        if (!Win32.RegisterHotKey(Handle, id, mods | Win32.MOD_NOREPEAT, vk))
        {
            Log.Warn($"Hotkey {combo} is already used by another app (error {System.Runtime.InteropServices.Marshal.GetLastWin32Error()}).");
            return null;
        }
        _actions[id] = action;
        return id;
    }

    public void Unregister(int? id)
    {
        if (id is null) return;
        Win32.UnregisterHotKey(Handle, id.Value);
        _actions.Remove(id.Value);
    }

    public static bool TryParse(string combo, out uint mods, out uint vk)
    {
        mods = 0;
        vk = 0;
        foreach (var raw in combo.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            switch (raw.ToLowerInvariant())
            {
                case "ctrl": case "control": mods |= Win32.MOD_CONTROL; continue;
                case "alt": mods |= Win32.MOD_ALT; continue;
                case "shift": mods |= Win32.MOD_SHIFT; continue;
                case "win": case "meta": mods |= Win32.MOD_WIN; continue;
            }
            if (raw.Length == 1 && char.IsLetterOrDigit(raw[0])) vk = char.ToUpperInvariant(raw[0]);
            else if (Enum.TryParse<Keys>(raw, ignoreCase: true, out var key)) vk = (uint)key;
            else
            {
                vk = raw.ToLowerInvariant() switch
                {
                    "space" or " " => (uint)Keys.Space,
                    "arrowup" => (uint)Keys.Up,
                    "arrowdown" => (uint)Keys.Down,
                    "arrowleft" => (uint)Keys.Left,
                    "arrowright" => (uint)Keys.Right,
                    "backquote" or "`" => (uint)Keys.Oemtilde,
                    "minus" or "-" => (uint)Keys.OemMinus,
                    "equal" or "=" => (uint)Keys.Oemplus,
                    _ => 0,
                };
            }
        }
        return mods != 0 && vk != 0;
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == Win32.WM_HOTKEY && _actions.TryGetValue(m.WParam.ToInt32(), out var action))
        {
            try { action(); } catch (Exception ex) { Log.Error("Hotkey action failed", ex); }
            return;
        }
        base.WndProc(ref m);
    }

    public void Dispose()
    {
        foreach (var id in _actions.Keys.ToList()) Win32.UnregisterHotKey(Handle, id);
        _actions.Clear();
        DestroyHandle();
    }
}
