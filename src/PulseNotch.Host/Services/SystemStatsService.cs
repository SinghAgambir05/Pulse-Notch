using LibreHardwareMonitor.Hardware;
using PulseNotch.Bridge;
using PulseNotch.Config;
using PulseNotch.Native;

namespace PulseNotch.Services;

/// <summary>
/// Battery, CPU load and CPU temperature for the pill's resting face. Runs only while a resting face
/// needs it, every 2 s. CPU load: GetSystemTimes deltas. Battery: PowerStatus. Temperature:
/// LibreHardwareMonitor's CPU package sensor (many boards only expose it to administrators).
/// </summary>
public sealed class SystemStatsService : IDisposable
{
    private readonly Action<SystemStats> _publish;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 2000 };
    private ulong _idle, _total;
    private string _want = "";
    private Computer? _lhm;
    private bool _lhmFailed;

    public SystemStatsService(Action<SystemStats> publish)
    {
        _publish = publish;
        _timer.Tick += (_, _) => Sample();
    }

    /// <summary>face = the resting face in use; anything that needs no live reading stops the timer.</summary>
    public void Configure(string face, bool widgetsNeedStats = false)
    {
        _want = face is "battery" or "cpu" or "temperature" ? face : widgetsNeedStats ? "widgets" : "";
        if (_want == "") { _timer.Stop(); CloseLhm(); return; }
        if (_want is not ("temperature" or "widgets")) CloseLhm();
        Sample();
        _timer.Start();
    }

    private void Sample()
    {
        double? cpu = null;
        if (Win32.GetSystemTimes(out var idle, out var kernel, out var user))
        {
            ulong i = idle.Value, t = kernel.Value + user.Value;
            if (_total != 0 && t > _total) cpu = Math.Round(100.0 * (1 - (double)(i - _idle) / (t - _total)), 0);
            _idle = i; _total = t;
        }
        var ps = System.Windows.Forms.SystemInformation.PowerStatus;
        int? battery = ps.BatteryChargeStatus.HasFlag(System.Windows.Forms.BatteryChargeStatus.NoSystemBattery) || ps.BatteryLifePercent > 1.0f
            ? null : (int)Math.Round(ps.BatteryLifePercent * 100);
        var charging = ps.PowerLineStatus == System.Windows.Forms.PowerLineStatus.Online;
        double? ram = null;
        var mem = new Win32.MEMORYSTATUSEX();
        if (Win32.GlobalMemoryStatusEx(mem)) ram = mem.dwMemoryLoad;
        _publish(new SystemStats(cpu, battery, charging, _want is "temperature" or "widgets" ? CpuTemp() : null, ram, Environment.TickCount64 / 60_000));
    }

    private double? CpuTemp()
    {
        if (_lhmFailed) return null;
        try
        {
            if (_lhm is null) { _lhm = new Computer { IsCpuEnabled = true }; _lhm.Open(); }
            foreach (var hw in _lhm.Hardware)
            {
                hw.Update();
                var s = hw.Sensors.Where(x => x.SensorType == SensorType.Temperature && x.Value is > 0)
                    .OrderByDescending(x => x.Name.Contains("Package", StringComparison.OrdinalIgnoreCase) || x.Name.Contains("Tctl", StringComparison.OrdinalIgnoreCase))
                    .FirstOrDefault();
                if (s?.Value is float v) return Math.Round(v);
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"CPU temperature unavailable: {ex.Message}");
            _lhmFailed = true;
            CloseLhm();
        }
        return null;
    }

    private void CloseLhm()
    {
        try { _lhm?.Close(); } catch { }
        _lhm = null;
    }

    public void Dispose()
    {
        _timer.Dispose();
        CloseLhm();
    }
}
