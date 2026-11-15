// READ-ONLY: local signing and GET requests against development only.
// Never prints credentials, tokens, raw responses, or recipient contents.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import {
  notificationEnvironment,
  signNotificationToken,
} from "../app/lib/knock.server";

const env = notificationEnvironment();
const publicKey = env.KNOCK_PUBLIC_API_KEY;
const secretKey = env.KNOCK_SECRET_API_KEY;
const channel = env.KNOCK_FEED_CHANNEL_ID;
if (
  !publicKey?.startsWith("pk_test_") ||
  !secretKey?.startsWith("sk_test_") ||
  !channel
)
  throw new Error("Development credentials required.");
const key =
  env.KNOCK_SIGNING_KEY ||
  (env.KNOCK_SIGNING_KEY_FILE
    ? readFileSync(env.KNOCK_SIGNING_KEY_FILE, "utf8")
    : "");
const a = "cadence-readonly-validation-a";
const b = "cadence-readonly-validation-b";
type Probe = {
  name: string;
  status: number;
  passed: boolean;
  serverDate: string | null;
  entries?: number;
  code?: string;
};
const probes: Probe[] = [];
async function probe(
  name: string,
  path: string,
  apiKey: string,
  expected: number[],
  token?: string
) {
  const response = await fetch(`https://api.knock.app/v1/${path}`, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(token ? { "X-Knock-User-Token": token } : {}),
    },
  });
  const body: unknown = await response.json();
  const record: Probe = {
    name,
    status: response.status,
    passed: expected.includes(response.status),
    serverDate: response.headers.get("date"),
  };
  if (body && typeof body === "object") {
    if ("entries" in body && Array.isArray(body.entries))
      record.entries = body.entries.length;
    if ("code" in body && typeof body.code === "string")
      record.code = body.code;
  }
  probes.push(record);
  console.log(JSON.stringify(record));
}
const path = (id: string) => `users/${encodeURIComponent(id)}/feeds/${channel}`;
const valid = signNotificationToken(a, key).token;
await probe(
  "Development users before (GET only)",
  "users?limit=1",
  secretKey,
  [200]
);
await probe(
  "Current application token, own feed",
  path(a),
  publicKey,
  [200],
  valid
);
await probe("Missing token", path(a), publicKey, [400, 401, 403]);
await probe("Invalid token", path(a), publicKey, [400, 401, 403], "invalid");
await probe(
  "Expired application token (45 minutes past exp)",
  path(a),
  publicKey,
  [400, 401, 403],
  signNotificationToken(a, key, Date.now() - 3600_000).token
);
await probe(
  "Expired application token (more than one day past exp)",
  path(a),
  publicKey,
  [400, 401, 403],
  signNotificationToken(a, key, Date.now() - 2 * 86400_000).token
);
await probe(
  "Person A token on person B feed",
  path(b),
  publicKey,
  [400, 401, 403],
  valid
);
await probe(
  "Development users after (GET only)",
  "users?limit=1",
  secretKey,
  [200]
);
const report = {
  checkedAt: new Date().toISOString(),
  environment: "development",
  readOnly: true,
  probes,
  passed: probes.every((p) => p.passed),
  limitation:
    "Nonexistent synthetic identities and empty feed GETs do not prove populated-feed access or realtime expiry enforcement.",
};
mkdirSync("reports/knock-validation", { recursive: true });
writeFileSync(
  "reports/knock-validation/auth-current.json",
  JSON.stringify(report, null, 2),
  { mode: 0o600 }
);
if (!report.passed) process.exitCode = 2;
