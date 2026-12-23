'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import { endOfYear, format, startOfYear, subYears } from 'date-fns';
import { Calendar, Download, Loader2 } from 'lucide-react';
import { useQuery } from 'urql';
import { UniformFormatDocument } from '../../../gql/graphql.js';
import { downloadFile, type TimelessDateString } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query UniformFormat($fromDate: TimelessDate!, $toDate: TimelessDate!) {
    uniformFormat(fromDate: $fromDate, toDate: $toDate) {
      bkmvdata
      ini
    }
  }
`;

export function UniformFormatFilesDownloadModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lastYear = subYears(new Date(), 1);
  const defaultFromDate = format(startOfYear(lastYear), 'yyyy-MM-dd') as TimelessDateString;
  const defaultToDate = format(endOfYear(lastYear), 'yyyy-MM-dd') as TimelessDateString;

  const [fromDate, setFromDate] = useState<TimelessDateString>(defaultFromDate);
  const [toDate, setToDate] = useState<TimelessDateString>(defaultToDate);
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState('');

  const [uniformFormatResult, refetchUniformFormat] = useQuery({
    pause: true,
    query: UniformFormatDocument,
    variables: {
      fromDate,
      toDate,
    },
  });

  useEffect(() => {
    // Handle the query result when it changes
    if (isLoading && !uniformFormatResult.fetching) {
      if (uniformFormatResult.error) {
        setFormError(t('Failed to fetch uniform format data. Please try again.'));
        console.error('GraphQL error:', uniformFormatResult.error);
        setIsLoading(false);
        return;
      }

      if (uniformFormatResult.data?.uniformFormat) {
        const { bkmvdata, ini } = uniformFormatResult.data.uniformFormat;

        if (!bkmvdata || !ini) {
          setFormError(t('Incomplete data received from the server. Please try again.'));
          setIsLoading(false);
          return;
        }

        // `iconv-lite` (and its Node polyfills) is only needed to encode the downloads, so it is
        // loaded on demand instead of shipping in the initial bundle.
        import('iconv-lite')
          .then(({ default: iconv }) => {
            // Create files from the response data
            const bkmvdataFile = new File(
              [new Uint8Array(iconv.encode(bkmvdata, 'ISO-8859-8'))],
              'bkmvdata.txt',
              {
                type: 'text/plain',
              },
            );
            const iniFile = new File([new Uint8Array(iconv.encode(ini, 'ISO-8859-8'))], 'ini.txt', {
              type: 'text/plain',
            });

            // Download both files
            downloadFile(iniFile);
            setTimeout(() => downloadFile(bkmvdataFile), 100); // Small delay to avoid browser blocking

            // Close modal and reset form
            onOpenChange(false);
            setFromDate(defaultFromDate);
            setToDate(defaultToDate);
          })
          .catch(error => {
            setFormError(t('Failed to encode the files. Please try again.'));
            console.error('Encoding error:', error);
          })
          .finally(() => setIsLoading(false));
      } else if (uniformFormatResult.stale && !uniformFormatResult.data?.uniformFormat) {
        setFormError(t('No data returned from the server. Please try again.'));
        setIsLoading(false);
      }
    }
  }, [
    uniformFormatResult,
    isLoading,
    fromDate,
    toDate,
    defaultFromDate,
    defaultToDate,
    onOpenChange,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!fromDate || !toDate) {
      setFormError(t('Please select both from and to dates'));
      return;
    }

    const from = new Date(fromDate);
    const to = new Date(toDate);

    if (from >= to) {
      setFormError(t('From date must be before to date'));
      return;
    }

    if (to > new Date()) {
      setFormError(t('To date cannot be in the future'));
      return;
    }

    setIsLoading(true);

    try {
      // Trigger the query
      refetchUniformFormat({ requestPolicy: 'network-only' });
    } catch (err) {
      setFormError(t('Failed to generate files. Please try again.'));
      console.error('Error generating files:', err);
      setIsLoading(false);
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!isLoading) {
      onOpenChange(newOpen);
      if (!newOpen) {
        // Reset form when closing
        setFromDate(defaultFromDate);
        setToDate(defaultToDate);
        setFormError('');
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            {t('Generate Uniform Files')}
          </DialogTitle>
          <DialogDescription>
            {t('Select the date range to generate and download uniform files.')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="from-date">{t('From Date')}</Label>
              <Input
                id="from-date"
                type="date"
                value={fromDate}
                onChange={e => setFromDate(e.target.value as TimelessDateString)}
                disabled={isLoading}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="to-date">{t('To Date')}</Label>
              <Input
                id="to-date"
                type="date"
                value={toDate}
                onChange={e => setToDate(e.target.value as TimelessDateString)}
                disabled={isLoading}
                required
              />
            </div>
          </div>

          {formError && (
            <div className="text-sm text-red-600 bg-red-50 p-3 rounded-md">{formError}</div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isLoading}
            >
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={isLoading} className="gap-2">
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('Generating...')}
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  {t('Generate & Download')}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
