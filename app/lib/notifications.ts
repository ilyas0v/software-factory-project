import { z } from "zod";

export const notificationKinds = [
  "question",
  "reply",
  "refund-opened",
  "refund-approved",
  "refund-declined",
  "seat-claimed",
] as const;
export const notificationKindSchema = z.enum(notificationKinds);
export type NotificationKind = z.infer<typeof notificationKindSchema>;
export const notificationLabels: Record<NotificationKind, string> = {
  question: "New questions",
  reply: "Discussion replies",
  "refund-opened": "New Refund Requests",
  "refund-approved": "Refund Request approvals",
  "refund-declined": "Refund Request declines",
  "seat-claimed": "Seat claims",
};
export const notificationPayloadSchema = z.object({
  kind: notificationKindSchema,
  actorId: z.number().int().positive(),
  courseId: z.number().int().positive(),
  sourceId: z.number().int().positive(),
  message: z.string().min(1),
  context: z.string(),
});
export type NotificationPayload = z.infer<typeof notificationPayloadSchema>;
export const notificationSessionSchema = z.object({
  userId: z.string(),
  publicKey: z.string(),
  feedId: z.string(),
  token: z.string(),
  expiresAt: z.number(),
});
export type NotificationSession = z.infer<typeof notificationSessionSchema>;
// This SDK version can resolve a 4xx mutation with an error object rather than
// rejecting. Validate the result before treating an optimistic read as saved.
export function assertReadUpdate(result: unknown, messageId: string) {
  const parsed = z
    .array(z.object({ id: z.string(), read_at: z.string().nullable() }))
    .safeParse(result);
  if (
    !parsed.success ||
    !parsed.data.some(
      (message) => message.id === messageId && message.read_at !== null
    )
  )
    throw new Error("Notification read update failed.");
}
export function assertBulkReadUpdate(result: unknown) {
  const parsed = z
    .object({
      id: z.string(),
      status: z.enum(["queued", "processing", "completed"]),
    })
    .safeParse(result);
  if (!parsed.success) throw new Error("Notification bulk read update failed.");
}
export type NotificationSessionState =
  | { status: "ready"; session: NotificationSession }
  | { status: "disabled" | "unavailable" };
