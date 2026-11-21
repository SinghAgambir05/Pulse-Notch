using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Shell;

/// <summary>
/// "Live glass": captures the desktop pixels behind the notch window so the page can refract
/// (Glass) or blur (Acrylic) what's really there. A page can't see behind its own window, so the
/// host supplies it.
///
/// The window is marked WDA_EXCLUDEFROMCAPTURE (Windows 10 2004+), so the capture shows what's
/// *under* the island, not the island itself. Side effect: PulseNotch doesn't appear in
/// screenshots or recordings while live glass is on.
///
/// Cost control: one GDI BitBlt of the window rect (~640×400 DIPs). Every 350 ms while the card is
/// open or hovered, every 2 s otherwise, none during fullscreen games. A 24×15 fingerprint skips
/// sending when nothing behind changed.
/// </summary>
public sealed class BackdropCapture : IDisposable
{
    private const uint WDA_NONE = 0x0;
    private const uint WDA_EXCLUDEFROMCAPTURE = 0x11;
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);

    private readonly Form _owner;
    private readonly Func<bool> _fast;
    private readonly Func<bool> _paused;
    private readonly Action<string, double> _send;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 350 };
    private static readonly ImageCodecInfo Jpeg = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
    private ulong _lastHash;
    private long _lastSlow;
    private bool _on;

    public BackdropCapture(Form owner, Func<bool> fast, Func<bool> paused, Action<string, double> send)
    {
        _owner = owner;
        _fast = fast;
        _paused = paused;
        _send = send;
        _timer.Tick += (_, _) => Tick(force: false);
    }

    private bool _hideAlways;

    /// <summary>Keep the window out of screenshots and recordings even while live glass is off.</summary>
    public void SetHideAlways(bool hide)
    {
        _hideAlways = hide;
        if (_owner.IsHandleCreated) SetWindowDisplayAffinity(_owner.Handle, _on || hide ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE);
    }

    public void SetEnabled(bool on)
    {
        if (on == _on) return;
        if (on && !SetWindowDisplayAffinity(_owner.Handle, WDA_EXCLUDEFROMCAPTURE))
        {
            Log.Warn($"Live glass unavailable (SetWindowDisplayAffinity error {Marshal.GetLastWin32Error()}); needs Windows 10 2004 or later.");
            return;
        }
        if (!on && !_hideAlways) SetWindowDisplayAffinity(_owner.Handle, WDA_NONE);
        _on = on;
        if (on) { _timer.Start(); Now(); } else _timer.Stop();
    }

    /// <summary>Capture immediately (e.g. the card is about to open).</summary>
    public void Now()
    {
        _lastHash = 0;
        Tick(force: true);
    }

    private void Tick(bool force)
    {
        if (!_on || !_owner.Visible || _paused()) return;
        var now = Environment.TickCount64;
        if (!force && !_fast() && now - _lastSlow < 2000) return;
        _lastSlow = now;
        try
        {
            Win32.GetWindowRect(_owner.Handle, out var r);
            if (r.Width <= 0 || r.Height <= 0) return;
            using var bmp = new Bitmap(r.Width, r.Height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(bmp))
                g.CopyFromScreen(r.Left, r.Top, 0, 0, new Size(r.Width, r.Height), CopyPixelOperation.SourceCopy | CopyPixelOperation.CaptureBlt);

            var (hash, lum) = Fingerprint(bmp);
            if (hash == _lastHash) return;
            _lastHash = hash;

            using var ms = new MemoryStream();
            using var p = new EncoderParameters(1);
            p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
            bmp.Save(ms, Jpeg, p);
            _send("data:image/jpeg;base64," + Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length), lum);
        }
        catch (Exception ex) { Log.Warn($"Backdrop capture failed: {ex.Message}"); }
    }

    /// <summary>Cheap change detector + brightness of the area the island covers (top-centre).</summary>
    private static (ulong hash, double lum) Fingerprint(Bitmap src)
    {
        const int W = 24, H = 15;
        using var small = new Bitmap(W, H, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(small))
        {
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear;
            g.DrawImage(src, 0, 0, W, H);
        }
        var data = small.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            var bytes = new byte[data.Stride * H];
            Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            ulong hash = 1469598103934665603UL;
            double lumSum = 0; int lumN = 0;
            for (int y = 0; y < H; y++)
                for (int x = 0; x < W; x++)
                {
                    int i = y * data.Stride + x * 3;
                    byte b = bytes[i], gg = bytes[i + 1], rr = bytes[i + 2];
                    hash = (hash ^ (ulong)((rr >> 3) << 10 | (gg >> 3) << 5 | (b >> 3))) * 1099511628211UL;
                    // The island lives in the top ~70% of the window, horizontally centred.
                    if (y < H * 0.7 && x >= W / 8 && x < W - W / 8)
                    {
                        lumSum += (0.2126 * rr + 0.7152 * gg + 0.0722 * b) / 255.0;
                        lumN++;
                    }
                }
            return (hash, lumN > 0 ? Math.Round(lumSum / lumN, 3) : 0.3);
        }
        finally { small.UnlockBits(data); }
    }

    public void Dispose()
    {
        _timer.Dispose();
        if (_on && _owner.IsHandleCreated) SetWindowDisplayAffinity(_owner.Handle, WDA_NONE);
    }
}
