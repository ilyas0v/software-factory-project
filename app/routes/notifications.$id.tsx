import { data, Link, redirect } from "react-router";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Route } from "./+types/notifications.$id";
import { db } from "~/db";
import {
  comments,
  courses,
  coupons,
  lessons,
  modules,
  notificationOutbox,
  purchases,
  refunds,
  teamMembers,
  TeamMemberRole,
  users,
  UserRole,
} from "~/db/schema";
import { requireUserId, getAccess } from "~/lib/access.server";
import { parseParams } from "~/lib/validation";
import { Button } from "~/components/ui/button";

export async function loader({ request, params }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const { id } = parseParams(params, z.object({ id: z.string().uuid() }));
  const row = db
    .select()
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.id, id),
        eq(notificationOutbox.recipientId, userId)
      )
    )
    .get();
  if (!row) throw data("Notification not found.", { status: 404 });
  const payload = row.payload;
  if (payload.kind === "question" || payload.kind === "reply") {
    const source = db
      .select()
      .from(comments)
      .where(eq(comments.id, payload.sourceId))
      .get();
    const lesson =
      source &&
      db.select().from(lessons).where(eq(lessons.id, source.lessonId)).get();
    const mod =
      lesson &&
      db.select().from(modules).where(eq(modules.id, lesson.moduleId)).get();
    const course = db
      .select()
      .from(courses)
      .where(eq(courses.id, payload.courseId))
      .get();
    if (
      source &&
      !source.deletedAt &&
      lesson &&
      mod?.courseId === course?.id &&
      course &&
      (await getAccess(request, course.id)).canViewContent
    ) {
      throw redirect(
        `/courses/${encodeURIComponent(course.slug)}/lessons/${lesson.id}#comment-${source.id}`
      );
    }
  } else if (payload.kind === "seat-claimed") {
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
    if (
      seat &&
      purchase?.userId === userId &&
      db
        .select()
        .from(teamMembers)
        .where(
          and(
            eq(teamMembers.userId, userId),
            eq(teamMembers.teamId, seat.teamId),
            eq(teamMembers.role, TeamMemberRole.Admin)
          )
        )
        .get()
    )
      throw redirect("/team");
  } else {
    const refund = db
      .select()
      .from(refunds)
      .where(eq(refunds.id, payload.sourceId))
      .get();
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (
      refund &&
      payload.kind === "refund-opened" &&
      user?.role === UserRole.Admin
    )
      throw redirect(`/admin/refunds?status=${refund.status}`);
    const purchase =
      refund &&
      db
        .select()
        .from(purchases)
        .where(eq(purchases.id, refund.purchaseId))
        .get();
    if (
      refund &&
      payload.kind !== "refund-opened" &&
      purchase?.userId === userId
    )
      throw redirect("/settings");
  }
  return { unavailable: true };
}

export default function NotificationDestination() {
  return (
    <div className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold">
        This update is no longer available
      </h1>
      <p className="text-muted-foreground">
        The item may have been removed, or your access may have changed. Your
        notification remains in your history.
      </p>
      <Button asChild variant="outline">
        <Link to="/dashboard">Back to dashboard</Link>
      </Button>
    </div>
  );
}
