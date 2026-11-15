import { readFileSync } from "node:fs";
import { data } from "react-router";
import { z } from "zod";
import {
  notificationEnvironment,
  signNotificationToken,
} from "~/lib/knock.server";

// Never present in production routing. Only a local browser can request tokens,
// and identity is selected from the bounded synthetic plan, never arbitrary IDs.
export function validationSession(request: Request) {
  const url = new URL(request.url);
  if (
    process.env.NODE_ENV === "production" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    throw data("Not found", { status: 404 });
  const person = z
    .enum(["A", "B"])
    .catch("A")
    .parse(url.searchParams.get("person"));
  const plan = z
    .object({
      run: z.string().uuid(),
      recipients: z.tuple([z.string(), z.string()]),
    })
    .parse(
      JSON.parse(
        readFileSync("reports/knock-validation/live-plan.json", "utf8")
      )
    );
  if (
    !plan.recipients.every((id) =>
      id.startsWith(`cadence-validation-${plan.run}-`)
    )
  )
    throw data("Invalid synthetic plan", { status: 503 });
  const env = notificationEnvironment();
  if (
    !env.KNOCK_PUBLIC_API_KEY?.startsWith("pk_test_") ||
    !env.KNOCK_SECRET_API_KEY?.startsWith("sk_test_")
  )
    throw data("Development keys required", { status: 503 });
  const key =
    env.KNOCK_SIGNING_KEY ||
    (env.KNOCK_SIGNING_KEY_FILE
      ? readFileSync(env.KNOCK_SIGNING_KEY_FILE, "utf8")
      : "");
  const userId = plan.recipients[person === "A" ? 0 : 1];
  return {
    person,
    session: {
      userId,
      publicKey: env.KNOCK_PUBLIC_API_KEY,
      feedId: z.string().uuid().parse(env.KNOCK_FEED_CHANNEL_ID),
      ...signNotificationToken(userId, key),
    },
  };
}
