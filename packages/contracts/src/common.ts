import { z } from 'zod';

export const roles = ['CUSTOMER', 'MECHANIC', 'ADMIN'] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;

export const locales = ['en', 'hi'] as const;
export const localeSchema = z.enum(locales);
export type Locale = z.infer<typeof localeSchema>;

export const appEnvs = ['local', 'test', 'staging', 'production'] as const;

/** Indian mobile numbers in E.164 form, e.g. +919812345678. */
export const phoneE164Schema = z
  .string()
  .regex(/^\+91[6-9]\d{9}$/, 'Must be an Indian mobile number');

export const uuidSchema = z.uuid();
