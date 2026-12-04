using System.Runtime.InteropServices;

namespace PulseNotch.Native;

/// <summary>
/// Windows' own network profile (Settings > Network > Public / Private). Public is what Windows uses
/// for cafés, hotels and airports, where others on the Wi-Fi could read plain-HTTP traffic.
/// </summary>
public static class NetworkCategory
{
    /// <summary>"Public", "Private", "Domain" for each connected network, or why it couldn't tell.</summary>
    public static string Describe(out bool trusted)
    {
        trusted = false;
        try
        {
            var nlm = (INetworkListManager)new NetworkListManagerClass();
            var e = nlm.GetNetworks(1); // NLM_ENUM_NETWORK_CONNECTED
            var names = new List<string>();
            var allTrusted = true;
            while (e.Next(1, out var net, out var fetched) == 0 && fetched == 1)
            {
                net.GetCategory(out var cat);
                names.Add(cat switch { 0 => "Public", 1 => "Private", 2 => "Domain", _ => $"category {cat}" });
                if (cat == 0) allTrusted = false;
                Marshal.ReleaseComObject(net);
            }
            if (names.Count == 0) return "no connected network";
            trusted = allTrusted;
            return string.Join(", ", names);
        }
        catch (Exception ex)
        {
            return $"profile unavailable: {ex.Message}";
        }
    }

    /// <summary>True when every connected network is Private or Domain. False on Public, or when it can't tell.</summary>
    public static bool IsTrusted()
    {
        var what = Describe(out var ok);
        if (!ok) Config.Log.Warn($"Network not trusted for phone sharing: {what}");
        return ok;
    }

    [ComImport, Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B")]
    private class NetworkListManagerClass { }

    [ComImport, Guid("DCB00000-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    private interface INetworkListManager
    {
        IEnumNetworks GetNetworks(int flags);
    }

    [ComImport, Guid("DCB00003-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    private interface IEnumNetworks
    {
        [return: MarshalAs(UnmanagedType.IUnknown)] object NewEnum();
        [PreserveSig] int Next(int celt, out INetwork elt, out int fetched);
    }

    [ComImport, Guid("DCB00002-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    private interface INetwork
    {
        void _GetName(); void _SetName(); void _GetDescription(); void _SetDescription(); void _GetNetworkId();
        void _GetDomainType(); void _GetNetworkConnections(); void _GetTimeCreatedAndConnected();
        void _IsConnectedToInternet(); void _IsConnected(); void _GetConnectivity();
        [PreserveSig] int GetCategory(out int category);
    }
}
