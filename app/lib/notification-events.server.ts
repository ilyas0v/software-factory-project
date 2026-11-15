import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "~/db/schema";
import {
  comments,
  courses,
  coupons,
  enrollments,
  lessons,
  modules,
  notificationOutbox,
  notificationPreferences,
  purchases,
  refunds,
  teamMembers,
  TeamMemberRole,
  users,
  UserRole,
} from "~/db/schema";
import type {
  NotificationKind,
  NotificationPayload,
} from "~/lib/notifications";

export type NotificationDb = BetterSQLite3Database<typeof schema>;
type Tx = Parameters<Parameters<NotificationDb["transaction"]>[0]>[0];
export type NotificationQueries = NotificationDb | Tx;

export function notificationsEnabledFor(
  db: NotificationQueries,
  userId: number,
  kind: NotificationKind
) {
  return (
    db
      .select()
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.userId, userId),
          eq(notificationPreferences.kind, kind)
        )
      )
      .get()?.enabled ?? true
  );
}

export function enqueueNotification(
  db: NotificationQueries,
  eventKey: string,
  recipientIds: number[],
  payload: NotificationPayload,
  now = new Date()
) {
  for (const recipientId of new Set(recipientIds)) {
    if (
      recipientId === payload.actorId ||
      !notificationsEnabledFor(db, recipientId, payload.kind)
    )
      continue;
    db.insert(notificationOutbox)
      .values({
        id: randomUUID(),
        eventKey,
        recipientId,
        payload,
        createdAt: now.toISOString(),
        nextAttemptAt: now.toISOString(),
      })
      .onConflictDoNothing({
        target: [notificationOutbox.eventKey, notificationOutbox.recipientId],
      })
      .run();
  }
}

// Recipient selection uses entitlement, not the actor's location/session.
// Request-specific PPP restrictions are rechecked on the destination route.
export function canReadDiscussion(
  db: NotificationQueries,
  userId: number,
  course: typeof courses.$inferSelect
) {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  return Boolean(
    user &&
    (user.role === UserRole.Admin ||
      userId === course.instructorId ||
      db
        .select()
        .from(enrollments)
        .where(
          and(
            eq(enrollments.userId, userId),
            eq(enrollments.courseId, course.id)
          )
        )
        .get())
  );
}

export function enqueueCommentNotifications(
  db: NotificationQueries,
  comment: typeof comments.$inferSelect
) {
  const lesson = db
    .select()
    .from(lessons)
    .where(eq(lessons.id, comment.lessonId))
    .get();
  const mod =
    lesson &&
    db.select().from(modules).where(eq(modules.id, lesson.moduleId)).get();
  const course =
    mod && db.select().from(courses).where(eq(courses.id, mod.courseId)).get();
  const actor = db
    .select()
    .from(users)
    .where(eq(users.id, comment.userId))
    .get();
  if (!lesson || !course || !actor)
    throw new Error("Discussion context is missing.");
  const context = `${course.title} · ${lesson.title}`;
  if (comment.parentId === null) {
    if (actor.role === UserRole.Admin || actor.id === course.instructorId)
      return;
    enqueueNotification(db, `question:${comment.id}`, [course.instructorId], {
      kind: "question",
      actorId: actor.id,
      courseId: course.id,
      sourceId: comment.id,
      message: `${actor.name} asked a question in ${lesson.title}.`,
      context,
    });
    return;
  }
  const parent = db
    .select()
    .from(comments)
    .where(eq(comments.id, comment.parentId))
    .get();
  if (!parent || parent.lessonId !== lesson.id || parent.parentId !== null)
    throw new Error("Discussion not found.");
  const earlier = db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.parentId, parent.id),
        isNull(comments.deletedAt),
        lt(comments.id, comment.id)
      )
    )
    .all();
  const recipients = [
    parent.userId,
    ...earlier.map((reply) => reply.userId),
  ].filter((id) => canReadDiscussion(db, id, course));
  enqueueNotification(db, `reply:${comment.id}`, recipients, {
    kind: "reply",
    actorId: actor.id,
    courseId: course.id,
    sourceId: comment.id,
    message: `${actor.name} replied in your discussion in ${lesson.title}.`,
    context,
  });
}

export function enqueueRefundNotification(
  db: NotificationQueries,
  refundId: number,
  actorId: number,
  kind: "refund-opened" | "refund-approved" | "refund-declined",
  now: Date
) {
  const refund = db
    .select()
    .from(refunds)
    .where(eq(refunds.id, refundId))
    .get();
  const purchase =
    refund &&
    db
      .select()
      .from(purchases)
      .where(eq(purchases.id, refund.purchaseId))
      .get();
  const course =
    purchase &&
    db.select().from(courses).where(eq(courses.id, purchase.courseId)).get();
  const actor = db.select().from(users).where(eq(users.id, actorId)).get();
  if (!refund || !purchase || !course || !actor)
    throw new Error("Refund notification context is missing.");
  const recipients =
    kind === "refund-opened"
      ? db
          .select()
          .from(users)
          .where(eq(users.role, UserRole.Admin))
          .all()
          .map((user) => user.id)
      : [purchase.userId];
  const message =
    kind === "refund-opened"
      ? `${actor.name} submitted a Refund Request for ${course.title}.`
      : `Your Refund Request for ${course.title} was ${kind === "refund-approved" ? "approved" : "declined"}.`;
  enqueueNotification(
    db,
    `${kind}:${refund.id}`,
    recipients,
    {
      kind,
      actorId,
      courseId: course.id,
      sourceId: refund.id,
      message,
      context: course.title,
    },
    now
  );
}

export function enqueueSeatNotification(
  db: NotificationQueries,
  seatId: number,
  actorId: number
) {
  const seat = db.select().from(coupons).where(eq(coupons.id, seatId)).get();
  const purchase =
    seat &&
    db.select().from(purchases).where(eq(purchases.id, seat.purchaseId)).get();
  const course =
    seat &&
    db.select().from(courses).where(eq(courses.id, seat.courseId)).get();
  const actor = db.select().from(users).where(eq(users.id, actorId)).get();
  if (!seat || !purchase || !course || !actor)
    throw new Error("Seat notification context is missing.");
  enqueueNotification(db, `seat-claimed:${seat.id}`, [purchase.userId], {
    kind: "seat-claimed",
    actorId,
    courseId: course.id,
    sourceId: seat.id,
    message: `${actor.name} claimed a Seat for ${course.title}.`,
    context: course.title,
  });
}

// Recheck permissions before delayed delivery. History already delivered remains
// a historical fact; following it always goes through fresh app authorization.
export function notificationStillRelevant(
  db: NotificationQueries,
  row: typeof notificationOutbox.$inferSelect
) {
  const { payload, recipientId } = row;
  const recipient = db
    .select()
    .from(users)
    .where(eq(users.id, recipientId))
    .get();
  if (!recipient || !notificationsEnabledFor(db, recipientId, payload.kind))
    return false;
  if (payload.kind === "question" || payload.kind === "reply") {
    const course = db
      .select()
      .from(courses)
      .where(eq(courses.id, payload.courseId))
      .get();
    const source = db
      .select()
      .from(comments)
      .where(eq(comments.id, payload.sourceId))
      .get();
    return Boolean(
      course &&
      source &&
      !source.deletedAt &&
      canReadDiscussion(db, recipientId, course) &&
      (payload.kind !== "question" || course.instructorId === recipientId)
    );
  }
  if (payload.kind === "seat-claimed") {
    const seat = db
      .select()
      .from(coupons)
      .where(eq(coupons.id, payload.sourceId))
      .get();
    const purchase =
      seat &&
      db
        .select()
        .from(purchases)
        .where(eq(purchases.id, seat.purchaseId))
        .get();
    return Boolean(
      seat &&
      purchase?.userId === recipientId &&
      db
        .select()
        .from(teamMembers)
        .where(
          and(
            eq(teamMembers.teamId, seat.teamId),
            eq(teamMembers.userId, recipientId),
            eq(teamMembers.role, TeamMemberRole.Admin)
          )
        )
        .get()
    );
  }
  const refund = db
    .select()
    .from(refunds)
    .where(eq(refunds.id, payload.sourceId))
    .get();
  if (!refund) return false;
  if (payload.kind === "refund-opened")
    return recipient.role === UserRole.Admin && refund.status === "open";
  return (
    db
      .select()
      .from(purchases)
      .where(
        and(
          eq(purchases.id, refund.purchaseId),
          eq(purchases.userId, recipientId)
        )
      )
      .get() !== undefined
  );
}
