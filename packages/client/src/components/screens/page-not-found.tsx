import { t } from '../../i18n/index.js';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.js';

export const PageNotFound = () => (
  <Card className="m-5">
    <CardHeader>
      <CardTitle>404</CardTitle>
    </CardHeader>
    <CardContent>
      <p>{t('Page not found')}</p>
    </CardContent>
  </Card>
);
