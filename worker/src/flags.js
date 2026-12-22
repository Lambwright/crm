// Follow-up flags (Ben, 2026-12-22): they colour the bid in the Follow-ups list. The web app has the labels and colours
// (web/src/flags.js); keep the keys in step. "Hot client" isn't here: it comes from the client's own hot setting.
//   awaiting_po  Awarded, no PO yet. Not a win until the PO is in and signed, so it never touches Awarded or HANDOFF:
//                the bid goes to Watch List, which also keeps it out of the automatic bucket moves.
//   client_date  The client said when they will know. Needs a date, which becomes the follow-up date.
//   note_*       No meaning of their own, only "read the notes".
export const FLAGS = ["awaiting_po", "client_date", "still_waiting", "not_hearing_back", "low_chance", "note_pink", "note_teal", "note_red"];
export const FLAG_NAMES = {
  awaiting_po: "Awarded, waiting for PO", client_date: "Client will know by a date", still_waiting: "Still waiting",
  not_hearing_back: "Not hearing back", low_chance: "Low chance", note_pink: "Pink", note_teal: "Teal", note_red: "Red",
};

// null = fine, otherwise what to tell the person.
export function flagProblem({ flag, date, today }) {
  if (flag !== null && !FLAGS.includes(flag)) return "That isn't one of the flags.";
  if (flag !== "client_date") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || Number.isNaN(Date.parse(date + "T00:00:00Z"))) return "Pick the date the client gave.";
  return date < today ? "Pick today or a later date." : null;
}
export const flagStage = (flag, stage) => (flag === "awaiting_po" && stage !== "delayed" ? "delayed" : null);
