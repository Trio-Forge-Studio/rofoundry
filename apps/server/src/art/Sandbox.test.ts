import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, vi } from "vitest";

import { runIsolated } from "./Sandbox.ts";

async function job<T>(run: (directory: string, root: string) => Promise<T>) {
  const root = await mkdtemp(join(tmpdir(), "rofoundry sandbox test "));
  try {
    const directory = join(root, "blender job");
    await mkdir(directory);
    return await run(directory, root);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

it("rejects a cancelled request and hard-linked job inputs before starting Blender", async () => {
  await job(async (directory, root) => {
    const signal = AbortSignal.timeout(10_000);
    const reason = new Error("cancelled");
    await expect(runIsolated(directory, AbortSignal.abort(reason))).rejects.toBe(reason);
    const outside = join(root, "outside.py");
    await writeFile(outside, "");
    await link(outside, join(directory, "runner.py"));
    await expect(runIsolated(directory, signal)).rejects.toThrow("without links");
  });
});

const blender = it.runIf(process.env.ROFOUNDRY_TEST_BLENDER_SANDBOX === "1");

blender(
  "runs Python and blocks access to private host files, environment and loopback",
  async () => {
    await job(async (directory, root) => {
      const secret = join(root, "private.txt");
      await writeFile(secret, "fixture only");
      await writeFile(join(directory, "input.txt"), "Blender job");
      const listener = createServer((socket) => socket.destroy());
      await new Promise<void>((resolve, reject) => {
        listener.once("error", reject);
        listener.listen(0, "127.0.0.1", resolve);
      });
      vi.stubEnv("ROFOUNDRY_SANDBOX_SECRET_TEST", "fixture only");
      try {
        const address = listener.address();
        if (!address || typeof address === "string") throw new Error("Missing test listener port.");
        const python = `
import os, socket, subprocess, sys, tempfile
from pathlib import Path
import bpy

assert not bpy.app.online_access
assert Path(sys.argv[-1]).resolve() == Path.cwd().resolve()
assert "ROFOUNDRY_SANDBOX_SECRET_TEST" not in os.environ
outside = Path(${JSON.stringify(secret)})
for mode in ("r", "w"):
    try:
        with outside.open(mode):
            raise AssertionError("Private file accessible in mode " + mode)
    except (PermissionError, FileNotFoundError):
        pass
try:
    with socket.create_connection(("127.0.0.1", ${address.port}), timeout=2):
        raise AssertionError("Host loopback accessible")
except OSError:
    pass
if sys.platform == "win32":
    cmd = Path(os.environ["SystemRoot"]) / "System32" / "cmd.exe"
    assert cmd.is_file()
    try:
        subprocess.run([str(cmd), "/d", "/c", "exit"], timeout=2)
    except OSError:
        pass
    else:
        raise AssertionError("Blender started a child process")
with tempfile.TemporaryFile() as temp:
    temp.write(b"temporary")
Path("output.txt").write_text(Path("input.txt").read_text())
`;
        await writeFile(join(directory, "runner.py"), python);
        await runIsolated(directory, AbortSignal.timeout(20_000));
        expect(await readFile(join(directory, "output.txt"), "utf8")).toBe("Blender job");
        expect(await readFile(secret, "utf8")).toBe("fixture only");
      } finally {
        vi.unstubAllEnvs();
        await new Promise<void>((resolve) => listener.close(() => resolve()));
      }
    });
  },
  25_000,
);

blender(
  "reports Python errors from the isolated runner",
  async () => {
    await job(async (directory) => {
      await writeFile(
        join(directory, "runner.py"),
        'raise RuntimeError("sandbox fixture exception")',
      );
      await expect(runIsolated(directory, AbortSignal.timeout(20_000))).rejects.toThrow(
        /exited with 1\.[\s\S]*sandbox fixture exception/,
      );
    });
  },
  25_000,
);

blender(
  "stops a running Blender job before reporting cancellation",
  async () => {
    await job(async (directory) => {
      const ready = join(directory, "started");
      await writeFile(
        join(directory, "runner.py"),
        `
import os, time
from pathlib import Path
Path("started").write_text(str(os.getpid()))
while True:
    time.sleep(1)
`,
      );
      const controller = new AbortController();
      const reason = new Error("stop running job");
      const failure = runIsolated(
        directory,
        AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
      ).then(
        () => undefined,
        (error: unknown) => error,
      );
      try {
        await vi.waitFor(
          async () => expect(Number(await readFile(ready, "utf8"))).toBeGreaterThan(0),
          {
            timeout: 15_000,
          },
        );
        controller.abort(reason);
        expect(await failure).toBe(reason);
        if (process.platform === "win32") {
          const pid = Number(await readFile(ready, "utf8"));
          expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
        }
      } finally {
        controller.abort();
        await failure;
      }
    });
  },
  25_000,
);
