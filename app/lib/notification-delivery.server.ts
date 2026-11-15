import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import { notificationOutbox } from "~/db/schema";
import { notificationPayloadSchema } from "~/lib/notifications";
import {
  notificationStillRelevant,
  type NotificationDb,
} from "~/lib/notification-events.server";

export type DeliverNotification = (
  row: typeof notificationOutbox.$inferSelect
) => Promise<string>;
const MAX_ATTEMPTS = 10;
// Knock's idempotency window is 24h. Ambiguous deliveries older than 20h
// are quarantined for reconciliation instead of risking a duplicate send.
const RETRY_WINDOW = 20 * 60 * 60 * 1000;

export async function dispatchNotifications(
  db: NotificationDb,
  deliver: DeliverNotification,
  limit = 20,
  now = () => new Date()
) {
  const results = { accepted: 0, deferred: 0, failed: 0, skipped: 0 };
  const available = () =>
    and(
      eq(notificationOutbox.status, "pending"),
      lte(notificationOutbox.nextAttemptAt, now().toISOString()),
      or(
        isNull(notificationOutbox.leaseUntil),
        lte(notificationOutbox.leaseUntil, now().toISOString())
      )
    );
  const rows = db
    .select()
    .from(notificationOutbox)
    .where(available())
    .orderBy(asc(notificationOutbox.createdAt))
    .limit(limit)
    .all();
  for (const row of rows) {
    const started = now();
    const lease = new Date(started.getTime() + 60_000).toISOString();
    const claimed = db
      .update(notificationOutbox)
      .set({
        leaseUntil: lease,
        attempts: sql`${notificationOutbox.attempts} + 1`,
        firstAttemptAt: sql`coalesce(${notificationOutbox.firstAttemptAt}, ${started.toISOString()})`,
      })
      .where(and(eq(notificationOutbox.id, row.id), available()))
      .returning()
      .get();
    if (!claimed) continue;
    const ownsLease = and(
      eq(notificationOutbox.id, row.id),
      eq(notificationOutbox.leaseUntil, lease)
    );
    if (
      !notificationPayloadSchema.safeParse(claimed.payload).success ||
      claimed.attempts > MAX_ATTEMPTS ||
      (claimed.firstAttemptAt &&
        started.getTime() - Date.parse(claimed.firstAttemptAt) >= RETRY_WINDOW)
    ) {
      db.update(notificationOutbox)
        .set({
          status: "failed",
          leaseUntil: null,
          lastError: "requires_delivery_reconciliation",
        })
        .where(ownsLease)
        .run();
      results.failed++;
      continue;
    }
    if (!notificationStillRelevant(db, claimed)) {
      db.update(notificationOutbox)
        .set({
          status: "skipped",
          leaseUntil: null,
          lastError: "recipient_or_target_no_longer_eligible",
        })
        .where(ownsLease)
        .run();
      results.skipped++;
      continue;
    }
    try {
      const runId = await deliver(claimed);
      if (!runId) throw new Error("Missing workflow run ID");
      db.update(notificationOutbox)
        .set({
          status: "accepted",
          providerRunId: runId,
          acceptedAt: now().toISOString(),
          leaseUntil: null,
          lastError: null,
        })
        .where(ownsLease)
        .run();
      results.accepted++;
    } catch {
      // Never persist SDK errors: they can contain API keys and user payloads.
      const failed = claimed.attempts >= MAX_ATTEMPTS;
      db.update(notificationOutbox)
        .set({
          status: failed ? "failed" : "pending",
          leaseUntil: null,
          nextAttemptAt: new Date(
            now().getTime() +
              Math.min(3_600_000, 30_000 * 2 ** (claimed.attempts - 1))
          ).toISOString(),
          lastError: failed
            ? "requires_delivery_reconciliation"
            : "provider_request_failed",
        })
        .where(ownsLease)
        .run();
      if (failed) results.failed++;
      else results.deferred++;
    }
  }
  return results;
}
