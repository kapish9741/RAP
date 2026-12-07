import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { can } from '@roadside/auth/permissions';
import type { MechanicProfile } from '@roadside/contracts';
import { Alert, ApiRequestError, Button, Section, json } from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';
import { api } from '../lib/config.js';
import { useMe } from '../lib/me.js';
import { useMechanicProfile } from '../lib/profile.js';
import { OnboardingView } from './onboarding.js';

function JoinCard() {
  const { t } = useTranslation('mechanic');
  const queryClient = useQueryClient();
  const start = useMutation({
    mutationFn: () => api<MechanicProfile>('/v1/mechanic/onboarding', json('POST')),
    onSuccess: async (profile) => {
      queryClient.setQueryData(['mechanic-profile'], profile);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
  const conflict = start.error instanceof ApiRequestError && start.error.code === 'CONFLICT';
  return (
    <Section title={t('join.title')} description={t('join.body')}>
      {conflict ? <Alert variant="destructive">{t('join.customerAccount')}</Alert> : null}
      <Button
        size="lg"
        className="justify-self-start"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        {t('join.start')}
      </Button>
    </Section>
  );
}

export function HomePage() {
  const { t } = useTranslation(['apps', 'auth', 'common']);
  const me = useMe();
  const queryClient = useQueryClient();
  const isMechanic = me.data
    ? can({ kind: 'user', userId: me.data.id, role: me.data.role }, 'mechanic:profile_manage')
    : false;
  const canOnboard = me.data
    ? can({ kind: 'user', userId: me.data.id, role: me.data.role }, 'mechanic:onboard')
    : false;
  const profile = useMechanicProfile(isMechanic);
  const signOut = () =>
    void authClient.signOut().then(() => queryClient.setQueryData(['me'], null));

  if (me.isPending) return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (me.isError) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace />;

  if (canOnboard) return <JoinCard />;
  if (!isMechanic) {
    return (
      <div className="grid max-w-md gap-4">
        <Alert>{t('auth:wrongApp', { role: t('mechanic.role') })}</Alert>
        <Button variant="outline" onClick={signOut}>
          {t('common:actions.signOut')}
        </Button>
      </div>
    );
  }
  if (profile.isPending)
    return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (!profile.data) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  // The duty screen (online toggle, offers) arrives in Phase 3; until then everyone sees their profile.
  return <OnboardingView profile={profile.data} />;
}
