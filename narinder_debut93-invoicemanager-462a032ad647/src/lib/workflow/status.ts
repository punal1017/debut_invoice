/** Submission workflow states and legal transitions (spec §4). */

export const STATUSES = [
  "DRAFT",
  "EXTRACTING",
  "PENDING_HR_REVIEW",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "READY_TO_PAY",
  "PARTLY_PAID", // everything approved so far is paid, but part of the invoice is not yet approved
  "PAID",
  "CLOSED", // stopped short on purpose: the unpaid balance will not be paid
] as const;

export type Status = (typeof STATUSES)[number];

export const LEGAL_TRANSITIONS: Record<Status, Status[]> = {
  DRAFT: ["EXTRACTING"],
  EXTRACTING: ["PENDING_HR_REVIEW"],
  PENDING_HR_REVIEW: ["PENDING_APPROVAL"],
  PENDING_APPROVAL: ["APPROVED", "REJECTED", "PENDING_HR_REVIEW", "CLOSED"],
  APPROVED: ["READY_TO_PAY"],
  READY_TO_PAY: ["PAID", "PARTLY_PAID"],
  PARTLY_PAID: ["PENDING_APPROVAL", "CLOSED"],
  REJECTED: [],
  PAID: [],
  CLOSED: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return LEGAL_TRANSITIONS[from]?.includes(to) ?? false;
}
