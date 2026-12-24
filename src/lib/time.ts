const TZ_PREF_KEY = 'klock_tz_pref'

const COMMON_TIMEZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Australia/Sydney',
]

export function detectedBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (tz) return tz
  } catch {
    // Ignore Intl errors in restricted runtimes.
  }
  return 'UTC'
}

export function getTimezonePref(profileZoneinfo?: string): string {
  try {
    const stored = localStorage.getItem(TZ_PREF_KEY)
    if (stored) return stored
  } catch {
    // Ignore storage errors.
  }
  return profileZoneinfo?.trim() || 'local'
}

export function setTimezonePref(value: string): void {
  try {
    if (!value || value === 'local') localStorage.removeItem(TZ_PREF_KEY)
    else localStorage.setItem(TZ_PREF_KEY, value)
  } catch {
    // Ignore storage errors.
  }
}

export function activeTimezone(profileZoneinfo?: string): string {
  const pref = getTimezonePref(profileZoneinfo)
  return !pref || pref === 'local' ? detectedBrowserTimezone() : pref
}

export function activeTimezoneShort(tz = activeTimezone()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(new Date())
    const found = parts.find((p) => p.type === 'timeZoneName')?.value
    if (found) return found
  } catch {
    // Fall through.
  }
  return tz
}

export function formatUTCISO(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString()
}

export function formatDateTime(value: string | Date, tz = activeTimezone()): string {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: tz,
      timeZoneName: 'short',
    }).format(d)
  } catch {
    return d.toLocaleString()
  }
}

export function timezoneOptions(current?: string): string[] {
  let zones = COMMON_TIMEZONES
  try {
    const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.(
      'timeZone',
    )
    if (Array.isArray(supported) && supported.length > 0) {
      zones = Array.from(new Set([...COMMON_TIMEZONES, ...supported]))
    }
  } catch {
    // Ignore unsupported Intl.supportedValuesOf.
  }
  if (current && !zones.includes(current)) {
    return [current, ...zones]
  }
  return zones
}
