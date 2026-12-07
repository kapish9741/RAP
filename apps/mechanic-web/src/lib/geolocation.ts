import { useCallback, useEffect, useRef, useState } from 'react';

import type { LocationFix } from '@roadside/contracts';

export type GeoPermission = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';

function toFix(p: GeolocationPosition): LocationFix {
  return {
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    accuracyM: Math.round(p.coords.accuracy),
    recordedAt: Math.round(p.timestamp),
    speedMps: p.coords.speed ?? null,
    heading: p.coords.heading ?? null,
  };
}

const options: PositionOptions = { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 };

/**
 * Watches the device position while `active`. Exposes the latest fix and the permission state so
 * the UI can explain the request before the browser prompt, and recover after a denial.
 */
export function useGeolocation(active: boolean) {
  const [fix, setFix] = useState<LocationFix | null>(null);
  const [permission, setPermission] = useState<GeoPermission>(() =>
    'geolocation' in navigator ? 'unknown' : 'unsupported',
  );
  const watchId = useRef<number | null>(null);

  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    let status: PermissionStatus | undefined;
    const update = () => status && setPermission(status.state);
    void navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((s) => {
        status = s;
        update();
        s.addEventListener('change', update);
      })
      .catch(() => setPermission('prompt'));
    return () => status?.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!active || !('geolocation' in navigator)) return;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        setPermission('granted');
        setFix(toFix(p));
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) setPermission('denied');
      },
      options,
    );
    return () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, [active]);

  /** One-off fix, used when going online (also triggers the browser permission prompt). */
  const current = useCallback(
    () =>
      new Promise<LocationFix>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(
          (p) => {
            setPermission('granted');
            const f = toFix(p);
            setFix(f);
            resolve(f);
          },
          (e) => {
            if (e.code === e.PERMISSION_DENIED) setPermission('denied');
            reject(new Error(e.message));
          },
          options,
        ),
      ),
    [],
  );

  return { fix, permission, current };
}
