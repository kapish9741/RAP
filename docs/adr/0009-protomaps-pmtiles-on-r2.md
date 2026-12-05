# 0009 — Protomaps PMTiles basemap hosted on Cloudflare R2

- Status: Proposed
- Date: 2026-12-06

## Context
Public OSM tile servers forbid production use, and commercial tile APIs bill per load.

## Decision
A PMTiles extract for the Haryana + NCR bounding box (`pmtiles extract` from the Protomaps build), served from a public R2 path with HTTP range requests and rendered by MapLibre GL JS through the `pmtiles` protocol. Uses the Protomaps basemap style (light and dark, Hindi/English labels). Glyphs and sprites are self-hosted next to it. MinIO serves it locally.

## Consequences
- A static file, no tile server, R2 has free egress. Within the free tier at pilot scale.
- Map data is a snapshot. It gets refreshed manually (a runbook step) every few months.

## Rejected alternatives
- **Public OSM tiles:** usage policy forbids production apps.
- **Mapbox/Google Maps tiles:** per-load billing and keys in the frontend.
