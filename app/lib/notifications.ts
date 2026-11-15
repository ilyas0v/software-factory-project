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
export type NotificationSessionState =
  | { status: "ready"; session: NotificationSession }
  | { status: "disabled" | "unavailable" };
