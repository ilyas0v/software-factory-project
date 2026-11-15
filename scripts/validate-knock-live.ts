// --plan: local artifact only. --send and --exercise-state mutate Knock and
// require explicit operational approval. --verify performs GET requests only.
// No app database, real Cadence recipients, email, deletions or production APIs.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import Knock, {
  signUserToken,
  buildUserTokenGrant,
  Grants,
} from "@knocklabs/node";
import { z } from "zod";
import {
  notificationEnvironment,
  signNotificationToken,
} from "../app/lib/knock.server";
import { notificationKinds } from "../app/lib/notifications";

const mode = z
  .enum(["--plan", "--send", "--verify", "--exercise-state"])
  .parse(process.argv[2]);
const folder = "reports/knock-validation";
const planPath = `${folder}/live-plan.json`;
const planSchema = z.object({
  run: z.string().uuid(),
  workflow: z.literal("cadence-in-app"),
  recipients: z.tuple([z.string(), z.string()]),
  messages: z
    .array(
      z.object({
        id: z.string().uuid(),
        kind: z.enum(notificationKinds),
        recipient: z.string(),
      })
    )
    .length(6),
});
if (mode === "--plan") {
  if (existsSync(planPath))
    throw new Error(
      "A plan already exists; reuse it rather than silently creating additional recipients."
    );
  const run = randomUUID();
  const recipients: [string, string] = [
    `cadence-validation-${run}-a`,
    `cadence-validation-${run}-b`,
  ];
  const plan = {
    run,
    workflow: "cadence-in-app",
    recipients,
    messages: notificationKinds.map((kind, index) => ({
      id: randomUUID(),
      kind,
      recipient: recipients[index % 2],
    })),
  };
  mkdirSync(folder, { recursive: true });
  writeFileSync(planPath, JSON.stringify(plan, null, 2), { mode: 0o600 });
  console.log(
    "Prepared immutable plan: development only, two synthetic people, six in-app messages, no email or app DB writes."
  );
  process.exit(0);
}
const plan = planSchema.parse(JSON.parse(readFileSync(planPath, "utf8")));
if (
  new Set(plan.messages.map((m) => m.id)).size !== 6 ||
  new Set(plan.recipients).size !== 2 ||
  !plan.recipients.every((id) =>
    id.startsWith(`cadence-validation-${plan.run}-`)
  ) ||
  plan.messages.some((m) => !plan.recipients.includes(m.recipient))
)
  throw new Error("Invalid synthetic-only send bounds.");
const env = notificationEnvironment();
const publicKey = env.KNOCK_PUBLIC_API_KEY;
const secretKey = env.KNOCK_SECRET_API_KEY;
const channel = z.string().uuid().parse(env.KNOCK_FEED_CHANNEL_ID);
if (!publicKey?.startsWith("pk_test_") || !secretKey?.startsWith("sk_test_"))
  throw new Error("Development keys required.");
const signingKey =
  env.KNOCK_SIGNING_KEY ||
  (env.KNOCK_SIGNING_KEY_FILE
    ? readFileSync(env.KNOCK_SIGNING_KEY_FILE, "utf8")
    : "");
const feedSchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      read_at: z.string().nullable(),
      seen_at: z.string().nullable(),
      data: z
        .object({ notification_id: z.string(), kind: z.string() })
        .passthrough(),
    })
  ),
  meta: z.object({
    unread_count: z.number(),
    unseen_count: z.number(),
    total_count: z.number(),
  }),
});
async function request(
  path: string,
  recipient: string,
  method = "GET",
  body?: unknown,
  token = signNotificationToken(recipient, signingKey).token
) {
  const result = await fetch(`https://api.knock.app/v1/${path}`, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${publicKey}`,
      "X-Knock-User-Token": token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return result;
}
async function feed(recipient: string) {
  const response = await request(
    `users/${encodeURIComponent(recipient)}/feeds/${channel}`,
    recipient
  );
  if (!response.ok)
    throw new Error(
      `Feed GET failed (${response.status}); raw response suppressed.`
    );
  return feedSchema.parse(await response.json());
}
async function feedsReady() {
  for (let attempt = 0; attempt < 15; attempt++) {
    const feeds = await Promise.all(plan.recipients.map(feed));
    const all = feeds.flatMap((f) => f.entries);
    if (
      plan.messages.every(
        (message) =>
          all.filter((entry) => entry.data.notification_id === message.id)
            .length === 1
      )
    )
      return feeds;
    if (attempt < 14) await setTimeout(1000);
  }
  throw new Error(
    "Actual feed delivery incomplete; inspect workflow runs. No extra sends were attempted."
  );
}
if (mode === "--send") {
  const journalPath = `${folder}/live-send-journal.json`;
  if (existsSync(journalPath))
    throw new Error(
      "Send journal exists. Inspect/reconcile it; automatic repeat execution is disabled."
    );
  const journal: {
    workflow: string;
    startedAt: string;
    attempted: string[];
    accepted: { notificationId: string; workflowRunId: string }[];
  } = {
    workflow: plan.workflow,
    startedAt: new Date().toISOString(),
    attempted: [],
    accepted: [],
  };
  const save = () =>
    writeFileSync(journalPath, JSON.stringify(journal, null, 2), {
      mode: 0o600,
    });
  const client = new Knock({
    apiKey: secretKey,
    maxRetries: 0,
    timeout: 15_000,
  });
  save();
  for (const message of plan.messages) {
    journal.attempted.push(message.id);
    save();
    const result = await client.workflows
      .trigger(
        plan.workflow,
        {
          recipients: [{ id: message.recipient }],
          data: {
            notification_id: message.id,
            kind: message.kind,
            message: `Synthetic validation: ${message.kind}.`,
            context: "Synthetic course · development validation",
            url: "/dashboard",
          },
        },
        { idempotencyKey: `cadence-validation:${message.id}` }
      )
      .catch(() => {
        throw new Error(
          "Workflow trigger failed; raw provider error suppressed. Reconcile the saved send journal before retrying."
        );
      });
    journal.accepted.push({
      notificationId: message.id,
      workflowRunId: result.workflow_run_id,
    });
    save();
  }
  console.log(
    `Accepted ${journal.accepted.length} triggers. Verifying actual feed items…`
  );
  await feedsReady();
  console.log(
    "All six notification IDs observed exactly once in the two synthetic feeds."
  );
}
if (mode === "--verify" || mode === "--send") {
  const feeds = await feedsReady();
  const checks: { name: string; passed: boolean; status?: number }[] = [];
  for (let index = 0; index < plan.recipients.length; index++) {
    const recipient = plan.recipients[index];
    const own = feeds[index];
    if (!recipient || !own) throw new Error("Missing planned feed");
    checks.push({
      name: `Person ${index + 1} has only their three planned notifications`,
      passed:
        own.entries.length === 3 &&
        own.entries.every((entry) =>
          plan.messages.some(
            (message) =>
              message.id === entry.data.notification_id &&
              message.recipient === recipient
          )
        ),
    });
    for (const [name, token] of [
      [
        "Official SDK expired token on populated feed",
        await signUserToken(recipient, {
          signingKey,
          expiresInSeconds: -3600,
          grants: [
            buildUserTokenGrant({ type: "user", id: recipient }, [
              Grants.UserFeedRead,
            ]),
          ],
        }),
      ],
      [
        "Expired token on populated feed",
        signNotificationToken(recipient, signingKey, Date.now() - 3600_000)
          .token,
      ],
      [
        "Other person's token on populated feed",
        signNotificationToken(
          plan.recipients[(index + 1) % 2] ?? "invalid",
          signingKey
        ).token,
      ],
      ["Invalid token on populated feed", "invalid"],
    ]) {
      const response = await request(
        `users/${encodeURIComponent(recipient)}/feeds/${channel}`,
        recipient,
        "GET",
        undefined,
        token
      );
      checks.push({
        name: `${name} (person ${index + 1})`,
        passed: [400, 401, 403].includes(response.status),
        status: response.status,
      });
      await response.body?.cancel();
    }
  }
  const report = {
    checkedAt: new Date().toISOString(),
    environment: "development",
    run: plan.run,
    checks,
    feeds: feeds.map((f) => ({
      meta: f.meta,
      messageIds: f.entries.map((e) => e.id),
      notificationIds: f.entries.map((e) => e.data.notification_id),
    })),
    passed: checks.every((c) => c.passed),
  };
  writeFileSync(
    `${folder}/live-verification.json`,
    JSON.stringify(report, null, 2),
    { mode: 0o600 }
  );
  console.log(JSON.stringify(report));
  if (!report.passed) process.exitCode = 2;
}
if (mode === "--exercise-state") {
  const feeds = await feedsReady();
  const a = feeds[0]?.entries[0];
  const b = feeds[1]?.entries[0];
  if (!a || !b) throw new Error("No planned feed items");
  for (const [id, recipient, status] of [
    [a.id, plan.recipients[0], "read"],
    [b.id, plan.recipients[1], "seen"],
  ]) {
    const response = await request(
      `messages/${id}/${status}`,
      recipient,
      "PUT"
    );
    if (!response.ok)
      throw new Error(
        `State update failed (${response.status}); raw response suppressed.`
      );
    await response.body?.cancel();
  }
  const fresh = await Promise.all(plan.recipients.map(feed));
  const persisted = Boolean(
    fresh[0]?.entries.find((e) => e.id === a.id)?.read_at &&
    fresh[1]?.entries.find((e) => e.id === b.id)?.seen_at
  );
  writeFileSync(
    `${folder}/live-state.json`,
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        environment: "development",
        passed: persisted,
        mutations: [
          "Person A first message: read",
          "Person B first message: seen",
        ],
        freshTokenReads: true,
      },
      null,
      2
    ),
    { mode: 0o600 }
  );
  console.log(
    `Read/seen persistence with newly issued tokens: ${persisted ? "passed" : "failed"}`
  );
  if (!persisted) process.exitCode = 2;
}
