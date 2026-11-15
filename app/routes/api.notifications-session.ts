import { data } from "react-router";
import type { Route } from "./+types/api.notifications-session";
import { eq } from "drizzle-orm";
import { db } from "~/db";
import { users } from "~/db/schema";
import { requireUserId } from "~/lib/access.server";
import { getNotificationSession } from "~/lib/knock.server";

export async function loader({ request }: Route.LoaderArgs) {
  const id = await requireUserId(request);
  if (!db.select().from(users).where(eq(users.id, id)).get())
    throw data("Sign in required.", { status: 401 });
  const session = getNotificationSession(id);
  if (session.status !== "ready")
    throw data("Notifications are temporarily unavailable.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  return data(session.session, {
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
