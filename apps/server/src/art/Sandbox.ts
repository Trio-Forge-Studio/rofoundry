import { execFile, spawn } from "node:child_process";
import { constants, rmSync } from "node:fs";
import { access, lstat, mkdtemp, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

import { windowsLauncher } from "./SandboxWindows.ts";

const blenderArguments = [
  "--background",
  "--factory-startup",
  "--disable-autoexec",
  "--offline-mode",
  "--threads",
  "2",
  "--python-exit-code",
  "1",
  "--python",
  "runner.py",
  "--",
];

function launch(
  file: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: "pipe" });
    const abort = () => {
      // The Windows helper treats EOF as cancellation and waits for its job to exit.
      child.stdin.destroy();
      if (process.platform !== "win32") child.kill("SIGKILL");
    };
    let launchError: Error | undefined;
    let output = "";
    const capture = (chunk: string) => {
      output = (output + chunk).slice(-16_384);
    };
    child.stdout.setEncoding("utf8").on("data", capture);
    child.stderr.setEncoding("utf8").on("data", capture);
    child.once("error", (error) => {
      launchError = error;
    });
    child.once("close", (code, killedBy) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason);
      else if (launchError)
        reject(new Error("Could not start the Blender sandbox.", { cause: launchError }));
      else if (code === 0) resolve();
      else {
        const detail = output.trim();
        reject(
          new Error(
            `Isolated Blender exited with ${code ?? killedBy}.${detail ? `\n${detail}` : ""}`,
          ),
        );
      }
    });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

async function validateInputs(path: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const entry = await lstat(path);
  if (entry.isDirectory()) {
    for (const name of await readdir(path)) {
      // eslint-disable-next-line no-await-in-loop -- Keep filesystem concurrency bounded across nested inputs.
      await validateInputs(join(path, name), signal);
    }
  } else if (!entry.isFile() || entry.nlink !== 1) {
    throw new Error("Blender jobs require ordinary files and directories without links.");
  }
}

async function windowsBlender() {
  const steam = process.env["ProgramFiles(x86)"];
  const directories = (process.env.PATH ?? "")
    .split(delimiter)
    .map((path) => path.replace(/^"(.*)"$/, "$1"));
  if (steam) directories.push(join(steam, "Steam", "steamapps", "common", "Blender"));
  for (const directory of directories) {
    if (!isAbsolute(directory) || directory.startsWith("\\\\")) continue;
    const executable = join(directory, "blender.exe");
    // eslint-disable-next-line no-await-in-loop -- Stop probing as soon as the first PATH match is found.
    const found = await stat(executable).then(
      (entry) => entry.isFile(),
      () => false,
    );
    if (found) return realpath(executable);
  }
  throw new Error("Install Blender and add blender.exe to PATH.");
}

async function compileLauncher(systemRoot: string) {
  const compiler = join(systemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  await access(compiler).catch(() => {
    throw new Error("The Windows Blender sandbox requires the 64-bit .NET Framework C# compiler.");
  });
  const directory = await mkdtemp(join(tmpdir(), "rofoundry-sandbox-"));
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  const env = {
    SystemRoot: systemRoot,
    WINDIR: systemRoot,
    PATH: join(systemRoot, "System32"),
    APPDATA: directory,
    LOCALAPPDATA: directory,
    USERPROFILE: directory,
    TEMP: directory,
    TMP: directory,
  };
  const source = join(directory, "Launcher.cs");
  const file = join(directory, "Launcher.exe");
  await writeFile(source, windowsLauncher, { flag: "wx" });
  await promisify(execFile)(compiler, ["/nologo", "/target:exe", "/out:" + file, source], {
    cwd: directory,
    env,
    timeout: 30_000,
    windowsHide: true,
  }).catch((cause: unknown) => {
    throw new Error("Could not compile the Windows Blender sandbox.", { cause });
  });
  return { file, directory, env };
}

let launcher: ReturnType<typeof compileLauncher> | undefined;
/** Compiles the launcher once for this process, and again if a cleanup of the temporary folder took it. */
async function windowsSandbox(systemRoot: string) {
  const current = launcher;
  const ready = await current?.then(
    ({ file }) =>
      access(file).then(
        () => true,
        () => false,
      ),
    () => false,
  );
  if (!ready && launcher === current) launcher = compileLauncher(systemRoot);
  return launcher!;
}

async function runWindows(directory: string, signal: AbortSignal) {
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !isAbsolute(systemRoot)) throw new Error("Windows SystemRoot is unavailable.");
  const blender = await windowsBlender();
  const sandbox = await windowsSandbox(systemRoot);
  // A runaway script must not take the memory of the whole computer.
  const memory = String(Math.floor(totalmem() * 0.6));
  await launch(
    sandbox.file,
    [blender, directory, memory, ...blenderArguments, directory],
    sandbox.directory,
    sandbox.env,
    signal,
  );
}

async function runLinux(directory: string, signal: AbortSignal) {
  const bwrap = "/usr/bin/bwrap";
  const blender = "/usr/bin/blender";
  await access(bwrap, constants.X_OK).catch(() => {
    throw new Error("The Linux Blender sandbox requires bubblewrap at /usr/bin/bwrap.");
  });
  await access(blender, constants.X_OK).catch(() => {
    throw new Error(
      "The Linux Blender sandbox requires a distribution Blender at /usr/bin/blender.",
    );
  });
  await launch(
    bwrap,
    [
      "--unshare-all",
      "--unshare-user",
      "--disable-userns",
      "--die-with-parent",
      "--new-session",
      "--cap-drop",
      "ALL",
      "--clearenv",
      "--setenv",
      "HOME",
      "/tmp",
      "--setenv",
      "TMPDIR",
      "/tmp",
      "--setenv",
      "BLENDER_USER_RESOURCES",
      "/tmp/blender",
      "--proc",
      "/proc",
      "--dev",
      "/dev",
      "--tmpfs",
      "/tmp",
      "--ro-bind",
      blender,
      blender,
      "--ro-bind",
      "/usr/lib",
      "/usr/lib",
      "--ro-bind-try",
      "/usr/lib64",
      "/usr/lib64",
      "--ro-bind-try",
      "/lib",
      "/lib",
      "--ro-bind-try",
      "/lib64",
      "/lib64",
      "--ro-bind-try",
      "/usr/share/blender",
      "/usr/share/blender",
      "--ro-bind-try",
      "/usr/share/fonts",
      "/usr/share/fonts",
      "--ro-bind-try",
      "/etc/fonts",
      "/etc/fonts",
      "--ro-bind-try",
      "/etc/ld.so.cache",
      "/etc/ld.so.cache",
      "--bind",
      directory,
      "/work",
      "--chdir",
      "/work",
      "--",
      blender,
      ...blenderArguments,
      "/work",
    ],
    "/",
    {},
    signal,
  );
}

/** Runs the caller's runner.py in a fresh, disposable directory containing only job inputs. */
export async function runIsolated(directory: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (
    !(await lstat(directory)).isDirectory() ||
    !(await lstat(join(directory, "runner.py"))).isFile()
  ) {
    throw new Error("Blender jobs require a directory containing a regular runner.py.");
  }
  const job = await realpath(directory);
  await validateInputs(job, signal);
  if (process.platform === "win32") await runWindows(job, signal);
  else if (process.platform === "linux") await runLinux(job, signal);
  else throw new Error("No Blender sandbox is available for this platform.");
}
