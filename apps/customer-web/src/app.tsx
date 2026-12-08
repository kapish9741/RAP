import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { Link, Outlet, createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { AppShell, Button, ThemeProvider, createAppI18n } from '@roadside/ui';

import { useMe } from './lib/me.js';
import { HomePage } from './routes/home.js';

// Forms (react-hook-form, zod) load only when an auth or account screen is opened,
// keeping the "Get help" first screen small on slow connections (architecture §11).
const auth = () => import('./routes/auth.js');
const account = () => import('./routes/account.js');
const wizard = () => import('./routes/request-wizard.js');
const tracker = () => import('./routes/request-tracker.js');

function Layout() {
  const { t } = useTranslation('auth');
  const me = useMe();
  return (
    <AppShell
      title="Roadside"
      actions={
        <Button asChild variant="ghost" size="sm">
          {me.data ? (
            <Link to="/account">{me.data.name.split(' ')[0]}</Link>
          ) : (
            <Link to="/sign-in">{t('signIn.submit')}</Link>
          )}
        </Button>
      }
    >
      <Outlet />
    </AppShell>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/help', lazy: async () => ({ Component: (await wizard()).RequestWizardPage }) },
      {
        path: '/request/:id',
        lazy: async () => ({ Component: (await tracker()).RequestTrackerPage }),
      },
      { path: '/sign-in', lazy: async () => ({ Component: (await auth()).SignInPage }) },
      { path: '/sign-up', lazy: async () => ({ Component: (await auth()).SignUpPage }) },
      { path: '/verify-email', lazy: async () => ({ Component: (await auth()).VerifyEmailPage }) },
      {
        path: '/forgot-password',
        lazy: async () => ({ Component: (await auth()).ForgotPasswordPage }),
      },
      {
        path: '/reset-password',
        lazy: async () => ({ Component: (await auth()).ResetPasswordPage }),
      },
      { path: '/account', lazy: async () => ({ Component: (await account()).AccountPage }) },
    ],
  },
]);

export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  );
  const [i18n] = useState(createAppI18n);
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}
