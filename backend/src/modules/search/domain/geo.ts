/** Origin cities used for "within N hours' drive of ..." filters. */
export const ORIGINS: Record<string, { name: string; lat: number; lon: number }> = {
  BLR: { name: 'Bengaluru', lat: 12.9716, lon: 77.5946 },
  HYD: { name: 'Hyderabad', lat: 17.385, lon: 78.4867 },
  MAA: { name: 'Chennai', lat: 13.0827, lon: 80.2707 },
  BOM: { name: 'Mumbai', lat: 19.076, lon: 72.8777 },
  PNQ: { name: 'Pune', lat: 18.5204, lon: 73.8567 },
  DEL: { name: 'Delhi', lat: 28.6139, lon: 77.209 },
  CCU: { name: 'Kolkata', lat: 22.5726, lon: 88.3639 },
};

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Road distance is ~30% longer than the crow flies; average speed ~55 km/h on Indian highways. */
export function driveMinutes(from: { lat: number; lon: number }, to: { lat: number; lon: number }): number {
  return Math.round(((haversineKm(from, to) * 1.3) / 55) * 60);
}

export function driveMinutesFromOrigins(to: { lat: number; lon: number }): Record<string, number> {
  return Object.fromEntries(Object.entries(ORIGINS).map(([code, o]) => [code, driveMinutes(o, to)]));
}

export type DriveBand = 'up to 3h' | '3-6h' | '6-10h' | 'over 10h';

export function driveBand(minutes: number): DriveBand {
  if (minutes <= 180) return 'up to 3h';
  if (minutes <= 360) return '3-6h';
  if (minutes <= 600) return '6-10h';
  return 'over 10h';
}
