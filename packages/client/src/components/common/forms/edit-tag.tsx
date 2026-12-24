import type { ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { EditTagFieldsFragmentDoc } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import type { UpdateTagFieldsInput } from '../../../gql/schema-types.js';
import { relevantDataPicker, type MakeBoolean } from '../../../helpers/index.js';
import { useUpdateTag } from '../../../hooks/use-update-tag.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { SimpleGrid, TagInput } from '../index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment EditTagFields on Tag {
    id
    name
    parent {
      id
      name
    }
  }
`;

type Props = {
  onDone?: () => void;
  close: () => void;
  data: FragmentType<typeof EditTagFieldsFragmentDoc>;
};

export const EditTag = ({ onDone, data, close }: Props): ReactElement => {
  const { updateTag, fetching: isTagLoading } = useUpdateTag();
  const tag = getFragmentData(EditTagFieldsFragmentDoc, data);

  const formManager = useForm<UpdateTagFieldsInput>({
    defaultValues: {
      name: tag.name,
      parentId: tag.parent?.id,
    },
  });

  const {
    control,
    handleSubmit,
    formState: { dirtyFields },
  } = formManager;

  const onTagSubmit: SubmitHandler<UpdateTagFieldsInput> = data => {
    const dataToUpdate = relevantDataPicker(data, dirtyFields as MakeBoolean<typeof data>);
    close();
    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      updateTag({
        tagId: tag.id,
        fields: dataToUpdate,
      }).then(() => onDone?.());
    }
  };

  return (
    <Form {...formManager}>
      <form onSubmit={handleSubmit(onTagSubmit)}>
        <div className="flex-row px-10 h-max justify-start block">
          <SimpleGrid cols={3}>
            <FormField
              name="name"
              control={control}
              defaultValue={tag.name}
              rules={{
                required: 'Required',
                minLength: { value: 2, message: t('Must be at least 2 characters') },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Name')}</FormLabel>
                  <FormControl>
                    <Input {...field} value={field.value ?? undefined} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <TagInput formManager={formManager} tagsPath="parentId" label={t('Parent Tag')} />
          </SimpleGrid>
        </div>
        <div className="mt-10 mb-5 flex justify-center gap-5">
          <Button
            type="submit"
            className="mt-8"
            disabled={isTagLoading || Object.keys(dirtyFields).length === 0}
          >
            {t('Accept')}
          </Button>
          <Button type="button" variant="outline" className="mt-8" onClick={close}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </Form>
  );
};
