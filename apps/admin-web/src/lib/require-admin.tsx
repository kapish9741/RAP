import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { can } from '@roadside/auth/permissions';
import { Alert, Button } from '@roadside/ui';

import { authClient } from './auth-client.js';
import { useMe } from './me.js';

/** Picks the right screen for the signed-in user; the API enforces permissions regardless. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['apps', 'auth', 'common']);
  const me = useMe();
  const queryClient = useQueryClient();
  if (me.isPending) return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (me.isError) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  if (!can({ kind: 'user', userId: me.data.id, role: me.data.role }, 'admin:dashboard')) {
    return (
      <div className="grid max-w-md gap-4">
        <Alert>{t('auth:wrongApp', { role: t('admin.role') })}</Alert>
        <Button
          variant="outline"
          onClick={() =>
            void authClient.signOut().then(() => queryClient.setQueryData(['me'], null))
          }
        >
          {t('common:actions.signOut')}
        </Button>
      </div>
    );
  }
  return children;
}
