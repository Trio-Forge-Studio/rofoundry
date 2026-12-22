import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { constants, copyFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import {
  CommunityAction,
  CommunityItem,
  CommunityPage,
  CommunityQuery,
  communityPath,
} from "@rofoundry/contracts/community";
import * as Schema from "effect/Schema";
import { encodePng } from "../../server/src/assets/ImagePng.ts";
import { desktopDirectory, ensureElectron, repositoryRoot } from "./electron.ts";

export const fixtureOrigin = "http://127.0.0.1:41739";
export const fixtureEmail = "artist@example.test";

/** A small test image with its own colors for each sample. */
function gradient(index: number) {
  const size = 256;
  const pixels = Uint8Array.from({ length: size * size * 4 }, (_, i) => {
    const row = Math.floor(i / 4 / size);
    const column = Math.floor(i / 4) % size;
    return [(index * 53 + row / 2) % 256, (index * 97 + column / 2) % 256, 160, 255][i % 4]!;
  });
  return encodePng({ width: size, height: size, pixels });
}

const samples = [
  ["icon", "Ocean Crystal", "blue gem treasure"],
  ["image", "Sunset Lake", "landscape dusk"],
  ["icon", "Forest Leaf", "nature green"],
  ["image", "Neon Orbit", "space planet"],
  ["icon", "Ember Flame", "fire power"],
  ["image", "Ice Valley", "snow winter"],
  ["icon", "Magic Star", "neon reward"],
  ["image", "Desert Canyon", "red landscape"],
  ["icon", "Gold Lightning", "bolt energy"],
  ["image", "Tropical Coast", "ocean island"],
  ["icon", "Pink Gem", "crystal treasure"],
  ["image", "Jungle Lake", "green landscape"],
  ["icon", "Arctic Star", "ice reward"],
  ["image", "Cosmic Dawn", "space galaxy"],
  ["icon", "Lava Bolt", "fire energy"],
  ["image", "Winter Woods", "snow landscape"],
] as const;

function seedCatalog() {
  using db = new DatabaseSync(":memory:");
  const migrations = join(repositoryRoot, "apps/cloud/catalog");
  for (const name of readdirSync(migrations)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()) {
    db.exec(readFileSync(join(migrations, name), "utf8"));
  }
  const documents = db
    .prepare(
      "SELECT id,kind,name,tags,mime,bytes,sha256,createdAt,status,COALESCE(motionDocument,vfxDocument) AS document FROM contribution WHERE kind IN ('vfx','animation','rig') AND status='approved'",
    )
    .all()
    .map((row) => ({
      item: Schema.decodeUnknownSync(CommunityItem)({
        ...row,
        mine: false,
        favorite: false,
        reported: false,
        uses: 0,
      }),
      data: Buffer.from(String(row.document)),
      imported: false,
    }));
  const images = samples.map(([kind, name, tags], index) => {
    const data = gradient(index);
    const item = CommunityItem.make({
      id: randomUUID(),
      kind,
      name,
      tags,
      mime: "image/png",
      bytes: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
      createdAt: new Date(Date.UTC(2026, 11, 18 - index)).toISOString(),
      status: index >= 14 ? "pending" : "approved",
      mine: index === 2 || index === 15,
      favorite: index === 1 || index === 6,
      reported: index === 8,
      uses: index >= 14 ? 0 : (index * 37 + 9) % 103,
    });
    return { item, data, imported: false };
  });
  return [...documents, ...images];
}

const reviewable = (item: CommunityItem) =>
  item.status === "pending" || (item.status === "approved" && item.reported);

function browse(items: CommunityItem[], input: CommunityQuery) {
  const query = input.query.trim().toLowerCase();
  const matches = items.filter((item) => {
    if (input.kind !== "all" && input.kind !== item.kind) return false;
    if (!(item.name + " " + item.tags).toLowerCase().includes(query)) return false;
    switch (input.collection) {
      case "mine":
        return item.mine;
      case "review":
        return reviewable(item);
      case "favorites":
        return item.status === "approved" && item.favorite;
      default:
        return item.status === "approved";
    }
  });
  if (input.sort === "popular") matches.sort((a, b) => b.uses - a.uses);
  const end = input.offset + 12;
  return CommunityPage.make({
    items: matches.slice(input.offset, end),
    nextOffset: end < matches.length ? end : null,
    canReview: true,
  });
}

function act(item: CommunityItem, input: CommunityAction): CommunityItem | undefined {
  switch (input.action) {
    case "favorite":
      return item.status === "approved" ? { ...item, favorite: input.value } : undefined;
    case "report":
      return item.status === "approved" ? { ...item, reported: true } : undefined;
    case "withdraw":
      return item.mine && (item.status === "approved" || item.status === "pending")
        ? { ...item, status: "withdrawn" }
        : undefined;
    case "approve":
    case "reject":
      if (item.mine || !reviewable(item)) return undefined;
      return input.action === "approve"
        ? { ...item, status: "approved", name: input.name, tags: input.tags, reported: false }
        : { ...item, status: "rejected", reported: false };
    default:
      return undefined;
  }
}

export function communityFixture() {
  const catalog = seedCatalog();
  const token = randomUUID();
  return createServer(async (req, res) => {
    const url = URL.parse(req.url ?? "/", fixtureOrigin);
    if (!url || url.origin !== fixtureOrigin) return res.writeHead(400).end();
    const path = url.pathname;
    const status = (code: number) => res.writeHead(code).end();
    const reply = (value: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (req.method === "POST" && path === "/api/auth/device/code")
      return reply({
        device_code: "fixture",
        user_code: "TEST-CODE",
        verification_uri_complete: fixtureOrigin + "/device",
        interval: 1,
        expires_in: 60,
      });
    if (req.method === "POST" && path === "/api/auth/device/token")
      return reply({ access_token: token });
    if (req.headers.authorization !== "Bearer " + token) return status(401);
    if (path === "/v1/me")
      return reply({ id: "artist", name: "Studio Artist", email: fixtureEmail });
    if (path === "/api/auth/sign-out") return status(204);
    if (!path.startsWith(communityPath + "/")) return status(404);
    const route = path.slice(communityPath.length + 1);
    if (req.method === "POST") {
      if (Number(req.headers["content-length"]) > 8192) return status(413);
      const input = await json(req).catch(() => null);
      if (route === "browse" && Schema.is(CommunityQuery)(input))
        return reply(
          browse(
            catalog.map((entry) => entry.item),
            input,
          ),
        );
      if (route === "action" && Schema.is(CommunityAction)(input)) {
        const entry = catalog.find(({ item }) => item.id === input.id);
        const next = entry && act(entry.item, input);
        if (!entry || !next) return status(403);
        entry.item = next;
        return status(204);
      }
      return status(400);
    }
    if (req.method !== "GET") return status(405);
    const intent = url.searchParams.get("intent");
    if (intent !== null && intent !== "import") return status(400);
    const entry = catalog.find(({ item }) => item.id === route);
    if (!entry) return status(404);
    const { item, data } = entry;
    if (item.status !== "approved" && (intent || (!item.mine && item.status !== "pending")))
      return status(404);
    if (intent && !entry.imported) {
      entry.imported = true;
      entry.item = { ...item, uses: item.uses + 1 };
    }
    return res
      .writeHead(200, {
        "content-type": item.mime,
        "content-length": data.length,
        "cache-control": "private, no-store",
        "x-community-item": encodeURIComponent(JSON.stringify(item)),
      })
      .end(data);
  });
}

if (import.meta.main) {
  const home = join(repositoryRoot, ".headless", "profile");
  if (!process.env.ROFOUNDRY_HEADLESS || process.env.ROFOUNDRY_HOME !== home)
    throw new Error("Use headless start --community on a fresh profile.");
  const server = communityFixture();
  server.listen(Number(new URL(fixtureOrigin).port), "127.0.0.1");
  await once(server, "listening");

  const database = join(home, "rofoundry.sqlite");
  copyFileSync(
    join(import.meta.dirname, "fixtures/smoke.sqlite"),
    database,
    constants.COPYFILE_EXCL,
  );
  const db = new DatabaseSync(database);
  const project = join(home, "Seeded Game");
  mkdirSync(project);
  for (const file of ["package.json", "default.project.json", "rbx-forge.config.ts"])
    copyFileSync(
      join(repositoryRoot, "packages/game-template/template", file),
      join(project, file),
    );
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: project, encoding: "utf8", windowsHide: true }).trim();
  git("init", "-q", "-b", "main");
  git(
    "-c",
    "user.name=Rofoundry",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-q",
    "--allow-empty",
    "--no-gpg-sign",
    "-m",
    "Seed project",
  );
  db.prepare("UPDATE projects SET folder=?").run(project);
  const base = git("rev-parse", "HEAD");
  for (const { id, branch } of db.prepare("SELECT id,branch FROM threads").all()) {
    const folder = join(home, "worktrees", String(id));
    git("worktree", "add", "-q", "-b", String(branch), folder);
    db.prepare("UPDATE threads SET folder=?,baseCommit=? WHERE id=?").run(folder, base, String(id));
  }
  db.close();
  const app = spawn(ensureElectron(), [desktopDirectory, ...process.argv.slice(2)], {
    stdio: "inherit",
    windowsHide: true,
  });
  await once(app, "exit");
  server.close();
}
