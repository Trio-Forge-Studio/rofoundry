// Embedded so the packaged server can build the launcher without a companion source file.
export const windowsLauncher = String.raw`
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

internal static class Launcher
{
    private const uint Suspended = 0x4, UnicodeEnvironment = 0x400, ExtendedStartup = 0x80000,
        NoWindow = 0x08000000, UseStdHandles = 0x100;
    private const uint ActiveProcessLimit = 0x8, JobMemoryLimit = 0x200, KillOnJobClose = 0x2000, Infinite = 0xffffffff;
    private const int HandleList = 0x20002, SecurityCapabilities = 0x20009, JobList = 0x2000d;
    private const int ExtendedJobInformation = 9;
    private const int TokenIsAppContainer = 29, TokenCapabilities = 30;

    [StructLayout(LayoutKind.Sequential)]
    private struct Capabilities
    {
        public IntPtr Sid, Groups;
        public uint Count, Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Startup
    {
        public int Size;
        public IntPtr Reserved, Desktop, Title;
        public uint X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public ushort Show, ReservedSize;
        public IntPtr ReservedBytes, Input, Output, Error, Attributes;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo
    {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JobLimits
    {
        public BasicLimits Basic;
        public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }

    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    private static extern int CreateAppContainerProfile(string name, string displayName, string description,
        IntPtr capabilities, uint count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    private static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll")]
    private static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int kind, out int value, uint size, out uint required);
    [DllImport("advapi32.dll", EntryPoint = "GetTokenInformation", SetLastError = true)]
    private static extern bool GetTokenGroupsHeader(IntPtr token, int kind, out long value, uint size, out uint required);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, IntPtr name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, uint flags, ref IntPtr bytes);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr key, IntPtr value, IntPtr size,
        IntPtr previous, IntPtr returnedSize);
    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GetStdHandle(int number);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DuplicateHandle(IntPtr source, IntPtr handle, IntPtr target, out IntPtr duplicate,
        uint access, bool inherit, uint options);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcess(string file, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory,
        ref Startup startup, out ProcessInfo process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool all, uint timeout);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(IntPtr process, out int code);

    private static void Check(bool success, string operation)
    {
        if (success) return;
        int error = Marshal.GetLastWin32Error();
        throw new Win32Exception(error, operation + " (Win32 " + error + "): " + new Win32Exception(error).Message);
    }

    private static void GrantJobAccess(string path, IntPtr sid)
    {
        var access = Directory.GetAccessControl(path, AccessControlSections.Access);
        access.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid), FileSystemRights.Modify,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None,
            AccessControlType.Allow));
        Directory.SetAccessControl(path, access);
    }

    // Windows checks the folder rights of the container as well as those of the user.
    private static void RequireContainerAccess(string blender)
    {
        var rules = File.GetAccessControl(blender, AccessControlSections.Access)
            .GetAccessRules(true, true, typeof(SecurityIdentifier));
        foreach (FileSystemAccessRule rule in rules)
        {
            string id = rule.IdentityReference.Value;
            if (rule.AccessControlType == AccessControlType.Allow && (id == "S-1-15-2-1" || id == "S-1-15-2-2")
                && (rule.FileSystemRights & FileSystemRights.ReadAndExecute) == FileSystemRights.ReadAndExecute) return;
        }
        throw new InvalidOperationException("Windows does not let isolated apps read " + Path.GetDirectoryName(blender)
            + ". Install Blender in Program Files, with its own installer or with Steam.");
    }

    private static void AddAttribute(IntPtr attributes, int key, IntPtr value, int size, string name)
    {
        Check(UpdateProcThreadAttribute(attributes, 0, (IntPtr)key, value, (IntPtr)size, IntPtr.Zero, IntPtr.Zero),
            "Set " + name);
    }

    private static string Quote(string value)
    {
        // Windows command line arguments double backslashes immediately before a quote.
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char character in value)
        {
            if (character == '\\') { slashes++; continue; }
            if (character == '"') result.Append('\\', slashes + 1);
            result.Append('\\', slashes).Append(character);
            slashes = 0;
        }
        return result.Append('\\', slashes * 2).Append('"').ToString();
    }

    private static void VerifyToken(IntPtr process)
    {
        IntPtr token;
        Check(OpenProcessToken(process, 8, out token), "Open Blender token");
        try
        {
            int appContainer;
            long groupsHeader;
            uint size;
            Check(GetTokenInformation(token, TokenIsAppContainer, out appContainer, 4, out size), "Read Blender token type");
            Check(GetTokenGroupsHeader(token, TokenCapabilities, out groupsHeader, 8, out size), "Read Blender capability count");
            if (appContainer == 0 || (uint)groupsHeader != 0)
                throw new InvalidOperationException("Blender requires an AppContainer token with zero capabilities.");
        }
        finally { CloseHandle(token); }
    }

    private static int Run(string[] args, string profile, IntPtr sid, EventWaitHandle cancelled)
    {
        string blender = args[0], directory = args[1], windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        IntPtr job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
        Check(job != IntPtr.Zero, "Create Blender process job");

        IntPtr attributes = IntPtr.Zero, capabilities = IntPtr.Zero,
            jobList = IntPtr.Zero, handles = IntPtr.Zero, output = IntPtr.Zero, environment = IntPtr.Zero;
        bool initialized = false;
        ProcessInfo process = new ProcessInfo();
        try
        {
            var limits = new JobLimits
            {
                Basic = new BasicLimits
                {
                    Flags = ActiveProcessLimit | JobMemoryLimit | KillOnJobClose, ActiveProcesses = 1
                },
                JobMemory = new UIntPtr(ulong.Parse(args[2]))
            };
            Check(SetInformationJobObject(job, ExtendedJobInformation, ref limits, Marshal.SizeOf(typeof(JobLimits))),
                "Set Blender process limits");
            IntPtr size = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 3, 0, ref size);
            Check(size != IntPtr.Zero, "Size Blender process attributes");
            attributes = Marshal.AllocHGlobal(size);
            Check(InitializeProcThreadAttributeList(attributes, 3, 0, ref size), "Initialize Blender process attributes");
            initialized = true;

            int capabilitySize = Marshal.SizeOf(typeof(Capabilities));
            capabilities = Marshal.AllocHGlobal(capabilitySize);
            Marshal.StructureToPtr(new Capabilities { Sid = sid }, capabilities, false);
            AddAttribute(attributes, SecurityCapabilities, capabilities, capabilitySize, "Blender AppContainer");
            jobList = Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(jobList, job);
            AddAttribute(attributes, JobList, jobList, IntPtr.Size, "Blender process job");

            var self = GetCurrentProcess();
            Check(DuplicateHandle(self, GetStdHandle(-12), self, out output, 0, true, 2), "Duplicate Blender log stream");
            handles = Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(handles, output);
            AddAttribute(attributes, HandleList, handles, IntPtr.Size, "Blender inherited handles");
            var startup = new Startup
            {
                Size = Marshal.SizeOf(typeof(Startup)), Attributes = attributes, Flags = UseStdHandles,
                Output = output, Error = output
            };
            // CreateProcess expects the profile variables when it constructs an AppContainer environment.
            string appData = Path.Combine(directory, "appdata");
            Directory.CreateDirectory(Path.Combine(appData, "Packages", profile.ToLowerInvariant(), "AC", "Temp"));
            environment = Marshal.StringToHGlobalUni(
                "APPDATA=" + directory + "\0BLENDER_USER_RESOURCES=" + directory +
                "\0LOCALAPPDATA=" + appData + "\0PATH=" + Path.Combine(windows, "System32") +
                "\0SystemRoot=" + windows + "\0TEMP=" + directory + "\0TMP=" + directory +
                "\0USERPROFILE=" + directory + "\0WINDIR=" + windows + "\0");
            var command = new StringBuilder(Quote(blender));
            for (int i = 3; i < args.Length; i++) command.Append(' ').Append(Quote(args[i]));

            if (cancelled.WaitOne(0)) return 130;
            Check(CreateProcess(blender, command, IntPtr.Zero, IntPtr.Zero, true,
                Suspended | UnicodeEnvironment | ExtendedStartup | NoWindow, environment, directory,
                ref startup, out process), "Start isolated Blender");
            VerifyToken(process.Process);
            if (cancelled.WaitOne(0)) return 130;
            Check(ResumeThread(process.Thread) != Infinite, "Resume isolated Blender");
            uint result = WaitForMultipleObjects(2, new[] { process.Process, cancelled.SafeWaitHandle.DangerousGetHandle() },
                false, Infinite);
            if (result == 1) return 130;
            Check(result == 0, "Wait for isolated Blender");
            int exit;
            Check(GetExitCodeProcess(process.Process, out exit), "Read Blender exit status");
            return exit;
        }
        finally
        {
            // The job is attached at creation. Closing the sole job handle also handles launcher crashes.
            if (process.Process != IntPtr.Zero)
            {
                if (WaitForSingleObject(process.Process, 0) != 0) TerminateJobObject(job, 130);
                CloseHandle(job);
                WaitForSingleObject(process.Process, Infinite);
                CloseHandle(process.Process);
                CloseHandle(process.Thread);
            }
            else CloseHandle(job);
            if (initialized) DeleteProcThreadAttributeList(attributes);
            if (output != IntPtr.Zero) CloseHandle(output);
            foreach (var pointer in new[] { attributes, capabilities, jobList, handles, environment })
                Marshal.FreeHGlobal(pointer);
        }
    }

    private static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var cancelled = new EventWaitHandle(false, EventResetMode.ManualReset);
        var parent = new Thread(() =>
        {
            try { Console.OpenStandardInput().ReadByte(); }
            finally { cancelled.Set(); }
        }) { IsBackground = true };
        parent.Start();
        string profile = "RoFoundry.Blender." + Guid.NewGuid().ToString("N");
        IntPtr sid = IntPtr.Zero;
        try
        {
            Marshal.ThrowExceptionForHR(CreateAppContainerProfile(profile, profile, profile, IntPtr.Zero, 0, out sid));
            try
            {
                RequireContainerAccess(args[0]);
                GrantJobAccess(args[1], sid);
                return Run(args, profile, sid, cancelled);
            }
            finally { Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(profile)); }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("Windows Blender sandbox: " + error.Message);
            return 125;
        }
        finally { if (sid != IntPtr.Zero) FreeSid(sid); }
    }
}
`;
