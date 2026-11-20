using System.Runtime.InteropServices;

namespace PulseNotch.Native;

/// <summary>
/// Minimal DirectComposition setup for WebView2 visual hosting: device → HWND target → root visual.
/// Uses raw vtable calls (no tlbimp) so the slot indices below are the whole contract:
///   IDCompositionDesktopDevice : IDCompositionDevice2 : IUnknown
///     IUnknown 0..2, IDCompositionDevice2 3..23 (Commit = 3, CreateVisual = 6), CreateTargetForHwnd = 24
///   IDCompositionTarget : IUnknown → SetRoot = 3
/// Source: dcomp.h (Windows SDK).
/// </summary>
internal sealed unsafe class DComp : IDisposable
{
    private static readonly Guid IID_IDCompositionDesktopDevice = new("5F4633FE-1E08-4CB8-8C75-CE24333F5602");

    [DllImport("dcomp.dll")]
    private static extern int DCompositionCreateDevice2(IntPtr renderingDevice, in Guid iid, out IntPtr dcompositionDevice);

    private IntPtr _device;
    private IntPtr _target;
    private IntPtr _visual;

    /// <summary>The root visual as an RCW, for CoreWebView2CompositionController.RootVisualTarget.</summary>
    public object RootVisual { get; }

    public DComp(IntPtr hwnd)
    {
        Check(DCompositionCreateDevice2(IntPtr.Zero, IID_IDCompositionDesktopDevice, out _device), "DCompositionCreateDevice2");

        // CreateTargetForHwnd(HWND, BOOL topmost, IDCompositionTarget**)
        var createTarget = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int, IntPtr*, int>)Slot(_device, 24);
        IntPtr target;
        Check(createTarget(_device, hwnd, 1, &target), "CreateTargetForHwnd");
        _target = target;

        // CreateVisual(IDCompositionVisual2**)
        var createVisual = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr*, int>)Slot(_device, 6);
        IntPtr visual;
        Check(createVisual(_device, &visual), "CreateVisual");
        _visual = visual;

        // IDCompositionTarget::SetRoot(IDCompositionVisual*)
        var setRoot = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int>)Slot(_target, 3);
        Check(setRoot(_target, _visual), "SetRoot");

        Commit();
        RootVisual = Marshal.GetObjectForIUnknown(_visual);
    }

    public void Commit()
    {
        var commit = (delegate* unmanaged[Stdcall]<IntPtr, int>)Slot(_device, 3);
        Check(commit(_device), "Commit");
    }

    private static IntPtr Slot(IntPtr comObject, int index) => (*(IntPtr**)comObject)[index];

    private static void Check(int hr, string what)
    {
        if (hr < 0) throw new COMException($"DirectComposition {what} failed", hr);
    }

    public void Dispose()
    {
        if (RootVisual is not null) Marshal.ReleaseComObject(RootVisual);
        if (_visual != IntPtr.Zero) { Marshal.Release(_visual); _visual = IntPtr.Zero; }
        if (_target != IntPtr.Zero) { Marshal.Release(_target); _target = IntPtr.Zero; }
        if (_device != IntPtr.Zero) { Marshal.Release(_device); _device = IntPtr.Zero; }
    }
}
