import { describe, expect, it } from "vitest";
import { planNotes, plainText, procoreText } from "../src/notes.js";
import { flagProblem, flagStage, FLAGS, FLAG_NAMES } from "../src/flags.js";

const crm = (o) => ({ id: "a", source: "crm", procore_note_id: null, procore_text: "Hello\n(Ben, from CRM, 2026-12-22)", ...o });

describe("notes shared with Procore", () => {
  it("copies in a note written in Procore, as plain text", () => {
    const p = planNotes([], [{ id: 5, updated_at: "2026-12-01T00:00:00Z", value: "<p>Call &amp; confirm</p><p>Tuesday</p>" }]);
    expect(p.insert).toHaveLength(1);
    expect(p.insert[0]).toMatchObject({ procore_note_id: "5", body: "Call & confirm\nTuesday" });
  });
  it("doesn't copy back a note CRM sent", () => {
    const p = planNotes([crm({ procore_note_id: "9" })], [{ id: 9, value: "Hello\n(Ben, from CRM, 2026-12-22)" }]);
    expect(p).toEqual({ link: [], update: [], insert: [], remove: [] });
  });
  it("recognises a sent note whose id never came back, even if Procore wrapped it in HTML", () => {
    const p = planNotes([crm()], [{ id: 9, value: "<p>Hello</p>(Ben, from CRM, 2026-12-22)" }]);
    expect(p.link).toEqual([{ id: "a", procore_note_id: "9" }]);
    expect(p.insert).toHaveLength(0);
  });
  it("links two identical notes one to one", () => {
    const text = "Hello\n(Ben, from CRM, 2026-12-22)";
    const p = planNotes([crm({ id: "a" }), crm({ id: "b" })], [{ id: 1, value: text }, { id: 2, value: text }]);
    expect(p.link.map((l) => l.id).sort()).toEqual(["a", "b"]);
  });
  it("follows an edit or a removal made in Procore", () => {
    const p = planNotes([crm({ id: "a", procore_note_id: "1" }), crm({ id: "b", procore_note_id: "2" })], [{ id: 1, value: "Changed" }]);
    expect(p.update).toEqual([{ id: "a", body: "Changed", value: "Changed" }]);
    expect(p.remove).toEqual(["b"]);
  });
  it("removes nothing when only part of the list was read, and never an unsent note", () => {
    expect(planNotes([crm({ procore_note_id: "1" })], [], { complete: false }).remove).toEqual([]);
    expect(planNotes([crm()], []).remove).toEqual([]);
  });
  it("keeps a plain < sign and says who wrote it", () => {
    expect(plainText("5 < 6 and 7 > 2")).toBe("5 < 6 and 7 > 2");
    expect(procoreText("Hi", "Ben Wright", "2026-12-22")).toBe("Hi\n(Ben Wright, from CRM, 2026-12-22)");
  });
});

describe("flags", () => {
  it("needs a real date, today or later, only for the client's date", () => {
    expect(flagProblem({ flag: "client_date", date: "", today: "2026-12-22" })).toBeTruthy();
    expect(flagProblem({ flag: "client_date", date: "2026-12-21", today: "2026-12-22" })).toBeTruthy();
    expect(flagProblem({ flag: "client_date", date: "2026-12-22", today: "2026-12-22" })).toBeNull();
    expect(flagProblem({ flag: "low_chance", today: "2026-12-22" })).toBeNull();
    expect(flagProblem({ flag: null, today: "2026-12-22" })).toBeNull();
    expect(flagProblem({ flag: "won", today: "2026-12-22" })).toBeTruthy();
  });
  it("only awaiting PO moves a bid, only to Watch List, never to Awarded", () => {
    for (const f of FLAGS) for (const s of ["bid_submitted", "accepted", "in_progress", "delayed"]) {
      expect(flagStage(f, s)).toBe(f === "awaiting_po" && s !== "delayed" ? "delayed" : null);
    }
    expect(Object.keys(FLAG_NAMES)).toEqual(FLAGS);
  });
});
