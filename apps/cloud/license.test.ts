import { setTimeout as delay } from "node:timers/promises";
import { decodeVfx } from "@rofoundry/contracts";
import {
  contributionPath,
  referencePath,
  LicenseIssued,
  LicenseRefused,
  licensePath,
  sessionDigest,
  verifyLicense,
} from "@rofoundry/contracts/cloud";
import {
  type CommunityAction,
  CommunityPage,
  type CommunityQuery,
  communityPath,
} from "@rofoundry/contracts/community";
import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  deviceSession,
  emailLink,
  me,
  post,
  sessionCookie,
  testCaptcha,
  throughSite,
} from "./flow.ts";
import { localSite, startLocal } from "./local.ts";
import { licenseKeyPair } from "./runtime.ts";
import { grantStatement } from "./scripts/grant.ts";
import { issueLicense } from "./src/license.ts";
import { refresh } from "./src/virality.ts";

async function start(onTestFinished: (cleanup: () => Promise<void>) => void) {
  const mail: string[] = [];
  const worker = await startLocal(
    crypto.randomUUID(),
    "accounts@example.com",
    ({ text }) => void mail.push(text),
  );
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const db = await worker.getD1Database("DB");
  async function signUp(email: string) {
    const password = crypto.randomUUID();
    await post(origin, "sign-up/email", { email, name: "Owner", password }, testCaptcha);
    await fetch(throughSite(origin, emailLink(localSite, mail.at(-1) ?? "")), {
      redirect: "manual",
    });
    return sessionCookie(await post(origin, "sign-in/email", { email, password }));
  }
  const email = "owner@example.com";
  const cookie = await signUp(email);
  const license = (headers: Record<string, string>) =>
    fetch(origin + licensePath, { method: "POST", headers });
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  return {
    origin,
    worker,
    email,
    cookie,
    publicKey: worker.licenseKey,
    desktop: async (account?: string) =>
      deviceSession(origin, localSite, account ? await signUp(account) : cookie),
    license: (token: string) => license(bearer(token)),
    anonymous: license,
    signedIn: async (token: string) =>
      (await fetch(origin + "/v1/me", { headers: bearer(token) })).status === 200,
    signOut: (token: string) =>
      post(origin, "sign-out", {}, bearer(token)).then((response) => response.status),
    run: async (statement: { sql: string; params: readonly unknown[] }) =>
      (
        await db
          .prepare(statement.sql)
          .bind(...statement.params)
          .run()
      ).meta.changes,
  };
}

test(
  "verified imports are available to licensed accounts while user uploads await review",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const db = await cloud.worker.getD1Database("CATALOG");
    const bucket = await cloud.worker.getR2Bucket("CONTRIBUTIONS");
    const files = {
      thumbnail: Buffer.from("89504e470d0a1a0a11", "hex"),
      flipbook: Buffer.from("89504e470d0a1a0a22", "hex"),
    };
    const hash = async (data: Uint8Array<ArrayBuffer>) =>
      Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex");
    const calls: string[] = [];
    const request = async (input: string) => {
      const url = new URL(input);
      calls.push(url.pathname + url.search);
      if (url.pathname === "/library/images/test.png") return new Response(files.thumbnail);
      if (url.pathname === "/api/vfx/v1/effects/12")
        return Response.json({
          id: 12,
          assets: {
            flipbook: { url: url.pathname + "/files/flipbook", sha256: await hash(files.flipbook) },
          },
        });
      if (url.pathname === "/api/vfx/v1/effects/12/files/flipbook")
        return new Response(files.flipbook);
      if (url.pathname.endsWith("/genres")) return Response.json({ genres: [{ genre: "Action" }] });
      if (url.pathname.endsWith("/thumbnails"))
        return Response.json({
          images: [{ title: "Chase", url: "https://intelfy.co/library/images/test.png" }],
        });
      if (!url.pathname.endsWith("/search")) throw new Error("Unexpected request");
      if (url.searchParams.get("offset") === "1")
        return new Response(null, { status: 429, headers: { "retry-after": "600" } });
      return Response.json({
        total: 2,
        results: [
          { name: "Spark", id: 12, pack: "Ice", hue: "blue", family: "Magic", usage: "Hit" },
        ],
      });
    };
    await refresh(db, bucket, 1000, request);
    expect(calls).toEqual([
      "/api/public/roblox/genres",
      "/api/public/roblox/thumbnails?limit=100&genre=Action",
      "/library/images/test.png",
      "/api/vfx/v1/search?limit=50&offset=0",
      "/api/vfx/v1/effects/12",
      "/api/vfx/v1/effects/12/files/flipbook",
    ]);
    const imported = await db
      .prepare(
        "SELECT c.id,c.mime,c.sourceUrl,c.status FROM contribution c JOIN reference r ON r.contributionId=c.id ORDER BY r.kind",
      )
      .all();
    expect(imported.results).toMatchObject([
      {
        mime: "image/png",
        status: "approved",
        sourceUrl: "https://intelfy.co/library/images/test.png",
      },
      {
        mime: "image/png",
        status: "approved",
        sourceUrl: "https://intelfy.co/api/vfx/v1/effects/12/files/flipbook",
      },
    ]);
    await db
      .prepare("UPDATE contribution SET status='rejected' WHERE id=?")
      .bind(imported.results[0]!.id)
      .run();
    await expect(refresh(db, bucket, 301000, request)).rejects.toThrow("Reference refresh failed");
    expect(calls.at(-1)).toContain("offset=1");
    const before = calls.length;
    await refresh(db, bucket, 601000, request);
    expect(calls).toHaveLength(before);
    await expect(refresh(db, bucket, 8 * 86400000, request)).rejects.toThrow(
      "Reference refresh failed",
    );
    expect(calls.filter((path) => path === "/library/images/test.png")).toHaveLength(1);
    expect(
      await db
        .prepare("SELECT status FROM contribution WHERE id=?")
        .bind(imported.results[0]!.id)
        .first("status"),
    ).toBe("rejected");
    expect(await db.prepare("SELECT count(*) FROM reference").first("count(*)")).toBe(2);
    const url = cloud.origin + referencePath + "?kind=thumbnail&q=Chase";
    expect((await fetch(url)).status).toBe(401);
    const token = await cloud.desktop();
    const headers = { authorization: "Bearer " + token };
    expect((await fetch(url, { headers })).status).toBe(403);
    await cloud.run(grantStatement(cloud.email));
    expect((await fetch(cloud.origin + referencePath + "?kind=ui&q=Pet", { headers })).status).toBe(
      400,
    );
    expect(await (await fetch(url, { headers })).json()).toMatchObject({
      results: [{ kind: "thumbnail", title: "Chase", tags: "Action" }],
    });
    const seededUrl = cloud.origin + communityPath + "/" + String(imported.results[1]!.id);
    const preview = await fetch(seededUrl, { headers });
    expect(preview.status).toBe(200);
    expect(Buffer.from(await preview.arrayBuffer())).toEqual(files.flipbook);
    const download = await fetch(seededUrl + "?intent=import", { headers });
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(files.flipbook);
    expect(decodeURIComponent(download.headers.get("x-community-item")!)).not.toMatch(
      /intelfy|objectKey/i,
    );
    const body = Buffer.from("asset");
    const digest = Buffer.from(await crypto.subtle.digest("SHA-256", body)).toString("hex");
    const postAsset = (checksum: string) =>
      fetch(cloud.origin + contributionPath, {
        method: "POST",
        body,
        headers: {
          ...headers,
          "content-type": "image/png",
          "x-asset-kind": "icon",
          "x-asset-sha256": checksum,
        },
      });
    expect((await postAsset("0".repeat(64))).status).toBe(400);
    expect((await postAsset(digest)).status).toBe(202);
    expect((await postAsset(digest)).status).toBe(202);
    const { objects } = await bucket.list();
    expect(objects).toHaveLength(3);
    expect(objects.map(({ key }) => key)).toEqual([
      `icons/${digest}.png`,
      `thumbnails/chase--${await hash(files.thumbnail)}.png`,
      `vfx/flipbooks/spark--${await hash(files.flipbook)}.png`,
    ]);
    expect(await (await bucket.get(`icons/${digest}.png`))?.text()).toBe("asset");
    expect(
      await db
        .prepare("SELECT status FROM contribution WHERE sha256=?")
        .bind(digest)
        .first("status"),
    ).toBe("pending");
  },
);

test(
  "VFX sync ignores native models, retries damaged flipbooks and never serves old RBXM files",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const db = await cloud.worker.getD1Database("CATALOG");
    const bucket = await cloud.worker.getR2Bucket("CONTRIBUTIONS");
    await db.prepare("INSERT INTO crawl(kind,position,due) VALUES('thumbnail',0,99999999)").run();
    const sheet = Buffer.from("89504e470d0a1a0a11", "hex");
    const hash = async (data: Uint8Array<ArrayBuffer>) =>
      Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex");
    let modelRequests = 0;
    let damaged = true;
    const request = async (input: string) => {
      const { pathname } = new URL(input);
      if (pathname.endsWith("/search"))
        return Response.json({
          total: 2,
          results: [12, 7051].map((id) => ({
            name: "Rain " + id,
            id,
            pack: "Weather",
            hue: "blue",
            family: "Storm",
            usage: "Rain",
          })),
        });
      if (pathname.endsWith("/files/model")) {
        modelRequests++;
        throw new Error("Unexpected native model download");
      }
      if (pathname.endsWith("/files/flipbook"))
        return new Response(damaged ? Buffer.concat([sheet, sheet]) : sheet);
      const id = Number(pathname.split("/").at(-1));
      const native = { module: "RainFX", preset: id === 12 ? 12 : "P001" };
      return Response.json({
        id,
        ...(id === 12 ? { native3d: native } : { roblox: native }),
        assets: {
          model: {
            url: pathname + "/files/model",
            filename: "RainFX.rbxm",
            sha256: "a".repeat(64),
          },
          ...(id === 12 && {
            flipbook: { url: pathname + "/files/flipbook", sha256: await hash(sheet) },
          }),
        },
      });
    };
    await expect(refresh(db, bucket, 1000, request)).rejects.toThrow("Reference refresh failed");
    expect((await bucket.list()).objects).toHaveLength(0);
    damaged = false;
    await refresh(db, bucket, 301000, request);
    await refresh(db, bucket, 3601001, request);
    expect(modelRequests).toBe(0);
    expect((await bucket.list()).objects.map(({ key }) => key)).toEqual([
      `vfx/flipbooks/rain-12--${await hash(sheet)}.png`,
    ]);
    const token = await cloud.desktop();
    await cloud.run(grantStatement(cloud.email));
    await cloud.run({ sql: "UPDATE user SET role='admin' WHERE email=?", params: [cloud.email] });
    const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
    const route = cloud.origin + communityPath + "/";
    const browse = async (collection: string) => {
      const response = await fetch(route + "browse", {
        method: "POST",
        headers,
        body: JSON.stringify({
          collection,
          query: "rain",
          kind: "all",
          offset: 0,
          sort: "recent",
        }),
      });
      return Schema.decodeUnknownSync(CommunityPage)(await response.json());
    };
    const legacy = crypto.randomUUID();
    await db
      .prepare(`INSERT INTO contribution
      (id,owner,sha256,kind,mime,bytes,createdAt,name,searchable,status,objectKey)
      VALUES (?,'intelfy:effect:12',?,'model','application/x-roblox-model',4,'','Rain','rain','approved','vfx/models/old.rbxm')`)
      .bind(legacy, "a".repeat(64))
      .run();
    await bucket.put("vfx/models/old.rbxm", "data");
    expect((await fetch(route + legacy, { headers })).status).toBe(404);
    expect((await fetch(route + legacy + "?intent=import", { headers })).status).toBe(404);
    expect((await browse("review")).items).toHaveLength(0);
    const community = await browse("community");
    expect(community.items).toMatchObject([{ kind: "image", mime: "image/png", name: "Rain 12" }]);
    expect(JSON.stringify(community.items)).not.toMatch(/intelfy|objectKey/i);
    const { id } = community.items[0]!;
    const file = await fetch(route + id + "?intent=import", { headers });
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await file.arrayBuffer())).toEqual(sheet);
    const act = (action: string) =>
      fetch(route + "action", {
        method: "POST",
        headers,
        body: JSON.stringify({ action, id }),
      });
    expect((await act("report")).status).toBe(204);
    expect((await browse("review")).items).toMatchObject([
      { id, sourceUrl: expect.stringContaining("/files/flipbook") },
    ]);
    expect((await act("reject")).status).toBe(204);
    await db
      .prepare("UPDATE reference SET downloadAfter=0,contributionId=NULL WHERE contributionId=?")
      .bind(id)
      .run();
    await refresh(db, bucket, 3601002, request);
    expect(modelRequests).toBe(0);
    expect((await fetch(route + id + "?intent=import", { headers })).status).toBe(404);
    expect((await browse("community")).items).toHaveLength(0);
    expect(
      await db
        .prepare(
          "SELECT count(*) FROM reference WHERE contributionId IS NOT NULL AND modelId IS NULL",
        )
        .first("count(*)"),
    ).toBe(1);
  },
);

test(
  "the community import gets past a bad entry, an empty page and a page it cannot read",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const db = await cloud.worker.getD1Database("CATALOG");
    const bucket = await cloud.worker.getR2Bucket("CONTRIBUTIONS");
    const png = "89504e470d0a1a0a";
    const image = (name: string) => "https://intelfy.co/library/images/" + name + ".png";
    const pages: Record<string, unknown> = {
      Action: {
        images: [
          { title: "Elsewhere", url: "https://example.com/a.png" },
          { title: "", url: image("untitled") },
          ...["one", "two", "three", "four", "five"].map((name) => ({
            title: name,
            url: image(name),
          })),
        ],
      },
      Empty: { images: [] },
      Broken: { error: "unavailable" },
    };
    const request = async (input: string) => {
      const { pathname, searchParams } = new URL(input);
      if (pathname.endsWith("/genres"))
        return Response.json({ genres: Object.keys(pages).map((genre) => ({ genre })) });
      if (pathname.endsWith("/thumbnails"))
        return Response.json(pages[searchParams.get("genre") ?? ""]);
      if (pathname.endsWith("/search")) return Response.json({ total: 60, results: [] });
      return new Response(Buffer.from(png + Buffer.from(pathname).toString("hex"), "hex"));
    };
    const position = (kind: string) =>
      db.prepare("SELECT position FROM crawl WHERE kind=?").bind(kind).first("position");
    const imported = () =>
      db
        .prepare("SELECT count(*) AS total FROM reference WHERE contributionId IS NOT NULL")
        .first("total");

    await refresh(db, bucket, 1000, request);
    expect(await db.prepare("SELECT count(*) AS total FROM reference").first("total")).toBe(5);
    expect(await position("thumbnail")).toBe(1);
    expect(await position("vfx")).toBe(0);
    await refresh(db, bucket, 2000, request);
    expect(await position("thumbnail")).toBe(2);
    expect(await imported()).toBe(4);
    await expect(refresh(db, bucket, 3000, request)).rejects.toThrow("Reference refresh failed");
    expect(await imported()).toBe(5);
    expect(await position("thumbnail")).toBe(2);

    const day = 86400000;
    await expect(refresh(db, bucket, 3000 + day, request)).rejects.toThrow();
    expect(await position("thumbnail")).toBe(3);
    await refresh(db, bucket, 4000 + day, request);
    expect(await position("thumbnail")).toBe(1);

    pages.Empty = { images: [{ title: "Elsewhere", url: "https://example.com/b.png" }] };
    await expect(refresh(db, bucket, 5000 + day, request)).rejects.toThrow();
    expect(await position("thumbnail")).toBe(2);
  },
);

test(
  "community reads, moderation, favorites and imports enforce visibility for every desktop",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const url = cloud.origin + communityPath + "/";
    function desktop(token: string) {
      const headers = { authorization: "Bearer " + token };
      const send = (route: string, input: unknown) =>
        fetch(url + route, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(input),
        });
      const browse = (
        collection: CommunityQuery["collection"],
        filters: Partial<CommunityQuery> = {},
      ) =>
        send("browse", {
          collection,
          query: "",
          kind: "all",
          offset: 0,
          sort: "recent",
          ...filters,
        });
      return {
        browse,
        page: async (...args: Parameters<typeof browse>) => {
          const response = await browse(...args);
          expect(response.status).toBe(200);
          return Schema.decodeUnknownSync(CommunityPage)(await response.json(), {
            onExcessProperty: "error",
          });
        },
        act: async (input: CommunityAction) => (await send("action", input)).status,
        file: (id: string, importing = false) =>
          fetch(url + id + (importing ? "?intent=import" : ""), { headers }),
        upload: async (
          body: string | Uint8Array<ArrayBuffer>,
          kind = "icon",
          mime = "image/png",
        ) => {
          const digest = Buffer.from(
            await crypto.subtle.digest("SHA-256", Buffer.from(body)),
          ).toString("hex");
          const response = await fetch(cloud.origin + contributionPath, {
            method: "POST",
            body,
            headers: {
              ...headers,
              "content-type": mime,
              "x-asset-kind": kind,
              "x-asset-sha256": digest,
              "x-asset-name": "Private name",
              "x-asset-prompt": "Private prompt",
            },
          });
          return response.status;
        },
      };
    }
    const owner = desktop(await cloud.desktop());
    const admin = desktop(await cloud.desktop("admin@example.com"));
    const viewer = desktop(await cloud.desktop("viewer@example.com"));
    await cloud.run({
      sql: "UPDATE user SET role='admin' WHERE email=?",
      params: ["admin@example.com"],
    });
    await cloud.run(grantStatement(cloud.email));
    await cloud.run(grantStatement("admin@example.com"));
    expect(
      (await fetch(url + "browse", { method: "POST", headers: { cookie: cloud.cookie } })).status,
    ).toBe(401);
    expect((await viewer.browse("community")).status).toBe(403);
    expect(await owner.upload("asset")).toBe(202);
    const mine = await owner.page("mine");
    expect(mine).toMatchObject({
      canReview: false,
      items: [
        {
          name: expect.stringMatching(/^Icon [a-f0-9]{8}$/),
          mine: true,
          status: "pending",
          uses: 0,
        },
      ],
    });
    const pending = mine.items[0]!;
    const { id } = pending;
    expect(await owner.upload("asset")).toBe(202);
    expect(await owner.page("mine")).toEqual(mine);
    expect((await viewer.file(id)).status).toBe(403);
    await cloud.run(grantStatement("viewer@example.com"));
    expect((await viewer.browse("review")).status).toBe(403);
    expect((await viewer.browse("community", { offset: -1 })).status).toBe(400);
    expect((await viewer.page("community")).items).toEqual([]);
    expect((await viewer.page("community", { includeMotion: true })).items).toEqual([]);
    const catalog = await cloud.worker.getD1Database("CATALOG");
    const { results: legacyMotion } = await catalog
      .prepare(`SELECT id, motionDocument IS NOT NULL AS hasDocument FROM contribution
        WHERE owner='rofoundry:gallery' AND kind IN ('rig','animation')`)
      .all<{ id: string; hasDocument: number }>();
    expect(legacyMotion).toHaveLength(6);
    await Promise.all(
      legacyMotion.map(async (entry) => {
        expect(entry).toMatchObject({ hasDocument: 1 });
        expect((await viewer.file(entry.id)).status).toBe(404);
        expect((await viewer.file(entry.id, true)).status).toBe(404);
        expect(await viewer.act({ action: "favorite", id: entry.id, value: true })).toBe(403);
      }),
    );
    expect(
      await owner.upload("legacy motion", "animation", "application/vnd.rofoundry.animation+json"),
    ).toBe(400);
    const animationJson = Buffer.from('{"asset":{"version":"2.0"},"animations":[{"name":"Wave"}]}');
    const animationSize = Math.ceil(animationJson.length / 4) * 4;
    const animation = Buffer.alloc(20 + animationSize, 0x20);
    animation.write("glTF");
    animation.writeUInt32LE(2, 4);
    animation.writeUInt32LE(animation.length, 8);
    animation.writeUInt32LE(animationSize, 12);
    animation.write("JSON", 16);
    animationJson.copy(animation, 20);
    expect(await owner.upload(animation, "animation", "model/gltf-binary")).toBe(202);
    const animationReview = await admin.page("review", { kind: "animation" });
    expect(animationReview.items).toMatchObject([
      { kind: "animation", mime: "model/gltf-binary", status: "pending" },
    ]);
    const clipId = animationReview.items[0]!.id;
    expect(await admin.act({ action: "approve", id: clipId, name: "Wave", tags: "greet" })).toBe(
      204,
    );
    expect((await viewer.page("community", { includeMotion: true })).items).toMatchObject([
      { id: clipId, kind: "animation", mime: "model/gltf-binary" },
    ]);
    expect(
      (await viewer.page("community", { kind: "animation", query: "greet" })).items,
    ).toMatchObject([{ id: clipId }]);
    expect((await viewer.page("community")).items).toEqual([]);
    const clip = await viewer.file(clipId, true);
    expect(clip.headers.get("content-type")).toBe("model/gltf-binary");
    expect(Buffer.from(await clip.arrayBuffer())).toEqual(animation);
    const gallery = await viewer.page("community", { includeVfx: true });
    expect(gallery.items.map((entry) => entry.name).toSorted()).toEqual([
      "Astral eclipse",
      "Binary star",
      "Cinder fountain",
      "Crimson cleave",
      "Jade lotus",
      "Sakura finale",
      "Tempest strike",
    ]);
    const results = await viewer.page("community", { kind: "vfx", query: "lightning" });
    expect(results.items).toMatchObject([{ name: "Tempest strike", kind: "vfx" }]);
    await Promise.all(
      gallery.items.map(async (effect) => {
        const response = await viewer.file(effect.id, true);
        expect(response.headers.get("content-type")).toBe(effect.mime);
        expect(decodeURIComponent(response.headers.get("x-community-item")!)).not.toContain(
          "vfxDocument",
        );
        const data = await response.arrayBuffer();
        expect(data.byteLength).toBe(effect.bytes);
        expect(Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex")).toBe(
          effect.sha256,
        );
        expect(decodeVfx(new TextDecoder().decode(data)).name).toBe(effect.name);
      }),
    );
    expect((await viewer.page("mine")).items).toEqual([]);
    expect((await viewer.file(id)).status).toBe(404);
    expect((await owner.file(id)).status).toBe(200);
    expect((await owner.file(id, true)).status).toBe(404);
    expect((await admin.file(id, true)).status).toBe(404);
    expect(await admin.page("review")).toMatchObject({
      canReview: true,
      items: [{ id, mine: false }],
    });
    const preview = await admin.file(id);
    expect(preview.headers.get("content-type")).toBe("image/png");
    expect(preview.headers.get("content-length")).toBe("5");
    expect(JSON.parse(decodeURIComponent(preview.headers.get("x-community-item")!))).toEqual({
      ...pending,
      mine: false,
    });
    expect(await preview.text()).toBe("asset");
    const approve = { action: "approve", id, name: "Moon", tags: "nuit Étoiles" } as const;
    const favorite = { action: "favorite", id, value: true } as const;
    expect(await viewer.act(favorite)).toBe(403);
    expect(await viewer.act({ action: "withdraw", id })).toBe(403);
    expect(await viewer.act(approve)).toBe(403);
    expect(await admin.act(approve)).toBe(204);
    expect((await admin.page("review")).items).toEqual([]);
    expect((await viewer.page("community", { query: "étoi", kind: "icon" })).items).toMatchObject([
      { id, name: "Moon", status: "approved", uses: 0 },
    ]);
    expect((await viewer.page("community", { kind: "sound" })).items).toEqual([]);
    expect((await viewer.page("community", { query: "%" })).items).toEqual([]);
    expect(await viewer.act(favorite)).toBe(204);
    expect((await owner.page("favorites")).items).toEqual([]);
    expect(await (await viewer.file(id, true)).text()).toBe("asset");
    expect(await (await viewer.file(id, true)).text()).toBe("asset");
    expect((await viewer.page("favorites")).items).toMatchObject([{ id, favorite: true, uses: 1 }]);
    expect((await admin.file(id, true)).status).toBe(200);
    expect(await viewer.act({ action: "report", id })).toBe(204);
    expect((await viewer.page("favorites")).items).toMatchObject([{ reported: true, uses: 2 }]);
    expect((await owner.page("mine")).items).toMatchObject([{ reported: false }]);
    expect((await admin.page("review")).items).toMatchObject([{ id, reported: true }]);
    expect(await admin.act(approve)).toBe(204);
    expect((await viewer.page("favorites")).items).toMatchObject([{ reported: false }]);
    expect(await viewer.act({ ...favorite, value: false })).toBe(204);
    expect((await viewer.page("favorites")).items).toEqual([]);
    expect(await viewer.act(favorite)).toBe(204);
    expect(await owner.act({ action: "withdraw", id })).toBe(204);
    await owner.upload("asset");
    expect((await owner.page("mine")).items).toMatchObject([{ id, status: "withdrawn" }]);
    expect((await viewer.page("favorites")).items).toEqual([]);
    expect((await viewer.file(id)).status).toBe(404);
    expect((await viewer.file(id, true)).status).toBe(404);
    expect(await admin.act(approve)).toBe(403);
    await admin.upload("asset");
    const own = (await admin.page("mine")).items[0]!;
    expect(own.id).not.toBe(id);
    expect(await admin.act({ ...approve, id: own.id })).toBe(403);
    expect(await admin.act({ action: "withdraw", id: own.id })).toBe(204);
    await owner.upload("another");
    const other = (await admin.page("review")).items[0]!;
    expect(await admin.act({ action: "reject", id: other.id })).toBe(204);
    expect((await viewer.file(other.id)).status).toBe(404);
    expect((await owner.page("mine")).items[0]).toMatchObject({ status: "rejected" });

    await Promise.all(Array.from({ length: 13 }, (_, i) => owner.upload("icon " + i)));
    const first = await admin.page("review");
    expect(first.items).toHaveLength(12);
    expect(first.nextOffset).toBe(12);
    const last = await admin.page("review", { offset: 12 });
    expect(last.items).toHaveLength(1);
    expect(last.nextOffset).toBeNull();
    const oldest = last.items[0]!;
    await Promise.all(
      [...first.items, oldest].map(async (entry) => {
        expect(await admin.act({ ...approve, id: entry.id })).toBe(204);
      }),
    );
    expect((await viewer.page("community")).items.map((entry) => entry.id)).toEqual(
      first.items.map((entry) => entry.id),
    );
    const previews = [...first.items, ...first.items, ...first.items];
    await Promise.all(
      previews.map(async (entry) => {
        const response = await viewer.file(entry.id);
        expect(response.status).toBe(200);
        expect(await response.text()).toMatch(/^icon /);
      }),
    );
    expect((await viewer.file(oldest.id, true)).status).toBe(200);
    expect((await viewer.page("community", { sort: "popular" })).items[0]).toMatchObject({
      id: oldest.id,
      uses: 1,
    });
    expect(await viewer.act({ action: "report", id: oldest.id })).toBe(204);
    expect(await admin.act({ action: "reject", id: oldest.id })).toBe(204);
    expect((await viewer.file(oldest.id)).status).toBe(404);
  },
);

test(
  "a licensed account gets a token for its desktop session and a revoked one is refused",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const token = await cloud.desktop();
    const user = await me(cloud.origin, token);

    expect((await cloud.anonymous({})).status).toBe(401);
    expect((await cloud.anonymous({ cookie: cloud.cookie })).status).toBe(401);
    const refused = await cloud.license(token);
    expect(refused.status).toBe(403);
    expect(Schema.decodeUnknownSync(LicenseRefused)(await refused.json())).toEqual({
      purchaseUrl: localSite + "/account",
    });

    expect(await cloud.run(grantStatement("nobody@example.com"))).toBe(0);
    expect(await cloud.run(grantStatement(" Owner@Example.com "))).toBe(1);
    expect(await cloud.run(grantStatement(cloud.email))).toBe(0);

    const before = Date.now();
    const issued = await cloud.license(token);
    expect(issued.status).toBe(200);
    const license = Schema.decodeUnknownSync(LicenseIssued)(await issued.json()).token;
    const claims = await verifyLicense(license, cloud.publicKey);
    expect(claims).toMatchObject({
      sub: user.id,
      sid: await sessionDigest(token),
      products: ["lifetime"],
    });
    expect((claims?.exp ?? 0) - (claims?.iat ?? 0)).toBe(7 * 24 * 60 * 60);
    expect(await verifyLicense(license, (await licenseKeyPair()).publicKey)).toBeNull();
    const flipped = license.at(-2) === "A" ? "B" : "A";
    const tampered = license.slice(0, -2) + flipped + license.slice(-1);
    expect(await verifyLicense(tampered, cloud.publicKey)).toBeNull();

    // The token extends the desktop session far past Better Auth's seven days, and marks it active.
    const session = await fetch(cloud.origin + "/api/auth/get-session", {
      headers: { authorization: `Bearer ${token}` },
    });
    const { expiresAt, updatedAt } = Schema.decodeUnknownSync(
      Schema.Struct({
        session: Schema.Struct({ expiresAt: Schema.String, updatedAt: Schema.String }),
      }),
    )(await session.json()).session;
    expect(Date.parse(updatedAt)).toBeGreaterThanOrEqual(before);
    const days = (Date.parse(expiresAt) - before) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);

    expect(await cloud.run({ sql: "UPDATE entitlement SET status = 'revoked'", params: [] })).toBe(
      1,
    );
    expect((await cloud.license(token)).status).toBe(403);
    expect(await cloud.signedIn(token)).toBe(true);
  },
);

test(
  "the license covers three machines and one more signs out the least recently used",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    expect(await cloud.run(grantStatement(cloud.email))).toBe(1);
    const held = async (tokens: string[]) => Promise.all(tokens.map(cloud.signedIn));
    const join = async () => {
      const token = await cloud.desktop();
      expect((await cloud.license(token)).status).toBe(200);
      return token;
    };

    const a = await join();
    const b = await join();
    const c = await join();
    // A machine that only signed in holds no place until it asks for a license.
    const idle = await cloud.desktop();
    expect(await held([a, b, c, idle])).toEqual([true, true, true, true]);

    // `a` checks in again, so `b` is now the machine used least recently.
    expect((await cloud.license(a)).status).toBe(200);
    const d = await join();
    expect(await held([a, b, c, d])).toEqual([true, false, true, true]);
    expect((await cloud.license(b)).status).toBe(401);

    // Signing out frees a place: the next machine evicts nobody.
    expect(await cloud.signOut(c)).toBe(200);
    const e = await join();
    expect(await held([a, d, e])).toEqual([true, true, true]);
    const f = await join();
    expect(await held([a, d, e, f])).toEqual([false, true, true, true]);

    // A revoked account is refused before the limit applies, so a fourth machine evicts nobody.
    expect(await cloud.run({ sql: "UPDATE entitlement SET status = 'revoked'", params: [] })).toBe(
      1,
    );
    const g = await cloud.desktop();
    expect((await cloud.license(g)).status).toBe(403);
    expect(await held([d, e, f, g])).toEqual([true, true, true, true]);
  },
);

// Delays every call to D1, so requests made together overlap as they do in production.
function distant(db: Pick<D1Database, keyof D1Database>) {
  const statements = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  const slow = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, key) {
        if (key === "bind") return (...values: unknown[]) => slow(target.bind(...values));
        const method: unknown = Reflect.get(target, key);
        if (typeof method !== "function") return method;
        return async (...args: unknown[]) => {
          await delay(100);
          return Reflect.apply(method, target, args);
        };
      },
    });
    statements.set(proxy, statement);
    return proxy;
  };
  return new Proxy(db, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => slow(target.prepare(sql));
      if (key === "batch")
        return async (batch: D1PreparedStatement[]) => {
          await delay(100);
          return target.batch(batch.map((statement) => statements.get(statement) ?? statement));
        };
      return Reflect.get(target, key);
    },
  });
}

test(
  "four new machines that ask at once on a full account leave three signed in",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    expect(await cloud.run(grantStatement(cloud.email))).toBe(1);
    const tokens = await Promise.all(Array.from({ length: 7 }, () => cloud.desktop()));
    const held = await Promise.all(tokens.slice(0, 3).map(cloud.license));
    expect(held.map((response) => response.status)).toEqual([200, 200, 200]);

    const db = await cloud.worker.getD1Database("DB");
    const env = {
      DB: distant(db),
      SITE_URL: localSite,
      LICENSE_SIGNING_KEY: (await licenseKeyPair()).signingKey,
    };
    const statuses = await Promise.all(
      tokens.slice(3).map(async (token) => {
        const current = await db
          .prepare("SELECT id, token, userId FROM session WHERE token = ?")
          .bind(token)
          .first<{ id: string; token: string; userId: string }>();
        return (await issueLicense(env, current!)).status;
      }),
    );
    expect(statuses).toEqual([200, 200, 200, 200]);
    const signedIn = await Promise.all(tokens.map(cloud.signedIn));
    expect(signedIn.filter(Boolean)).toHaveLength(3);
  },
);
