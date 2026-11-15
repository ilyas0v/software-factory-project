import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  getKnockConfig,
  getNotificationSession,
  signNotificationToken,
  knockUserId,
  createKnockDelivery,
} from "./knock.server";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const config = {
  KNOCK_NOTIFICATIONS_ENABLED: "true",
  KNOCK_ENVIRONMENT: "development",
  KNOCK_USER_NAMESPACE: "test-db-1",
  KNOCK_PUBLIC_API_KEY: "pk_test_example",
  KNOCK_SECRET_API_KEY: "sk_test_example",
  KNOCK_FEED_CHANNEL_ID: "b8247717-2197-49f0-ae30-388712eb4405",
  KNOCK_WORKFLOW_KEY: "cadence-in-app",
  KNOCK_ENHANCED_SECURITY_CONFIRMED: "true",
  KNOCK_SIGNING_KEY: pem,
};

describe("scoped Knock authentication", () => {
  it("signs numeric second claims, expires in 15 minutes, and explicitly grants only the current user's feed", () => {
    const now = 1_800_000_000_000;
    const result = signNotificationToken("test:user:7", pem, now);
    const [header, payload, signature] = result.token.split(".");
    if (!header || !payload || !signature) throw new Error("Malformed token");
    expect(
      verify(
        "RSA-SHA256",
        Buffer.from(`${header}.${payload}`),
        publicKey,
        Buffer.from(signature, "base64url")
      )
    ).toBe(true);
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({
      sub: "test:user:7",
      iat: now / 1000,
      exp: now / 1000 + 900,
      explicit_grants: true,
      grants: {
        "https://api.knock.app/v1/users/test:user:7": {
          "user/feed_read": [],
          "user/feed_write": [],
        },
      },
    });
    expect(result.expiresAt).toBe(now + 900_000);
  });
  it("rejects mixed environment keys and unconfirmed security; disabled configuration makes no requests", () => {
    expect(getKnockConfig({})).toBeNull();
    expect(() =>
      getKnockConfig({ ...config, KNOCK_ENVIRONMENT: "production" })
    ).toThrow("environment");
    expect(() =>
      getKnockConfig({ ...config, KNOCK_ENHANCED_SECURITY_CONFIRMED: "false" })
    ).toThrow("security");
  });
  it("serializes only public credentials and the current identity, and fails closed on a missing signing key", () => {
    const session = getNotificationSession(7, config);
    expect(session.status).toBe("ready");
    expect(JSON.stringify(session)).not.toContain(config.KNOCK_SECRET_API_KEY);
    expect(JSON.stringify(session)).not.toContain("PRIVATE KEY");
    if (session.status === "ready")
      expect(session.session.userId).toBe(knockUserId("test-db-1", 7));
    expect(
      getNotificationSession(7, { ...config, KNOCK_SIGNING_KEY: "" })
    ).toEqual({ status: "unavailable" });
  });
  it("uses one stable idempotency key and no additional delivery channels or profile data", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ workflow_run_id: "run-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", request);
    try {
      const parsed = getKnockConfig(config);
      if (!parsed) throw new Error("No config");
      const deliver = createKnockDelivery(parsed);
      expect(
        await deliver({
          id: "event-1",
          recipientId: 7,
          payload: { kind: "reply", message: "Hello", context: "Course" },
        })
      ).toBe("run-1");
      const call = request.mock.calls[0];
      if (!call) throw new Error("No request");
      const sent = new Request(call[0], call[1]);
      expect(sent.headers.get("Idempotency-Key")).toBe("test-db-1:event-1");
      expect(JSON.parse(await sent.text())).toEqual({
        recipients: [{ id: "test-db-1:user:7" }],
        data: {
          notification_id: "event-1",
          kind: "reply",
          message: "Hello",
          context: "Course",
          url: "/notifications/event-1",
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
