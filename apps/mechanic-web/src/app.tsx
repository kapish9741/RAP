import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Outlet, createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { AppShell, ThemeProvider, createAppI18n } from '@roadside/ui';

const auth = () => import('./routes/auth.js');
const home = () => import('./routes/home.js');

function Layout() {
  return (
    <AppShell title="Roadside · Mechanic">
      <Outlet />
    </AppShell>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', lazy: async () => ({ Component: (await home()).HomePage }) },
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
