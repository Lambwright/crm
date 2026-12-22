import { describe, expect, it } from "vitest";
import { ageBid, submittedDateOnMove } from "../src/ageing.js";
const T = "2026-12-22";
const ago = (n) => new Date(Date.parse(T + "T00:00:00Z") - n * 86400000).toISOString().slice(0, 10);
const go = (b) => { const r = ageBid(b, T); return r && r.due ? r.to : null; };

describe("ageBid", () => {
  it("moves on day 30, 60 and 120 exactly, not the day before", () => {
    for (const [stage, d, to] of [["estimating", 30, "bid_submitted"], ["bid_submitted", 60, "accepted"], ["accepted", 120, "in_progress"]]) {
      expect(go({ stage, submitted: ago(d) })).toBe(to);
      expect(go({ stage, submitted: ago(d - 1) })).toBe(null);
    }
  });
  it("sends an old bid straight to the bucket its age belongs in", () => {
    expect(go({ stage: "estimating", submitted: ago(75) })).toBe("accepted");
    expect(go({ stage: "estimating", submitted: ago(200) })).toBe("in_progress");
  });
  it("never moves On Hold, Watch List, closed or unquoted bids", () => {
    for (const stage of ["in_progress", "delayed", "complete", "lost", "to_do", "invitation", "rfq", "no_bid"]) expect(ageBid({ stage, submitted: ago(400) }, T)).toBe(null);
  });
  it("uses the day it entered Submitted over an older due date", () => {
    expect(go({ stage: "estimating", entered: ago(2), due: ago(50) })).toBe(null);
  });
  it("does not trust a Submitted entry date from before the relabel", () => {
    expect(ageBid({ stage: "estimating", entered: "2026-11-18", due: "2026-12-10" }, T)).toMatchObject({ basis: "since the bid due date", days: 12, due: false });
  });
  it("gives a bid a person moved back a full stay", () => {
    expect(go({ stage: "bid_submitted", submitted: ago(200), last_from: "in_progress", last_moved: ago(5) })).toBe(null);
    expect(go({ stage: "bid_submitted", submitted: ago(200), last_from: "in_progress", last_moved: ago(30) })).toBe("accepted");
    expect(go({ stage: "bid_submitted", submitted: ago(65), last_from: "estimating", last_moved: ago(5) })).toBe("accepted");
  });
  it("ignores the board re-sort of Nov 18 as a move back", () => {
    expect(go({ stage: "bid_submitted", submitted: ago(125), last_from: "in_progress", last_moved: "2026-11-18" })).toBe("in_progress");
  });
  it("uses Procore's Date Submitted after CRM's own date and before the due date", () => {
    const b = { stage: "bid_submitted", date_submitted: "2026-10-14", due: "2026-10-09", created: "2026-09-28" };
    expect(ageBid(b, T)).toMatchObject({ basis: "since Procore's Date Submitted", days: 69, to: "accepted" });
    expect(ageBid({ ...b, submitted: ago(10) }, T)).toMatchObject({ basis: "since submitted", due: false });
    expect(ageBid({ stage: "estimating", entered: ago(3), date_submitted: ago(50) }, T).basis).toBe("since it entered Submitted");
    for (const bad of [ago(-5), "2025-10-14"]) expect(ageBid({ ...b, date_submitted: bad }, T).basis).toBe("since the bid due date");
  });
  it("ignores a due date from before the bid existed (wrong year)", () => {
    expect(ageBid({ stage: "bid_submitted", due: "2025-10-09", created: "2026-10-05" }, T)).toMatchObject({ basis: "since it was created", days: 78, to: "accepted" });
  });
  it("falls back to the created date, and leaves a bid with no dates alone", () => {
    expect(go({ stage: "bid_submitted", entered: "2026-11-18", created: ago(150) })).toBe("in_progress");
    expect(go({ stage: "bid_submitted", due: ago(40), created: ago(150) })).toBe(null);
    expect(go({ stage: "accepted", created: ago(119), due: ago(-10) })).toBe(null);
    expect(go({ stage: "accepted" })).toBe(null);
  });
});
describe("submittedDateOnMove", () => {
  it("records submission, restarts it on a resubmission, and rescues a skipped one", () => {
    expect(submittedDateOnMove({ from: "to_do", to: "estimating", movedOn: T })).toBe(T);
    expect(submittedDateOnMove({ from: "to_do", to: "estimating", submitted: ago(90), movedOn: T })).toBe(T);
    expect(submittedDateOnMove({ from: "estimating", to: "accepted", entered: ago(10), movedOn: T })).toBe(ago(10));
    expect(submittedDateOnMove({ from: "estimating", to: "accepted", submitted: ago(40), entered: ago(10), movedOn: T })).toBe(null);
    expect(submittedDateOnMove({ from: "bid_submitted", to: "estimating", movedOn: T })).toBe(null);
  });
});
