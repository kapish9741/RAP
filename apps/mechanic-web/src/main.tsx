import './styles.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { initClientSentry } from '@roadside/ui';

import { App } from './app.js';

initClientSentry(import.meta.env.VITE_SENTRY_DSN as string | undefined, 'mechanic');

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
