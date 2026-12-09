import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { can } from '@roadside/auth/permissions';
import type { MechanicProfile } from '@roadside/contracts';
import { Alert, ApiRequestError, Button, Section, json } from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';
import { api } from '../lib/config.js';
import { useMe } from '../lib/me.js';
import { useMechanicProfile } from '../lib/profile.js';
import { DutyView } from './duty.js';
import { EarningsView } from './earnings.js';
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
  if (profile.data.verificationStatus !== 'APPROVED')
    return <OnboardingView profile={profile.data} />;
  return <ApprovedHome profile={profile.data} />;
}

/** Verified mechanics land on duty, with their profile one tap away. */
function ApprovedHome({ profile }: { profile: MechanicProfile }) {
  const { t } = useTranslation('mechanic');
  const [tab, setTab] = useState<'duty' | 'earnings' | 'profile'>('duty');
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">
        <Button
          variant={tab === 'duty' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('duty')}
        >
          {t('duty.duty')}
        </Button>
        <Button
          variant={tab === 'earnings' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('earnings')}
        >
          {t('money.earnings')}
        </Button>
        <Button
          variant={tab === 'profile' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('profile')}
        >
          {t('duty.profile')}
        </Button>
      </div>
      {tab === 'duty' ? (
        <DutyView profile={profile} />
      ) : tab === 'earnings' ? (
        <EarningsView />
      ) : (
        <OnboardingView profile={profile} />
      )}
    </div>
  );
}
