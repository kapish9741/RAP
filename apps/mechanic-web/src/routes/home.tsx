import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { can } from '@roadside/auth/permissions';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';
import { useMe } from '../lib/me.js';

export function HomePage() {
  const { t } = useTranslation(['apps', 'auth', 'common']);
  const me = useMe();
  const queryClient = useQueryClient();
  const signOut = () =>
    void authClient.signOut().then(() => queryClient.setQueryData(['me'], null));

  if (me.isPending) return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (me.isError) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace />;

  // The server enforces permissions on every request; this check only picks the right screen.
  const principal = { kind: 'user' as const, userId: me.data.id, role: me.data.role };
  if (!can(principal, 'mechanic:presence')) {
    return (
      <div className="grid max-w-md gap-4">
        <Alert>{t('auth:wrongApp', { role: t('mechanic.role') })}</Alert>
        <Button variant="outline" onClick={signOut}>
          {t('common:actions.signOut')}
        </Button>
      </div>
    );
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>{t('mechanic.home.title')}</CardTitle>
        <CardDescription>{t('mechanic.home.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">{t('common:comingSoon')}</p>
        <Button variant="outline" className="justify-self-start" onClick={signOut}>
          {t('common:actions.signOut')}
        </Button>
      </CardContent>
    </Card>
  );
}
