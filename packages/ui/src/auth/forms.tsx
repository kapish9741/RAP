import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { Alert } from '../components/alert.js';
import { Button } from '../components/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/card.js';
import { Field } from '../components/field.js';
import { Input } from '../components/input.js';
import type { WebAuthClient } from './client.js';

// Better Auth error codes we show specific messages for; everything else is generic.
const errorKeys: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'errors.invalidCredentials',
  EMAIL_NOT_VERIFIED: 'errors.emailNotVerified',
  USER_ALREADY_EXISTS: 'errors.userExists',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'errors.userExists',
  PASSWORD_TOO_SHORT: 'errors.passwordTooShort',
  INVALID_TOKEN: 'reset.invalid',
};
function errorKey(code: string | undefined): string {
  return (code && errorKeys[code]) ?? 'errors.generic';
}

const email = z.email('errors.invalidEmail');
const password = z.string().min(8, 'errors.passwordTooShort').max(128);

function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
      {footer ? (
        <CardFooter className="flex-col items-start gap-2 text-sm text-muted-foreground">
          {footer}
        </CardFooter>
      ) : null}
    </Card>
  );
}

const signInSchema = z.object({ email, password: z.string().min(1, 'errors.required') });

export function SignInForm({
  client,
  onSignedIn,
  footer,
}: {
  client: WebAuthClient;
  onSignedIn: () => void | Promise<void>;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('auth');
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const result = await client.signIn.email(values);
    if (result.error) return setError(errorKey(result.error.code));
    await onSignedIn();
  });

  const fieldError = (name: 'email' | 'password') => {
    const message = form.formState.errors[name]?.message;
    return message ? t(message) : undefined;
  };

  return (
    <AuthCard title={t('signIn.title')} footer={footer}>
      <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
        {error ? <Alert variant="destructive">{t(error)}</Alert> : null}
        <Field id="email" label={t('fields.email')} error={fieldError('email')}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!fieldError('email')}
            {...form.register('email')}
          />
        </Field>
        <Field id="password" label={t('fields.password')} error={fieldError('password')}>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!fieldError('password')}
            {...form.register('password')}
          />
        </Field>
        <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
          {t('signIn.submit')}
        </Button>
      </form>
    </AuthCard>
  );
}

const signUpSchema = z.object({
  name: z.string().trim().min(2, 'errors.required').max(80),
  email,
  password,
  consent: z.literal(true, 'errors.consentRequired'),
});

export function SignUpForm({
  client,
  verifiedRedirectUrl,
  onSignedUp,
  footer,
}: {
  client: WebAuthClient;
  /** Where the verification link lands after the API confirms the email. */
  verifiedRedirectUrl: string;
  onSignedUp: (email: string) => void;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('auth');
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: '', email: '', password: '', consent: false as unknown as true },
  });

  const submit = form.handleSubmit(async ({ name, email: address, password: secret }) => {
    setError(null);
    const result = await client.signUp.email({
      name,
      email: address,
      password: secret,
      callbackURL: verifiedRedirectUrl,
    });
    if (result.error) return setError(errorKey(result.error.code));
    onSignedUp(address);
  });

  const fieldError = (name: 'name' | 'email' | 'password' | 'consent') => {
    const message = form.formState.errors[name]?.message;
    return message ? t(message) : undefined;
  };

  return (
    <AuthCard title={t('signUp.title')} footer={footer}>
      <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
        {error ? <Alert variant="destructive">{t(error)}</Alert> : null}
        <Field id="name" label={t('fields.name')} error={fieldError('name')}>
          <Input
            id="name"
            autoComplete="name"
            aria-invalid={!!fieldError('name')}
            {...form.register('name')}
          />
        </Field>
        <Field id="email" label={t('fields.email')} error={fieldError('email')}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!fieldError('email')}
            {...form.register('email')}
          />
        </Field>
        <Field id="password" label={t('fields.password')} error={fieldError('password')}>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!fieldError('password')}
            {...form.register('password')}
          />
        </Field>
        <div className="grid gap-2">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-primary"
              {...form.register('consent')}
            />
            <span>{t('signUp.consent')}</span>
          </label>
          {fieldError('consent') ? (
            <p className="text-sm text-destructive">{fieldError('consent')}</p>
          ) : null}
        </div>
        <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
          {t('signUp.submit')}
        </Button>
      </form>
    </AuthCard>
  );
}

export function VerifyEmailNotice({
  email: address,
  footer,
}: {
  email: string;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('auth');
  return (
    <AuthCard
      title={t('verify.title')}
      description={t('verify.body', { email: address })}
      footer={footer}
    >
      {null}
    </AuthCard>
  );
}

const forgotSchema = z.object({ email });

export function ForgotPasswordForm({
  client,
  resetPageUrl,
  footer,
}: {
  client: WebAuthClient;
  resetPageUrl: string;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('auth');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } });

  const submit = form.handleSubmit(async ({ email: address }) => {
    setError(null);
    const result = await client.requestPasswordReset({ email: address, redirectTo: resetPageUrl });
    if (result.error) return setError(errorKey(result.error.code));
    setSentTo(address);
  });

  const emailError = form.formState.errors.email?.message;
  return (
    <AuthCard title={t('forgot.title')} description={t('forgot.body')} footer={footer}>
      {sentTo ? (
        <Alert variant="success">{t('forgot.sent', { email: sentTo })}</Alert>
      ) : (
        <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
          {error ? <Alert variant="destructive">{t(error)}</Alert> : null}
          <Field
            id="email"
            label={t('fields.email')}
            error={emailError ? t(emailError) : undefined}
          >
            <Input
              id="email"
              type="email"
              autoComplete="email"
              aria-invalid={!!emailError}
              {...form.register('email')}
            />
          </Field>
          <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
            {t('forgot.submit')}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

const resetSchema = z.object({ newPassword: password });

export function ResetPasswordForm({
  client,
  token,
  footer,
}: {
  client: WebAuthClient;
  token: string | null;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('auth');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : 'reset.invalid');
  const form = useForm({ resolver: zodResolver(resetSchema), defaultValues: { newPassword: '' } });

  const submit = form.handleSubmit(async ({ newPassword }) => {
    if (!token) return;
    setError(null);
    const result = await client.resetPassword({ newPassword, token });
    if (result.error) return setError(errorKey(result.error.code));
    setDone(true);
  });

  const passwordError = form.formState.errors.newPassword?.message;
  return (
    <AuthCard title={t('reset.title')} footer={footer}>
      {done ? (
        <Alert variant="success">{t('reset.done')}</Alert>
      ) : (
        <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
          {error ? <Alert variant="destructive">{t(error)}</Alert> : null}
          <Field
            id="newPassword"
            label={t('fields.newPassword')}
            error={passwordError ? t(passwordError) : undefined}
          >
            <Input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              aria-invalid={!!passwordError}
              {...form.register('newPassword')}
            />
          </Field>
          <Button type="submit" size="lg" disabled={!token || form.formState.isSubmitting}>
            {t('reset.submit')}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
