import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vitest";
import { inspectModel } from "../assets/Models.ts";
import { inspect } from "../assets/Providers.ts";
import { host, HostRequest } from "./Channel.ts";
import { remoteBuild, remoteProbe, receiveBuild } from "../art/Transfer.ts";
import { windowsHost } from "./WindowsHost.ts";

vi.mock(import("./Channel.ts"), async (original) => ({
  ...(await original()),
  inLinuxEngine: true,
  host: vi.fn(),
}));
vi.mock("../assets/Models.ts", () => ({ inspectModel: vi.fn() }));

it("sends a stored model to Windows for inspection and accepts nothing else", async () => {
  const file = { mime: "model/fbx", data: "AID/" } as const;
  const inspection = {
    sheet: "AA==",
    facts: {
      meshes: 1,
      triangles: 12,
      largestMesh: { name: "Lid", triangles: 12 },
      materials: 1,
      size: [1, 2, 3],
    },
  } as const;
  const home = await mkdtemp(join(tmpdir(), "rofoundry-host-"));
  try {
    const windows = await windowsHost(home, home, home);
    const send = (args: readonly unknown[]) =>
      windows.handle(
        HostRequest.make({ type: "host", id: randomUUID(), method: "inspectModel", args }),
      );
    vi.mocked(inspectModel).mockResolvedValueOnce(inspection);
    vi.mocked(host).mockImplementationOnce(async (schema, method, args = []) => {
      expect(method).toBe("inspectModel");
      return Schema.decodeUnknownSync(schema)(await send(args));
    });
    await expect(inspect(file, new AbortController().signal)).resolves.toEqual(inspection);
    await expect(send([{ ...file, mime: "image/png" }])).rejects.toThrow(Schema.SchemaError);
    await expect(send([{ ...file, path: "C:/other.fbx" }])).rejects.toThrow(Schema.SchemaError);
    expect(inspectModel).toHaveBeenCalledTimes(1);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("forgets the Windows copy of one thread's worktree when its project is deleted", async () => {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-host-"));
  try {
    const windows = await windowsHost(home, home, home);
    const deleted = randomUUID();
    const kept = randomUUID();
    const forget = async (thread: { thread?: string }) =>
      windows.handle(
        HostRequest.make({ type: "host", id: randomUUID(), method: "forget", args: [], ...thread }),
      );
    await Promise.all(
      [deleted, kept].map((id) => mkdir(join(home, "worktrees", id, "src"), { recursive: true })),
    );
    await forget({ thread: deleted });
    await forget({ thread: deleted });
    await expect(forget({})).rejects.toThrow();
    await expect(forget({ thread: "../worktrees" })).rejects.toThrow();
    expect(await readdir(join(home, "worktrees"))).toEqual([kept]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("transfers Blender binaries separately from host messages and verifies file digests", async () => {
  const root = await mkdtemp(join(tmpdir(), "art-transfer-"));
  vi.stubEnv("ROFOUNDRY_ART_TRANSFER", root);
  const signal = new AbortController().signal;
  const source = Buffer.alloc(1024 * 1024, 73).toString("base64");
  const job = {
    kind: "animation",
    name: "wave",
    preset: "R6",
    source,
    loop: true,
    seed: 1,
  } as const;
  const result = {
    facts: { rig: "R6", joints: ["Torso"], duration: 1 },
    output: "",
    source,
    product: "YWJj",
    preview: "ZGVm",
    sheet: "Z2hp",
  };
  const seen = {
    scene: { triangles: 0, size: [0, 0, 0], count: 0, objects: [], materials: [], warnings: [] },
    output: "1",
  } as const;
  const probe = vi.fn(async () => seen);
  try {
    vi.mocked(host).mockImplementationOnce(async (schema, method, args) => {
      expect(method).toBe("artBuild");
      expect(JSON.stringify(args).length).toBeLessThan(512);
      const reply = await receiveBuild(root, args?.[0], signal, {
        probe,
        build: async (received) => {
          expect(received).toEqual(job);
          return result;
        },
      });
      expect(JSON.stringify(reply).length).toBeLessThan(512);
      return Schema.decodeSync(schema)(reply);
    });
    expect(await remoteBuild(job, signal)).toEqual(result);
    expect(await readdir(root)).toEqual([]);
    vi.mocked(host).mockImplementationOnce(async (schema, _method, args) => {
      const reply = await receiveBuild(root, args?.[0], signal, {
        probe,
        build: async () => result,
      });
      return Schema.decodeSync(schema)({ ...reply, product: "a".repeat(64) });
    });
    await expect(remoteBuild(job, signal)).rejects.toThrow("Missing or modified");
    vi.mocked(host).mockImplementationOnce(async (schema, _method, args) =>
      Schema.decodeSync(schema)(
        await receiveBuild(root, args?.[0], signal, {
          probe,
          build: () => Promise.reject(new Error("A probe must not build")),
        }),
      ),
    );
    expect(await remoteProbe({ ...job, script: "print(1)" }, signal)).toEqual(seen);
    expect(probe).toHaveBeenCalledExactlyOnceWith({ ...job, script: "print(1)" }, signal);
    expect(await readdir(root)).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
