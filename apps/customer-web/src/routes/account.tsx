import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';
import { z } from 'zod';

import {
  phoneE164Schema,
  vehicleInputSchema,
  type CustomerProfile,
  type Vehicle,
} from '@roadside/contracts';
import { Alert, Button, Field, Input, Section, Select, json } from '@roadside/ui';

import { authClient } from '../lib/auth-client.js';
import { api } from '../lib/config.js';
import { useMe } from '../lib/me.js';

/** Bumped whenever the privacy notice text changes; users re-accept the new version. */
const CONSENT_VERSION = '2026-12';

function toE164(input: string): string {
  const digits = input.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  return `+91${digits}`;
}

function ProfileSection({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation('customer');
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(z.object({ phone: z.string().transform(toE164).pipe(phoneE164Schema) })),
    defaultValues: { phone: profile.phoneE164?.replace('+91', '') ?? '' },
  });
  const save = useMutation({
    mutationFn: (body: object) => api<CustomerProfile>('/v1/customer/profile', json('PATCH', body)),
    onSuccess: (data) => queryClient.setQueryData(['customer-profile'], data),
  });

  return (
    <Section title={t('profile.title')} description={`${profile.name} · ${profile.email}`}>
      <form
        className="grid gap-3 sm:max-w-sm"
        noValidate
        onSubmit={(e) => void form.handleSubmit((v) => save.mutate({ phoneE164: v.phone }))(e)}
      >
        <Field
          id="phone"
          label={t('profile.phone')}
          error={form.formState.errors.phone ? t('profile.phoneHint') : undefined}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">+91</span>
            <Input
              id="phone"
              inputMode="numeric"
              autoComplete="tel-national"
              {...form.register('phone')}
            />
          </div>
        </Field>
        <Button type="submit" className="justify-self-start" disabled={save.isPending}>
          {save.isSuccess ? t('profile.saved') : t('profile.save')}
        </Button>
      </form>
      <div className="grid gap-2 border-t pt-4">
        <p className="text-sm font-medium">{t('profile.consentTitle')}</p>
        <p className="text-sm text-muted-foreground">{t('profile.consentBody')}</p>
        {profile.consentVersion === CONSENT_VERSION ? (
          <p className="text-sm">
            {t('profile.consentGiven', { version: profile.consentVersion })}
          </p>
        ) : (
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => save.mutate({ acceptConsentVersion: CONSENT_VERSION })}
          >
            {t('profile.consentAccept')}
          </Button>
        )}
      </div>
    </Section>
  );
}

function VehiclesSection() {
  const { t } = useTranslation('customer');
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const vehicles = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api<Vehicle[]>('/v1/customer/vehicles'),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/v1/customer/vehicles/${id}`, json('DELETE')),
    onSuccess: refresh,
  });
  const form = useForm({
    resolver: zodResolver(vehicleInputSchema),
    defaultValues: { vehicleType: 'BIKE' as const, make: '', model: '', regNumber: '', colour: '' },
  });
  const create = useMutation({
    mutationFn: (body: object) => api<Vehicle>('/v1/customer/vehicles', json('POST', body)),
    onSuccess: () => {
      form.reset();
      setAdding(false);
      refresh();
    },
  });

  return (
    <Section
      title={t('vehicles.title')}
      actions={
        adding ? null : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            {t('vehicles.add')}
          </Button>
        )
      }
    >
      {vehicles.data?.length === 0 && !adding ? (
        <p className="text-sm text-muted-foreground">{t('vehicles.empty')}</p>
      ) : null}
      <ul className="grid gap-2">
        {vehicles.data?.map((v) => (
          <li
            key={v.id}
            className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
          >
            <span>
              <span className="font-medium">
                {v.make} {v.model}
              </span>
              <span className="text-muted-foreground">
                {' '}
                · {t(v.vehicleType === 'BIKE' ? 'vehicles.bike' : 'vehicles.car')}
                {v.regNumber ? ` · ${v.regNumber}` : ''}
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('vehicles.remove')}
              onClick={() => remove.mutate(v.id)}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="grid gap-3 sm:grid-cols-2"
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) =>
              create.mutate({ ...v, regNumber: v.regNumber || null, colour: v.colour || null }),
            )(e)
          }
        >
          <Field id="vehicleType" label={t('vehicles.type')}>
            <Select id="vehicleType" {...form.register('vehicleType')}>
              <option value="BIKE">{t('vehicles.bike')}</option>
              <option value="CAR">{t('vehicles.car')}</option>
            </Select>
          </Field>
          <Field id="make" label={t('vehicles.make')}>
            <Input id="make" {...form.register('make')} />
          </Field>
          <Field id="model" label={t('vehicles.model')}>
            <Input id="model" {...form.register('model')} />
          </Field>
          <Field
            id="regNumber"
            label={t('vehicles.reg')}
            error={form.formState.errors.regNumber ? t('vehicles.invalidReg') : undefined}
          >
            <Input id="regNumber" autoCapitalize="characters" {...form.register('regNumber')} />
          </Field>
          <Field id="colour" label={t('vehicles.colour')}>
            <Input id="colour" {...form.register('colour')} />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" disabled={create.isPending}>
              {t('vehicles.add')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              {t('common:actions.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </Section>
  );
}

export function AccountPage() {
  const { t } = useTranslation(['apps', 'common']);
  const me = useMe();
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: ['customer-profile'],
    queryFn: () => api<CustomerProfile>('/v1/customer/profile'),
    enabled: me.data?.role === 'CUSTOMER',
  });

  if (me.isPending) return <p className="text-muted-foreground">{t('common:status.loading')}</p>;
  if (me.isError) return <Alert variant="destructive">{t('common:status.error')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace />;

  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-xl font-semibold tracking-tight">{t('customer.account.title')}</h1>
      {profile.data ? <ProfileSection profile={profile.data} /> : null}
      {profile.data ? <VehiclesSection /> : null}
      <Button
        variant="outline"
        className="justify-self-start"
        onClick={() => void authClient.signOut().then(() => queryClient.setQueryData(['me'], null))}
      >
        {t('common:actions.signOut')}
      </Button>
    </div>
  );
}
