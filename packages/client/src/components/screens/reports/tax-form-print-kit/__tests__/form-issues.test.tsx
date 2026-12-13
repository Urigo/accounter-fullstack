import { afterEach, describe, expect, it } from 'vitest';
import { FormIssues } from '../form-issues.js';
import type { FormIssue } from '../issues.js';
import { byTestId, cleanup, render } from './render-helper.js';

afterEach(cleanup);

describe('FormIssues', () => {
  it('groups the issues by severity, errors first', async () => {
    const issues: FormIssue[] = [
      { id: 'i', code: 'I', severity: 'INFO', message: 'FYI' },
      { id: 'w', code: 'W', severity: 'WARNING', message: 'Check' },
      { id: 'e', code: 'E', severity: 'ERROR', message: 'Broken' },
    ];
    const el = await render(<FormIssues issues={issues} testId="panel" />);
    const panel = byTestId(el, 'panel');
    const groups = [...panel.querySelectorAll<HTMLElement>('[data-testid^="issues-"]')];
    expect(groups.map(group => group.dataset.testid)).toEqual([
      'issues-error',
      'issues-warning',
      'issues-info',
    ]);
    expect(byTestId(el, 'issues-error').textContent).toContain(
      '1 error: the form cannot be filed until it is resolved',
    );
    expect(byTestId(el, 'issues-warning').textContent).toContain('1 item to review before filing');
    expect(byTestId(el, 'issues-info').textContent).toContain('For information');
  });

  it('pluralises the titles', async () => {
    const el = await render(
      <FormIssues
        issues={[
          { code: 'A', severity: 'ERROR', message: 'one' },
          { code: 'B', severity: 'ERROR', message: 'two' },
          { code: 'C', severity: 'WARNING', message: 'three' },
          { code: 'D', severity: 'WARNING', message: 'four' },
        ]}
      />,
    );
    expect(byTestId(el, 'issues-error').textContent).toContain(
      '2 errors: the form cannot be filed until they are resolved',
    );
    expect(byTestId(el, 'issues-warning').textContent).toContain('2 items to review before filing');
  });

  it('takes issues named by ruleId, with or without an id, and shows the path', async () => {
    const el = await render(
      <FormIssues
        issues={[
          { ruleId: 'R1', severity: 'ERROR', message: 'Same message', path: 'partA.field1' },
          { ruleId: 'R2', severity: 'ERROR', message: 'Same message' },
        ]}
      />,
    );
    const items = [...byTestId(el, 'issues-error').querySelectorAll('li')];
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('Same messagepartA.field1');
    expect(items[0].querySelector('code')?.textContent).toBe('partA.field1');
    expect(items[1].querySelector('code')).toBeNull();
  });

  it('leaves out the issues with a hidden code, whichever name the code has', async () => {
    const el = await render(
      <FormIssues
        hideCodes={['HIDDEN', 'ALSO_HIDDEN']}
        issues={[
          { code: 'HIDDEN', severity: 'ERROR', message: 'gone' },
          { ruleId: 'ALSO_HIDDEN', severity: 'WARNING', message: 'gone too' },
          { code: 'KEPT', severity: 'ERROR', message: 'kept' },
        ]}
      />,
    );
    expect(el.textContent).toContain('kept');
    expect(el.textContent).not.toContain('gone');
    expect(el.querySelector('[data-testid="issues-warning"]')).toBeNull();
  });

  it('renders nothing when there is nothing to show', async () => {
    const empty = await render(<FormIssues issues={[]} testId="panel" />);
    expect(empty.querySelector('[data-testid="panel"]')).toBeNull();
    cleanup();

    const allHidden = await render(
      <FormIssues
        issues={[{ code: 'X', severity: 'ERROR', message: 'm' }]}
        hideCodes={['X']}
        testId="panel"
      />,
    );
    expect(allHidden.querySelector('[data-testid="panel"]')).toBeNull();
  });

  it('shows the leading callout even when every issue is hidden, and prints nothing', async () => {
    const el = await render(
      <FormIssues
        issues={[{ code: 'X', severity: 'ERROR', message: 'm' }]}
        hideCodes={['X']}
        testId="panel"
        leading={<div data-testid="callout">callout</div>}
      />,
    );
    const panel = byTestId(el, 'panel');
    expect(panel.querySelector('[data-testid="callout"]')).not.toBeNull();
    expect(panel.className).toContain('print:hidden');
  });
});
