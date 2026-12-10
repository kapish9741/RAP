import 'maplibre-gl/dist/maplibre-gl.css';

import { layers, namedFlavor } from '@protomaps/basemaps';
import {
  LngLatBounds,
  Map as MlMap,
  Marker,
  NavigationControl,
  addProtocol,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
// MapLibre finds its worker relative to import.meta.url, which breaks once Vite pre-bundles it
// into .vite/deps (dev 504). An explicit asset URL works in dev and in production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { useEffect, useRef, useState } from 'react';

import { cn } from '../lib/cn.js';

export interface LatLng {
  lat: number;
  lng: number;
}

export type MarkerTone = 'self' | 'mechanic' | 'customer' | 'flagged' | 'demo';

export interface MapMarker extends LatLng {
  id: string;
  tone: MarkerTone;
  label?: string;
}

export interface MapViewProps {
  center: LatLng;
  zoom?: number;
  markers?: MapMarker[];
  /** e.g. a mechanic's service radius. */
  circle?: { center: LatLng; radiusM: number } | undefined;
  /** [lng, lat] pairs, e.g. a route from the routing provider. */
  route?: Array<[number, number]> | undefined;
  /** PMTiles URL (VITE_TILES_URL). Without it the map shows markers on a plain background. */
  tilesUrl?: string | undefined;
  /** Base URL for fonts and sprites; self-hosted on R2 in production. */
  assetsUrl?: string | undefined;
  dark?: boolean;
  lang?: 'en' | 'hi';
  fitToMarkers?: boolean;
  /** Zoom buttons; off for full-bleed maps where floating controls sit on top. */
  controls?: boolean;
  onPick?: (point: LatLng) => void;
  className?: string;
  noBasemapLabel?: string;
}

let protocolRegistered = false;

// Minimal GeoJSON shapes used for overlays (avoids a types-only dependency).
type Position = [number, number];
type Feature =
  | {
      type: 'Feature';
      properties: object;
      geometry: { type: 'Polygon'; coordinates: Position[][] };
    }
  | {
      type: 'Feature';
      properties: object;
      geometry: { type: 'LineString'; coordinates: Position[] };
    };
type FeatureCollection = { type: 'FeatureCollection'; features: Feature[] };

function styleFor(
  props: Pick<MapViewProps, 'tilesUrl' | 'assetsUrl' | 'dark' | 'lang'>,
): StyleSpecification {
  const background = props.dark ? '#1a1a1a' : '#f4f4f5';
  if (!props.tilesUrl) {
    return {
      version: 8,
      sources: {},
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': background } }],
    };
  }
  const flavor = props.dark ? 'dark' : 'light';
  const assets = props.assetsUrl ?? 'https://protomaps.github.io/basemaps-assets';
  return {
    version: 8,
    glyphs: `${assets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}/sprites/v4/${flavor}`,
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${props.tilesUrl}`,
        attribution:
          '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>',
      },
    },
    layers: layers('protomaps', namedFlavor(flavor), { lang: props.lang ?? 'en' }),
  };
}

/** A 64-point polygon approximating a circle on the ground (good enough for display). */
function circlePolygon(center: LatLng, radiusM: number): Feature {
  const points: Position[] = [];
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.cos((center.lat * Math.PI) / 180));
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    points.push([center.lng + dLng * Math.cos(a), center.lat + dLat * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } };
}

const toneClass: Record<MarkerTone, string> = {
  self: 'marker-pulse bg-primary ring-primary/30',
  mechanic: 'bg-foreground ring-foreground/20',
  customer: 'marker-pulse bg-primary ring-primary/30',
  flagged: 'bg-warning ring-warning/40',
  demo: 'bg-muted-foreground ring-muted-foreground/30',
};

function markerElement(marker: MapMarker): HTMLElement {
  const el = document.createElement('div');
  el.className = cn(
    'size-5 rounded-full border-[3px] border-background shadow-md ring-4',
    toneClass[marker.tone],
  );
  if (marker.label) el.title = marker.label;
  el.setAttribute('aria-label', marker.label ?? marker.tone);
  return el;
}

const emptyCollection: FeatureCollection = { type: 'FeatureCollection', features: [] };

export default function MapView(props: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const [ready, setReady] = useState(false);
  const onPick = useRef(props.onPick);
  useEffect(() => {
    onPick.current = props.onPick;
  });

  // Create the map once; style changes (theme/lang) are applied with setStyle below.
  useEffect(() => {
    if (!container.current) return;
    if (!protocolRegistered) {
      setWorkerUrl(workerUrl);
      addProtocol('pmtiles', new Protocol().tile);
      protocolRegistered = true;
    }
    const instance = new MlMap({
      container: container.current,
      style: styleFor(props),
      center: [props.center.lng, props.center.lat],
      zoom: props.zoom ?? 13,
      attributionControl: { compact: true },
    });
    if (props.controls !== false) {
      instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    }
    instance.on('click', (e: MapMouseEvent) =>
      onPick.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng }),
    );
    instance.on('load', () => setReady(true));
    map.current = instance;
    const markerMap = markers.current;
    return () => {
      markerMap.clear();
      instance.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; updates handled below
  }, []);

  useEffect(() => {
    map.current?.setStyle(styleFor(props));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only theme, language and tiles change the style
  }, [props.dark, props.lang, props.tilesUrl, props.assetsUrl]);

  // Overlays live in their own sources, (re)added whenever the style finishes loading.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const apply = () => {
      const circleData = props.circle
        ? circlePolygon(props.circle.center, props.circle.radiusM)
        : emptyCollection;
      const routeData: Feature | FeatureCollection =
        props.route && props.route.length > 1
          ? {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: props.route },
            }
          : emptyCollection;
      if (!m.getSource('circle')) {
        m.addSource('circle', { type: 'geojson', data: circleData });
        m.addLayer({
          id: 'circle-fill',
          type: 'fill',
          source: 'circle',
          paint: { 'fill-color': '#71717a', 'fill-opacity': 0.08 },
        });
        m.addLayer({
          id: 'circle-line',
          type: 'line',
          source: 'circle',
          paint: { 'line-color': '#71717a', 'line-width': 1 },
        });
      } else void (m.getSource('circle') as GeoJSONSource).setData(circleData);
      if (!m.getSource('route')) {
        m.addSource('route', { type: 'geojson', data: routeData });
        m.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route',
          paint: { 'line-color': '#2563eb', 'line-width': 4, 'line-opacity': 0.8 },
        });
      } else void (m.getSource('route') as GeoJSONSource).setData(routeData);
    };
    if (m.isStyleLoaded()) apply();
    m.on('styledata', apply);
    return () => {
      m.off('styledata', apply);
    };
  }, [ready, props.circle, props.route]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const next = new Set((props.markers ?? []).map((x) => x.id));
    for (const [id, marker] of markers.current) {
      if (!next.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    for (const x of props.markers ?? []) {
      const existing = markers.current.get(x.id);
      if (existing) existing.setLngLat([x.lng, x.lat]);
      else
        markers.current.set(
          x.id,
          new Marker({ element: markerElement(x) }).setLngLat([x.lng, x.lat]).addTo(m),
        );
    }
    if (props.fitToMarkers && props.markers && props.markers.length > 1) {
      const bounds = new LngLatBounds();
      props.markers.forEach((x) => bounds.extend([x.lng, x.lat]));
      m.fitBounds(bounds, { padding: 60, maxZoom: 15, duration: 400 });
    }
  }, [props.markers, props.fitToMarkers]);

  return (
    <div className={cn('relative overflow-hidden rounded-lg border', props.className)}>
      {/* Not `absolute inset-0`: maplibre-gl.css (unlayered) forces .maplibregl-map to position: relative. */}
      <div ref={container} className="size-full" />
      {!props.tilesUrl ? (
        <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/90 px-2 py-1 text-xs text-muted-foreground">
          {props.noBasemapLabel ?? 'Basemap not installed (see infrastructure/maps)'}
        </p>
      ) : null}
    </div>
  );
}
