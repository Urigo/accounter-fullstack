import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FormField } from '../../../ui/form.js';
import { FormPanel, FormPanelForm } from '../form-panel.js';

const onClose = vi.fn();
const onSubmit = vi.fn();
/** With no root layout mounted, the browser's own prompt asks. */
const confirm = vi.fn<(message?: string) => boolean>();

function Panel({ saving = false }: { saving?: boolean }): ReactElement {
  return (
    <FormPanel onClose={onClose} title="Edit thing">
      <Fields saving={saving} />
    </FormPanel>
  );
}

function Fields({ saving }: { saving: boolean }): ReactElement {
  const form = useForm<{ name: string }>({ defaultValues: { name: 'before' } });
  return (
    <FormPanelForm form={form} onSubmit={values => onSubmit(values)} saving={saving}>
      <FormField
        name="name"
        control={form.control}
        render={({ field }) => <input aria-label="Name" {...field} />}
      />
    </FormPanelForm>
  );
}

const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
const edit = (value: string): void => {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value } });
};

describe('FormPanel', () => {
  beforeEach(() => {
    onClose.mockReset();
    onSubmit.mockReset();
    confirm.mockReset().mockReturnValue(false);
    vi.stubGlobal('confirm', confirm);
  });

  it('offers to save only once something changed, and not when it is changed back', () => {
    render(<Panel />);
    expect(button('Save').disabled).toBe(true);

    edit('after');
    expect(button('Save').disabled).toBe(false);
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    edit('before');
    expect(button('Save').disabled).toBe(true);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('closes without a question when nothing changed', () => {
    render(<Panel />);

    fireEvent.click(button('Cancel'));

    expect(onClose).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([
    ['Cancel', () => fireEvent.click(button('Cancel'))],
    ['the close button', () => fireEvent.click(button('Close'))],
    ['Escape', () => fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' })],
  ])('asks before %s discards changes', async (_how, close) => {
    render(<Panel />);
    edit('after');

    close();
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    close();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('saves with Ctrl + Enter', async () => {
    render(<Panel />);
    edit('after');

    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: 'after' }));
  });

  it('does not save twice', () => {
    render(<Panel saving />);
    edit('after');

    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter', ctrlKey: true });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Save/ }).disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
