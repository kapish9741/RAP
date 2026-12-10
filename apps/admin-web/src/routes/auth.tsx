import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { CenteredPage, ForgotPasswordForm, ResetPasswordForm, SignInForm } from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';

// Staff apps have no public sign-up: mechanics register through onboarding (Phase 2) and
// admins are created with the admin:create CLI.

export function SignInPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <CenteredPage>
      <SignInForm
        client={authClient}
        onSignedIn={async () => {
          // Wait for the fresh session: the next page's guard reads the cached 'me' query.
          await queryClient.refetchQueries({ queryKey: ['me'] });
          void navigate('/verification');
        }}
        footer={
          <Link className="underline underline-offset-4" to="/forgot-password">
            {t('signIn.forgot')}
          </Link>
        }
      />
    </CenteredPage>
  );
}

export function ForgotPasswordPage() {
  return (
    <CenteredPage>
      <ForgotPasswordForm
        client={authClient}
        resetPageUrl={`${window.location.origin}/reset-password`}
      />
    </CenteredPage>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  return (
    <CenteredPage>
      <ResetPasswordForm
        client={authClient}
        token={params.get('token')}
        footer={
          <Link className="underline underline-offset-4" to="/sign-in">
            {t('signIn.submit')}
          </Link>
        }
      />
    </CenteredPage>
  );
}
