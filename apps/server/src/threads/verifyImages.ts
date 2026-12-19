// Sends a picture to a real Claude Code turn and a real Codex turn, and checks that each agent
// names what it shows. It uses the local logins and incurs model usage. `--wsl=<distro>` runs the
// server and the agents in that distribution, and `--provider=<name>` checks one provider.
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Connection, type Provider } from "@rofoundry/contracts";
import { connect } from "@rofoundry/contracts/client";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { encodeRgbaPng } from "../Png.ts";
import { wslExecutable } from "../wsl/Setup.ts";

const palette = {
  red: [220, 30, 30],
  green: [30, 160, 60],
  blue: [30, 80, 220],
  yellow: [245, 215, 20],
  black: [0, 0, 0],
  white: [255, 255, 255],
} as const;
type Color = keyof typeof palette;
const names = Object.keys(palette).filter((name): name is Color => name in palette);

/** Four squares in random colors, so an agent cannot name them without seeing the picture. */
async function picture() {
  const colors = names.toSorted(() => Math.random() - 0.5).slice(0, 4);
  const size = 256;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const quadrant = (y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1);
      pixels.set([...palette[colors[quadrant]!], 255], (y * size + x) * 4);
    }
  return { colors, data: (await encodeRgbaPng(size, size, pixels)).toString("base64") };
}

const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option("provider");
const distro = option("wsl");
const providers = (["claude", "codex"] satisfies Provider[]).filter(
  (provider) => !only || provider === only,
);
const parentFolder = await mkdtemp(join(tmpdir(), "rofoundry-images-"));
const home = join(parentFolder, "home");
await mkdir(home);
const child = fork(resolve("apps/server/dist/server.cjs"), [], {
  execArgv: [],
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    ROFOUNDRY_HOME: home,
    ...(distro && { ROFOUNDRY_WSL_DISTRO: distro }),
  },
  windowsHide: true,
});
const exit = once(child, "exit");
const [value] = await Promise.race([once(child, "message"), exit]);
const failed: Provider[] = [];
let linuxProfile: string | undefined;
try {
  await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* connect(yield* Schema.decodeUnknownEffect(Connection)(value));
      const info = yield* client.serverInfo();
      assert.equal(!!info.linuxProjects, !!distro, "The server runs on the requested engine");
      if (distro) linuxProfile = info.dataDirectory;
      console.log(`Server data folder: ${info.dataDirectory}`);
      const project = yield* client.createProject({
        name: "Pictures",
        parentFolder: distro ? info.dataDirectory : parentFolder,
      });
      for (const provider of providers) {
        const { colors, data } = yield* Effect.promise(picture);
        const outcome = yield* Effect.gen(function* () {
          const thread = yield* client.startThread({
            projectId: project.id,
            provider,
            prompt:
              "The attached image shows four colored squares. Reply with only their four color names in reading order: top-left, top-right, bottom-left, bottom-right. Do not use tools.",
            images: [{ name: "squares.png", data }],
          });
          const threadId = thread.id;
          const states = yield* client.watchThread({ threadId }).pipe(
            Stream.tap((state) =>
              state.permission
                ? client.respond({ threadId, requestId: state.permission.id, allow: false })
                : Effect.void,
            ),
            Stream.takeUntil((state) => !state.running),
            Stream.runCollect,
          );
          const messages = states.at(-1)!.messages;
          const [image, ...others] = messages[0]?.images ?? [];
          assert(image && !others.length, "The sent message shows one image");
          assert.equal(
            yield* client.turnImage({ threadId, imageId: image.id }),
            "data:image/png;base64," + data,
          );
          const problem = messages.find((message) => message.kind === "error");
          assert(!problem, problem?.text);
          const reply = messages
            .filter((message) => message.kind === "assistant")
            .map((message) => message.text)
            .join(" ")
            .toLowerCase();
          const seen = reply.match(new RegExp(names.join("|"), "g")) ?? [];
          assert.deepEqual(seen, colors, `${provider} replied: ${reply}`);
          return reply.trim();
        }).pipe(
          Effect.timeout("4 minutes"),
          Effect.match({
            onSuccess: (reply) => `the agent replied "${reply}".`,
            onFailure: (cause) => {
              failed.push(provider);
              return "NOT PROVEN. " + String(cause);
            },
          }),
        );
        console.log(`${provider}: sent ${colors.join(", ")} and ${outcome}`);
      }
    }).pipe(Effect.scoped),
  );
} finally {
  if (child.connected) child.disconnect();
  await exit;
  // A Linux run leaves its own profile in the distribution. Other profiles are not this run's.
  if (
    distro &&
    linuxProfile &&
    /^\/(?:[^/\r\n]+\/)+\.local\/share\/rofoundry\/profiles\/[a-f0-9]{24}$/.test(linuxProfile)
  )
    execFileSync(wslExecutable(), ["-d", distro, "--exec", "rm", "-rf", "--", linuxProfile], {
      windowsHide: true,
      timeout: 60000,
    });
}
assert.deepEqual(failed, [], "No proof for " + failed.join(", "));
console.log("Each agent described the image it was sent.");
