import { CITIES, type City } from './cities';

// Greeting by the sun, for the person's city (Ad-Dilam until they pick one; no network): «صباح الخير» from midnight to noon, «مساء الخير» from noon to midnight;
// the icon is the sun between Fajr and sunset (Umm al-Qura: 18.5° below the horizon) and the moon otherwise.
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
const fix = (a: number, m: number) => ((a % m) + m) % m;

/** hours (the city's own clock) of Fajr and sunset on the given civil date */
export function sunTimes(y: number, m: number, d: number, city: City = CITIES[0]): { fajr: number; sunset: number } {
  const { lat: LAT, lng: LNG, tz: TZ } = city;
  const jd = Date.UTC(y, m - 1, d, 12) / 86400000 + 2440587.5;   // noon UTC of that date
  const D = jd - 2451545;
  const g = fix(357.529 + 0.98560028 * D, 360), q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * Math.sin(rad(g)) + 0.02 * Math.sin(rad(2 * g)), 360);
  const e = 23.439 - 0.00000036 * D;
  const ra = fix(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(L)), Math.cos(rad(L)))) / 15, 24);
  const eqt = q / 15 - ra, decl = Math.asin(Math.sin(rad(e)) * Math.sin(rad(L)));
  const mid = fix(12 - eqt, 24) + TZ - LNG / 15;
  const t = (angle: number) => {
    const c = (-Math.sin(rad(angle)) - Math.sin(decl) * Math.sin(rad(LAT))) / (Math.cos(decl) * Math.cos(rad(LAT)));
    return deg(Math.acos(Math.max(-1, Math.min(1, c)))) / 15;
  };
  return { fajr: mid - t(18.5), sunset: mid + t(0.833) };
}

export function greetingAt(now: Date = new Date(), city: City = CITIES[0]): { word: 'صباح الخير' | 'مساء الخير'; sun: boolean } {
  const r = new Date(now.getTime() + city.tz * 3600000);           // wall clock in the city, read through the UTC getters
  const h = r.getUTCHours() + r.getUTCMinutes() / 60;
  const { fajr, sunset } = sunTimes(r.getUTCFullYear(), r.getUTCMonth() + 1, r.getUTCDate(), city);
  return { word: h < 12 ? 'صباح الخير' : 'مساء الخير', sun: h >= fajr && h < sunset };
}
