import type { NotificationType } from "@/generated/prisma/client";

export const NOTIFICATION_TEXT: Record<NotificationType, string> = {
  APPROVAL_NEEDED: "waits for your approval",
  NEW_IN_QUEUE: "is new in your team queue",
  APPROVED: "was approved",
  REJECTED: "was rejected",
  CHANGES_REQUESTED: "needs changes from you",
  PICKED_UP: "was picked up",
  ASSIGNED_TO_YOU: "was assigned to you",
  STARTED: "is being worked on",
  RESOLVED: "is resolved: please confirm",
  CLOSED: "was confirmed as fixed",
  WITHDRAWN: "was withdrawn",
  COMMENT: "has a new comment",
};

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31_536_000], ["month", 2_592_000], ["day", 86_400], ["hour", 3600], ["minute", 60]];

/** "2 days ago". A time in the future (clocks differ a little) reads "just now". */
export function ago(iso: string, now: Date): string {
  const seconds = (now.getTime() - new Date(iso).getTime()) / 1000;
  const step = STEPS.find(([, size]) => seconds >= size);
  return step ? relative.format(-Math.floor(seconds / step[1]), step[0]) : "just now";
}
