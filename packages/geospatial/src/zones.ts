import type { Point } from '@roadside/domain';

/**
 * Seam for H3 (ADR-0005). Heatmaps, zone analytics and surge pricing will index points into
 * cells here. The pilot uses the no-op implementation; no H3 dependency is installed.
 */
export interface ZoneIndex {
  cellFor(point: Point): string | null;
  neighbours(cell: string, rings: number): string[];
}

export const noZones: ZoneIndex = {
  cellFor: () => null,
  neighbours: () => [],
};
