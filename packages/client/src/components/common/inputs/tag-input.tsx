import { useEffect, type ReactElement } from 'react';
import { Controller, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { EMPTY_UUID } from '../../../helpers/index.js';
import { useGetTags } from '../../../hooks/use-get-tags.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from './combo-box.js';

type Props<T extends FieldValues> = {
  formManager: UseFormReturn<T, unknown>;
  tagsPath: Path<T>;
  setFetching?: (fetching: boolean) => void;
  label?: string;
  required?: boolean;
};

export function TagInput<T extends FieldValues>({
  formManager,
  tagsPath,
  setFetching,
  required = false,
}: Props<T>): ReactElement {
  const { selectableTags: allTags, fetching } = useGetTags();
  allTags.push({
    label: t('None'),
    value: EMPTY_UUID,
    description: undefined,
  });

  const { control } = formManager;

  useEffect(() => {
    if (setFetching) setFetching(fetching);
  }, [fetching, setFetching]);

  return (
    <Controller
      control={control}
      name={tagsPath as Path<T>}
      rules={{
        required: required ? t('Required') : undefined,
        minLength: { value: 2, message: t('Minimum 2 characters') },
      }}
      render={({ field, fieldState }): ReactElement => (
        <ComboBox
          {...field}
          data={allTags}
          disabled={fetching}
          placeholder={t('Scroll to see all options')}
          error={fieldState.error?.message}
        />
      )}
    />
  );
}
