import { createPrivateKey, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import Knock from "@knocklabs/node";
import { z } from "zod";
import type { NotificationSessionState } from "~/lib/notifications";

// Read .env only for local development. Deployment environment variables always
// win. Never serialize this object or log SDK request/response bodies.
export function notificationEnvironment(): NodeJS.ProcessEnv {
  const local =
    process.env.NODE_ENV !== "production" && existsSync(".env")
      ? parseEnv(readFileSync(".env", "utf8"))
      : {};
  return { ...local, ...process.env };
}

const configSchema = z.object({
  KNOCK_ENVIRONMENT: z.enum(["development", "production"]),
  KNOCK_USER_NAMESPACE: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  KNOCK_PUBLIC_API_KEY: z.string().min(1),
  KNOCK_SECRET_API_KEY: z.string().min(1),
  KNOCK_FEED_CHANNEL_ID: z.string().uuid(),
  KNOCK_WORKFLOW_KEY: z.string().regex(/^[a-zA-Z0-9_-]+$/),
});

export function getKnockConfig(env = notificationEnvironment()) {
  if (env.KNOCK_NOTIFICATIONS_ENABLED !== "true") return null;
  const result = configSchema.safeParse(env);
  if (!result.success)
    throw new Error("Notification configuration is incomplete.");
  const config = result.data;
  const suffix = config.KNOCK_ENVIRONMENT === "production" ? "live_" : "test_";
  if (
    !config.KNOCK_PUBLIC_API_KEY.startsWith(`pk_${suffix}`) ||
    !config.KNOCK_SECRET_API_KEY.startsWith(`sk_${suffix}`)
  )
    throw new Error(
      "Notification keys do not match the configured environment."
    );
  if (env.KNOCK_ENHANCED_SECURITY_CONFIRMED !== "true")
    throw new Error(
      "Enhanced feed security must be confirmed before enabling notifications."
    );
  return config;
}

export function knockUserId(namespace: string, userId: number) {
  return `${namespace}:user:${userId}`;
}

// The SDK helper does not expose explicit_grants/feed-write in this version.
// Sign the documented RS256 claims directly, with numeric second timestamps.
export function signNotificationToken(
  userId: string,
  signingKey: string,
  now = Date.now()
) {
  const issuedAt = Math.floor(now / 1000);
  const expiresAt = issuedAt + 900;
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ sub: userId, iat: issuedAt, exp: expiresAt, grants: { [`https://api.knock.app/v1/users/${userId}`]: { "user/feed_read": [], "user/feed_write": [] } }, explicit_grants: true })}`;
  const pem = signingKey.includes("-----BEGIN")
    ? signingKey
    : Buffer.from(signingKey, "base64").toString("utf8");
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "rsa")
    throw new Error("Notification signing requires an RSA key.");
  const signature = sign("RSA-SHA256", Buffer.from(input), key).toString(
    "base64url"
  );
  return { token: `${input}.${signature}`, expiresAt: expiresAt * 1000 };
}

export function getNotificationSession(
  userId: number,
  env = notificationEnvironment()
): NotificationSessionState {
  try {
    const config = getKnockConfig(env);
    if (!config) return { status: "disabled" };
    const key =
      env.KNOCK_SIGNING_KEY ??
      (env.KNOCK_SIGNING_KEY_FILE
        ? readFileSync(env.KNOCK_SIGNING_KEY_FILE, "utf8")
        : "");
    const id = knockUserId(config.KNOCK_USER_NAMESPACE, userId);
    const signed = signNotificationToken(id, key);
    return {
      status: "ready",
      session: {
        userId: id,
        publicKey: config.KNOCK_PUBLIC_API_KEY,
        feedId: config.KNOCK_FEED_CHANNEL_ID,
        ...signed,
      },
    };
  } catch {
    // Keep courses accessible if notification configuration/signing is broken.
    return { status: "unavailable" };
  }
}

export function createKnockDelivery(
  config: NonNullable<ReturnType<typeof getKnockConfig>>
) {
  const knock = new Knock({
    apiKey: config.KNOCK_SECRET_API_KEY,
    maxRetries: 0,
    timeout: 15_000,
  });
  return async (row: {
    id: string;
    recipientId: number;
    payload: { kind: string; message: string; context: string };
  }) => {
    const response = await knock.workflows.trigger(
      config.KNOCK_WORKFLOW_KEY,
      {
        recipients: [
          { id: knockUserId(config.KNOCK_USER_NAMESPACE, row.recipientId) },
        ],
        data: {
          notification_id: row.id,
          kind: row.payload.kind,
          message: row.payload.message,
          context: row.payload.context,
          url: `/notifications/${row.id}`,
        },
      },
      { idempotencyKey: `${config.KNOCK_USER_NAMESPACE}:${row.id}` }
    );
    return response.workflow_run_id;
  };
}
