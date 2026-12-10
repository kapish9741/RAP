import { useMutation, useQuery } from '@tanstack/react-query';
import {
  BatteryWarning,
  Bike,
  Car,
  CircleHelp,
  Crosshair,
  Disc3,
  Fuel,
  KeyRound,
  MapPin,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, lazy, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { PriceEstimate, RequestView, ServiceCategory, VehicleType } from '@roadside/contracts';
import {
  Alert,
  ApiRequestError,
  Button,
  EmergencyNotice,
  Field,
  Input,
  Section,
  Textarea,
  cn,
  json,
  useTheme,
} from '@roadside/ui';

import { api } from '../lib/config.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { useMe } from '../lib/me.js';
import { newIdempotencyKey, saveTracked } from '../lib/session.js';
import { PriceBreakdown } from './price-breakdown.js';

const MapView = lazy(() => import('@roadside/ui/map'));
const SONIPAT = { lat: 28.9931, lng: 77.0151 };
const CONSENT_VERSION = '2026-12';

type Step = 'location' | 'vehicle' | 'problem' | 'details' | 'review';
const STEPS: Step[] = ['location', 'vehicle', 'problem', 'details', 'review'];

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  TYRE: Disc3,
  BATTERY: BatteryWarning,
  FUEL: Fuel,
  LOCKOUT: KeyRound,
  MINOR_MECHANICAL: Wrench,
  TOWING: Truck,
  DIAGNOSTICS: CircleHelp,
};

/** Five segments: done ones filled, the current one shimmering. */
function StepProgress({ step }: { step: Step }) {
  const current = STEPS.indexOf(step);
  return (
    <div className="grid grid-cols-5 gap-1.5" aria-hidden>
      {STEPS.map((s, i) => (
        <span
          key={s}
          className={cn(
            'h-1.5 rounded-full bg-border transition-colors duration-500',
            i < current && 'bg-primary',
            i === current && 'animate-shimmer bg-primary/70',
          )}
        />
      ))}
    </div>
  );
}
interface Point {
  lat: number;
  lng: number;
}

function useDark() {
  const { theme } = useTheme();
  return (
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

function BigChoice({
  selected,
  onClick,
  icon: Icon,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  icon?: LucideIcon | undefined;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'pressable flex min-h-16 items-center gap-3 rounded-2xl border-[1.5px] bg-card px-4 py-3 text-left text-base font-semibold hover:border-primary/40 hover:shadow-md',
        // Re-keyed by `selected` at the call site so the pop replays on every pick.
        selected && 'animate-pop border-primary bg-accent ring-4 ring-primary/10',
      )}
    >
      {Icon ? (
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl bg-muted transition-colors',
            selected && 'bg-primary text-primary-foreground',
          )}
        >
          <Icon className="size-5" />
        </span>
      ) : null}
      {children}
    </button>
  );
}

export function RequestWizardPage() {
  const { t, i18n } = useTranslation(['customer', 'common']);
  const navigate = useNavigate();
  const me = useMe();
  const dark = useDark();
  const lng = i18n.language === 'hi' ? 'hi' : 'en';

  const [step, setStep] = useState<Step>('location');
  const [pickup, setPickup] = useState<(Point & { accuracyM?: number }) | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoDenied, setGeoDenied] = useState(false);
  const [landmark, setLandmark] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType | null>(null);
  const [category, setCategory] = useState<ServiceCategory | null>(null);
  const [dropoff, setDropoff] = useState<Point | null>(null);
  const [dropoffLabel, setDropoffLabel] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [consent, setConsent] = useState(false);
  // One key per wizard: retries after a network error can't create a second request.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api<ServiceCategory[]>('/v1/catalog/categories'),
  });
  const options = useMemo(
    () =>
      (categories.data ?? []).filter((c) => !vehicleType || c.vehicleTypes.includes(vehicleType)),
    [categories.data, vehicleType],
  );
  const signedIn = me.data?.role === 'CUSTOMER';

  const estimateInput =
    pickup && vehicleType && category
      ? {
          categoryCode: category.code,
          vehicleType,
          pickup: { lat: pickup.lat, lng: pickup.lng, accuracyM: pickup.accuracyM ?? null },
          ...(category.requiresTowing && dropoff
            ? { dropoff: { ...dropoff, label: dropoffLabel || 'Garage' } }
            : {}),
        }
      : null;
  const estimate = useQuery({
    queryKey: ['estimate', estimateInput],
    enabled: step === 'review' && estimateInput !== null,
    queryFn: () => api<PriceEstimate>('/v1/pricing/estimate', json('POST', estimateInput)),
  });

  const submit = useMutation({
    mutationFn: () =>
      api<{ request: RequestView; guestToken: string | null }>('/v1/service-requests', {
        ...json('POST', {
          ...estimateInput,
          landmark: landmark || null,
          description: description || null,
          contact:
            signedIn && !phone
              ? null
              : {
                  name: name || me.data?.name || '',
                  phoneE164: `+91${phone.replace(/\D/g, '').slice(-10)}`,
                },
          consentVersion: CONSENT_VERSION,
          acceptedTotalPaise: estimate.data?.totalPaise ?? 0,
        }),
        headers: { 'idempotency-key': idempotencyKey },
      }),
    onSuccess: ({ request, guestToken }) => {
      saveTracked({ requestId: request.id, guestToken });
      void navigate(`/request/${request.id}`, { replace: true });
    },
  });

  const locate = () => {
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setGeoDenied(false);
        setPickup({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: Math.round(p.coords.accuracy),
        });
      },
      () => {
        setLocating(false);
        setGeoDenied(true);
      },
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  };

  const errorCode = submit.error instanceof ApiRequestError ? submit.error.code : null;
  const phoneOk = /^[6-9]\d{9}$/.test(phone.replace(/\D/g, '').slice(-10));
  const detailsOk = consent && (signedIn ? true : name.trim().length >= 2 && phoneOk);
  const towingOk =
    !category?.requiresTowing || (dropoff !== null && dropoffLabel.trim().length >= 2);

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <StepProgress step={step} />
      <EmergencyNotice />

      {step === 'location' ? (
        <Section title={t('request.steps.location')}>
          <Button size="lg" onClick={locate} disabled={locating}>
            <Crosshair />
            {locating ? t('request.location.locating') : t('request.location.useGps')}
          </Button>
          {pickup?.accuracyM ? (
            <p className="text-sm text-muted-foreground">
              {pickup.accuracyM > 100
                ? t('request.location.weak', { m: pickup.accuracyM })
                : t('request.location.accuracy', { m: pickup.accuracyM })}
            </p>
          ) : null}
          {geoDenied ? <Alert>{t('request.location.denied')}</Alert> : null}
          <p className="text-xs text-muted-foreground">{t('request.location.tapMap')}</p>
          <Suspense fallback={<div className="h-64 animate-pulse rounded-lg border bg-muted" />}>
            <MapView
              className="h-64"
              center={pickup ?? SONIPAT}
              zoom={pickup ? 16 : 13}
              markers={pickup ? [{ id: 'pickup', tone: 'customer', ...pickup }] : []}
              onPick={(p) => setPickup({ ...p, accuracyM: 0 })}
              tilesUrl={tilesUrl}
              assetsUrl={mapAssetsUrl}
              dark={dark}
              lang={lng}
            />
          </Suspense>
          <Field id="landmark" label={t('request.location.landmark')}>
            <Input
              id="landmark"
              value={landmark}
              placeholder={t('request.location.landmarkHint')}
              onChange={(e) => setLandmark(e.target.value)}
            />
          </Field>
          <Button size="lg" disabled={!pickup} onClick={() => setStep('vehicle')}>
            {t('request.next')}
          </Button>
        </Section>
      ) : null}

      {step === 'vehicle' ? (
        <Section title={t('request.steps.vehicle')}>
          <div className="grid grid-cols-2 gap-3">
            <BigChoice
              key={`bike-${vehicleType === 'BIKE'}`}
              selected={vehicleType === 'BIKE'}
              icon={Bike}
              onClick={() => {
                setVehicleType('BIKE');
                setStep('problem');
              }}
            >
              {t('request.vehicle.bike')}
            </BigChoice>
            <BigChoice
              key={`car-${vehicleType === 'CAR'}`}
              selected={vehicleType === 'CAR'}
              icon={Car}
              onClick={() => {
                setVehicleType('CAR');
                setStep('problem');
              }}
            >
              {t('request.vehicle.car')}
            </BigChoice>
          </div>
          <Button variant="ghost" onClick={() => setStep('location')}>
            {t('request.back')}
          </Button>
        </Section>
      ) : null}

      {step === 'problem' ? (
        <Section title={t('request.steps.problem')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {options.map((c) => (
              <BigChoice
                key={`${c.code}-${category?.code === c.code}`}
                selected={category?.code === c.code}
                icon={CATEGORY_ICONS[c.code]}
                onClick={() => setCategory(c)}
              >
                <span className="grid">
                  <span>{lng === 'hi' ? c.nameHi : c.nameEn}</span>
                  <span className="text-sm font-normal text-muted-foreground">
                    {lng === 'hi' ? c.descriptionHi : c.descriptionEn}
                  </span>
                </span>
              </BigChoice>
            ))}
          </div>
          {category?.requiresTowing ? (
            <div className="grid gap-3 rounded-lg border p-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <MapPin className="size-4" /> {t('request.towing.dropoff')}
              </p>
              <p className="text-xs text-muted-foreground">{t('request.towing.dropoffHint')}</p>
              <Suspense
                fallback={<div className="h-56 animate-pulse rounded-lg border bg-muted" />}
              >
                <MapView
                  className="h-56"
                  center={dropoff ?? pickup ?? SONIPAT}
                  zoom={13}
                  markers={[
                    ...(pickup ? [{ id: 'pickup', tone: 'customer' as const, ...pickup }] : []),
                    ...(dropoff ? [{ id: 'dropoff', tone: 'mechanic' as const, ...dropoff }] : []),
                  ]}
                  onPick={setDropoff}
                  tilesUrl={tilesUrl}
                  assetsUrl={mapAssetsUrl}
                  dark={dark}
                  lang={lng}
                />
              </Suspense>
              <Field id="dropoffLabel" label={t('request.towing.dropoffLabel')}>
                <Input
                  id="dropoffLabel"
                  value={dropoffLabel}
                  onChange={(e) => setDropoffLabel(e.target.value)}
                />
              </Field>
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setStep('vehicle')}>
              {t('request.back')}
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={!category || !towingOk}
              onClick={() => setStep('details')}
            >
              {t('request.next')}
            </Button>
          </div>
        </Section>
      ) : null}

      {step === 'details' ? (
        <Section title={t('request.steps.details')}>
          {!signedIn ? (
            <>
              <Field id="name" label={t('request.details.name')}>
                <Input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field id="phone" label={t('request.details.phone')}>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">+91</span>
                  <Input
                    id="phone"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{t('request.details.phoneHint')}</p>
              </Field>
            </>
          ) : null}
          <Field id="description" label={t('request.details.description')}>
            <Textarea
              id="description"
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-primary"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>{t('request.details.consent')}</span>
          </label>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setStep('problem')}>
              {t('request.back')}
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={!detailsOk}
              onClick={() => setStep('review')}
            >
              {t('request.next')}
            </Button>
          </div>
        </Section>
      ) : null}

      {step === 'review' ? (
        <Section title={t('request.steps.review')}>
          {estimate.isPending ? (
            <p className="text-sm text-muted-foreground">{t('common:status.loading')}</p>
          ) : null}
          {estimate.isError ? (
            <Alert variant="destructive">{t('common:status.error')}</Alert>
          ) : null}
          {estimate.data ? <PriceBreakdown estimate={estimate.data} /> : null}
          {errorCode === 'PRICE_CHANGED' ? (
            <Alert variant="destructive">{t('request.review.priceChanged')}</Alert>
          ) : null}
          {submit.isError && errorCode !== 'PRICE_CHANGED' ? (
            <Alert variant="destructive">{t('common:status.error')}</Alert>
          ) : null}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setStep('details')}>
              {t('request.back')}
            </Button>
            <Button
              size="xl"
              className="flex-1"
              disabled={!estimate.data || submit.isPending}
              onClick={() => submit.mutate()}
            >
              {t('request.review.confirm')}
            </Button>
          </div>
        </Section>
      ) : null}
    </div>
  );
}
