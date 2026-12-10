import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BatteryWarning,
  CircleHelp,
  Disc3,
  Fuel,
  KeyRound,
  MapPin,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import type { PriceEstimate, RequestView, ServiceCategory, VehicleType } from '@roadside/contracts';
import { formatInr } from '@roadside/i18n';
import {
  Alert,
  ApiRequestError,
  Button,
  Field,
  Input,
  Textarea,
  cn,
  json,
  useTheme,
} from '@roadside/ui';

import { api } from '../lib/config.js';
import { mapAssetsUrl, tilesUrl } from '../lib/map-config.js';
import { useMe } from '../lib/me.js';
import { loadTracked, newIdempotencyKey, saveTracked } from '../lib/session.js';
import { EmergencyRow, MapPlaceholder, MapScreen, StickyAction } from './map-screen.js';
import { PriceBreakdown } from './price-breakdown.js';

const MapView = lazy(() => import('@roadside/ui/map'));
const SONIPAT = { lat: 28.9931, lng: 77.0151 };
const CONSENT_VERSION = '2026-12';

type Step = 'pick' | 'confirm';
interface Point {
  lat: number;
  lng: number;
}

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  TYRE: Disc3,
  BATTERY: BatteryWarning,
  FUEL: Fuel,
  LOCKOUT: KeyRound,
  MINOR_MECHANICAL: Wrench,
  TOWING: Truck,
  DIAGNOSTICS: CircleHelp,
};

function useDark() {
  const { theme } = useTheme();
  return (
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

/** Two-way switch with a sliding thumb. */
function VehicleSwitch({
  value,
  onChange,
}: {
  value: VehicleType;
  onChange: (v: VehicleType) => void;
}) {
  const { t } = useTranslation('customer');
  const options: Array<[VehicleType, string]> = [
    ['BIKE', t('request.vehicle.bike')],
    ['CAR', t('request.vehicle.car')],
  ];
  return (
    <div
      role="group"
      aria-label={t('request.steps.vehicle')}
      className="relative grid grid-cols-2 rounded-2xl bg-muted p-1"
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-background shadow-sm transition-transform duration-400 ease-[var(--ease-spring)]',
          value === 'CAR' && 'translate-x-full',
        )}
      />
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'relative h-11 rounded-xl text-[15px] font-semibold text-muted-foreground transition-colors',
            value === v && 'text-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ProblemTile({
  category,
  selected,
  lng,
  onPick,
}: {
  category: ServiceCategory;
  selected: boolean;
  lng: 'en' | 'hi';
  onPick: () => void;
}) {
  const Icon = CATEGORY_ICONS[category.code] ?? CircleHelp;
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      className={cn(
        'pressable flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border-[1.5px] bg-card px-2 py-3 text-center text-[13px] leading-tight font-semibold hover:border-primary/40 hover:shadow-md',
        selected && 'animate-pop border-primary bg-accent text-accent-foreground',
      )}
    >
      <Icon className={cn('size-6', selected && 'text-primary')} />
      {lng === 'hi' ? category.nameHi : category.nameEn}
    </button>
  );
}

export function RequestWizardPage() {
  const { t, i18n } = useTranslation(['customer', 'common', 'apps']);
  const navigate = useNavigate();
  const me = useMe();
  const dark = useDark();
  const lng = i18n.language === 'hi' ? 'hi' : 'en';
  const tracked = loadTracked();

  const [step, setStep] = useState<Step>('pick');
  const [pickup, setPickup] = useState<(Point & { accuracyM?: number }) | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoDenied, setGeoDenied] = useState(false);
  const [landmark, setLandmark] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('BIKE');
  const [category, setCategory] = useState<ServiceCategory | null>(null);
  const [dropoff, setDropoff] = useState<Point | null>(null);
  const [dropoffLabel, setDropoffLabel] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [consent, setConsent] = useState(false);
  // One key per request attempt: retries after a network error can't create a second request.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: () => api<ServiceCategory[]>('/v1/catalog/categories'),
  });
  const options = useMemo(
    () => (categories.data ?? []).filter((c) => c.vehicleTypes.includes(vehicleType)),
    [categories.data, vehicleType],
  );
  const signedIn = me.data?.role === 'CUSTOMER';

  const towing = category?.requiresTowing ?? false;
  const estimateInput =
    pickup && category && (!towing || dropoff)
      ? {
          categoryCode: category.code,
          vehicleType,
          pickup: { lat: pickup.lat, lng: pickup.lng, accuracyM: pickup.accuracyM ?? null },
          ...(towing && dropoff
            ? { dropoff: { ...dropoff, label: dropoffLabel || 'Garage' } }
            : {}),
        }
      : null;
  const estimate = useQuery({
    queryKey: ['estimate', estimateInput],
    enabled: estimateInput !== null,
    queryFn: () => api<PriceEstimate>('/v1/pricing/estimate', json('POST', estimateInput)),
  });
  const price = estimate.data ? formatInr(estimate.data.totalPaise, lng) : null;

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

  // Locate straight away only when the browser already allows it, so nobody gets a surprise prompt.
  useEffect(() => {
    void navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') locate();
      })
      .catch(() => undefined);
  }, []);

  const errorCode = submit.error instanceof ApiRequestError ? submit.error.code : null;
  const phoneOk = /^[6-9]\d{9}$/.test(phone.replace(/\D/g, '').slice(-10));
  const detailsOk = consent && (signedIn ? true : name.trim().length >= 2 && phoneOk);
  const towingOk = !towing || (dropoff !== null && dropoffLabel.trim().length >= 2);
  const pickingDropoff = step === 'confirm' && towing;

  const map = (
    <Suspense fallback={<MapPlaceholder />}>
      <MapView
        className="size-full rounded-none border-0"
        controls={false}
        center={pickup ?? SONIPAT}
        zoom={pickup ? 16 : 13}
        fitToMarkers={Boolean(pickup && dropoff)}
        markers={[
          ...(pickup ? [{ id: 'pickup', tone: 'customer' as const, ...pickup }] : []),
          ...(dropoff && towing ? [{ id: 'dropoff', tone: 'mechanic' as const, ...dropoff }] : []),
        ]}
        onPick={(p) => (pickingDropoff ? setDropoff(p) : setPickup({ ...p, accuracyM: 0 }))}
        tilesUrl={tilesUrl}
        assetsUrl={mapAssetsUrl}
        dark={dark}
        lang={lng}
      />
    </Suspense>
  );

  if (step === 'confirm' && category) {
    return (
      <MapScreen map={map} onBack={() => setStep('pick')}>
        <div className="animate-rise flex items-start justify-between gap-4 [animation-delay:100ms]">
          <div className="grid gap-0.5">
            <h1 className="text-2xl font-extrabold tracking-tight">
              {lng === 'hi' ? category.nameHi : category.nameEn}
            </h1>
            <p className="text-sm text-muted-foreground">
              {vehicleType === 'BIKE' ? t('request.vehicle.bike') : t('request.vehicle.car')} ·{' '}
              {pickup?.accuracyM ? t('request.sheet.current') : t('request.sheet.pinned')}
            </p>
          </div>
          {price ? (
            <span className="animate-digit text-3xl font-extrabold text-primary tabular-nums">
              {price}
            </span>
          ) : null}
        </div>

        {towing ? (
          <div className="animate-rise grid gap-3 rounded-2xl border-[1.5px] border-dashed border-primary/40 p-4 [animation-delay:150ms]">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <MapPin className="size-4 text-primary" /> {t('request.towing.dropoff')}
            </p>
            <p className="text-xs text-muted-foreground">{t('request.towing.dropoffHint')}</p>
            <Field id="dropoffLabel" label={t('request.towing.dropoffLabel')}>
              <Input
                id="dropoffLabel"
                value={dropoffLabel}
                onChange={(e) => setDropoffLabel(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        {estimate.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
        {estimate.data ? <PriceBreakdown estimate={estimate.data} /> : null}

        <div className="animate-rise grid gap-4 [animation-delay:200ms]">
          <Field id="landmark" label={t('request.location.landmark')}>
            <Input
              id="landmark"
              value={landmark}
              placeholder={t('request.location.landmarkHint')}
              onChange={(e) => setLandmark(e.target.value)}
            />
          </Field>
          {!signedIn ? (
            <div className="grid grid-cols-2 gap-3">
              <Field id="name" label={t('request.details.name')}>
                <Input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field id="phone" label={t('request.details.phone')}>
                <Input
                  id="phone"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="+91"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </Field>
            </div>
          ) : null}
          <Field id="description" label={t('request.details.description')}>
            <Textarea
              id="description"
              value={description}
              maxLength={500}
              className="min-h-16"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <label className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-primary"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>{t('request.details.consent')}</span>
          </label>
        </div>

        {errorCode === 'PRICE_CHANGED' ? (
          <Alert variant="destructive">{t('request.review.priceChanged')}</Alert>
        ) : null}
        {submit.isError && errorCode !== 'PRICE_CHANGED' ? (
          <Alert variant="destructive">{t('common:status.error')}</Alert>
        ) : null}

        <StickyAction>
          <Button
            size="xl"
            className="w-full"
            disabled={!estimate.data || !detailsOk || !towingOk || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {t('request.review.confirm')}
            {price ? <span className="font-semibold opacity-85">· {price}</span> : null}
          </Button>
        </StickyAction>
      </MapScreen>
    );
  }

  return (
    <MapScreen map={map}>
      {tracked?.requestId ? (
        <Button asChild variant="secondary" className="w-full">
          <Link to={`/request/${tracked.requestId}`}>{t('request.track.resume')}</Link>
        </Button>
      ) : null}

      <div className="animate-rise grid gap-1 [animation-delay:100ms]">
        <h1 className="text-3xl leading-tight font-extrabold tracking-tight">
          {t('apps:customer.home.title')}
        </h1>
        <p className="text-muted-foreground">{t('apps:customer.home.subtitle')}</p>
      </div>

      <button
        type="button"
        onClick={locate}
        disabled={locating}
        aria-label={t('request.location.useGps')}
        className="animate-rise pressable flex min-h-14 items-center gap-3 rounded-2xl border bg-muted px-3.5 py-2.5 text-left [animation-delay:160ms]"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent">
          <MapPin className="size-[18px] text-primary" />
        </span>
        <span className="grid flex-1">
          <span className="text-[15px] font-semibold">
            {locating
              ? t('request.location.locating')
              : pickup
                ? pickup.accuracyM
                  ? t('request.sheet.current')
                  : t('request.sheet.pinned')
                : t('request.sheet.notSet')}
          </span>
          <span className="text-[13px] text-muted-foreground">
            {pickup?.accuracyM && pickup.accuracyM > 100
              ? t('request.location.weak', { m: pickup.accuracyM })
              : t('request.location.tapMap')}
          </span>
        </span>
        <span className="text-sm font-bold text-primary">
          {pickup ? t('request.sheet.change') : t('request.location.useGps')}
        </span>
      </button>
      {geoDenied && !pickup ? <Alert>{t('request.location.denied')}</Alert> : null}

      <div className="animate-rise [animation-delay:220ms]">
        <VehicleSwitch
          value={vehicleType}
          onChange={(v) => {
            setVehicleType(v);
            if (category && !category.vehicleTypes.includes(v)) setCategory(null);
          }}
        />
      </div>

      <div
        role="group"
        aria-label={t('request.steps.problem')}
        className="animate-rise grid grid-cols-3 gap-2 [animation-delay:280ms]"
      >
        {options.map((c) => (
          <ProblemTile
            key={`${c.code}-${category?.code === c.code}`}
            category={c}
            selected={category?.code === c.code}
            lng={lng}
            onPick={() => setCategory(c)}
          />
        ))}
      </div>

      <div className="animate-rise [animation-delay:400ms]">
        <EmergencyRow />
      </div>

      <StickyAction>
        {pickup && !category ? (
          <p className="pb-2 text-center text-xs text-muted-foreground">
            {t('request.sheet.pickProblem')}
          </p>
        ) : null}
        <Button
          size="xl"
          className="w-full justify-between"
          disabled={!pickup || !category}
          onClick={() => setStep('confirm')}
        >
          <span>{t('request.sheet.find')}</span>
          <span className="flex items-center gap-2 text-base font-semibold">
            {!pickup ? t('request.sheet.needLocation') : category ? price : null}
            <ArrowRight className="size-5" />
          </span>
        </Button>
      </StickyAction>
    </MapScreen>
  );
}
