import { describe, expect, it } from 'vitest';
import { settingsAnAgentMaySave } from '../agent-settings.helper.js';
import { settings } from './statements-fixture.js';

/*
 * What an AI agent may not change in the settings (`docs/financial-statements/spec.md`, "What an
 * AI agent may not change"), on the settings of `statements-fixture.ts`. The refusals through the
 * real application are in `financial-statements-settings.integration.test.ts`.
 */

describe('settingsAnAgentMaySave', () => {
  it('passes settings that come back as they are stored, key order aside', () => {
    const stored = settings();
    const sent = JSON.parse(JSON.stringify(settings())) as typeof stored;
    sent.approval = { signatories: sent.approval.signatories, date: sent.approval.date };
    expect(settingsAnAgentMaySave(sent, stored)).toEqual({ settings: sent, errors: [] });
  });

  it('takes an omitted signature line as none', () => {
    const stored = settings();
    const sent = settings();
    sent.auditorReport.signatureLine = false;
    expect(settingsAnAgentMaySave(sent, stored).errors).toEqual([]);
    stored.auditorReport.signatureLine = true;
    expect(settingsAnAgentMaySave(settings(), stored).errors).toHaveLength(1);
  });

  it('lets a note be removed, and the rows and the texts of unreviewed notes change', () => {
    const stored = settings();
    stored.notes[0]!.reviewed = false;
    const sent = settings();
    sent.notes[0] = { ...sent.notes[0]!, reviewed: false, title: 'מידע כללי' };
    sent.notes.pop();
    sent.statements.profitAndLoss[3] = { ...sent.statements.profitAndLoss[3]!, label: 'מיסים' };
    delete (sent.statements.profitAndLoss[3] as { noteKey?: string }).noteKey;
    expect(settingsAnAgentMaySave(sent, stored)).toEqual({ settings: sent, errors: [] });
  });

  it('clears the review of a note whose title or blocks changed, and of no other', () => {
    const sent = settings();
    sent.notes[0] = { ...sent.notes[0]!, title: 'מידע כללי' };
    const { settings: allowed, errors } = settingsAnAgentMaySave(sent, settings());
    expect(errors).toEqual([]);
    expect(allowed!.notes.map(note => note.reviewed)).toEqual([false, true, true, true, true]);
    // what was sent is not changed in place
    expect(sent.notes[0]!.reviewed).toBe(true);
  });

  it('compares with nothing when the year has no settings', () => {
    const { errors } = settingsAnAgentMaySave(settings(), null);
    // five notes sent as reviewed, an approval and an auditor's report
    expect(errors).toHaveLength(7);
    const empty = settings();
    empty.notes = empty.notes.map(note => ({ ...note, reviewed: false }));
    empty.approval = { date: null, signatories: [] };
    empty.auditorReport = { title: '', body: '', signerName: '', signerTitle: '', date: null };
    expect(settingsAnAgentMaySave(empty, null)).toEqual({ settings: empty, errors: [] });
  });
});
