// OPERATIONAL MUTATION: writes local outbox rows and creates Knock recipients /
// workflow runs. Never invoke as part of app startup, builds, migrations or seeds.
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import { getKnockConfig, createKnockDelivery } from "../app/lib/knock.server";
import { dispatchNotifications } from "../app/lib/notification-delivery.server";

const args = z
  .object({
    mode: z.enum(["--once", "--watch"]),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .parse({ mode: process.argv[2], limit: process.argv[3] });
const config = getKnockConfig();
if (!config)
  throw new Error(
    "Set KNOCK_NOTIFICATIONS_ENABLED=true only after reviewing the configured environment and workflow."
  );
const { db } = await import("../app/db/index");
const deliver = createKnockDelivery(config);
do {
  console.log(
    JSON.stringify(await dispatchNotifications(db, deliver, args.limit))
  );
  if (args.mode === "--watch") await setTimeout(5000);
} while (args.mode === "--watch");
