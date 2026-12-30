export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export function safeGetStorage(key: string, storage?: StorageLike | null): string | null {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage
    return store?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function safeSetStorage(key: string, value: string, storage?: StorageLike | null): void {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage
    store?.setItem(key, value)
  } catch {
    // Ignore storage errors in restricted/private browser contexts.
  }
}

// Share the theme cookie across klock.id and production *.klock.id hosts only;
// keep staging (stg.klock.id, *-stg.klock.id), localhost, and self-hosted domains host-only.
export function themeCookieDomain(hostname: string): string {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, '')
  if (host === 'klock.id') return '; domain=.klock.id'
  if (host.endsWith('.klock.id')) {
    const sub = host.slice(0, -'.klock.id'.length)
    const labels = sub.split('.')
    if (labels.every((label) => label && label !== 'stg' && !label.endsWith('-stg'))) {
      return '; domain=.klock.id'
    }
  }
  return ''
}

export function csrfCookieName(tenantSlug: string): string {
  return `__Host-klk_csrf_${tenantSlug || 'default'}`
}

export function readCookieValue(cookieHeader: string, name: string): string {
  const prefix = `${name}=`
  const match = cookieHeader.split(/;\s*/).find((c) => c.startsWith(prefix))
  if (!match) return ''
  try {
    return decodeURIComponent(match.slice(prefix.length))
  } catch {
    return ''
  }
}

export function safeDecodeSegment(raw: string): string {
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return ''
  }
}

export function buildSafeSsoHref(startUrl: string, tenantBase: string, returnTo: string): string {
  const trimmed = startUrl.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return ''
  }
  const prefixed =
    tenantBase && !trimmed.startsWith('/t/') && !trimmed.startsWith(`${tenantBase}/`)
      ? `${tenantBase}${trimmed}`
      : trimmed
  return `${prefixed}${prefixed.includes('?') ? '&' : '?'}return_to=${encodeURIComponent(returnTo)}`
}

export function resolveAdminRoleNames(
  roles: ReadonlyArray<{ name: string; permissions?: ReadonlyArray<string> }>,
): string[] {
  const byPermission = roles
    .filter((r) => r.permissions?.includes('klock.admin'))
    .map((r) => r.name)
  if (byPermission.length > 0) return byPermission
  const fallback = roles.find(
    (r) => r.name === 'Klock administrator' || r.name === 'klock.admin' || r.name === 'admin',
  )
  return fallback ? [fallback.name] : []
}

const BLOCKED_LOGIN_CSS_CONSTRUCTS = [
  '@import',
  'url(',
  '-webkit-image-set(',
  'image-set(',
  'expression(',
  '-moz-binding',
  'behavior:',
  '</style',
  '<script',
  '<',
  '>',
  '\\',
  '/*',
] as const

export function validateLoginCSS(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  if (value.length > 4000) return 'Login CSS must be 4000 characters or fewer.'
  const lower = value.toLowerCase()
  for (const blocked of BLOCKED_LOGIN_CSS_CONSTRUCTS) {
    if (lower.includes(blocked)) return `Disallowed CSS construct: ${blocked}`
  }
  let depth = 0
  for (const ch of value) {
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth < 0) return 'Login CSS has unbalanced braces.'
    }
  }
  return depth === 0 ? '' : 'Login CSS has unbalanced braces.'
}

export type NotificationTemplateMap = Record<string, { subject?: string; body?: string }>

export function mergeNotificationTemplates(
  initial: NotificationTemplateMap | undefined,
  edited: NotificationTemplateMap,
  exposedKeys: ReadonlyArray<string>,
): NotificationTemplateMap {
  const merged: NotificationTemplateMap = { ...(initial ?? {}) }
  for (const key of exposedKeys) {
    const next = edited[key]
    if (next && (next.subject || next.body)) {
      merged[key] = next
    } else {
      delete merged[key]
    }
  }
  return merged
}
