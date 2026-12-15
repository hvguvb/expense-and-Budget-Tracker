import { beforeAll, afterAll, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { actor } from "./financeFixture.js";
let db: MongoMemoryReplSet;
let dir: string;
const oldStorage = process.env.RECEIPT_STORAGE;
beforeAll(async () => {
  process.env.RECEIPT_STORAGE = "disk";
  dir = await mkdtemp(path.join(os.tmpdir(), "tracker-receipts-"));
  process.env.RECEIPTS_DIR = dir;
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_receipt_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
  await rm(dir, { recursive: true, force: true });
  delete process.env.RECEIPTS_DIR;
  if (oldStorage === undefined) delete process.env.RECEIPT_STORAGE;
  else process.env.RECEIPT_STORAGE = oldStorage;
});
it("validates files and protects receipt lifecycle with ownership and revisions", async () => {
  const a = await actor(),
    b = await actor();
  const entry = (
    await a
      .req("post", "/expenses")
      .send({
        date: "2026-01-01",
        amount: "1",
        currency: "USD",
        categoryId: a.expense,
      })
      .expect(201)
  ).body;
  const url = `/receipts/${entry.id}`;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = (
    who: typeof a,
    version: number,
    name = "a.png",
    bytes = png,
    mime = "image/png",
  ) =>
    who
      .req(
        "post",
        `${url}?filename=${encodeURIComponent(name)}&version=${version}`,
      )
      .set("Content-Type", mime)
      .send(bytes);
  await upload(a, 0, "a.png", Buffer.from("bad")).expect(400);
  await upload(a, 0, "a.png", png.subarray(0, 8)).expect(400);
  await upload(a, 0, "../a.png").expect(400);
  await upload(a, 0, "a.pdf").expect(400);
  await upload(a, 0, "a.png", Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
  await upload(b, 0).expect(404);
  const added = (await upload(a, 0).expect(201)).body;
  expect(added.receipt).toMatchObject({
    filename: "a.png",
    mime: "image/png",
    size: png.length,
  });
  expect(await readdir(dir)).toHaveLength(1);
  await b.req("get", url).expect(404);
  await b.req("delete", url).send({ version: added.version }).expect(404);
  await a
    .req("get", url)
    .expect(200)
    .expect("Content-Type", /image\/png/);
  await upload(a, 0).expect(409);
  const results = await Promise.all([
    upload(a, added.version),
    upload(a, added.version),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const replaced = results.find((r) => r.status === 201)!.body;
  expect(await readdir(dir)).toHaveLength(1);
  await a.req("delete", url).send({ version: added.version }).expect(409);
  await a.req("delete", url).send({ version: replaced.version }).expect(200);
  expect(await readdir(dir)).toHaveLength(0);
  await a.req("get", url).expect(404);
  const readded = (await upload(a, replaced.version + 1).expect(201)).body;
  await a
    .req("delete", `/expenses/${entry.id}`)
    .send({ version: readded.version })
    .expect(204);
  expect(await readdir(dir)).toHaveLength(0);
});
