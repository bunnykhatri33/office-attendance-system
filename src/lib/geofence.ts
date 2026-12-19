import type { GeofenceConfig } from './types';

export interface GpsPayload {
  lat: number;
  lng: number;
  accuracy_m: number;
  gpsTimestamp: number;
  webdriver?: boolean;
}

export interface GeofenceValidationResult {
  ok: boolean;
  zone_verified: boolean;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  distanceMeters: number | null;
  insidePolygon: boolean;
  antiSpoofStatus: 'VERIFIED' | 'BLOCKED';
  reasons: string[];
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function isPointInPolygon(
  lat: number,
  lng: number,
  polygon: Array<[number, number]> = []
): boolean {
  if (!Array.isArray(polygon) || polygon.length < 3) return true;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect =
      yi > lng !== yj > lng &&
      lat < ((xj - xi) * (lng - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Shared client + backend clinic GPS geofence validator.
 * Rejects mock/zero accuracy, coarse GPS, stale/future timestamps, automated webdriver,
 * points outside clinic radius (150m), and points outside the clinic boundary polygon.
 * `zone_verified` is strictly true ONLY when every single check passes.
 */
export function validateClinicGeofencePunch(
  gps: Partial<GpsPayload> | null | undefined,
  geofence: GeofenceConfig,
  nowMs = Date.now()
): GeofenceValidationResult {
  const reasons: string[] = [];

  const lat = Number(gps?.lat);
  const lng = Number(gps?.lng);
  const accuracy_m = Number(gps?.accuracy_m);
  const gpsTimestamp = Number(gps?.gpsTimestamp);
  const webdriver = Boolean(gps?.webdriver);

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    reasons.push('Missing or invalid GPS coordinates.');
    return {
      ok: false,
      zone_verified: false,
      lat: null,
      lng: null,
      accuracy_m: Number.isFinite(accuracy_m) ? accuracy_m : null,
      distanceMeters: null,
      insidePolygon: false,
      antiSpoofStatus: 'BLOCKED',
      reasons,
    };
  }

  if (!Number.isFinite(accuracy_m) || accuracy_m <= 0) {
    reasons.push('Mock GPS suspected (accuracy_m <= 0m).');
  } else if (accuracy_m > geofence.maxAccuracyMeters) {
    reasons.push(
      `GPS accuracy too coarse (${Math.round(accuracy_m)}m > max ${geofence.maxAccuracyMeters}m).`
    );
  }

  if (!Number.isFinite(gpsTimestamp)) {
    reasons.push('Missing GPS fix timestamp.');
  } else {
    const ageMs = nowMs - gpsTimestamp;
    if (ageMs > geofence.maxTimestampAgeMs) {
      reasons.push(`Stale GPS fix (${Math.round(ageMs / 1000)}s old).`);
    } else if (ageMs < -15000) {
      reasons.push('Future-dated GPS timestamp detected.');
    }
  }

  if (webdriver) {
    reasons.push('Automated webdriver environment blocked.');
  }

  const distanceMeters = haversineDistanceMeters(
    lat,
    lng,
    geofence.officeLat,
    geofence.officeLng
  );
  const insidePolygon = isPointInPolygon(lat, lng, geofence.polygonPoints);

  if (distanceMeters > geofence.allowedRadiusMeters) {
    reasons.push(
      `Outside clinic ${geofence.allowedRadiusMeters}m radius (${distanceMeters}m away).`
    );
  }
  if (!insidePolygon) {
    reasons.push('Outside marked Derma Redefined clinic boundary polygon.');
  }

  const ok = reasons.length === 0;
  return {
    ok,
    zone_verified: ok,
    lat,
    lng,
    accuracy_m: Number.isFinite(accuracy_m) ? Math.round(accuracy_m * 10) / 10 : null,
    distanceMeters,
    insidePolygon,
    antiSpoofStatus: ok ? 'VERIFIED' : 'BLOCKED',
    reasons: ok
      ? [
          `Verified inside ${geofence.officeName} (${distanceMeters}m, acc ${Math.round(accuracy_m)}m)`,
        ]
      : reasons,
  };
}
