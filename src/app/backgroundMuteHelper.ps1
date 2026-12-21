[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'

$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class NekoBackgroundMute
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorComObject { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        [PreserveSig] int OpenPropertyStore(int stgmAccess, out IntPtr properties);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out int state);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(IntPtr audioSessionGuid, int streamFlags, out IntPtr sessionControl);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr audioSessionGuid, int streamFlags, out IntPtr audioVolume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int sessionCount);
        [PreserveSig] int GetSession(int sessionIndex, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid eventContext);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid eventContext);
        [PreserveSig] int GetGroupingParam(out Guid groupingId);
        [PreserveSig] int SetGroupingParam(ref Guid groupingId, ref Guid eventContext);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint processId);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid eventContext);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid eventContext);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

    private delegate void WinEventDelegate(IntPtr hook, uint eventType, IntPtr hwnd, int objectId, int childId, uint eventThread, uint eventTime);

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public UIntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int pointX;
        public int pointY;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr moduleHandle,
        WinEventDelegate callback, uint processId, uint threadId, uint flags);

    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(IntPtr hook);

    [DllImport("user32.dll")]
    private static extern int GetMessage(out MSG message, IntPtr hwnd, uint filterMin, uint filterMax);

    [DllImport("user32.dll")]
    private static extern bool TranslateMessage(ref MSG message);

    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessage(ref MSG message);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostThreadMessage(uint threadId, uint message, UIntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct PROCESSENTRY32
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szExeFile;
    }

    private class ProcessInfo
    {
        public uint Pid;
        public uint Parent;
        public string Name;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32First(IntPtr snapshot, ref PROCESSENTRY32 entry);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32Next(IntPtr snapshot, ref PROCESSENTRY32 entry);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);

    private static readonly object gate = new object();
    private static string[] targets = new string[0];
    private static HashSet<uint> lastPids = new HashSet<uint>();
    private static Thread worker = null;
    private static Thread hookThread = null;
    private static uint hookThreadId = 0;
    private static IntPtr hookHandle = IntPtr.Zero;
    private static WinEventDelegate hookDelegate = null;
    private static volatile bool hookReady = false;
    private static AutoResetEvent wake = new AutoResetEvent(false);
    private static volatile bool running = false;

    private static void LogError(Exception error)
    {
        if (Environment.GetEnvironmentVariable("NEKO_BACKGROUND_MUTE_DEBUG") == "1")
            Console.Error.WriteLine("NekoBackgroundMute: " + error);
    }

    private static void LogDebug(string message)
    {
        if (Environment.GetEnvironmentVariable("NEKO_BACKGROUND_MUTE_DEBUG") == "1")
            Console.Error.WriteLine("NekoBackgroundMute: " + message);
    }

    private static string Normalize(string value)
    {
        try { return Path.GetFullPath(value).TrimEnd('\\').ToLowerInvariant(); }
        catch { return (value ?? "").Trim().ToLowerInvariant(); }
    }

    private static string[] GetTargets()
    {
        lock (gate) { return targets; }
    }

    private static Dictionary<uint, ProcessInfo> ProcessSnapshot(out Dictionary<uint, List<uint>> children)
    {
        var result = new Dictionary<uint, ProcessInfo>();
        children = new Dictionary<uint, List<uint>>();
        IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
        if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1)) return result;
        try
        {
            var entry = new PROCESSENTRY32();
            entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
            if (Process32First(snapshot, ref entry))
            {
                do
                {
                    var info = new ProcessInfo { Pid = entry.th32ProcessID, Parent = entry.th32ParentProcessID, Name = entry.szExeFile ?? "" };
                    result[info.Pid] = info;
                } while (Process32Next(snapshot, ref entry));
            }
        }
        finally { CloseHandle(snapshot); }
        foreach (ProcessInfo info in result.Values)
        {
            if (info.Pid == 0 || info.Parent == 0 || info.Parent == info.Pid) continue;
            List<uint> list;
            if (!children.TryGetValue(info.Parent, out list))
            {
                list = new List<uint>();
                children[info.Parent] = list;
            }
            list.Add(info.Pid);
        }
        return result;
    }

    private static string ProcessImagePath(uint pid)
    {
        IntPtr handle = OpenProcess(0x1000, false, pid);
        if (handle == IntPtr.Zero) return null;
        try
        {
            var builder = new StringBuilder(1024);
            uint size = (uint)builder.Capacity;
            if (!QueryFullProcessImageName(handle, 0, builder, ref size)) return null;
            return builder.ToString(0, (int)size);
        }
        finally { CloseHandle(handle); }
    }

    private static HashSet<uint> PidsForPath(string path, Dictionary<uint, ProcessInfo> snapshot,
        Dictionary<uint, List<uint>> children, string[] targets)
    {
        var result = new HashSet<uint>();
        string exeName = Path.GetFileName(path);
        if (String.IsNullOrEmpty(exeName)) return result;
        string wanted = Normalize(path);
        int sameNameTargets = 0;
        foreach (string target in targets)
            if (String.Equals(Path.GetFileName(target), exeName, StringComparison.OrdinalIgnoreCase)) sameNameTargets++;
        var roots = new List<uint>();
        foreach (ProcessInfo info in snapshot.Values)
        {
            if (!String.Equals(info.Name, exeName, StringComparison.OrdinalIgnoreCase)) continue;
            string file = ProcessImagePath(info.Pid);
            if (file != null)
            {
                if (Normalize(file) == wanted) roots.Add(info.Pid);
            }
            else if (sameNameTargets == 1)
            {
                // If an elevated process image path is unavailable, only match by name when the target is unique.
                roots.Add(info.Pid);
            }
        }
        var queue = new Queue<uint>();
        foreach (uint root in roots) if (result.Add(root)) queue.Enqueue(root);
        while (queue.Count > 0)
        {
            uint parent = queue.Dequeue();
            List<uint> childList;
            if (!children.TryGetValue(parent, out childList)) continue;
            foreach (uint child in childList) if (result.Add(child)) queue.Enqueue(child);
        }
        return result;
    }

    private static bool ApplyOnce(bool forceUnmute)
    {
        string[] current = GetTargets();
        var active = new HashSet<uint>();
        var desired = new Dictionary<uint, bool>();
        uint foregroundPid = 0;
        IntPtr foreground = GetForegroundWindow();
        if (foreground != IntPtr.Zero) GetWindowThreadProcessId(foreground, out foregroundPid);

        Dictionary<uint, List<uint>> children;
        Dictionary<uint, ProcessInfo> snapshot = ProcessSnapshot(out children);
        foreach (string path in current)
        {
            HashSet<uint> pids = PidsForPath(path, snapshot, children, current);
            bool mute = !forceUnmute && !pids.Contains(foregroundPid);
            foreach (uint pid in pids)
            {
                active.Add(pid);
                desired[pid] = mute;
            }
        }
        lock (gate)
        {
            foreach (uint oldPid in lastPids)
                if (!active.Contains(oldPid) && !desired.ContainsKey(oldPid)) desired[oldPid] = false;
            lastPids = active;
        }
        if (desired.Count == 0) return false;

        IMMDevice device = null;
        object managerObject = null;
        IAudioSessionEnumerator enumerator = null;
        try
        {
            var deviceEnumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            int hr = deviceEnumerator.GetDefaultAudioEndpoint(0, 1, out device);
            if (hr != 0 || device == null) return active.Count > 0;
            Guid managerId = typeof(IAudioSessionManager2).GUID;
            hr = device.Activate(ref managerId, 23, IntPtr.Zero, out managerObject);
            if (hr != 0 || managerObject == null) return active.Count > 0;
            var manager = (IAudioSessionManager2)managerObject;
            hr = manager.GetSessionEnumerator(out enumerator);
            if (hr != 0 || enumerator == null) return active.Count > 0;
            int count = 0;
            enumerator.GetCount(out count);
            LogDebug("sessions=" + count + " desired=" + desired.Count);
            for (int index = 0; index < count; index++)
            {
                object sessionObject = null;
                try
                {
                    if (enumerator.GetSession(index, out sessionObject) != 0 || sessionObject == null) continue;
                    var control = sessionObject as IAudioSessionControl2;
                    var volume = sessionObject as ISimpleAudioVolume;
                    if (control == null || volume == null) continue;
                    uint pid = 0;
                    if (control.GetProcessId(out pid) != 0) continue;
                    if (!desired.ContainsKey(pid)) { LogDebug("session pid=" + pid + " not targeted"); continue; }
                    bool wantedMute = desired[pid];
                    bool currentMute = false;
                    if (volume.GetMute(out currentMute) != 0 || currentMute == wantedMute) continue;
                    Guid context = Guid.Empty;
                    int result = volume.SetMute(wantedMute, ref context);
                    LogDebug("pid=" + pid + " mute=" + wantedMute + " hr=" + result);
                }
                catch (Exception error) { LogError(error); }
                finally
                {
                    if (sessionObject != null && Marshal.IsComObject(sessionObject)) Marshal.ReleaseComObject(sessionObject);
                }
            }
        }
        catch (Exception error) { LogError(error); }
        finally
        {
            if (enumerator != null && Marshal.IsComObject(enumerator)) Marshal.ReleaseComObject(enumerator);
            if (managerObject != null && Marshal.IsComObject(managerObject)) Marshal.ReleaseComObject(managerObject);
            if (device != null && Marshal.IsComObject(device)) Marshal.ReleaseComObject(device);
        }
        return active.Count > 0;
    }

    private static void EnsureWorker()
    {
        if (worker != null && worker.IsAlive) return;
        wake.Reset();
        running = true;
        StartHookThread();
        worker = new Thread(delegate()
        {
            try
            {
                while (running)
                {
                    try { ApplyOnce(false); } catch (Exception error) { LogError(error); }
                    if (!running) break;
                    // Foreground changes wake this immediately; the 3s timeout is the fallback reconcile interval.
                    bool signaled = wake.WaitOne(3000);
                    LogDebug("wait woke signaled=" + signaled);
                }
            }
            finally
            {
                try { ApplyOnce(true); } catch (Exception error) { LogError(error); }
            }
        });
        worker.IsBackground = true;
        worker.Start();
    }

    private static void StartHookThread()
    {
        if (hookThread != null && hookThread.IsAlive) return;
        hookReady = false;
        hookThread = new Thread(delegate()
        {
            hookThreadId = GetCurrentThreadId();
            hookDelegate = new WinEventDelegate(delegate(IntPtr hook, uint eventType, IntPtr hwnd,
                int objectId, int childId, uint eventThread, uint eventTime)
            {
                LogDebug("foreground event hwnd=" + hwnd);
                wake.Set();
            });
            hookHandle = SetWinEventHook(3, 3, IntPtr.Zero, hookDelegate, 0, 0, 0);
            LogDebug("foreground hook=" + hookHandle);
            hookReady = true;
            try
            {
                MSG message;
                while (running && GetMessage(out message, IntPtr.Zero, 0, 0) > 0)
                {
                    TranslateMessage(ref message);
                    DispatchMessage(ref message);
                }
            }
            finally
            {
                if (hookHandle != IntPtr.Zero)
                {
                    UnhookWinEvent(hookHandle);
                    hookHandle = IntPtr.Zero;
                }
            }
        });
        hookThread.IsBackground = true;
        hookThread.Start();
        for (int index = 0; index < 100 && !hookReady; index++) Thread.Sleep(10);
    }

    public static void SetTargets(string[] paths)
    {
        var wanted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (paths != null)
        {
            foreach (string path in paths)
            {
                if (!String.IsNullOrWhiteSpace(path)) wanted.Add(Normalize(path));
            }
        }
        lock (gate) { targets = new string[wanted.Count]; wanted.CopyTo(targets); }
        LogDebug("set targets count=" + wanted.Count);
        EnsureWorker();
        wake.Set();
    }

    public static void Stop()
    {
        Thread current;
        lock (gate)
        {
            running = false;
            current = worker;
            worker = null;
        }
        wake.Set();
        if (hookThreadId != 0) PostThreadMessage(hookThreadId, 0x0012, UIntPtr.Zero, IntPtr.Zero);
        if (current != null && current.IsAlive) current.Join(4000);
        if (hookThread != null && hookThread.IsAlive) hookThread.Join(2000);
        hookThread = null;
        hookThreadId = 0;
        try { ApplyOnce(true); } catch (Exception error) { LogError(error); }
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp

try
{
    while ($null -ne ($line = [Console]::ReadLine()))
    {
        try
        {
            $command = ConvertFrom-Json -InputObject $line
            $paths = @()
            foreach ($path in @($command.paths))
            {
                if ($path -is [string] -and $path.Length -gt 0) { $paths += $path }
            }
            [NekoBackgroundMute]::SetTargets($paths)
        }
        catch { }
    }
}
finally
{
    [NekoBackgroundMute]::Stop()
}
