import { describe, expect, it } from "vitest";
import { isPriorityBid, nextMove, readChoice, watchReason } from "../src/priority.js";
const due = { due: true, to: "bid_submitted" }, notYet = { due: false, to: "bid_submitted" };

describe("priority bids", () => {
  it("are Tier A, client awarded, or from a priority client", () => {
    expect(isPriorityBid({ scout_tier: "A" }, false)).toBe(true);
    expect(isPriorityBid({ scout_tier: "C", client_award_status: "awarded" }, false)).toBe(true);
    expect(isPriorityBid({ scout_tier: "C" }, true)).toBe(true);
    expect(isPriorityBid({ scout_tier: "B" }, false)).toBe(false);
    expect(isPriorityBid({ priority_bid: true }, false)).toBe(false); // the old hand-set tick no longer counts
  });
  it("Not Priority makes it a normal bid, until the client is awarded the job", () => {
    expect(isPriorityBid({ scout_tier: "A", client_priority: false }, true)).toBe(false);
    expect(isPriorityBid({ client_priority: false, client_award_status: "awarded" }, true)).toBe(true);
  });
});
describe("Watch List", () => {
  it("takes Tier A and bids marked Priority, not a priority client alone", () => {
    expect(watchReason({ scout_tier: "A" })).toBeTruthy();
    expect(watchReason({ scout_tier: "C", client_priority: true })).toBeTruthy();
    expect(watchReason({ scout_tier: "C", client_priority: null })).toBe(null);
    expect(watchReason({ scout_tier: "A", client_priority: false })).toBe(null);
  });
  it("waits for the 30 days in Submitted, then goes there instead of Active", () => {
    expect(nextMove({ stage: "estimating", scout_tier: "A" }, notYet)).toBe(null);
    expect(nextMove({ stage: "estimating", scout_tier: "A" }, due).to).toBe("delayed");
    expect(nextMove({ stage: "bid_submitted", scout_tier: "A" }, notYet).to).toBe("delayed");
  });
  it("only happens once per bid", () => {
    expect(nextMove({ stage: "bid_submitted", scout_tier: "A", been_watched: true }, notYet)).toBe(null);
    expect(nextMove({ stage: "estimating", scout_tier: "A", been_watched: true }, due).to).toBe("bid_submitted");
  });
  it("reads SCOUT's answer", () => {
    expect([readChoice("priority"), readChoice("not_priority"), readChoice(undefined)]).toEqual([true, false, null]);
  });
});
