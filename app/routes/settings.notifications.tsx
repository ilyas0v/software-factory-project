import { data, Link, useFetcher } from "react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Route } from "./+types/settings.notifications";
import { db } from "~/db";
import { notificationPreferences, users } from "~/db/schema";
import { requireUserId } from "~/lib/access.server";
import {
  notificationKinds,
  notificationKindSchema,
  notificationLabels,
} from "~/lib/notifications";
import { Button } from "~/components/ui/button";

async function requireExistingUser(request: Request) {
  const userId = await requireUserId(request);
  if (!db.select().from(users).where(eq(users.id, userId)).get())
    throw data("Sign in required.", { status: 401 });
  return userId;
}
export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireExistingUser(request);
  const preferences = db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .all();
  return {
    enabledKinds: notificationKinds.filter(
      (kind) => preferences.find((row) => row.kind === kind)?.enabled ?? true
    ),
  };
}
export async function action({ request }: Route.ActionArgs) {
  const userId = await requireExistingUser(request);
  if (request.headers.get("Origin") !== new URL(request.url).origin)
    throw data("Invalid request origin.", { status: 403 });
  const form = await request.formData();
  const parsed = z
    .array(notificationKindSchema)
    .safeParse(form.getAll("enabled"));
  if (!parsed.success)
    throw data("Invalid notification preference.", { status: 400 });
  db.transaction((tx) => {
    for (const kind of notificationKinds) {
      tx.insert(notificationPreferences)
        .values({ userId, kind, enabled: parsed.data.includes(kind) })
        .onConflictDoUpdate({
          target: [
            notificationPreferences.userId,
            notificationPreferences.kind,
          ],
          set: { enabled: parsed.data.includes(kind) },
        })
        .run();
    }
  });
  return { saved: true };
}
export default function NotificationSettings({
  loaderData,
}: Route.ComponentProps) {
  const fetcher = useFetcher<typeof action>();
  return (
    <div className="mx-auto max-w-xl p-6 lg:p-8">
      <Link
        to="/settings"
        className="text-sm text-muted-foreground hover:underline"
      >
        Settings
      </Link>
      <h1 className="mt-4 text-2xl font-bold">Notification preferences</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Choose future in-app updates. Existing history stays available. Email
        delivery is unchanged.
      </p>
      <fetcher.Form method="post" className="mt-6 space-y-4">
        {notificationKinds.map((kind) => (
          <label
            key={kind}
            className="flex items-center justify-between rounded-md border p-4"
          >
            <span>{notificationLabels[kind]}</span>
            <input
              type="checkbox"
              name="enabled"
              value={kind}
              defaultChecked={loaderData.enabledKinds.includes(kind)}
              className="size-4"
            />
          </label>
        ))}
        <Button disabled={fetcher.state !== "idle"}>
          {fetcher.state === "idle" ? "Save preferences" : "Saving…"}
        </Button>
        <p role="status" className="text-sm">
          {fetcher.data?.saved && "Preferences saved."}
        </p>
      </fetcher.Form>
    </div>
  );
}
