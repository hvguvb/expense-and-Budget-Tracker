import { afterEach, describe, expect, it, vi } from "vitest";
import { authConfig } from "../src/config/auth.js";
import { createMailer } from "../src/services/authEmail.js";
import {
  deleteReceipt,
  putReceipt,
  readReceipt,
  verifyReceiptStorage,
} from "../src/services/finance/receiptFiles.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const key = "12345678-1234-1234-1234-123456789abc";
function cloud() {
  vi.stubEnv("RECEIPT_STORAGE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_BUCKET", "private-receipts");
  vi.stubEnv("SUPABASE_SERVICE_KEY", "sb_secret_test-key");
}
describe("private receipt storage", () => {
  it("uses private authenticated object requests and never publishes a URL", async () => {
    cloud();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ public: false }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ public: false }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("receipt", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ public: false }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await putReceipt(key, Buffer.from("receipt"), "application/pdf");
    expect((await readReceipt(key))?.toString()).toBe("receipt");
    await deleteReceipt(key);
    expect(fetch.mock.calls[1]![0]).toContain(
      `/object/private-receipts/${key}`,
    );
    expect(fetch.mock.calls[3]![0]).toContain(
      `/object/authenticated/private-receipts/${key}`,
    );
    expect(fetch.mock.calls[5]![1].body).toBe(
      JSON.stringify({ prefixes: [key] }),
    );
    expect(fetch.mock.calls[1]![1].headers["x-upsert"]).toBe("false");
    expect(fetch.mock.calls[1]![1].headers.apikey).toBe("sb_secret_test-key");
    expect(fetch.mock.calls[1]![1].headers.Authorization).toBeUndefined();
  });
  it("rejects public or unavailable buckets and never falls back to disk", async () => {
    cloud();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"public":true}', { status: 200 }))
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    await expect(verifyReceiptStorage()).rejects.toThrow("private");
    await expect(readReceipt(key)).rejects.toThrow("unavailable");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("rejects an oversized download without trusting content length", async () => {
    cloud();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5 * 1024 * 1024 + 1));
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response('{"public":false}'))
        .mockResolvedValueOnce(new Response(stream)),
    );
    await expect(readReceipt(key)).rejects.toThrow("Receipt exceeds limit");
  });
});
it("uses Brevo HTTPS with a verified sender and fails safely", async () => {
  const cfg = authConfig({
    NODE_ENV: "production",
    CLIENT_URL: "https://tracker.test",
    AUTH_SECRET: "a".repeat(64),
    MAIL_PROVIDER: "brevo",
    BREVO_API_KEY: "test-key",
    MAIL_FROM: "sender@example.test",
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("{}", { status: 201 }))
    .mockResolvedValueOnce(
      new Response("private provider detail", { status: 500 }),
    );
  vi.stubGlobal("fetch", fetch);
  const mailer = createMailer(cfg);
  await mailer.send(
    "recipient@example.test",
    "verify_email",
    "https://tracker.test/#token",
  );
  expect(fetch.mock.calls[0]![0]).toBe("https://api.brevo.com/v3/smtp/email");
  expect(JSON.parse(fetch.mock.calls[0]![1].body).sender.email).toBe(
    "sender@example.test",
  );
  await expect(
    mailer.send(
      "recipient@example.test",
      "reset_password",
      "https://tracker.test/#token",
    ),
  ).rejects.toThrow("Email delivery failed");
});
