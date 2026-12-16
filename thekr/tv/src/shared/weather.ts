// Optional weather from Open-Meteo (free, no key, CC BY 4.0). Never required:
// when it is off, offline or stale, the screen simply hides the weather line.

export interface Weather {
  at: number;
  temp: number;
  feels: number;
  code: number;
  isDay: boolean;
  dust: number | null;
}

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'storm' | 'dust' | 'snow';

/** WMO weather code to a simple kind and Arabic label. */
export function describeWeather(w: Weather): { kind: WeatherKind; label: string } {
  if (w.dust !== null && w.dust >= 150) return { kind: 'dust', label: 'غبار' };
  const c = w.code;
  if (c === 0) return { kind: 'clear', label: w.isDay ? 'مشمس' : 'صافٍ' };
  if (c === 1 || c === 2) return { kind: 'partly', label: 'غائم جزئيًا' };
  if (c === 3) return { kind: 'cloudy', label: 'غائم' };
  if (c === 45 || c === 48) return { kind: 'fog', label: 'ضباب' };
  if (c >= 51 && c <= 57) return { kind: 'drizzle', label: 'رذاذ' };
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { kind: 'rain', label: 'ممطر' };
  if (c >= 71 && c <= 77) return { kind: 'snow', label: 'ثلوج' };
  if (c >= 95) return { kind: 'storm', label: 'عاصفة رعدية' };
  return { kind: 'cloudy', label: 'غائم' };
}

const ICONS: Record<WeatherKind, string> = {
  clear: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  partly: '<path d="M8 4.5v1.2M3.5 9H4.7M4.8 5.8l.9.9M11.2 5.8l-.9.9"/><path d="M5.6 11a3 3 0 0 1 5.3-2.6"/><path d="M8 19h9.5a3.5 3.5 0 0 0 .4-7 5.2 5.2 0 0 0-10 1.3A2.9 2.9 0 0 0 8 19z"/>',
  cloudy: '<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18z"/>',
  fog: '<path d="M4 9h16M3 13h18M5 17h14"/>',
  drizzle: '<path d="M7 14h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 6.6 8.3 3 3 0 0 0 7 14z"/><path d="M9 17v1.5M13 17v1.5M11 20v1"/>',
  rain: '<path d="M7 14h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 6.6 8.3 3 3 0 0 0 7 14z"/><path d="M8.5 17l-1 3M12.5 17l-1 3M16.5 17l-1 3"/>',
  storm: '<path d="M7 14h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 6.6 8.3 3 3 0 0 0 7 14z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/>',
  dust: '<path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5M3 12h15a2.5 2.5 0 1 1-2.5 2.5M3 16h8"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/>',
};

export function weatherIcon(kind: WeatherKind, size: number): string {
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[kind] + '</svg>';
}

export const WEATHER_MAX_AGE_MS = 2 * 3600 * 1000;

export async function fetchWeather(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<Weather> {
  const q = 'latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4);
  const f = await fetcher('https://api.open-meteo.com/v1/forecast?' + q + '&current=temperature_2m,apparent_temperature,weather_code,is_day&timezone=auto');
  if (!f.ok) throw new Error('weather HTTP ' + f.status);
  const j = await f.json();
  const cur = j && j.current;
  if (!cur || typeof cur.temperature_2m !== 'number') throw new Error('weather: no data');
  let dust: number | null = null;
  try {
    const a = await fetcher('https://air-quality-api.open-meteo.com/v1/air-quality?' + q + '&current=dust');
    if (a.ok) {
      const aj = await a.json();
      if (aj && aj.current && typeof aj.current.dust === 'number') dust = aj.current.dust;
    }
  } catch (e) { /* dust is a bonus */ }
  return { at: Date.now(), temp: cur.temperature_2m, feels: cur.apparent_temperature, code: cur.weather_code, isDay: cur.is_day === 1, dust };
}
