import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import {
  CenteredPage,
  ForgotPasswordForm,
  ResetPasswordForm,
  SignInForm,
  SignUpForm,
  VerifyEmailNotice,
} from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';

// Mechanics sign up here, verify their email, then start onboarding from the home screen.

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
          void navigate('/');
        }}
        footer={
          <>
            <Link className="underline underline-offset-4" to="/forgot-password">
              {t('signIn.forgot')}
            </Link>
            <Link className="underline underline-offset-4" to="/sign-up">
              {t('signIn.createAccount')}
            </Link>
          </>
        }
      />
    </CenteredPage>
  );
}

export function SignUpPage() {
  const navigate = useNavigate();
  return (
    <CenteredPage>
      <SignUpForm
        client={authClient}
        verifiedRedirectUrl={`${window.location.origin}/`}
        onSignedUp={(email) => void navigate(`/verify-email?email=${encodeURIComponent(email)}`)}
      />
    </CenteredPage>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  return (
    <CenteredPage>
      <VerifyEmailNotice email={params.get('email') ?? ''} />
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
