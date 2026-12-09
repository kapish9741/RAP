import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { NavLink, Navigate, Outlet, createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { AppShell, Button, ThemeProvider, createAppI18n } from '@roadside/ui';

const auth = () => import('./routes/auth.js');
const verification = () => import('./routes/verification.js');
const audit = () => import('./routes/audit.js');
const live = () => import('./routes/live.js');
const simulator = () => import('./routes/simulator.js');
const overview = () => import('./routes/overview.js');
const bookings = () => import('./routes/bookings.js');
const requests = () => import('./routes/requests.js');
const complaints = () => import('./routes/complaints.js');
const pricing = () => import('./routes/pricing.js');

function Layout() {
  const { t } = useTranslation('admin');
  const link = (to: string, label: string) => (
    <Button asChild variant="ghost" size="sm">
      <NavLink to={to} className="aria-[current=page]:bg-accent">
        {label}
      </NavLink>
    </Button>
  );
  return (
    <AppShell
      title="Roadside · Admin"
      actions={
        <nav className="flex max-w-[55vw] items-center gap-1 overflow-x-auto lg:max-w-none">
          {link('/overview', t('nav.overview'))}
          {link('/live', t('nav.live'))}
          {link('/requests', t('nav.requests'))}
          {link('/bookings', t('nav.bookings'))}
          {link('/verification', t('nav.verification'))}
          {link('/complaints', t('nav.complaints'))}
          {link('/pricing', t('nav.pricing'))}
          {link('/audit', t('nav.audit'))}
          {link('/simulator', t('nav.simulator'))}
        </nav>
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
      { path: '/', element: <Navigate to="/overview" replace /> },
      { path: '/overview', lazy: async () => ({ Component: (await overview()).OverviewPage }) },
      { path: '/bookings', lazy: async () => ({ Component: (await bookings()).BookingsPage }) },
      {
        path: '/bookings/:id',
        lazy: async () => ({ Component: (await bookings()).BookingDetailPage }),
      },
      { path: '/requests', lazy: async () => ({ Component: (await requests()).RequestsPage }) },
      {
        path: '/complaints',
        lazy: async () => ({ Component: (await complaints()).ComplaintsPage }),
      },
      { path: '/pricing', lazy: async () => ({ Component: (await pricing()).PricingPage }) },
      {
        path: '/verification',
        lazy: async () => ({ Component: (await verification()).QueuePage }),
      },
      {
        path: '/verification/:id',
        lazy: async () => ({ Component: (await verification()).DetailPage }),
      },
      { path: '/audit', lazy: async () => ({ Component: (await audit()).AuditPage }) },
      { path: '/live', lazy: async () => ({ Component: (await live()).LivePage }) },
      { path: '/simulator', lazy: async () => ({ Component: (await simulator()).SimulatorPage }) },
      { path: '/sign-in', lazy: async () => ({ Component: (await auth()).SignInPage }) },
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
