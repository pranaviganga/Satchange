import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

interface WaybackRelease {
  releaseId: string;
  title: string;
  date: string;
  timestamp: number;
  tileTemplate: string;
}

let cachedReleases: WaybackRelease[] = [];
let cacheTimestamp = 0;

function parseWaybackReleases(raw: Record<string, {itemTitle?: string; itemURL?: string}>): WaybackRelease[] {
  const list: WaybackRelease[] = [];
  for (const [releaseId, entry] of Object.entries(raw)) {
    const title = entry.itemTitle ?? '';
    const match = title.match(/(\d{4}-\d{2}-\d{2})/);
    if (!match || !entry.itemURL) continue;
    const date = match[1];
    const ts = Date.parse(date);
    if (!Number.isFinite(ts)) continue;
    list.push({
      releaseId,
      title,
      date,
      timestamp: ts,
      tileTemplate: entry.itemURL,
    });
  }
  list.sort((a, b) => a.timestamp - b.timestamp);
  return list;
}

async function getWaybackReleases(): Promise<WaybackRelease[]> {
  const now = Date.now();
  if (cachedReleases.length > 0 && now - cacheTimestamp < 6 * 60 * 60 * 1000) {
    return cachedReleases;
  }
  const resp = await fetch('https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json');
  if (!resp.ok) {
    throw new Error(`Wayback config request failed (${resp.status})`);
  }
  const data = (await resp.json()) as Record<string, {itemTitle?: string; itemURL?: string}>;
  cachedReleases = parseWaybackReleases(data);
  cacheTimestamp = now;
  return cachedReleases;
}

function findClosestRelease(releases: WaybackRelease[], targetDate: string, excludeId?: string): WaybackRelease | null {
  const targetTs = Date.parse(targetDate);
  if (!Number.isFinite(targetTs) || releases.length === 0) {
    return releases[0] ?? null;
  }
  let best: WaybackRelease | null = null;
  let bestDiff = Infinity;
  for (const r of releases) {
    if (excludeId && r.releaseId === excludeId) continue;
    const diff = Math.abs(r.timestamp - targetTs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = r;
    }
  }
  return best ?? releases[0] ?? null;
}

function latLngToTileFraction(lat: number, lng: number, zoom: number): {tileX: number; tileY: number; fracX: number; fracY: number} {
  const n = Math.pow(2, zoom);
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tileX = Math.floor(xFloat);
  const tileY = Math.floor(yFloat);
  return {
    tileX,
    tileY,
    fracX: xFloat - tileX,
    fracY: yFloat - tileY,
  };
}

interface StacSceneMetadata {
  sceneId: string;
  datetime: string;
  cloudCover: number | null;
  platform: string;
  sunElevation: number | null;
}

async function fetchSentinelMetadata(lat: number, lng: number, targetDate: string): Promise<StacSceneMetadata | null> {
  try {
    const baseTs = Date.parse(targetDate);
    if (!Number.isFinite(baseTs)) return null;
    const start = new Date(baseTs - 45 * 86400000).toISOString().slice(0, 10) + 'T00:00:00Z';
    const end = new Date(baseTs + 45 * 86400000).toISOString().slice(0, 10) + 'T23:59:59Z';
    const delta = 0.03;
    const resp = await fetch('https://earth-search.aws.element84.com/v1/search', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        collections: ['sentinel-2-l2a'],
        bbox: [lng - delta, lat - delta, lng + delta, lat + delta],
        datetime: `${start}/${end}`,
        limit: 5,
      }),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      features?: Array<{
        id: string;
        properties?: {
          datetime?: string;
          'eo:cloud_cover'?: number;
          platform?: string;
          'view:sun_elevation'?: number;
        };
      }>;
    };
    const features = json.features ?? [];
    if (features.length === 0) return null;
    features.sort((a, b) => (a.properties?.['eo:cloud_cover'] ?? 100) - (b.properties?.['eo:cloud_cover'] ?? 100));
    const best = features[0];
    return {
      sceneId: best.id,
      datetime: best.properties?.datetime ?? targetDate,
      cloudCover: typeof best.properties?.['eo:cloud_cover'] === 'number' ? Math.round(best.properties['eo:cloud_cover'] * 10) / 10 : null,
      platform: best.properties?.platform ?? 'Sentinel-2',
      sunElevation: typeof best.properties?.['view:sun_elevation'] === 'number' ? Math.round(best.properties['view:sun_elevation'] * 10) / 10 : null,
    };
  } catch {
    return null;
  }
}

async function createApp() {
  const app = express();
  app.use(express.json());

  app.get('/api/geocode', async (req, res) => {
    const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
    if (!address) {
      res.status(400).json({error: 'Address query parameter is required.'});
      return;
    }
    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    if (!apiKey) {
      res.status(500).json({error: 'Google Maps API key is not configured on the server.'});
      return;
    }

    try {
      const v4Url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(address)}`;
      const v4Resp = await fetch(v4Url, {
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'results.placeId,results.location,results.formattedAddress,results.viewport',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });

      if (v4Resp.status === 429) {
        res.status(429).json({error: {status: 'RESOURCE_EXHAUSTED', message: 'Google Maps Geocoding quota exceeded.'}});
        return;
      }

      if (v4Resp.ok) {
        const data = (await v4Resp.json()) as {
          results?: Array<{
            placeId?: string;
            formattedAddress?: string;
            location?: {latitude: number; longitude: number};
          }>;
        };
        const first = data.results?.[0];
        if (first?.location) {
          res.json({
            lat: first.location.latitude,
            lng: first.location.longitude,
            formattedAddress: first.formattedAddress || address,
            placeId: first.placeId || '',
          });
          return;
        }
      }

      const legacyUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${encodeURIComponent(apiKey)}`;
      const legacyResp = await fetch(legacyUrl);
      const legacyData = (await legacyResp.json()) as {
        status?: string;
        results?: Array<{
          place_id?: string;
          formatted_address?: string;
          geometry?: {location?: {lat: number; lng: number}};
        }>;
      };
      if (legacyData.status === 'OVER_QUERY_LIMIT') {
        res.status(429).json({error: {status: 'RESOURCE_EXHAUSTED', message: 'Google Maps Geocoding quota exceeded.'}});
        return;
      }
      const match = legacyData.results?.[0];
      if (match?.geometry?.location) {
        res.json({
          lat: match.geometry.location.lat,
          lng: match.geometry.location.lng,
          formattedAddress: match.formatted_address || address,
          placeId: match.place_id || '',
        });
        return;
      }

      res.status(404).json({error: 'Location could not be geocoded. Try a more specific city or address.'});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Geocoding request failed.'});
    }
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({error: 'Valid lat and lng parameters are required.'});
      return;
    }
    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    if (!apiKey) {
      res.json({formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, placeId: ''});
      return;
    }

    try {
      const v4Url = `https://geocode.googleapis.com/v4/geocode/location?location.latitude=${lat}&location.longitude=${lng}`;
      const v4Resp = await fetch(v4Url, {
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'results.placeId,results.formattedAddress',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });
      if (v4Resp.status === 429) {
        res.status(429).json({error: {status: 'RESOURCE_EXHAUSTED', message: 'Google Maps Geocoding quota exceeded.'}});
        return;
      }
      if (v4Resp.ok) {
        const data = (await v4Resp.json()) as {
          results?: Array<{placeId?: string; formattedAddress?: string}>;
        };
        const first = data.results?.[0];
        if (first?.formattedAddress) {
          res.json({formattedAddress: first.formattedAddress, placeId: first.placeId || ''});
          return;
        }
      }

      const legacyUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(apiKey)}`;
      const legacyResp = await fetch(legacyUrl);
      const legacyData = (await legacyResp.json()) as {
        status?: string;
        results?: Array<{place_id?: string; formatted_address?: string}>;
      };
      if (legacyData.status === 'OVER_QUERY_LIMIT') {
        res.status(429).json({error: {status: 'RESOURCE_EXHAUSTED', message: 'Google Maps Geocoding quota exceeded.'}});
        return;
      }
      const first = legacyData.results?.[0];
      res.json({
        formattedAddress: first?.formatted_address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        placeId: first?.place_id || '',
      });
    } catch {
      res.json({formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, placeId: ''});
    }
  });

  app.get('/api/satellite-pair', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const date1 = typeof req.query.date1 === 'string' ? req.query.date1 : '2018-01-15';
    const date2 = typeof req.query.date2 === 'string' ? req.query.date2 : '2025-11-15';
    const zoom = Math.min(16, Math.max(12, Number(req.query.zoom) || 14));

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180) {
      res.status(400).json({error: 'Valid coordinates (lat, lng) are required.'});
      return;
    }

    try {
      const [releases, stac1, stac2] = await Promise.all([
        getWaybackReleases(),
        fetchSentinelMetadata(lat, lng, date1),
        fetchSentinelMetadata(lat, lng, date2),
      ]);

      const r1 = findClosestRelease(releases, date1);
      const r2 = findClosestRelease(releases, date2, date1 !== date2 ? r1?.releaseId : undefined);
      if (!r1 || !r2) {
        res.status(502).json({error: 'Unable to resolve historical satellite imagery releases.'});
        return;
      }

      const {tileX, tileY, fracX, fracY} = latLngToTileFraction(lat, lng, zoom);
      // Center a 2x2 tile grid around the fractional coordinate
      const startX = fracX < 0.5 ? tileX - 1 : tileX;
      const startY = fracY < 0.5 ? tileY - 1 : tileY;
      const centerPxX = ((tileX - startX) + fracX) * 256;
      const centerPxY = ((tileY - startY) + fracY) * 256;

      const buildTiles = (releaseId: string) => {
        const tiles: Array<{url: string; dx: number; dy: number}> = [];
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const x = startX + dx;
            const y = startY + dy;
            tiles.push({
              url: `/api/satellite-tile?releaseId=${encodeURIComponent(releaseId)}&z=${zoom}&x=${x}&y=${y}`,
              dx,
              dy,
            });
          }
        }
        return tiles;
      };

      // Approximate geographic half-span of a 320px crop at zoom level z (in degrees)
      const metersPerPixel = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
      const cropPixels = 360;
      const halfSpanMeters = (cropPixels / 2) * metersPerPixel;
      const halfLatDeg = halfSpanMeters / 111320;
      const halfLngDeg = halfSpanMeters / (111320 * Math.cos((lat * Math.PI) / 180));

      res.json({
        zoom,
        centerPxX,
        centerPxY,
        cropPixels,
        bounds: {
          south: lat - halfLatDeg,
          north: lat + halfLatDeg,
          west: lng - halfLngDeg,
          east: lng + halfLngDeg,
        },
        metersPerPixel: Math.round(metersPerPixel * 100) / 100,
        earlier: {
          requestedDate: date1,
          releaseId: r1.releaseId,
          releaseDate: r1.date,
          title: r1.title,
          tiles: buildTiles(r1.releaseId),
          sentinelMeta: stac1,
        },
        recent: {
          requestedDate: date2,
          releaseId: r2.releaseId,
          releaseDate: r2.date,
          title: r2.title,
          tiles: buildTiles(r2.releaseId),
          sentinelMeta: stac2,
        },
      });
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to collect satellite imagery.'});
    }
  });

  app.get('/api/satellite-tile', async (req, res) => {
    const releaseId = typeof req.query.releaseId === 'string' ? req.query.releaseId.trim() : '';
    const z = Number(req.query.z);
    const x = Number(req.query.x);
    const y = Number(req.query.y);

    if (!/^\d+$/.test(releaseId) || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 1 || z > 18) {
      res.status(400).send('Invalid tile parameters');
      return;
    }

    const maxTile = Math.pow(2, z);
    const wrappedX = ((x % maxTile) + maxTile) % maxTile;
    const clampedY = Math.max(0, Math.min(maxTile - 1, y));

    const waybackUrl = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${releaseId}/${z}/${clampedY}/${wrappedX}`;
    const fallbackUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${clampedY}/${wrappedX}`;

    try {
      let tileResp = await fetch(waybackUrl);
      if (!tileResp.ok) {
        tileResp = await fetch(fallbackUrl);
      }
      if (!tileResp.ok) {
        res.status(502).send('Satellite tile unavailable');
        return;
      }
      const contentType = tileResp.headers.get('content-type') || 'image/jpeg';
      const arrayBuf = await tileResp.arrayBuffer();
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).send('Failed to fetch satellite tile');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SatChange server listening on http://localhost:${PORT}`);
  });
}

void createApp();
