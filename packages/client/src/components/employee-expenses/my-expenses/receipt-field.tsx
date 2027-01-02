import { useEffect, useId, useMemo, type ReactElement, type Ref } from 'react';
import { Camera, FileText } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { FilePicture } from '../../common/file-picture.js';
import { Spinner } from '../../ui/spinner.js';

/** What the server's reader and the books take. */
const ACCEPTED = 'image/*,application/pdf';

/**
 * The receipt of an expense: a photo taken now, one from the gallery, or a file. On a phone the
 * browser offers all three.
 */
export function ReceiptField({
  ref,
  file,
  savedUrl,
  savedImageUrl,
  reading,
  note,
  error,
  onPick,
}: {
  ref?: Ref<HTMLInputElement>;
  file: File | null;
  /** The receipt that is already saved with the expense */
  savedUrl: string | null;
  savedImageUrl: string | null;
  reading: boolean;
  /** What came of reading it */
  note: string | null;
  error: string | undefined;
  onPick: (file: File) => void;
}): ReactElement {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const picked = useMemo(
    () => (file?.type.startsWith('image/') ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked)), [picked]);
  const image = file ? picked : savedImageUrl;
  const hasReceipt = !!file || !!savedUrl || !!savedImageUrl;

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={inputId}
        className={cn(
          'flex min-h-28 cursor-pointer items-center gap-4 rounded-lg border-2 border-dashed p-4 transition-colors hover:bg-gray-50',
          'has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/50',
          error ? 'border-red-400' : 'border-gray-300',
          !hasReceipt && 'justify-center',
        )}
      >
        {hasReceipt ? (
          <FilePicture
            src={image}
            alt=""
            className="h-28 max-w-32 rounded-md border object-contain"
            fallback={
              <span className="flex size-20 items-center justify-center rounded-md border bg-gray-50 text-gray-500">
                <FileText className="size-8" aria-hidden="true" />
              </span>
            }
          />
        ) : (
          <Camera className="size-6 text-gray-500" aria-hidden="true" />
        )}
        <span className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="font-medium">
            {hasReceipt ? t('Replace the receipt') : t('Take a photo of the receipt')}
          </span>
          <span className="truncate text-hc-fg-2">
            {file?.name ??
              (hasReceipt ? t('Saved with the expense') : t('Or choose an image or a PDF'))}
          </span>
        </span>
        <input
          id={inputId}
          ref={ref}
          type="file"
          accept={ACCEPTED}
          className="sr-only"
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          onChange={event => {
            const [chosen] = event.target.files ?? [];
            // the same file can be chosen again after a mistake
            event.target.value = '';
            if (chosen) {
              onPick(chosen);
            }
          }}
        />
      </label>
      {reading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-hc-fg-2">
          <Spinner />
          {t('Reading the receipt…')}
        </p>
      ) : note ? (
        <p role="status" className="text-sm text-hc-fg-2">
          {note}
        </p>
      ) : null}
      {error && (
        <p id={errorId} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
