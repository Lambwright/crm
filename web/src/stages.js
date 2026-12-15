// Mirrors worker/src/index.js's STAGES + STAGE_REQUIREMENTS for display and
// client-side hinting only — the worker is the source of truth and validates
// every transition independently. Keep these two lists in sync by hand; there
// are few enough stages that a shared-package split isn't worth it yet.
//
// Keys are Procore's fixed status codes; labels are Einbau's Bid Board names,
// which estimating can change. Relabelled 2026-11-18 when "On Hold (120 days+)"
// was added and every name moved down one code (see worker STAGES). `rfq`
// (SCOUT-side, pre-Procore) and `no_bid` (CRM-only) are CRM's own.
// "Awarded - Handoff Pending" is NOT a stage — see HANDOFF_STATUS_LABELS
// below; it's an attribute of `complete` bids, not something a bid moves
// through the way Procore's own statuses are.

// A stage move on a Procore Bid Board bid is made in Procore first (the worker does it) and recorded in CRM only if
// Procore accepts. Procore refuses moves INTO Invitation, and RFQ / No Bid aren't Procore buckets at all.
export const STAGE_MOVES_ENABLED = true;
export const NOT_PROCORE_BUCKETS = ["invitation", "rfq", "no_bid"];

export const STAGE_ORDER = [
  "rfq", "invitation", "to_do", "estimating", "bid_submitted", "accepted",
  "in_progress", "delayed", "complete", "lost", "no_bid",
];

export const STAGE_LABELS = {
  rfq: "RFQ",
  invitation: "Invitation",
  to_do: "Estimating Queue",
  estimating: "Submitted (30 days)",
  bid_submitted: "Active (30-60 days)",
  accepted: "Active (60-90 days)",
  in_progress: "On Hold (120 days+)",
  delayed: "Watch List",
  lost: "Lost ENA / CNA",
  complete: "Awarded",
  no_bid: "No Bid",
};

export const HANDOFF_STATUS_LABELS = {
  pending: "Handoff Pending",
  complete: "Handoff Complete",
};

// Board columns — closed/no-bid stages are visible in the list view but
// collapsed off the kanban board by default (BidBoard filters these out of
// the column set, not out of the underlying data).
export const BOARD_STAGES = [
  "rfq", "invitation", "to_do", "estimating", "bid_submitted", "accepted", "in_progress", "delayed",
];

// field -> label, shown as inputs when a stage-move requires them. Must match
// worker/src/index.js's STAGE_REQUIREMENTS exactly. Most of Procore's own
// statuses turned out to be attention/aging flags rather than real
// data-collection points (per Ben) — only Lost and Awarded are gated.
export const STAGE_REQUIREMENTS = {
  no_bid: [["no_bid_reason", "No-Bid Reason", "text"]],
  estimating: [
    ["submitted_date", "Submitted Date", "date"],
    ["submitted_value", "Submitted Value", "number"],
    ["expected_decision_date", "Expected Decision Date", "date"],
    ["next_action_date", "Follow-Up Date", "date"],
  ],
  complete: [
    ["final_value", "Final Value", "number"],
    ["award_date", "Award Date", "date"],
  ],
  lost: [["lost_reason", "Lost Reason", "text"]],
};

export const ACCOUNT_SEGMENTS = [
  "unreviewed", "qualified_target", "active_prospect", "engaged_prospect",
  "customer", "dormant_customer", "do_not_pursue", "do_not_work_with",
];

export const ACCOUNT_SEGMENT_LABELS = {
  unreviewed: "Unreviewed",
  qualified_target: "Qualified Target",
  active_prospect: "Active Prospect",
  engaged_prospect: "Engaged Prospect",
  customer: "Customer",
  dormant_customer: "Dormant Customer",
  do_not_pursue: "Do Not Pursue",
  do_not_work_with: "Do Not Work With",
};
