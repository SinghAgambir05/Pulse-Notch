using System.IO.MemoryMappedFiles;
using System.Management;
using System.Text;

namespace PulseNotch.Services;

/// <summary>
/// CPU temperature when LibreHardwareMonitor can't read it (no PawnIO driver installed):
///  1. HWiNFO's shared memory, when HWiNFO is running with "Shared Memory Support" on (exact package temp).
///  2. The ACPI thermal zone Windows exposes over WMI (a board/CPU zone; coarser, but needs no driver).
/// </summary>
internal static class CpuTempFallback
{
    private const string HwInfoMap = "Global\\HWiNFO_SENS_SM2";
    private const uint HwInfoSignature = 0x53695748; // "HWiS"

    private static readonly string[] Preferred =
    {
        "CPU Package", "CPU (Tctl/Tdie)", "CPU Die (average)", "CPU (Tdie)", "Core Max", "CPU", "CPU Core",
    };

    private static bool _acpiUnavailable;

    public static (double? Celsius, string? Source) Read()
    {
        var h = FromHwInfo();
        if (h is not null) return (h, "HWiNFO");
        var a = FromAcpi();
        if (a is not null) return (a, "ACPI");
        return (null, null);
    }

    /// <summary>Reads HWiNFO's sensor shared memory (packed structs, documented by HWiNFO).</summary>
    internal static double? FromHwInfo()
    {
        try
        {
            using var mmf = MemoryMappedFile.OpenExisting(HwInfoMap, MemoryMappedFileRights.Read);
            using var view = mmf.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read);
            return ParseHwInfo(i => view.ReadByte(i), view.Capacity);
        }
        catch { return null; } // not running, or shared memory turned off
    }

    /// <summary>
    /// Header: signature@0, version@4, revision@8, poll time@12 (8 bytes), sensor section offset@20, size@24,
    /// count@28, reading section offset@32, reading element size@36, reading count@40.
    /// Reading: type@0 (1 = temperature), sensor index@4, id@8, original label@12 (128 chars),
    /// user label@140 (128), unit@268 (16), value@284 (double).
    /// </summary>
    internal static double? ParseHwInfo(Func<long, byte> at, long capacity)
    {
        uint U32(long o) => (uint)(at(o) | at(o + 1) << 8 | at(o + 2) << 16 | at(o + 3) << 24);
        double F64(long o)
        {
            var b = new byte[8];
            for (var i = 0; i < 8; i++) b[i] = at(o + i);
            return BitConverter.ToDouble(b, 0);
        }
        string Str(long o, int max)
        {
            var sb = new StringBuilder();
            for (var i = 0; i < max; i++) { var c = at(o + i); if (c == 0) break; sb.Append((char)c); }
            return sb.ToString();
        }

        if (capacity < 44 || U32(0) != HwInfoSignature) return null;
        long readOff = U32(32), readSize = U32(36), readCount = U32(40);
        if (readSize < 292 || readCount > 100_000) return null;
        var temps = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        for (long i = 0; i < readCount; i++)
        {
            var o = readOff + i * readSize;
            if (o + 292 > capacity) break;
            if (U32(o) != 1) continue; // temperature
            var label = Str(o + 12, 128);
            var v = F64(o + 284);
            if (v is > 0 and < 150 && !temps.ContainsKey(label)) temps[label] = v;
        }
        foreach (var name in Preferred)
            if (temps.TryGetValue(name, out var t)) return Math.Round(t);
        return null;
    }

    /// <summary>Hottest ACPI thermal zone (WMI root\WMI MSAcpi_ThermalZoneTemperature, tenths of a kelvin).</summary>
    internal static double? FromAcpi()
    {
        if (_acpiUnavailable) return null;
        try
        {
            using var searcher = new ManagementObjectSearcher(new ManagementScope(@"root\WMI"),
                new SelectQuery("SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature"));
            double? best = null;
            foreach (ManagementObject mo in searcher.Get())
            {
                using (mo)
                {
                    var c = AcpiToCelsius(Convert.ToDouble(mo["CurrentTemperature"]));
                    if (c is not null && (best is null || c > best)) best = c;
                }
            }
            if (best is null) _acpiUnavailable = true;
            return best;
        }
        catch
        {
            _acpiUnavailable = true; // not supported on this PC: stop asking
            return null;
        }
    }

    internal static double? AcpiToCelsius(double tenthsKelvin)
    {
        var c = tenthsKelvin / 10.0 - 273.15;
        return c is > 5 and < 120 ? Math.Round(c) : null;
    }
}
