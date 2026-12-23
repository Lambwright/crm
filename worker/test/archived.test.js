import { describe, expect, it } from "vitest";
import { archivedToMatch } from "../src/archived.js";

describe("archived in Procore, still open here", () => {
  it("is an open bid nobody has taken off the pipeline", () => {
    expect(archivedToMatch({ source_archived: true, stage: "to_do" })).toBe(true);
    expect(archivedToMatch({ source_archived: true, stage: "to_do", archive_matched_at: "2026-12-23" })).toBe(false);
    expect(archivedToMatch({ source_archived: true, stage: "lost" })).toBe(false);
    expect(archivedToMatch({ source_archived: false, stage: "to_do" })).toBe(false);
    expect(archivedToMatch(undefined)).toBe(false);
  });
});
