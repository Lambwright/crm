// Follow-up flags: the keys match worker/src/flags.js. `rgb` colours the card, `xl` is the row colour in the Excel export.
// `important` ones get a stronger colour than the rest (Ben, 2026-12-22).
// `plain` ones are only a colour: the card shows no wording for them.
// "hot" isn't picked by hand: it shows by itself when the client is marked hot and the bid has no flag of its own.
export const FLAGS = [
  { key: "awaiting_po", label: "Awarded, waiting for PO", important: true, rgb: "111,179,92", xl: "D5EBCB" },
  { key: "client_date", label: "Client will know by a date", rgb: "74,144,226", xl: "D3E4F8" },
  { key: "still_waiting", label: "Still waiting", rgb: "222,186,60", xl: "FBF0C4" },
  { key: "not_hearing_back", label: "Not hearing back", rgb: "150,105,225", xl: "E4D9F7" },
  { key: "low_chance", label: "Low chance", rgb: "160,160,160", xl: "E3E3E3" },
  { key: "note_pink", label: "Pink", plain: true, rgb: "226,92,156", xl: "F9D7E6" },
  { key: "note_teal", label: "Teal", plain: true, rgb: "45,180,170", xl: "CDEEEB" },
  { key: "note_red", label: "Red", plain: true, rgb: "214,70,70", xl: "F6CFCF" },
];
export const HOT = { key: "hot", label: "Hot client", rgb: "232,130,45", xl: "FBDDC0" };

export const flagOf = (bid) => FLAGS.find((f) => f.key === bid.flag) || (bid.hot_client ? HOT : null);
export const flagLabel = (bid) => {
  const f = flagOf(bid);
  if (!f) return "";
  return f.key === "client_date" && bid.flag_date ? `Client will know by ${String(bid.flag_date).slice(0, 10)}` : f.label;
};
