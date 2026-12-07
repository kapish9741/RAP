import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Crosshair, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { DocumentKind, MechanicProfile, VehicleType } from '@roadside/contracts';
import { Alert, Badge, Button, CheckRow, Field, Input, Section, Select, json } from '@roadside/ui';

import { api } from '../lib/config.js';
import { useReferenceData } from '../lib/profile.js';

const documentKinds: DocumentKind[] = [
  'ID_PROOF',
  'DRIVING_LICENSE',
  'VEHICLE_RC',
  'SHOP_PHOTO',
  'OTHER',
];

function useProfileMutation<T>(fn: (input: T) => Promise<MechanicProfile>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (profile) => queryClient.setQueryData(['mechanic-profile'], profile),
  });
}

function StatusBanner({ profile }: { profile: MechanicProfile }) {
  const { t } = useTranslation('mechanic');
  const variant =
    profile.verificationStatus === 'REJECTED' || profile.verificationStatus === 'SUSPENDED'
      ? 'destructive'
      : 'default';
  return (
    <Alert variant={variant}>
      {t(`status.${profile.verificationStatus}`, { reason: profile.rejectionReason ?? '' })}
    </Alert>
  );
}

function IdentitySection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t } = useTranslation('mechanic');
  const [values, setValues] = useState({
    displayName: profile.displayName,
    phone: profile.phoneE164?.replace('+91', '') ?? '',
    ownVehicleDesc: profile.ownVehicleDesc ?? '',
    ownVehicleReg: profile.ownVehicleReg ?? '',
    aadhaarLast4: '',
  });
  const save = useProfileMutation(() =>
    api<MechanicProfile>(
      '/v1/mechanic/profile/identity',
      json('PUT', {
        displayName: values.displayName,
        phoneE164: `+91${values.phone.replace(/\D/g, '').slice(-10)}`,
        ownVehicleDesc: values.ownVehicleDesc || null,
        ownVehicleReg: values.ownVehicleReg || null,
        aadhaarLast4: values.aadhaarLast4 || null,
      }),
    ),
  );
  const bind = (key: keyof typeof values) => ({
    value: values[key],
    disabled: locked,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value })),
  });
  return (
    <Section title={t('sections.identity')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="displayName" label={t('fields.displayName')}>
          <Input id="displayName" {...bind('displayName')} />
        </Field>
        <Field id="phone" label={t('fields.phone')}>
          <Input id="phone" inputMode="numeric" placeholder="98XXXXXXXX" {...bind('phone')} />
        </Field>
        <Field id="ownVehicleDesc" label={t('fields.ownVehicle')}>
          <Input id="ownVehicleDesc" {...bind('ownVehicleDesc')} />
        </Field>
        <Field id="ownVehicleReg" label={t('fields.ownVehicleReg')}>
          <Input id="ownVehicleReg" {...bind('ownVehicleReg')} />
        </Field>
        <Field id="aadhaarLast4" label={t('fields.aadhaarLast4')}>
          <Input
            id="aadhaarLast4"
            inputMode="numeric"
            maxLength={4}
            placeholder={profile.aadhaarMasked ?? ''}
            {...bind('aadhaarLast4')}
          />
          <p className="text-xs text-muted-foreground">{t('fields.aadhaarHint')}</p>
        </Field>
      </div>
      {save.isError ? <Alert variant="destructive">{t('common:status.error')}</Alert> : null}
      <Button
        className="justify-self-start"
        disabled={locked || save.isPending}
        onClick={() => save.mutate(undefined)}
      >
        {t('save')}
      </Button>
    </Section>
  );
}

function FilePicker({
  accept,
  disabled,
  onFile,
  children,
}: {
  accept: string;
  disabled: boolean;
  onFile: (f: File) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
      <Button variant="outline" disabled={disabled} onClick={() => ref.current?.click()}>
        <Upload />
        {children}
      </Button>
    </>
  );
}

function upload(path: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  return api<MechanicProfile>(path, { method: 'POST', body });
}

function PhotoSection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t } = useTranslation('mechanic');
  const save = useProfileMutation((file: File) => upload('/v1/mechanic/photo', file));
  return (
    <Section title={t('sections.photo')}>
      <div className="flex items-center gap-4">
        <div className="size-20 overflow-hidden rounded-full border bg-muted">
          {profile.photoUrl ? (
            <img src={profile.photoUrl} alt="" className="size-full object-cover" />
          ) : null}
        </div>
        <FilePicker
          accept="image/jpeg,image/png,image/webp"
          disabled={locked || save.isPending}
          onFile={(f) => save.mutate(f)}
        >
          {t('fields.uploadPhoto')}
        </FilePicker>
      </div>
      {save.isError ? <Alert variant="destructive">{t('uploadRejected')}</Alert> : null}
    </Section>
  );
}

function LocationSection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t } = useTranslation('mechanic');
  const [base, setBase] = useState(profile.baseLocation);
  const [radius, setRadius] = useState(profile.serviceRadiusM);
  const [geoError, setGeoError] = useState(false);
  const save = useProfileMutation(() =>
    api<MechanicProfile>(
      '/v1/mechanic/profile/operational',
      json('PUT', { baseLocation: base, serviceRadiusM: radius }),
    ),
  );
  const locate = () =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeoError(false);
        setBase({
          lat: Number(p.coords.latitude.toFixed(6)),
          lng: Number(p.coords.longitude.toFixed(6)),
        });
      },
      () => setGeoError(true),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  return (
    <Section title={t('sections.location')}>
      <Button variant="outline" className="justify-self-start" disabled={locked} onClick={locate}>
        <Crosshair />
        {t('fields.useCurrentLocation')}
      </Button>
      {base ? (
        <p className="text-sm text-muted-foreground">
          {t('fields.locationSet', { lat: base.lat, lng: base.lng })}
        </p>
      ) : null}
      {geoError ? <Alert variant="destructive">{t('fields.locationUnavailable')}</Alert> : null}
      <label className="grid gap-2 text-sm">
        {t('fields.radius', { km: radius / 1000 })}
        <input
          type="range"
          min={1000}
          max={30000}
          step={1000}
          value={radius}
          disabled={locked}
          onChange={(e) => setRadius(Number(e.target.value))}
          className="accent-primary"
        />
      </label>
      <Button
        className="justify-self-start"
        disabled={locked || !base || save.isPending}
        onClick={() => save.mutate(undefined)}
      >
        {t('save')}
      </Button>
    </Section>
  );
}

function CapabilitiesSection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t, i18n } = useTranslation('mechanic');
  const reference = useReferenceData();
  const [skills, setSkills] = useState(new Set(profile.skills));
  const [equipment, setEquipment] = useState(new Set(profile.equipment));
  const [vehicleTypes, setVehicleTypes] = useState(new Set<VehicleType>(profile.vehicleTypes));
  const save = useProfileMutation(() =>
    api<MechanicProfile>(
      '/v1/mechanic/profile/capabilities',
      json('PUT', {
        skills: [...skills],
        equipment: [...equipment],
        vehicleTypes: [...vehicleTypes],
      }),
    ),
  );
  const toggle = <T,>(set: Set<T>, update: (s: Set<T>) => void, value: T) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    update(next);
  };
  const name = (item: { nameEn: string; nameHi: string }) =>
    i18n.language === 'hi' ? item.nameHi : item.nameEn;

  return (
    <Section title={t('sections.capabilities')}>
      <fieldset className="grid gap-2" disabled={locked}>
        <legend className="mb-2 text-sm font-medium">{t('fields.vehicleTypes')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['BIKE', 'CAR'] as const).map((v) => (
            <CheckRow
              key={v}
              label={t(v === 'BIKE' ? 'customer:vehicles.bike' : 'customer:vehicles.car')}
              checked={vehicleTypes.has(v)}
              onChange={() => toggle(vehicleTypes, setVehicleTypes, v)}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-2" disabled={locked}>
        <legend className="mb-2 text-sm font-medium">{t('fields.skills')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {reference.data?.skills.map((s) => (
            <CheckRow
              key={s.code}
              label={name(s)}
              checked={skills.has(s.code)}
              onChange={() => toggle(skills, setSkills, s.code)}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-2" disabled={locked}>
        <legend className="mb-2 text-sm font-medium">{t('fields.equipment')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {reference.data?.equipment.map((e) => (
            <CheckRow
              key={e.code}
              label={name(e)}
              checked={equipment.has(e.code)}
              onChange={() => toggle(equipment, setEquipment, e.code)}
            />
          ))}
        </div>
      </fieldset>
      <Button
        className="justify-self-start"
        disabled={locked || vehicleTypes.size === 0 || save.isPending}
        onClick={() => save.mutate(undefined)}
      >
        {t('save')}
      </Button>
    </Section>
  );
}

function HoursSection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t } = useTranslation('mechanic');
  const days = t('days', { returnObjects: true }) as string[];
  const [slots, setSlots] = useState(profile.availability);
  const save = useProfileMutation(() =>
    api<MechanicProfile>('/v1/mechanic/profile/availability', json('PUT', { slots })),
  );
  const update = (i: number, patch: Partial<(typeof slots)[number]>) =>
    setSlots((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <Section title={t('sections.hours')}>
      <div className="grid gap-2">
        {slots.map((slot, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select
              className="w-28"
              value={slot.dayOfWeek}
              disabled={locked}
              onChange={(e) => update(i, { dayOfWeek: Number(e.target.value) })}
            >
              {days.map((d, n) => (
                <option key={d} value={n}>
                  {d}
                </option>
              ))}
            </Select>
            <Input
              type="time"
              className="w-32"
              value={slot.start}
              disabled={locked}
              aria-label={t('fields.from')}
              onChange={(e) => update(i, { start: e.target.value })}
            />
            <Input
              type="time"
              className="w-32"
              value={slot.end}
              disabled={locked}
              aria-label={t('fields.to')}
              onChange={(e) => update(i, { end: e.target.value })}
            />
            <Button
              variant="ghost"
              size="icon"
              disabled={locked}
              aria-label={t('remove')}
              onClick={() => setSlots((all) => all.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={locked || slots.length >= 21}
          onClick={() =>
            setSlots((all) => [...all, { dayOfWeek: 1, start: '09:00', end: '19:00' }])
          }
        >
          {t('fields.addSlot')}
        </Button>
        <Button disabled={locked || save.isPending} onClick={() => save.mutate(undefined)}>
          {t('save')}
        </Button>
      </div>
    </Section>
  );
}

function DocumentsSection({ profile, locked }: { profile: MechanicProfile; locked: boolean }) {
  const { t } = useTranslation('mechanic');
  const [kind, setKind] = useState<DocumentKind>('ID_PROOF');
  const add = useProfileMutation((file: File) =>
    upload(`/v1/mechanic/documents?kind=${kind}`, file),
  );
  const remove = useProfileMutation((id: string) =>
    api<MechanicProfile>(`/v1/mechanic/documents/${id}`, json('DELETE')),
  );
  return (
    <Section title={t('sections.documents')}>
      <ul className="grid gap-2">
        {profile.documents.map((d) => (
          <li
            key={d.id}
            className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
          >
            <span className="flex items-center gap-2">
              {t(`docKinds.${d.kind}`)}
              <Badge
                variant={
                  d.reviewStatus === 'ACCEPTED'
                    ? 'success'
                    : d.reviewStatus === 'REJECTED'
                      ? 'destructive'
                      : 'outline'
                }
              >
                {d.reviewStatus}
              </Badge>
            </span>
            <Button
              variant="ghost"
              size="icon"
              disabled={locked}
              aria-label={t('remove')}
              onClick={() => remove.mutate(d.id)}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <Field id="docKind" label={t('fields.documentKind')}>
          <Select
            id="docKind"
            className="w-48"
            value={kind}
            disabled={locked}
            onChange={(e) => setKind(e.target.value as DocumentKind)}
          >
            {documentKinds.map((k) => (
              <option key={k} value={k}>
                {t(`docKinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <FilePicker
          accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={locked || add.isPending}
          onFile={(f) => add.mutate(f)}
        >
          {t('fields.uploadDocument')}
        </FilePicker>
      </div>
      {add.isError ? <Alert variant="destructive">{t('uploadRejected')}</Alert> : null}
    </Section>
  );
}

export function OnboardingView({ profile }: { profile: MechanicProfile }) {
  const { t } = useTranslation('mechanic');
  const status = profile.verificationStatus;
  const identityLocked = !(status === 'DRAFT' || status === 'REJECTED');
  const operationalLocked = status === 'SUSPENDED';
  const submit = useProfileMutation(() =>
    api<MechanicProfile>('/v1/mechanic/submit', json('POST')),
  );

  return (
    <div className="grid max-w-3xl gap-4">
      <StatusBanner profile={profile} />
      <IdentitySection profile={profile} locked={identityLocked} />
      <PhotoSection profile={profile} locked={identityLocked} />
      <LocationSection profile={profile} locked={operationalLocked} />
      <CapabilitiesSection profile={profile} locked={identityLocked} />
      <HoursSection profile={profile} locked={operationalLocked} />
      <DocumentsSection profile={profile} locked={identityLocked} />
      {!identityLocked ? (
        <Section title={t('submit')}>
          {profile.gaps.length > 0 ? (
            <div className="text-sm">
              <p className="mb-2 text-muted-foreground">{t('gaps.title')}</p>
              <ul className="list-inside list-disc">
                {profile.gaps.map((g) => (
                  <li key={g}>{t(`gaps.${g}`)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <Button
            size="lg"
            className="justify-self-start"
            disabled={profile.gaps.length > 0 || submit.isPending}
            onClick={() => submit.mutate(undefined)}
          >
            {t('submit')}
          </Button>
        </Section>
      ) : null}
    </div>
  );
}
