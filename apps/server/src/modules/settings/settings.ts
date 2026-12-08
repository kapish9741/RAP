import { DEFAULT_DISPATCH_SETTINGS, type DispatchSettings } from '@roadside/domain';
import { eq, schema, type Database } from '@roadside/database';

/** Dispatch settings from platform_settings, falling back to the documented defaults. */
export async function loadDispatchSettings(db: Database): Promise<DispatchSettings> {
  const [row] = await db
    .select()
    .from(schema.platformSettings)
    .where(eq(schema.platformSettings.key, 'dispatch'));
  return {
    ...DEFAULT_DISPATCH_SETTINGS,
    ...((row?.value as Partial<DispatchSettings> | undefined) ?? {}),
  };
}
