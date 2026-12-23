// Archived in Procore, still open by its status, and not yet taken off CRM's pipeline. BidBoard.jsx uses the same test.
const CLOSED = ["complete", "lost", "no_bid"];
export const archivedToMatch = (bid) => Boolean(bid && bid.source_archived && !bid.archive_matched_at && !CLOSED.includes(bid.stage));
