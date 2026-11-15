import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import {
  comments,
  enrollments,
  lessons,
  modules,
  notificationOutbox,
  notificationPreferences,
  purchases,
  refunds,
  UserRole,
  users,
} from "~/db/schema";
import {
  enqueueCommentNotifications,
  enqueueNotification,
  enqueueRefundNotification,
  enqueueSeatNotification,
  notificationStillRelevant,
} from "./notification-events.server";
import {
  approveRefundRequest,
  declineRefundRequest,
  raiseRefundRequest,
} from "./refunds.server";
import { coupons, teams, teamMembers, TeamMemberRole } from "~/db/schema";

let db: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
let lessonId: number;
beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  const mod = db
    .insert(modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();
  lessonId = db
    .insert(lessons)
    .values({ moduleId: mod.id, title: "Introduction", position: 1 })
    .returning()
    .get().id;
  db.insert(enrollments)
    .values({ userId: base.user.id, courseId: base.course.id })
    .run();
});
function person(name: string, enrolled = true, role = UserRole.Student) {
  const user = db
    .insert(users)
    .values({ name, email: `${name}@example.test`, role })
    .returning()
    .get();
  if (enrolled)
    db.insert(enrollments)
      .values({ userId: user.id, courseId: base.course.id })
      .run();
  return user;
}
function post(userId: number, parentId: number | null = null) {
  return db.transaction((tx) => {
    const row = tx
      .insert(comments)
      .values({ userId, lessonId, parentId, body: "Hello" })
      .returning()
      .get();
    enqueueCommentNotifications(tx, row);
    return row;
  });
}
const rows = () => db.select().from(notificationOutbox).all();

describe("notification recipients", () => {
  it("sends Student questions only to the owning Instructor and ignores staff top-level posts", () => {
    const admin = person("admin", false, UserRole.Admin);
    post(base.user.id);
    post(base.instructor.id);
    post(admin.id);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.recipientId).toBe(base.instructor.id);
    expect(rows()[0]?.payload.message).toContain("Introduction");
  });
  it("notifies the question author and prior nondeleted participants, excluding actor and lapsed users", () => {
    const question = post(base.user.id);
    const earlier = person("earlier");
    const lapsed = person("lapsed");
    const deleted = person("deleted");
    const actor = person("actor");
    post(earlier.id, question.id);
    post(lapsed.id, question.id);
    const deletedReply = post(deleted.id, question.id);
    db.delete(enrollments).where(eq(enrollments.userId, lapsed.id)).run();
    db.update(comments)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(comments.id, deletedReply.id))
      .run();
    const reply = post(actor.id, question.id);
    const recipients = rows()
      .filter((row) => row.eventKey === `reply:${reply.id}`)
      .map((row) => row.recipientId);
    expect(recipients.sort()).toEqual([base.user.id, earlier.id].sort());
    expect(recipients).not.toContain(base.instructor.id);
  });
  it("includes the Instructor only after participating, with one row per event/recipient", () => {
    const question = post(base.user.id);
    post(base.instructor.id, question.id);
    const reply = post(base.user.id, question.id);
    enqueueCommentNotifications(db, reply);
    expect(
      rows()
        .filter((row) => row.eventKey === `reply:${reply.id}`)
        .map((row) => row.recipientId)
    ).toEqual([base.instructor.id]);
  });
  it("rolls back the event and its outbox row together", () => {
    expect(() =>
      db.transaction((tx) => {
        post(base.user.id);
        throw new Error("Abort");
      })
    ).toThrow("Abort");
    expect(rows()).toEqual([]);
    expect(db.select().from(comments).all()).toEqual([]);
  });
  it("honors opt-outs without suppressing unrelated notification types", () => {
    db.insert(notificationPreferences)
      .values({ userId: base.instructor.id, kind: "question", enabled: false })
      .run();
    post(base.user.id);
    expect(rows()).toEqual([]);
    enqueueNotification(
      db,
      "other",
      [base.instructor.id, base.instructor.id, base.user.id],
      {
        kind: "reply",
        actorId: base.user.id,
        courseId: base.course.id,
        sourceId: 1,
        message: "Reply",
        context: "Course",
      }
    );
    expect(rows().map((row) => row.recipientId)).toEqual([base.instructor.id]);
  });
});

describe("Refund Requests and Seats", () => {
  function purchase() {
    return db
      .insert(purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        amountPaid: 7900,
      })
      .returning()
      .get();
  }
  it("queues Open to all Platform Admins, then only the buyer on approval; duplicate decisions emit nothing", () => {
    const admin = person("admin", false, UserRole.Admin);
    const otherAdmin = person("other-admin", false, UserRole.Admin);
    const raised = raiseRefundRequest(
      db,
      purchase().id,
      base.user.id,
      "Wrong course",
      new Date()
    );
    if (!raised.ok) throw new Error(raised.error);
    expect(
      rows()
        .map((row) => row.recipientId)
        .sort()
    ).toEqual([admin.id, otherAdmin.id].sort());
    expect(
      approveRefundRequest(
        db,
        raised.refundRequestId,
        admin.id,
        null,
        new Date()
      ).ok
    ).toBe(true);
    expect(
      approveRefundRequest(
        db,
        raised.refundRequestId,
        otherAdmin.id,
        null,
        new Date()
      ).ok
    ).toBe(false);
    const approved = rows().filter(
      (row) => row.payload.kind === "refund-approved"
    );
    expect(approved).toHaveLength(1);
    expect(approved[0]?.recipientId).toBe(base.user.id);
    expect(approved[0]?.payload.message).toContain("was approved");
    expect(approved[0]?.payload.message).not.toContain("issued");
  });
  it("queues a decline to the buyer and excludes self-actions", () => {
    const admin = person("admin", false, UserRole.Admin);
    const raised = raiseRefundRequest(
      db,
      purchase().id,
      base.user.id,
      "Wrong course",
      new Date()
    );
    if (!raised.ok) throw new Error(raised.error);
    expect(
      declineRefundRequest(
        db,
        raised.refundRequestId,
        admin.id,
        "Please review",
        new Date()
      ).ok
    ).toBe(true);
    expect(
      rows().find((row) => row.payload.kind === "refund-declined")?.recipientId
    ).toBe(base.user.id);
    const ownPurchase = db
      .insert(purchases)
      .values({ userId: admin.id, courseId: base.course.id, amountPaid: 7900 })
      .returning()
      .get();
    const ownRefund = db
      .insert(refunds)
      .values({ purchaseId: ownPurchase.id, reason: "Own" })
      .returning()
      .get();
    enqueueRefundNotification(
      db,
      ownRefund.id,
      admin.id,
      "refund-opened",
      new Date()
    );
    expect(
      rows().filter((row) => row.eventKey === `refund-opened:${ownRefund.id}`)
    ).toEqual([]);
  });
  it("queues Seat claims only to the purchasing Team Admin", () => {
    const claimant = person("claimant");
    const team = db.insert(teams).values({}).returning().get();
    db.insert(teamMembers)
      .values({
        teamId: team.id,
        userId: base.user.id,
        role: TeamMemberRole.Admin,
      })
      .run();
    const seat = db
      .insert(coupons)
      .values({
        teamId: team.id,
        courseId: base.course.id,
        code: "seat",
        purchaseId: purchase().id,
        redeemedByUserId: claimant.id,
        redeemedAt: new Date().toISOString(),
      })
      .returning()
      .get();
    enqueueSeatNotification(db, seat.id, claimant.id);
    expect(rows().map((row) => row.recipientId)).toEqual([base.user.id]);
    const row = rows()[0];
    if (!row) throw new Error("No Seat notification");
    expect(notificationStillRelevant(db, row)).toBe(true);
    db.delete(teamMembers).run();
    expect(notificationStillRelevant(db, row)).toBe(false);
  });
});
