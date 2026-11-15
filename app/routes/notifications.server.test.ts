import { beforeEach, describe, expect, it, vi } from "vitest";
import { RouterContextProvider } from "react-router";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import {
  comments,
  enrollments,
  lessons,
  modules,
  notificationOutbox,
  notificationPreferences,
  UserRole,
  users,
} from "~/db/schema";
import { enqueueCommentNotifications } from "~/lib/notification-events.server";
import { setCurrentUserId } from "~/lib/session";
import { loader as destination } from "./notifications.$id";
import { action as preferences } from "./settings.notifications";
import { action as lessonAction } from "./courses.$slug.lessons.$lessonId";
import { action as instructorAction } from "./instructor.questions";

let database: ReturnType<typeof createTestDb>;
vi.mock("~/db", () => ({
  get db() {
    return database;
  },
}));
let base: ReturnType<typeof seedBaseData>;
let lessonId: number;
let questionId: number;
let notificationId: string;
beforeEach(() => {
  database = createTestDb();
  base = seedBaseData(database);
  const mod = database
    .insert(modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();
  lessonId = database
    .insert(lessons)
    .values({ moduleId: mod.id, title: "Intro", position: 1 })
    .returning()
    .get().id;
  const question = database
    .insert(comments)
    .values({ userId: base.user.id, lessonId, body: "Question" })
    .returning()
    .get();
  questionId = question.id;
  enqueueCommentNotifications(database, question);
  const row = database.select().from(notificationOutbox).get();
  if (!row) throw new Error("No notification");
  notificationId = row.id;
  database
    .insert(enrollments)
    .values({ userId: base.user.id, courseId: base.course.id })
    .run();
});
async function args(userId: number, id = notificationId) {
  const url = new URL(`http://localhost/notifications/${id}`);
  const cookie = await setCurrentUserId(new Request(url), userId);
  return {
    request: new Request(url, { headers: { Cookie: cookie } }),
    url,
    params: { id },
    context: new RouterContextProvider(),
    pattern: "/notifications/:id",
  };
}
async function postArgs(
  userId: number,
  path: string,
  fields: Record<string, string>,
  origin = "http://localhost"
) {
  const url = new URL(`http://localhost${path}`);
  const cookie = await setCurrentUserId(new Request(url), userId);
  const request = new Request(url, {
    method: "POST",
    headers: { Cookie: cookie, Origin: origin },
    body: new URLSearchParams(fields),
  });
  return {
    request,
    url,
    params: {},
    context: new RouterContextProvider(),
    pattern: path,
  };
}

describe("notification access boundaries", () => {
  it("redirects the recipient to the exact discussion and prevents another user opening the same ID", async () => {
    await expect(
      destination(await args(base.instructor.id))
    ).rejects.toMatchObject({ status: 302, headers: expect.any(Headers) });
    try {
      await destination(await args(base.instructor.id));
    } catch (error) {
      if (!(error instanceof Response)) throw error;
      expect(error.headers.get("Location")).toBe(
        `/courses/${base.course.slug}/lessons/${lessonId}#comment-${questionId}`
      );
    }
    await expect(destination(await args(base.user.id))).rejects.toMatchObject({
      init: { status: 404 },
    });
  });
  it("shows the safe fallback for deleted discussions or lost access without exposing another resource", async () => {
    database
      .update(comments)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(comments.id, questionId))
      .run();
    expect(await destination(await args(base.instructor.id))).toEqual({
      unavailable: true,
    });
    database.update(comments).set({ deletedAt: null }).run();
    // The old Instructor keeps history but no longer owns or is enrolled in the course.
    const replacement = database
      .insert(users)
      .values({
        name: "New",
        email: "new@test.example",
        role: UserRole.Instructor,
      })
      .returning()
      .get();
    const { courses } = await import("~/db/schema");
    database.update(courses).set({ instructorId: replacement.id }).run();
    expect(await destination(await args(base.instructor.id))).toEqual({
      unavailable: true,
    });
  });
  it("saves only the authenticated user's preferences and rejects cross-origin submissions", async () => {
    await preferences(
      await postArgs(base.user.id, "/settings/notifications", {
        enabled: "reply",
      })
    );
    const saved = database.select().from(notificationPreferences).all();
    expect(saved).toHaveLength(6);
    expect(saved.every((row) => row.userId === base.user.id)).toBe(true);
    expect(saved.filter((row) => row.enabled).map((row) => row.kind)).toEqual([
      "reply",
    ]);
    await expect(
      preferences(
        await postArgs(
          base.instructor.id,
          "/settings/notifications",
          {},
          "https://evil.example"
        )
      )
    ).rejects.toMatchObject({ init: { status: 403 } });
    expect(database.select().from(notificationPreferences).all()).toHaveLength(
      6
    );
  });
});

describe("event-producing route transactions", () => {
  it("queues a reply from the Instructor question queue", async () => {
    const result = await instructorAction(
      await postArgs(base.instructor.id, "/instructor/questions", {
        intent: "reply",
        commentId: String(questionId),
        body: "Here is an answer",
      })
    );
    expect(result).toEqual({ ok: true });
    expect(
      database
        .select()
        .from(notificationOutbox)
        .all()
        .filter((row) => row.payload.kind === "reply")
        .map((row) => row.recipientId)
    ).toEqual([base.user.id]);
  });
  it("queues a lesson discussion reply and rolls back the reply if outbox insertion fails", async () => {
    const post = await postArgs(
      base.instructor.id,
      `/courses/${base.course.slug}/lessons/${lessonId}`,
      {
        intent: "create-comment",
        parentId: String(questionId),
        body: "An answer",
      }
    );
    const routeArgs = {
      ...post,
      params: { slug: base.course.slug, lessonId: String(lessonId) },
    };
    expect(await lessonAction(routeArgs)).toEqual({ ok: true });
    const before = database.select().from(comments).all().length;
    // Fault injection in a disposable in-memory DB: exercise the real route's
    // transaction rather than reimplementing it in a test.
    database.run(
      "CREATE TRIGGER reject_outbox BEFORE INSERT ON notification_outbox BEGIN SELECT RAISE(ABORT, 'outbox unavailable'); END"
    );
    const again = await postArgs(
      base.instructor.id,
      `/courses/${base.course.slug}/lessons/${lessonId}`,
      {
        intent: "create-comment",
        parentId: String(questionId),
        body: "Another answer",
      }
    );
    const result = await lessonAction({ ...again, params: routeArgs.params });
    expect(result).toHaveProperty("ok", false);
    expect(database.select().from(comments).all()).toHaveLength(before);
  });
});
