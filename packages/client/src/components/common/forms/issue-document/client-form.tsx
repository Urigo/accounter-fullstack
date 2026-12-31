'use client';

import { User } from 'lucide-react';
import type { CountryCode } from '@/helpers/countries.js';
import { t } from '../../../../i18n/index.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { ComboBox } from '../../index.js';
import type { DocumentClient } from './types/document.js';
import { getCountryOptions } from './utils/enum-helpers.js';

interface ClientFormProps {
  client: DocumentClient;
  onChange: (client: DocumentClient) => void;
  fetching: boolean;
}

const countries = getCountryOptions();

export function ClientForm({ client, onChange, fetching }: ClientFormProps) {
  const updateClient = <T extends keyof DocumentClient>(field: T, value: DocumentClient[T]) => {
    onChange({ ...client, [field]: value });
  };

  const updateEmails = (emailString: string) => {
    const emails = emailString
      .split(',')
      .map(email => email.trim())
      .filter(Boolean);
    updateClient('emails', emails);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <User className="w-5 h-5" />
          {t('Client Information')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {fetching ? (
          <div>{t('Loading...')}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="clientName">{t('Client Name')}</Label>
                <Input
                  id="clientName"
                  value={client.name || ''}
                  onChange={e => updateClient('name', e.target.value)}
                  placeholder={t('Enter client name')}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="taxId">{t('Tax ID')}</Label>
                <Input
                  id="taxId"
                  value={client.taxId || ''}
                  onChange={e => updateClient('taxId', e.target.value)}
                  placeholder={t('Tax identification number')}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="emails">{t('Email Addresses')}</Label>
              <Input
                id="emails"
                value={client.emails?.join(', ') || ''}
                onChange={e => updateEmails(e.target.value)}
                placeholder="email1@example.com, email2@example.com"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="phone">{t('Phone')}</Label>
                <Input
                  id="phone"
                  value={client.phone || ''}
                  onChange={e => updateClient('phone', e.target.value)}
                  placeholder={t('Phone number')}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="address">{t('Address')}</Label>
              <Input
                id="address"
                value={client.address || ''}
                onChange={e => updateClient('address', e.target.value)}
                placeholder={t('Street address')}
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="city">{t('City')}</Label>
                <Input
                  id="city"
                  value={client.city || ''}
                  onChange={e => updateClient('city', e.target.value)}
                  placeholder={t('City')}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">{t('Country')}</Label>

                <ComboBox
                  onChange={value => updateClient('country', value as CountryCode)}
                  data={countries}
                  value={client.country}
                  placeholder={t('Select country')}
                  triggerProps={{ className: 'w-full flex justify-between' }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="zipCode">{t('Zip Code')}</Label>
                <Input
                  id="zipCode"
                  value={client.zipCode || ''}
                  onChange={e => updateClient('zipCode', e.target.value)}
                  placeholder={t('Zip Code')}
                />
              </div>
            </div>
            {/* <div className="flex items-center space-x-2">
          <Checkbox
            id="self"
            checked={client.self || false}
            onCheckedChange={checked => updateClient('self', checked === true)}
          />
          <Label htmlFor="self">This is a self-invoice</Label>
        </div> */}
          </>
        )}
      </CardContent>
    </Card>
  );
}
