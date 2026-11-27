using System.Numerics;
using System.Runtime.InteropServices;
using Windows.UI.Composition;
using Windows.UI.Composition.Desktop;
using WinRT;

namespace PulseNotch.Native;

/// <summary>
/// Real-time glass from the Windows compositor, the same source Windows' own Acrylic uses.
///
/// Visual tree on the notch window (Windows.UI.Composition, replaces the plain DirectComposition root):
///   root
///    ├─ blur  : SpriteVisual painted with a HostBackdropBrush (the live, already-blurred desktop behind
///    │          the window), clipped to a rounded rectangle that follows the island every frame
///    └─ web   : ContainerVisual that WebView2 renders into (CoreWebView2CompositionController.RootVisualTarget)
///
/// DWM draws the blur, so it updates with whatever is behind the island at display refresh rate:
/// no screen capture, no copy into the page, no shader snapshot.
/// </summary>
internal sealed unsafe class NativeGlass : IDisposable
{
    private static readonly Guid IID_ICompositorDesktopInterop = new("29E691FA-4567-4DCA-B319-D0F207EB6807");
    private const int DWMWA_USE_HOSTBACKDROPBRUSH = 17;

    [StructLayout(LayoutKind.Sequential)]
    private struct DispatcherQueueOptions { public int dwSize; public int threadType; public int apartmentType; }

    [DllImport("CoreMessaging.dll")]
    private static extern int CreateDispatcherQueueController(DispatcherQueueOptions options, out IntPtr controller);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    private static IntPtr _queueController; // one per UI thread, lives for the process

    private readonly Compositor _compositor;
    private readonly DesktopWindowTarget _target;
    private readonly ContainerVisual _root;
    private readonly SpriteVisual _blur;
    private readonly CompositionRoundedRectangleGeometry _shape;
    private readonly ContainerVisual _web;

    private bool _enabled;
    private float _strength = 1f;
    private RectangleF _last;
    private RectangleF _prev;
    private float _radius;
    private float _opacity = 1f;
    private readonly System.Windows.Forms.Timer _settle = new() { Interval = 60 };

    /// <summary>The visual WebView2 renders into, as a COM object for RootVisualTarget.</summary>
    public object WebTarget { get; }

    public NativeGlass(IntPtr hwnd)
    {
        EnsureDispatcherQueue();
        // Windows 11 only lets a Win32 window use host backdrop brushes after it opts in. Ignored on Windows 10.
        var on = 1;
        _ = DwmSetWindowAttribute(hwnd, DWMWA_USE_HOSTBACKDROPBRUSH, ref on, sizeof(int));

        _compositor = new Compositor();
        _target = CreateTarget(_compositor, hwnd);

        _root = _compositor.CreateContainerVisual();
        _root.RelativeSizeAdjustment = Vector2.One;
        _target.Root = _root;

        _shape = _compositor.CreateRoundedRectangleGeometry();
        _blur = _compositor.CreateSpriteVisual();
        _blur.Brush = _compositor.CreateHostBackdropBrush();
        _blur.Clip = _compositor.CreateGeometricClip(_shape);
        _blur.IsVisible = false;
        _root.Children.InsertAtBottom(_blur);

        _web = _compositor.CreateContainerVisual();
        _web.RelativeSizeAdjustment = Vector2.One;
        _root.Children.InsertAtTop(_web);

        WebTarget = Marshal.GetObjectForIUnknown(((IWinRTObject)_web).NativeObject.ThisPtr);

        // While the island animates, the blur leads by one frame (see SetShape). Once messages stop, snap to the exact shape.
        _settle.Tick += (_, _) => { _settle.Stop(); Place(_last); };
    }

    /// <summary>Show or hide the blur. Strength 0..1 mixes the blurred backdrop with the clear desktop.</summary>
    public void SetEnabled(bool on, float strength)
    {
        _enabled = on;
        _strength = Math.Clamp(strength, 0f, 1f);
        Apply();
    }

    /// <summary>The island's footprint in client pixels, its corner radius and its opacity, sent by the page every frame.</summary>
    public void SetShape(RectangleF r, float radius, float opacity)
    {
        _radius = radius;
        _opacity = opacity;
        _prev = _last;
        _last = r;
        // The page reports a frame after it drew it, so the blur would trail a moving edge. Extrapolate one
        // frame along the current motion while it's moving; the settle timer puts it back exactly.
        var moving = _prev.Width > 0 && r.Width > 0 && _prev != r;
        Place(moving ? Lead(_prev, r) : r);
        _settle.Stop();
        if (moving) _settle.Start();
    }

    private static RectangleF Lead(RectangleF a, RectangleF b) => RectangleF.FromLTRB(
        b.Left + (b.Left - a.Left), b.Top + (b.Top - a.Top),
        b.Right + (b.Right - a.Right), b.Bottom + (b.Bottom - a.Bottom));

    private void Place(RectangleF r)
    {
        if (r.Width <= 0 || r.Height <= 0) { _blur.IsVisible = false; return; }
        _blur.Offset = new Vector3(r.X, r.Y, 0);
        _blur.Size = new Vector2(r.Width, r.Height);
        _shape.Size = new Vector2(r.Width, r.Height);
        var rad = Math.Min(_radius, Math.Min(r.Width, r.Height) / 2);
        _shape.CornerRadius = new Vector2(rad, rad);
        Apply();
    }

    private void Apply()
    {
        _blur.Opacity = _strength * Math.Clamp(_opacity, 0f, 1f);
        _blur.IsVisible = _enabled && _last.Width > 0 && _last.Height > 0 && _blur.Opacity > 0.01f;
    }

    private static void EnsureDispatcherQueue()
    {
        if (Windows.System.DispatcherQueue.GetForCurrentThread() is not null) return;
        // DQTYPE_THREAD_CURRENT = 2, DQTAT_COM_STA = 2 (the WinForms UI thread is STA).
        var opts = new DispatcherQueueOptions { dwSize = Marshal.SizeOf<DispatcherQueueOptions>(), threadType = 2, apartmentType = 2 };
        var hr = CreateDispatcherQueueController(opts, out _queueController);
        if (hr < 0) throw new COMException("CreateDispatcherQueueController failed", hr);
    }

    private static DesktopWindowTarget CreateTarget(Compositor compositor, IntPtr hwnd)
    {
        var unk = ((IWinRTObject)compositor).NativeObject.ThisPtr;
        var iid = IID_ICompositorDesktopInterop;
        var hr = Marshal.QueryInterface(unk, ref iid, out var interop);
        if (hr < 0) throw new COMException("ICompositorDesktopInterop unavailable", hr);
        try
        {
            // ICompositorDesktopInterop : IUnknown → CreateDesktopWindowTarget(HWND, BOOL isTopmost, IDesktopWindowTarget**) = slot 3
            var create = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int, IntPtr*, int>)(*(IntPtr**)interop)[3];
            IntPtr target;
            hr = create(interop, hwnd, 1, &target);
            if (hr < 0) throw new COMException("CreateDesktopWindowTarget failed", hr);
            try { return DesktopWindowTarget.FromAbi(target); }
            finally { Marshal.Release(target); }
        }
        finally { Marshal.Release(interop); }
    }

    public void Dispose()
    {
        _settle.Dispose();
        if (WebTarget is not null) Marshal.ReleaseComObject(WebTarget);
        _blur.Dispose();
        _web.Dispose();
        _root.Dispose();
        _target.Dispose();
        _compositor.Dispose();
    }
}
