import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import argon2 from "argon2";

// Ensure test environment defaults before importing config/app
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "asdsfdg445rfgrh45g56";

const { default: app } = await import("../app.js");
const { DB_URL, JWT_SECRET } = await import("../config/env.js");
const { default: User } = await import("../models/user.model.js");
const { default: Subscription } = await import("../models/subscription.model.js");

const TEST_EMAIL = "argon2.security.test@example.com";

let server;
let baseUrl;

const postJson = async (path, body) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { status: res.status, data };
};

describe("Auth, Models & Security Integration Tests", () => {
  before(async () => {
    await mongoose.connect(DB_URL);
    await User.syncIndexes();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await User.deleteMany({ email: /@example\.com$/ });
    await Subscription.deleteMany({ name: /^Test Sub/ });
  });

  after(async () => {
    await User.deleteMany({ email: /@example\.com$/ });
    await Subscription.deleteMany({ name: /^Test Sub/ });
    await mongoose.disconnect();
    await new Promise((resolve) => server.close(resolve));
  });

  it("rejects missing or non-string fields on signup with 400", async () => {
    const emptyRes = await postJson("/api/v1/auth/signup", {});
    assert.equal(emptyRes.status, 400);
    assert.equal(emptyRes.data.success, false);

    const injectionRes = await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: { $ne: null },
      password: "Password123",
    });
    assert.equal(injectionRes.status, 400);
    assert.equal(injectionRes.data.success, false);
  });

  it("rejects passwords shorter than 6 or longer than 128 chars", async () => {
    const shortRes = await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "123",
    });
    assert.equal(shortRes.status, 400);

    const longRes = await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "a".repeat(129),
    });
    assert.equal(longRes.status, 400);
  });

  it("signs up with Argon2id hash, normalizes email, returns safe DTO & valid JWT", async () => {
    const res = await postJson("/api/v1/auth/signup", {
      name: "  Alice  ",
      email: `  ${TEST_EMAIL.toUpperCase()}  `,
      password: "StrongPassword!123",
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.ok(res.data.token);
    assert.equal(res.data.user.name, "Alice");
    assert.equal(res.data.user.email, TEST_EMAIL);
    assert.equal(res.data.user.password, undefined);

    const decoded = jwt.verify(res.data.token, JWT_SECRET, { algorithms: ["HS256"] });
    assert.equal(decoded.id, res.data.user.id);

    // Default query hides password
    const userWithoutPassword = await User.findOne({ email: TEST_EMAIL });
    assert.equal(userWithoutPassword.password, undefined);

    // Explicit select exposes Argon2id hash (never plaintext)
    const userWithPassword = await User.findOne({ email: TEST_EMAIL }).select("+password");
    assert.ok(userWithPassword.password.startsWith("$argon2id$"));
    assert.equal(await argon2.verify(userWithPassword.password, "StrongPassword!123"), true);

    // toJSON strips password even when explicitly selected
    assert.equal(userWithPassword.toJSON().password, undefined);
  });

  it("returns 409 Conflict for duplicate email signup", async () => {
    await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "StrongPassword!123",
    });

    const dupRes = await postJson("/api/v1/auth/signup", {
      name: "Alice Two",
      email: TEST_EMAIL,
      password: "AnotherPassword!123",
    });

    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.data.success, false);
  });

  it("returns identical 401 message for unknown email and wrong password", async () => {
    await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "StrongPassword!123",
    });

    const unknownRes = await postJson("/api/v1/auth/signin", {
      email: "nobody@example.com",
      password: "StrongPassword!123",
    });
    const wrongPassRes = await postJson("/api/v1/auth/signin", {
      email: TEST_EMAIL,
      password: "WrongPassword!123",
    });

    assert.equal(unknownRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.equal(unknownRes.data.message, wrongPassRes.data.message);
  });

  it("signs in successfully with normalized email and returns safe DTO", async () => {
    await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "StrongPassword!123",
    });

    const signinRes = await postJson("/api/v1/auth/signin", {
      email: ` ${TEST_EMAIL.toUpperCase()} `,
      password: "StrongPassword!123",
    });

    assert.equal(signinRes.status, 200);
    assert.equal(signinRes.data.success, true);
    assert.ok(signinRes.data.token);
    assert.equal(signinRes.data.user.password, undefined);
    assert.equal(signinRes.data.user.email, TEST_EMAIL);
  });

  it("signout returns 200 OK cleanly", async () => {
    const res = await postJson("/api/v1/auth/signout", {});
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
  });

  it("saves Subscription cleanly with Mongoose 9 pre-save hook", async () => {
    const signupRes = await postJson("/api/v1/auth/signup", {
      name: "Alice",
      email: TEST_EMAIL,
      password: "StrongPassword!123",
    });

    const sub = await Subscription.create({
      name: "Test Sub Plan",
      price: 15,
      currency: "USD",
      frequency: "monthly",
      category: "technology",
      paymentMethod: "Credit Card",
      startDate: new Date(Date.now() - 86400000),
      user: signupRes.data.user.id,
    });

    assert.ok(sub.renewalDate instanceof Date);
    assert.equal(sub.status, "active");
  });
});

