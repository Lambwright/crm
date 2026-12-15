// Plain-language follow-up drafts, several per stage bucket so they don't read
// as canned (Ben, 2026-10-07) — the Randomize button in the follow-up box cycles
// through them. Meant to be edited before sending, not a mail-merge that has to
// be exactly right on the first try.
//
// What a follow-up is for (Ben, 2026-10-28): find out whether they received our
// quote, whether they have questions or concerns, whether the project has been
// awarded (and to whom), and whether we are still in the running. So once a
// quote is out, every draft asks those things in plain words.
//
// Grouped by what's actually true at that point: before the quote goes out (RFQ, Invitation,
// Estimating Queue), or after it has gone out, split by how long ago (see below). Procore bucket names
// (Procore codes since the 2026-11-18 relabel, see stages.js) decide only which of those two it is.
const PRE_SUBMISSION = new Set(["rfq", "invitation", "to_do"]);
const SUBMITTED = new Set(["estimating"]);
const AGED = new Set(["bid_submitted", "accepted"]);
const ON_HOLD = new Set(["in_progress", "delayed"]);

function greeting(contactFirstName, variant) {
  const hello = ["Hi", "Hello", "Good day", "Hi there"][variant % 4];
  return contactFirstName ? `${hello} ${contactFirstName},` : `${hello},`;
}

const SIGNOFFS = ["Thanks,", "Thank you,", "Best regards,", "Many thanks,", "Cheers,"];

const PRE = [
  (p) => `Just checking in on ${p}. We want to make sure we have everything we need to get you a number. Is the bid date still holding, and has anything changed on the scope or drawings?`,
  (p) => `We're working on the pricing for ${p} and wanted to confirm we have the latest drawings and addenda. If there have been any changes, could you send them our way so our number is right?`,
  (p) => `I wanted to touch base on ${p}. Is your bid date still the same, and is there anything you'd like us to look at specifically or any questions we can answer before we submit?`,
  (p) => `Quick note on ${p}: we're keen to get you a competitive number. Anything new from your side, such as revised drawings or a moved deadline, would be great to know about.`,
  (p) => `Following up on ${p}. If it helps, we can talk through scope or alternates before your bid closes. Just let us know what would be most useful.`,
];

// Once a quote is out the wording follows how long ago it went out, never Procore's bucket names
// (Ben, 2026-12-15: the client doesn't know a project is "On Hold" or "Active (60-90 days)", those are
// ours). Each draft stays vague on purpose: did the quote land, what do you think of it, is there
// anything further to discuss, has it been awarded, and are we still in the running. Never an offer to
// re-price.
const FRESH_DAYS = 21;
const OLD_DAYS = 75;

const RECENT = [
  (p) => `We're following up on our quote for ${p}. We wanted to know what you thought of our pricing, and whether there are any further conversations we could have. Are we still in the running?`,
  (p) => `Just checking that our pricing for ${p} reached you. Do you have any questions or concerns we can help with, and is there anything further you'd like to discuss?`,
  (p) => `I'm following up on ${p}. Have you had a chance to look over our quote? We'd welcome any thoughts on it, and any further conversation that would help.`,
  (p) => `Hoping our quote for ${p} got to the right person. What did you think of it? We'd also like to know where we stand, and whether a decision date has been set.`,
];

const MIDDLE = [
  (p) => `It's been a few weeks since we sent our quote for ${p}, so I wanted to check in. Has a decision been made? If it's still open, are we still in the running, and is there anything further we could discuss?`,
  (p) => `Checking back on ${p}. Did our quote reach you, and do you have any thoughts or questions on it? A quick update on where things stand would help us plan.`,
  (p) => `Following up on ${p}. Is the project moving ahead, and where are you in choosing a contractor? We'd be glad to talk through anything on our quote.`,
];

const OLD = [
  (p) => `Our quote for ${p} is quite old now, so I wanted to check in. Has the project been awarded? Whatever the outcome, we'd appreciate knowing, and if it's still open we'd be glad to talk.`,
  (p) => `I'm following up on ${p}. It's been some time since we quoted. Has it been awarded, or is it still being worked out? A quick update either way would be appreciated.`,
  (p) => `Checking in on ${p}, as it's been a while. Is it still going ahead, and do you know how it was awarded? We'd value the feedback.`,
];

const OTHER = [
  (p) => `Following up on ${p}.`,
  (p) => `Just checking in regarding ${p}. Is there anything you need from us?`,
];

// Days since the quote went out: the submitted date, or when the bid was created for older bids that
// never had one (the same rule the follow-up timing uses).
function quoteAgeDays(bid) {
  const from = bid.submitted_date || bid.created_at;
  const t = from ? new Date(from).getTime() : NaN;
  return Number.isNaN(t) ? 0 : Math.floor((Date.now() - t) / 86400000);
}

function pool(bid) {
  if (PRE_SUBMISSION.has(bid.stage)) return PRE;
  if (SUBMITTED.has(bid.stage) || AGED.has(bid.stage) || ON_HOLD.has(bid.stage)) {
    const age = quoteAgeDays(bid);
    return age >= OLD_DAYS ? OLD : age >= FRESH_DAYS ? MIDDLE : RECENT;
  }
  return OTHER;
}

// How many different drafts exist for this bid's stage.
export function variantCount(bid) {
  return pool(bid).length;
}

// `variant` is any integer; it wraps. Call with a random one for a fresh draft,
// or the next one up to cycle.
export function buildFollowUpDraft(bid, { contactFirstName, contactEmail } = {}, variant = 0) {
  const project = bid.project_name || "this project";
  const bodies = pool(bid);
  const v = ((variant % bodies.length) + bodies.length) % bodies.length;
  const body = `${greeting(contactFirstName, Math.abs(variant))}\n\n${bodies[v](project)}\n\n${SIGNOFFS[Math.abs(variant) % SIGNOFFS.length]}\n`;
  const subjects = [`RE: ${project}`, `Following up: ${project}`, `${project}: checking in`, `RE: ${project}: quick follow-up`];
  return {
    to: contactEmail || "",
    subject: subjects[((variant % subjects.length) + subjects.length) % subjects.length],
    body,
  };
}
