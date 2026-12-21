import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";

test("the catalog upgrade approves only linked seed files and preserves moderation history", () => {
  using db = new DatabaseSync(":memory:");
  const migrate = (name: string) =>
    db.exec(readFileSync(new URL("./catalog/" + name + ".sql", import.meta.url), "utf8"));
  for (const migration of [
    "0000_references",
    "0001_community",
    "0002_source_files",
    "0003_thumbnail_vfx_only",
    "0004_native_vfx",
  ])
    migrate(migration);
  db.exec(`
    INSERT INTO contribution (id,owner,sha256,kind,mime,bytes,createdAt,name,tags,searchable,sourceUrl,status)
    SELECT column1,column2,column1,'image','image/png',1,'','Moon','Intelfy Thumbnail','',column1,column3
    FROM (VALUES ('image','intelfy:public','pending'), ('model','intelfy:effect:12','pending'),
      ('upload','creator','pending'), ('unlinked','intelfy:public','pending'),
      ('rejected','intelfy:public','rejected'), ('withdrawn','intelfy:public','withdrawn'));
    UPDATE contribution SET kind='model', mime='application/x-roblox-model',
      nativeVfx='{"module":"Moon","preset":12}', tags='Intelfy VFX model' WHERE id='model';
    INSERT INTO reference(kind,url,title,tags,observed,contributionId,modelId)
    VALUES ('thumbnail','a','','',0,'image',NULL), ('vfx','b','','',0,'upload','model'),
      ('thumbnail','c','','',0,'rejected',NULL), ('thumbnail','d','','',0,'withdrawn',NULL);
  `);
  migrate("0005_virality");
  migrate("0006_vfx_gallery");
  migrate("0007_withdraw_rbxm");
  expect(
    db
      .prepare("SELECT count(*) AS total FROM contribution WHERE kind='vfx' AND status='approved'")
      .get(),
  ).toEqual({ total: 7 });
  expect(
    db.prepare("SELECT id,status FROM contribution WHERE kind <> 'vfx' ORDER BY id").all(),
  ).toEqual([
    { id: "image", status: "approved" },
    { id: "model", status: "withdrawn" },
    { id: "rejected", status: "rejected" },
    { id: "unlinked", status: "pending" },
    { id: "upload", status: "pending" },
    { id: "withdrawn", status: "withdrawn" },
  ]);
  expect(db.prepare("SELECT tags,searchable FROM contribution WHERE id='image'").get()).toEqual({
    tags: "Thumbnail",
    searchable: "moon thumbnail",
  });
});
