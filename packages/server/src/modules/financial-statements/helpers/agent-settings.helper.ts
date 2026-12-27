import { isDeepStrictEqual } from 'node:util';
import type { StatementNote, StatementsSettings } from './settings.helper.js';

/**
 * What an AI agent may not change in the settings of the financial statements
 * (`docs/financial-statements/spec.md`, "What an AI agent may not change"). An agent links rows,
 * writes texts and builds the structure; three things say that a person stands behind the
 * document, and stay a person's:
 *
 * - whether a note is reviewed (`notes[].reviewed`);
 * - the approval: its date and who signs (`approval`);
 * - the auditor's report: its title, text, signer, date and signature line (`auditorReport`).
 *
 * The settings are saved whole, so an agent sends these three as well. They are compared by value
 * with what is stored: sent back as they were read, the save goes through.
 */

type Approval = StatementsSettings['approval'];
type AuditorReport = StatementsSettings['auditorReport'];

/** What a year with no settings has of the three: nothing. */
const NO_APPROVAL: Approval = { date: null, signatories: [] };
const NO_AUDITOR_REPORT: AuditorReport = {
  title: '',
  body: '',
  signerName: '',
  signerTitle: '',
  date: null,
};

/** With what an omitted optional key means, so that leaving it out is not a change. */
const auditorReportOf = (report: AuditorReport) => ({
  ...report,
  signatureLine: report.signatureLine ?? false,
});

/** What a review of a note covers: what the note says. */
const contentOf = ({ title, blocks }: StatementNote) => ({ title, blocks });

export type AgentSettingsResult =
  { settings: StatementsSettings; errors: [] } | { settings: null; errors: [string, ...string[]] };

/**
 * The settings to store when an agent saves `sent` over `stored` (null: the year has none), or one
 * sentence for each of the three it tried to change.
 *
 * A note is stored as not reviewed when an agent changed its title or its blocks: the review was
 * of the text as it was, so the flag is cleared here, whatever was sent. A note an agent adds must
 * be sent as not reviewed.
 */
export function settingsAnAgentMaySave(
  sent: StatementsSettings,
  stored: StatementsSettings | null,
): AgentSettingsResult {
  const errors: string[] = [];

  const storedNotes = new Map((stored?.notes ?? []).map(note => [note.key, note]));
  const notes = sent.notes.map(note => {
    const before = storedNotes.get(note.key);
    if (!before) {
      if (note.reviewed) {
        errors.push(
          `An AI agent cannot add a note of the financial statements that is already reviewed (notes.reviewed): send the new note "${note.key}" with reviewed false. A person marks a note as reviewed.`,
        );
      }
      return note;
    }
    if (!isDeepStrictEqual(contentOf(note), contentOf(before))) {
      if (note.reviewed && !before.reviewed) {
        errors.push(
          `An AI agent cannot mark a note of the financial statements as reviewed (notes.reviewed): send the note "${note.key}" with reviewed false. A person marks a note as reviewed.`,
        );
      }
      // The text that was reviewed is no longer the note's text.
      return { ...note, reviewed: false };
    }
    if (note.reviewed !== before.reviewed) {
      errors.push(
        `An AI agent cannot change whether a note of the financial statements is reviewed (notes.reviewed): send the note "${note.key}" with reviewed as it is stored. A person marks a note as reviewed.`,
      );
    }
    return note;
  });

  if (!isDeepStrictEqual(sent.approval, stored?.approval ?? NO_APPROVAL)) {
    errors.push(
      'An AI agent cannot change the approval of the financial statements (approval: the approval date and the signatories): send it as it is stored. A person sets who signs and when.',
    );
  }
  if (
    !isDeepStrictEqual(
      auditorReportOf(sent.auditorReport),
      auditorReportOf(stored?.auditorReport ?? NO_AUDITOR_REPORT),
    )
  ) {
    errors.push(
      "An AI agent cannot change the auditor's report of the financial statements (auditorReport: its title, body, signer, signer's title, date and signature line): send it as it is stored. A person writes the auditor's report.",
    );
  }

  if (errors.length > 0) {
    return { settings: null, errors: errors as [string, ...string[]] };
  }
  return { settings: { ...sent, notes }, errors: [] };
}
