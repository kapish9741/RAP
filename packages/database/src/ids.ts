import { v7 } from 'uuid';

/** Time-ordered UUID v7, generated in the app so it works on any Postgres version (ADR-0003). */
export function newId(): string {
  return v7();
}
