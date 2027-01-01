'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Eye, FileText, Loader2, Send } from 'lucide-react';
import {
  Currency,
  DocumentLanguage,
  DocumentType,
  DocumentVatType,
} from '../../../../gql/schema-types.js';
import { useIssueDocument } from '../../../../hooks/use-issue-document.js';
import { usePreviewDocument } from '../../../../hooks/use-preview-document.js';
import { t } from '../../../../i18n/index.js';
import { AccounterSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import {
  EditIssuedDocumentForm,
  getDocumentTypeOptions,
  getLinkTypeForDocumentType,
  type PreviewDocumentInput,
} from '../../forms/index.js';
import { IssueDocumentModal, type IssueDocumentData } from './issue-document-modal.js';
import { PdfViewer } from './pdf-viewer.js';
import { RecentBusinessDocs } from './recent-business-docs.js';
import { RecentDocsOfSameType } from './recent-docs-of-same-type.js';

interface GenerateDocumentProps {
  initialFormData?: Partial<PreviewDocumentInput>;
  /**
   * Hands the edited draft back to the caller *instead of* issuing it — the primary button becomes
   * "Accept Changes". Callers that want the document actually issued must not pass this.
   */
  onDone?: (draft: PreviewDocumentInput) => void;
  onClose: () => void;
  /** Called once a document was successfully issued, so hosts can refresh the affected charge. */
  onIssued?: () => void;
  chargeId?: string;
}

const documentTypes = getDocumentTypeOptions();

const formDefaults: PreviewDocumentInput = {
  type: DocumentType.Invoice,
  language: DocumentLanguage.English,
  currency: Currency.Usd,
  vatType: DocumentVatType.Default,
  date: format(new Date(), 'yyyy-MM-dd'),
  rounding: false,
  signed: true,
  income: [],
  payment: [],
} as const;

export function GenerateDocument({
  initialFormData,
  onDone,
  onClose,
  onIssued,
  chargeId,
}: GenerateDocumentProps) {
  const [formData, setFormData] = useState<PreviewDocumentInput>({
    ...formDefaults,
    ...initialFormData,
  });

  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [isPreviewCurrent, setIsPreviewCurrent] = useState(false);
  const [hasFormChanged, setHasFormChanged] = useState(false);
  const { previewDocument, fetching: previewFetching } = usePreviewDocument();
  const { issueDocument } = useIssueDocument();
  const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);

  const updateFormData = useCallback(
    <T extends keyof PreviewDocumentInput>(field: T, value: PreviewDocumentInput[T]) => {
      setFormData(prev => {
        const next = { ...prev, [field]: value };
        // the draft set the link type for its own type, so keep it in step when the type changes
        if (field === 'type') {
          next.linkType = getLinkTypeForDocumentType(next.type, next.linkedDocumentIds);
        }
        return next;
      });
    },
    [],
  );

  // Track form changes
  useEffect(() => {
    setHasFormChanged(true);
    setIsPreviewCurrent(false);
  }, [formData]);

  const initialFormDataString = useMemo(
    () => JSON.stringify(initialFormData || {}),
    [initialFormData],
  );

  // reset form data when initialFormData changes
  useEffect(() => {
    setFormData({ ...formDefaults, ...initialFormData });
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFormDataString]); // using this to avoid deep comparison issues

  const handlePreview = useCallback(async () => {
    try {
      const fileText = await previewDocument({
        input: formData,
      });

      if (!fileText) {
        throw new Error('No preview data returned');
      }

      setPreviewContent(fileText);
      setIsPreviewCurrent(true);
      setHasFormChanged(false);
    } catch (error) {
      console.error('Failed to generate preview:', error);
    }
  }, [formData, previewDocument]);

  const handleIssueClick = useCallback(() => {
    if (onDone) {
      onDone(formData);
    } else {
      setIsIssueModalOpen(true);
    }
  }, [onDone, formData]);

  const handleIssue = useCallback(
    async (issueData: IssueDocumentData) => {
      const issued = await issueDocument({
        input: formData,
        chargeId,
        ...issueData,
      });
      if (issued) {
        // The charge just gained a document — let the host reload it.
        onIssued?.();
      }
    },
    [formData, chargeId, issueDocument, onIssued],
  );

  const isIssueDisabled = !isPreviewCurrent || previewFetching || hasFormChanged;

  const totalAmount = useMemo(
    () =>
      formData.income?.reduce((total, item) => {
        const subtotal = item.price * item.quantity;
        const vatAmount = subtotal * ((item.vatRate || 0) / 100);
        return total + subtotal + vatAmount;
      }, 0) || 0,
    [formData.income],
  );

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-gray-900">{t('Generate Document')}</h1>
          <p className="text-gray-600 mt-2">
            {t('Create and preview your accounting document before issuing')}
          </p>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          {/* Form Section */}
          <div className="space-y-6">
            <EditIssuedDocumentForm formData={formData} updateFormData={updateFormData} />

            {/* Action Buttons */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex gap-3">
                  <Button
                    onClick={handlePreview}
                    disabled={previewFetching || isPreviewCurrent}
                    variant="outline"
                    className="flex-1 bg-transparent"
                  >
                    {previewFetching ? (
                      <>
                        <Loader2 className="w-4 h-4 me-2 animate-spin" />
                        {t('Generating...')}
                      </>
                    ) : (
                      <>
                        <Eye className="w-4 h-4 me-2" />
                        {t('Preview')}
                      </>
                    )}
                  </Button>

                  <Button onClick={handleIssueClick} disabled={isIssueDisabled} className="flex-1">
                    <Send className="w-4 h-4 me-2" />
                    {onDone ? t('Accept Changes') : t('Issue Document')}
                  </Button>
                </div>

                {hasFormChanged && !previewFetching && (
                  <p className="text-sm text-amber-600 bg-amber-50 p-2 rounded mt-3">
                    {t(
                      'Form has been modified. Click Preview to update the document before issuing.',
                    )}
                  </p>
                )}

                {totalAmount > 0 && (
                  <div className="mt-4 p-3 bg-blue-50 rounded-lg">
                    <div className="flex justify-between items-center font-medium text-blue-900">
                      <span>{t('Total Document Amount:')}</span>
                      <span>
                        {totalAmount.toFixed(2)} {formData.currency}
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Preview and previous documents section */}
          <div className="space-y-6">
            {/* Preview Section */}
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>{t('Document Preview')}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="border-2 border-dashed border-gray-200 rounded-lg min-h-[600px] flex items-center justify-center bg-gray-50">
                  {previewFetching ? (
                    <div className="text-center">
                      <AccounterSpinner className="mx-auto mb-4 text-gray-400" />
                      <p className="text-gray-500">{t('Generating document preview...')}</p>
                    </div>
                  ) : previewContent ? (
                    <div className="w-full">
                      <div className="bg-white shadow-lg rounded-lg overflow-hidden">
                        <div className="aspect-[8.5/11] bg-white border">
                          <div className="h-full flex items-center justify-center">
                            <div className="text-center p-6">
                              <PdfViewer src={previewContent} />
                              {!isPreviewCurrent && (
                                <p className="text-xs text-amber-600 mt-3 bg-amber-50 px-2 py-1 rounded">
                                  {t('Preview may be outdated')}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center">
                      <FileText className="w-16 h-16 mx-auto mb-4 text-gray-300" />
                      <p className="text-gray-500 mb-2">{t('No preview available')}</p>
                      <p className="text-sm text-gray-400">
                        {t('Click Preview to generate document')}
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Previous client documents */}
            {formData.client?.id && (
              <RecentBusinessDocs
                businessId={formData.client?.id}
                linkedDocumentIds={formData.linkedDocumentIds ?? []}
              />
            )}

            {/* Previous similar-types documents */}
            <RecentDocsOfSameType documentType={formData.type} />
          </div>
        </div>

        {/* Issue Document Modal */}
        <IssueDocumentModal
          isOpen={isIssueModalOpen}
          onClose={() => {
            setIsIssueModalOpen(false);
            onClose();
          }}
          onIssue={handleIssue}
          clientName={formData.client?.name}
          clientEmails={formData.client?.emails}
          documentType={documentTypes.find(t => t.value === formData.type)?.value}
        />
      </div>
    </div>
  );
}
