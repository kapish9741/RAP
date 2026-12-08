import { useCallback, useEffect, useState } from 'react';

export type PushSupport = 'unsupported' | 'needs-install' | 'default' | 'granted' | 'denied';

/** iOS supports Web Push only for PWAs added to the Home Screen (iOS 16.4+, ADR-0008). */
export function isIosBrowserTab(): boolean {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Subscribes this device to Web Push and registers it with the API. The caller supplies the
 * fetch helper (with guest headers when needed) so cookies/tokens stay app-specific.
 */
export function usePushSubscription(options: {
  getPublicKey: () => Promise<string | null>;
  register: (subscription: PushSubscriptionJSON & { locale: 'en' | 'hi' }) => Promise<unknown>;
  locale: 'en' | 'hi';
}) {
  const supported =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [support, setSupport] = useState<PushSupport>(() =>
    !supported ? (isIosBrowserTab() ? 'needs-install' : 'unsupported') : Notification.permission,
  );
  const [busy, setBusy] = useState(false);
  const { getPublicKey, register, locale } = options;

  useEffect(() => {
    if (!supported || Notification.permission !== 'granted') return;
    // Keep the server copy fresh: subscriptions can rotate silently.
    void navigator.serviceWorker.ready.then(async (reg) => {
      const existing = await reg.pushManager.getSubscription();
      if (existing) await register({ ...existing.toJSON(), locale }).catch(() => undefined);
    });
  }, [supported, register, locale]);

  const enable = useCallback(async () => {
    if (!supported) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      setSupport(permission);
      if (permission !== 'granted') return;
      const publicKey = await getPublicKey();
      if (!publicKey) return;
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      await register({ ...sub.toJSON(), locale });
    } finally {
      setBusy(false);
    }
  }, [supported, getPublicKey, register, locale]);

  return { support, enable, busy };
}
