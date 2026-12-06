import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { Alert, Button, Card, CardContent, CardHeader, CardTitle } from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';
import { useMe } from '../lib/me.js';

export function AccountPage() {
  const { t } = useTranslation(['apps', 'common']);
  const me = useMe();
  const queryClient = useQueryClient();

  if (me.isPending) return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (me.isError) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace />;

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>{t('customer.account.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="text-sm">
          <p className="font-medium">{me.data.name}</p>
          <p className="text-muted-foreground">{me.data.email}</p>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            void authClient.signOut().then(() => queryClient.setQueryData(['me'], null))
          }
        >
          {t('common:actions.signOut')}
        </Button>
      </CardContent>
    </Card>
  );
}
