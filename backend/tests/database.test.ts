import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import request from "supertest";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { createApp } from "../src/app.js";
import { User } from "../src/models/user.js";
import { Category } from "../src/models/category.js";
import { Session } from "../src/models/session.js";
import { ActionToken } from "../src/models/actionToken.js";
import { findUserCategory } from "../src/services/categories.js";
import { maxMinorUnits } from "../src/utils/money.js";

let instance: MongoMemoryServer | undefined;
beforeAll(async () => {
  // Always allocate a fresh local server. Never read an application URI or drop an existing database.
  instance = await MongoMemoryServer.create({
    binary: { version: "8.0.12" },
    instance: { ip: "127.0.0.1", dbName: "tracker_test" },
  });
  await connectDatabase(instance.getUri("tracker_test"));
}, 900_000);
afterAll(async () => {
  try {
    await disconnectDatabase();
  } finally {
    await instance?.stop();
  }
});
const userFields = { name: "مستخدم", passwordHash: "fixture-digest" };
const category = {
  nameArabic: "طعام",
  type: "expense" as const,
  color: "#337755",
  icon: "food",
};
describe("isolated MongoDB persistence", () => {
  it("reports readiness and exposes no database details", async () => {
    expect(mongoose.connection.name).toBe("tracker_test");
    await request(createApp())
      .get("/api/v1/ready")
      .expect(200, { status: "ready" });
  });
  it("normalizes emails, enforces uniqueness and hides the hash", async () => {
    const user = await User.create({
      ...userFields,
      email: "  Example@Example.test ",
    });
    expect(user.email).toBe("example@example.test");
    expect(user.toJSON()).not.toHaveProperty("passwordHash");
    expect(await User.findById(user._id).lean()).not.toHaveProperty(
      "passwordHash",
    );
    await expect(
      User.create({ ...userFields, email: "example@example.test" }),
    ).rejects.toMatchObject({ code: 11000 });
  });
  it("stores salary as BSON long and enforces the limit", async () => {
    const user = await User.create({
      ...userFields,
      email: "salary@example.test",
      monthlySalary: maxMinorUnits,
    });
    const [entry] = await User.aggregate([
      { $match: { _id: user._id } },
      { $project: { storage: { $type: "$monthlySalary" } } },
    ]);
    expect(entry.storage).toBe("long");
    expect((await User.findById(user._id))?.monthlySalary).toBe(maxMinorUnits);
    expect(user.toJSON()).toHaveProperty(
      "monthlySalaryMinor",
      maxMinorUnits.toString(),
    );
    user.monthlySalary = maxMinorUnits + 1n;
    await expect(user.save()).rejects.toThrow();
  });
  it("separates categories even when two users choose the same name", async () => {
    const [a, b] = await Promise.all(
      ["a", "b"].map((name) =>
        User.create({ ...userFields, email: name + "@example.test" }),
      ),
    );
    const row = await Category.create({ ...category, userId: a!.id });
    await Category.create({ ...category, userId: b!.id });
    expect(await findUserCategory(a!.id, row.id)).toMatchObject({
      nameArabic: "طعام",
    });
    expect(await findUserCategory(b!.id, row.id)).toBeNull();
    expect(() => findUserCategory(b!.id, "invalid")).toThrow();
    await expect(
      Category.create({ ...category, userId: a!.id }),
    ).rejects.toMatchObject({ code: 11000 });
  });
  it("rejects a stale category update", async () => {
    const row = await Category.create({
      ...category,
      userId: new mongoose.Types.ObjectId(),
    });
    const stale = await Category.findById(row._id).orFail();
    row.isArchived = true;
    await row.save();
    stale.sortOrder = 5;
    await expect(stale.save()).rejects.toBeInstanceOf(
      mongoose.Error.VersionError,
    );
  });
  it("installs TTL and lookup indexes on the actual database", async () => {
    for (const collection of [Session.collection, ActionToken.collection]) {
      const indexes = await collection.indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { expiresAt: 1 },
            expireAfterSeconds: 0,
          }),
        ]),
      );
    }
    expect(await Category.collection.indexes()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { userId: 1, type: 1, isArchived: 1, sortOrder: 1, _id: 1 },
        }),
      ]),
    );
  });
  it("keeps token and session digests out of normal queries and JSON", async () => {
    const userId = new mongoose.Types.ObjectId();
    const expiresAt = new Date(Date.now() + 60_000);
    const session = await Session.create({
      userId,
      expiresAt,
      refreshTokenHash: "a".repeat(64),
      userAgent: "test",
      ipAddress: "127.0.0.1",
    });
    const token = await ActionToken.create({
      userId,
      expiresAt,
      purpose: "reset_password",
      tokenHash: "b".repeat(64),
    });
    expect(session.toJSON()).not.toHaveProperty("refreshTokenHash");
    expect(token.toJSON()).not.toHaveProperty("tokenHash");
    expect(await ActionToken.findById(token.id).lean()).not.toHaveProperty(
      "tokenHash",
    );
    expect(await Session.findById(session.id).lean()).not.toHaveProperty(
      "refreshTokenHash",
    );
    await expect(
      ActionToken.create({
        userId,
        expiresAt,
        purpose: "verify_email",
        tokenHash: "raw-token",
      }),
    ).rejects.toThrow();
  });
});
