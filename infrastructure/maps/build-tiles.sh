#!/usr/bin/env zsh
# Builds the Haryana + NCR basemap (Protomaps PMTiles, ADR-0009) and uploads it to the local
# SeaweedFS public bucket. Run it yourself; it downloads ~100-300 MB of map data.
#
#   1. Install the pmtiles CLI:    brew install pmtiles
#      (or download go-pmtiles from https://github.com/protomaps/go-pmtiles/releases)
#   2. Pick a daily build date:     https://maps.protomaps.com/builds/  (e.g. 20261205)
#   3. Run:                         ./infrastructure/maps/build-tiles.sh 20261205
#   4. Set in .env:                 VITE_TILES_URL=http://localhost:8333/roadside-public/tiles/haryana.pmtiles
#
# In staging/production the same file goes to the public R2 bucket (Phase 11 runbook).
set -euo pipefail

BUILD_DATE="${1:?usage: build-tiles.sh <YYYYMMDD build date>}"
OUT_DIR="${OUT_DIR:-$(dirname "$0")/out}"
# Haryana + Delhi NCR, with margin: west,south,east,north
BBOX="74.40,27.60,77.60,31.00"
MAXZOOM="${MAXZOOM:-15}"

command -v pmtiles >/dev/null || { echo "pmtiles CLI not found (brew install pmtiles)"; exit 1; }
mkdir -p "$OUT_DIR"

echo "Extracting $BBOX up to z$MAXZOOM from the $BUILD_DATE planet build (HTTP range requests)…"
pmtiles extract "https://build.protomaps.com/${BUILD_DATE}.pmtiles" "$OUT_DIR/haryana.pmtiles" \
  --bbox="$BBOX" --maxzoom="$MAXZOOM"
pmtiles show "$OUT_DIR/haryana.pmtiles" | head -20

echo "Uploading to the local public bucket…"
curl -fsS -X PUT --data-binary @"$OUT_DIR/haryana.pmtiles" \
  -H 'content-type: application/vnd.pmtiles' \
  "http://localhost:8333/roadside-public/tiles/haryana.pmtiles" \
  --aws-sigv4 "aws:amz:auto:s3" --user "roadside:roadside-local-secret"
echo "Done: http://localhost:8333/roadside-public/tiles/haryana.pmtiles"
