import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import {
  comments,
  lessons,
  modules,
  notificationOutbox,
  notificationPreferences,
} from "~/db/schema";
import { enqueueCommentNotifications } from "./notification-events.server";
import { dispatchNotifications } from "./notification-delivery.server";

let db: ReturnType<typeof createTestDb>;
const start = new Date("2026-11-15T12:00:00Z");
let now: Date;
let id: string;
beforeEach(() => {
  db = createTestDb();
  const base = seedBaseData(db);
  const mod = db
    .insert(modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();
  const lesson = db
    .insert(lessons)
    .values({ moduleId: mod.id, title: "Intro", position: 1 })
    .returning()
    .get();
  const comment = db
    .insert(comments)
    .values({ userId: base.user.id, lessonId: lesson.id, body: "Question" })
    .returning()
    .get();
  enqueueCommentNotifications(db, comment);
  const row = db.select().from(notificationOutbox).get();
  if (!row) throw new Error("No event");
  id = row.id;
  db.update(notificationOutbox)
    .set({ createdAt: start.toISOString(), nextAttemptAt: start.toISOString() })
    .run();
  now = new Date(start);
});
const row = () =>
  db
    .select()
    .from(notificationOutbox)
    .where(eq(notificationOutbox.id, id))
    .get();

describe("durable notification delivery", () => {
  it("delivers once and records provider acceptance without replaying accepted rows", async () => {
    const send = vi.fn().mockResolvedValue("run-1");
    expect(
      (await dispatchNotifications(db, send, 20, () => now)).accepted
    ).toBe(1);
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      status: "accepted",
      providerRunId: "run-1",
      attempts: 1,
    });
  });
  it("retries an ambiguous failure with the identical immutable payload and ID after backoff", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("SECRET must never be stored"))
      .mockResolvedValue("run-1");
    await dispatchNotifications(db, send, 20, () => now);
    expect(row()).toMatchObject({
      status: "pending",
      lastError: "provider_request_failed",
      attempts: 1,
    });
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).toHaveBeenCalledTimes(1);
    now = new Date(start.getTime() + 30_000);
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0].id).toBe(send.mock.calls[1]?.[0].id);
    expect(send.mock.calls[0]?.[0].payload).toEqual(
      send.mock.calls[1]?.[0].payload
    );
  });
  it("prevents two workers from concurrently sending one row", async () => {
    const send = vi.fn(async () => {
      await dispatchNotifications(db, send, 20, () => now);
      return "run-1";
    });
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("recovers an expired lease within the safe retry window", async () => {
    db.update(notificationOutbox)
      .set({
        firstAttemptAt: start.toISOString(),
        leaseUntil: new Date(start.getTime() + 60_000).toISOString(),
      })
      .run();
    const send = vi.fn().mockResolvedValue("run");
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).not.toHaveBeenCalled();
    now = new Date(start.getTime() + 60_001);
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("quarantines ambiguous sends before provider idempotency expires", async () => {
    db.update(notificationOutbox)
      .set({ firstAttemptAt: start.toISOString() })
      .run();
    now = new Date(start.getTime() + 20 * 3600_000);
    const send = vi.fn();
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).not.toHaveBeenCalled();
    expect(row()?.status).toBe("failed");
  });
  it("skips an opted-out recipient and a deleted target before sending", async () => {
    const pending = row();
    if (!pending) throw new Error("No notification");
    db.insert(notificationPreferences)
      .values({ userId: pending.recipientId, kind: "question", enabled: false })
      .run();
    const send = vi.fn();
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).not.toHaveBeenCalled();
    expect(row()?.status).toBe("skipped");
    db.delete(notificationPreferences).run();
    db.update(notificationOutbox).set({ status: "pending" }).run();
    db.update(comments).set({ deletedAt: now.toISOString() }).run();
    await dispatchNotifications(db, send, 20, () => now);
    expect(send).not.toHaveBeenCalled();
    expect(row()?.status).toBe("skipped");
  });
});
