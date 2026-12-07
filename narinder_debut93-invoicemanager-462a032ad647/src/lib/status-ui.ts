/** How each invoice status is coloured and worded across the app. */
export const STATUS_BADGE: Record<string, string> = {
  DRAFT: "gray",
  EXTRACTING: "gray",
  PENDING_HR_REVIEW: "amber",
  PENDING_APPROVAL: "blue",
  APPROVED: "green",
  READY_TO_PAY: "green",
  PARTLY_PAID: "purple",
  PAID: "green",
  CLOSED: "gray",
  REJECTED: "red",
};

export const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  EXTRACTING: "Reading",
  PENDING_HR_REVIEW: "In review",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  READY_TO_PAY: "Ready to pay",
  PARTLY_PAID: "Partly paid",
  PAID: "Paid",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};
