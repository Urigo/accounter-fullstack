'use client';

import { useCallback, useMemo, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useUploadDocumentsFromGoogleDrive } from '../../../hooks/use-upload-documents-from-google-drive.js';
import {
  useUploadMultipleDocuments,
  type UploadedDocuments,
} from '../../../hooks/use-upload-multiple-documents.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../ui/tooltip.js';

const fileSizeLimit = 10 * 1024 * 1024; // 10MB

// Document Schema
export const DOCUMENT_SCHEMA = z
  .instanceof(File)
  .refine(
    file =>
      [
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/svg+xml',
        'image/gif',
      ].includes(file.type),
    { message: t('Invalid document file type') },
  )
  .refine(file => file.size <= fileSizeLimit, {
    message: t('File size should not exceed 5MB'),
  });

const FormSchema = z
  .object({
    googleDriveUrl: z
      .string()
      .url({ message: t('Invalid url') })
      .includes('drive.google.com', {
        message: t('Invalid url: origin must be "drive.google.com"'),
      })
      .includes('/folders/', { message: t('Invalid url: is this a folder link?') })
      .optional(),
    documents: z.array(DOCUMENT_SCHEMA).optional(),
    method: z.enum(['local-files', 'google-drive']),
    isSensitive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.method === 'local-files' &&
      (data.documents === undefined || data.documents.length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: t('At least one document is required'),
      });
    }
    if (data.method === 'google-drive' && data.googleDriveUrl === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: t('The Google Drive URL is required'),
      });
    }
  });

export function UploadDocumentsModal({
  open,
  onOpenChange,
  chargeId,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chargeId?: string;
  onChange?: () => void;
}) {
  const [tab, setTab] = useState<z.infer<typeof FormSchema>['method']>('local-files');
  const { uploading: googleDriveUploading, uploadDocumentsFromGoogleDrive } =
    useUploadDocumentsFromGoogleDrive();
  const { uploading: multipleFilesUploading, uploadMultipleDocuments } =
    useUploadMultipleDocuments();

  const form = useForm<z.infer<typeof FormSchema>>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      method: 'local-files',
      isSensitive: false,
    },
  });

  const onTabChange = (value: z.infer<typeof FormSchema>['method']) => {
    form.setValue('method', value);
    if (value === 'google-drive') {
      form.clearErrors('documents');
      form.setValue('documents', undefined);
    } else {
      form.clearErrors('googleDriveUrl');
      form.setValue('googleDriveUrl', undefined);
    }
    setTab(value);
  };

  const onSubmit = useCallback(
    async (data: z.infer<typeof FormSchema>) => {
      let uploadExecution: Promise<UploadedDocuments | void> | undefined;
      switch (data.method) {
        case 'local-files':
          if (data.documents) {
            uploadExecution = uploadMultipleDocuments({
              documents: data.documents,
              chargeId,
              isSensitive: data.isSensitive,
            });
          } else {
            form.setError('documents', { message: t('At least one document is required') });
          }
          break;
        case 'google-drive':
          if (data.googleDriveUrl) {
            uploadExecution = uploadDocumentsFromGoogleDrive({
              sharedFolderUrl: data.googleDriveUrl,
              chargeId,
              isSensitive: data.isSensitive,
            });
          } else {
            form.setError('googleDriveUrl', { message: t('The Google Drive URL is required') });
          }
          break;
      }
      if (!uploadExecution) {
        return;
      }
      try {
        // The upload hooks report failures with a toast of their own and resolve to nothing, so
        // only refresh the charge when at least one document actually landed on it.
        const uploaded = await uploadExecution;
        if (uploaded && uploaded.length > 0) {
          onChange?.();
        }
        onOpenChange(false);
      } catch (error) {
        form.setError('root', {
          message: error instanceof Error ? error.message : t('Failed to upload documents'),
        });
      }
    },
    [
      chargeId,
      form,
      onChange,
      onOpenChange,
      uploadDocumentsFromGoogleDrive,
      uploadMultipleDocuments,
    ],
  );

  const uploading = useMemo(
    () => googleDriveUploading || multipleFilesUploading,
    [googleDriveUploading, multipleFilesUploading],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onClick={event => event.stopPropagation()}
        className="overflow-scroll max-h-screen"
      >
        <ErrorBoundary fallback={<div>{t('Error uploading files')}</div>}>
          <DialogHeader className="flex flex-row items-center justify-between">
            <DialogTitle>{t('Upload Documents')}</DialogTitle>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <Tabs
                value={tab}
                onValueChange={tab => onTabChange(tab as z.infer<typeof FormSchema>['method'])}
                className="my-4"
              >
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger disabled={uploading} value="local-files">
                    {t('Local Files')}
                  </TabsTrigger>
                  <TabsTrigger disabled={uploading} value="google-drive">
                    {t('Google Drive')}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="local-files">
                  <Card>
                    <CardHeader>
                      <CardTitle>{t('Local Files')}</CardTitle>
                      <CardDescription>{t('Upload documents from your computer')}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <FormField
                        control={form.control}
                        name="documents"
                        render={({ field: { value: _value, onChange, ...fieldProps } }) => (
                          <FormItem>
                            <FormLabel>{t('Files')}</FormLabel>
                            <FormControl>
                              <Input
                                {...fieldProps}
                                required
                                type="file"
                                multiple
                                accept=".jpg, .jpeg, .gif, .png, .pdf"
                                onChange={event => {
                                  onChange(
                                    event.target.files ? Object.values(event.target.files) : null,
                                  );
                                }}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </CardContent>
                  </Card>
                </TabsContent>
                <TabsContent value="google-drive">
                  <Card>
                    <CardHeader>
                      <CardTitle>{t('Google Shared Folder')}</CardTitle>
                      <CardDescription>
                        {t('Upload documents from Google Drive shared folder')}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <FormField
                        control={form.control}
                        name="googleDriveUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('URL')}</FormLabel>
                            <FormControl>
                              <Input {...field} required placeholder={t('Folder URL')} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>
              <FormMessage />
              <DialogFooter>
                <div className="flex w-full flex-row justify-between items-center">
                  <FormField
                    control={form.control}
                    name="isSensitive"
                    render={({ field: { value, onChange, ...field } }) => (
                      <TooltipProvider delayDuration={0}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <FormItem className="flex flex-row gap-2 items-center">
                              <FormControl>
                                <Checkbox
                                  {...field}
                                  checked={value}
                                  onCheckedChange={value => onChange(!!value)}
                                  className="mt-2"
                                />
                              </FormControl>
                              <FormLabel>{t('Is sensitive')}</FormLabel>
                            </FormItem>
                          </TooltipTrigger>
                          <TooltipContent side="right">
                            <div className="flex flex-col items-center">
                              <p>
                                {t(
                                  'Sensitive content will not be processed by OCR to protect confidential data',
                                )}
                              </p>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  />
                  <Button disabled={uploading} type="submit">
                    {t('Upload')}
                  </Button>
                </div>
              </DialogFooter>
            </form>
          </Form>
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}
