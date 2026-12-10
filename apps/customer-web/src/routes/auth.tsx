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

const origin = () => window.location.origin;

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
          void navigate('/account');
        }}
        footer={
          <>
            <Link className="underline underline-offset-4" to="/forgot-password">
              {t('signIn.forgot')}
            </Link>
            <span>
              {t('signIn.noAccount')}{' '}
              <Link className="underline underline-offset-4" to="/sign-up">
                {t('signIn.createAccount')}
              </Link>
            </span>
          </>
        }
      />
    </CenteredPage>
  );
}

export function SignUpPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  return (
    <CenteredPage>
      <SignUpForm
        client={authClient}
        verifiedRedirectUrl={`${origin()}/account`}
        onSignedUp={(email) => void navigate(`/verify-email?email=${encodeURIComponent(email)}`)}
        footer={
          <span>
            {t('signUp.haveAccount')}{' '}
            <Link className="underline underline-offset-4" to="/sign-in">
              {t('signIn.submit')}
            </Link>
          </span>
        }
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
      <ForgotPasswordForm client={authClient} resetPageUrl={`${origin()}/reset-password`} />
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
