// When a submitted bid is old enough for the next Bid Board bucket (Ben, 2026-12-16). Pure, so it can be tested.
// The clock starts at submission: day 30 -> Active (30-60), day 60 -> Active (60-90+), day 120 -> On Hold, where a bid
// stays until someone moves it by hand. Watch List and closed bids never age.
export const AGEING_RULES = {
  estimating: { to: "bid_submitted", since_submitted: 30, in_bucket: 30 },
  bid_submitted: { to: "accepted", since_submitted: 60, in_bucket: 30 },
  accepted: { to: "in_progress", since_submitted: 120, in_bucket: 60 },
};
// Estimating re-sorted the whole board when the buckets were renamed on 2026-11-18, so a bucket entry date from then or
// earlier says nothing about when a bid was submitted, or about anyone deciding to move it back.
export const ENTRY_TRUSTED_FROM = "2026-11-20";
const RANK = { estimating: 1, bid_submitted: 2, accepted: 3, in_progress: 4, delayed: 5, complete: 6, lost: 6 };
const PRE_QUOTE = ["rfq", "invitation", "to_do"];

export const daysBetween = (from, to) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);

// Someone took the bid to an earlier bucket (or off Watch List / a closed bucket).
export const isMoveBack = (from, to) => Boolean(RANK[from] && RANK[to] && RANK[from] > RANK[to]);

// All dates are plain YYYY-MM-DD. `last_from` / `last_moved` describe the move that put the bid in its current bucket.
export function ageBid(b, today) {
  const rule = AGEING_RULES[b.stage];
  if (!rule) return null;
  // A person's decision wins over the clock: the bid gets a full stay in the bucket they put it back in.
  if (b.last_moved && b.last_moved >= ENTRY_TRUSTED_FROM && isMoveBack(b.last_from, b.stage)) {
    const days = daysBetween(b.last_moved, today);
    return { basis: "since it was moved back", days, due: days >= rule.in_bucket, to: rule.to, submitted: null };
  }
  let start = null, basis = null, submitted = null;
  if (b.submitted) { start = b.submitted; basis = "since submitted"; }
  else if (b.stage === "estimating" && b.entered && b.entered >= ENTRY_TRUSTED_FROM) { start = submitted = b.entered; basis = "since it entered Submitted"; }
  // The field estimating fills in by hand in Procore: a backup for the date CRM captures itself (Ben, 2026-12-22). One in
  // the future, or long before the bid existed, is a typing mistake.
  else if (b.date_submitted && b.date_submitted <= today && !(b.created && daysBetween(b.date_submitted, b.created) > 60)) { start = b.date_submitted; basis = "since Procore's Date Submitted"; }
  // A due date before the bid even existed is a typing or reading mistake (a wrong year), so it isn't used.
  else if (b.due && b.due < today && !(b.created && daysBetween(b.due, b.created) > 1)) { start = b.due; basis = "since the bid due date"; }
  // Last resort (Ben, 2026-12-22). It runs a little early, since a bid is created before it is quoted; for bids from the
  // first Procore import it is the due date itself.
  else if (b.created) { start = b.created; basis = "since it was created"; }
  if (start) {
    const days = daysBetween(start, today);
    // A bid whose age is known goes straight to the bucket that age belongs in, not one step a day.
    const to = days >= 120 ? "in_progress" : days >= 60 ? "accepted" : "bid_submitted";
    return { basis, days, due: days >= rule.since_submitted, to, submitted };
  }
  return { basis: null, days: null, due: false, to: null, submitted: null };
}

// The submission date to record when a move made in Procore is seen: the day a bid went from being estimated to
// Submitted, or, if it has already moved on without one, the day it had entered Submitted. null = nothing to record.
export function submittedDateOnMove({ from, to, submitted, entered, movedOn }) {
  if (to === "estimating" && PRE_QUOTE.includes(from)) return movedOn;
  if (!submitted && from === "estimating" && RANK[to] > 1 && entered && entered >= ENTRY_TRUSTED_FROM) return entered;
  return null;
}
