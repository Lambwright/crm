// Which bids go to Watch List by themselves (Ben and the estimators, 2026-12-22). Pure, so it can be tested.
//   client_priority  the choice made for a priority client's bid, in SCOUT's pop-up or on the bid: true = Priority,
//                    false = Not Priority (treated like any other bid, whatever it scored), null = nobody was asked.
// Priority changes where a bid sits, not how often it is followed up: that is the same for every bid (Ben, 2026-12-23).
// Why a bid belongs on Watch List once its 30 days in Submitted are up, or null. A priority client alone isn't enough:
// they send small jobs too, so someone has to have picked Priority.
export function watchReason(bid) {
  if (bid.client_priority === true) return "marked Priority for a priority client";
  return bid.client_priority !== false && bid.scout_tier === "A" ? "SCOUT scored it Tier A" : null;
}
// The next automatic move, given what the clock says (ageBid). Only once: a bid that has been on Watch List and was taken
// off again just ages like the others.
export function nextMove(bid, aged) {
  const why = bid.been_watched ? null : watchReason(bid);
  if (why && (bid.stage === "bid_submitted" || bid.stage === "accepted" || aged.due)) return { to: "delayed", why };
  return aged.due ? { to: aged.to, why: null } : null;
}
// SCOUT sends "priority" or "not_priority"; anything else means nobody was asked.
export const readChoice = (v) => (v === "priority" ? true : v === "not_priority" ? false : null);
