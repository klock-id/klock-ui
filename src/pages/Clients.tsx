import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import {
  AppWindow,
  ArrowLeft,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  ImagePlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import { api, consoleBase, tenantBase, unwrap, useLoad } from '../api/client'
import { HostedSignIn } from '../components/HostedSignIn'
import type { components } from '../api/schema'
import { resolveAdminRoleNames, validateLoginCSS } from '../lib/console'
import {
  ACCESS_POLICIES,
  DeleteSamlAppDialog,
  IdpMetadataCard,
  MetadataRow,
  NAME_ID_FORMATS,
  SamlAppDetail,
  SamlAttributeEditor,
  accessPolicyLabel,
  type AdminSAMLApp,
  type AdminSAMLAppsResponse,
  type AttrRow,
  type SAMLAppInput,
} from './SamlApps'
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  Empty,
  Field,
  Input,
  Loading,
  Secret,
  Select,
  Textarea,
  cn,
} from '../components/ui'

type Client = components['schemas']['AdminClient']
type ClientScope = components['schemas']['AdminClientScope']
type TokenPreviewResponse = components['schemas']['TokenPreviewResponse']
type ClientScopeAssignment = 'default' | 'optional' | 'unassigned'
type Action =
  | { kind: 'client'; client?: Client }
  | { kind: 'app'; client: Client }
  | { kind: 'rotate' | 'delete'; client: Client }

const titles = {
  client: 'Register OAuth client',
  app: 'Branding & My Apps',
  rotate: 'Rotate client secret',
  delete: 'Delete OAuth client',
}

type TokenMethod = components['schemas']['TokenEndpointAuthMethod']
type PresetKey = 'web' | 'spa' | 'native' | 'm2m' | 'custom'
const KNOWN_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const
const SCOPE_DESCRIPTIONS: Record<(typeof KNOWN_SCOPES)[number], string> = {
  openid: 'Required for OpenID Connect; issues an ID token with the subject identifier.',
  profile: 'Basic profile claims such as name, preferred username, and picture.',
  email: 'Email address and email verification status.',
  offline_access: 'Refresh tokens for long-lived access without user interaction.',
}
const BUILTIN_SCOPE_FALLBACKS: Pick<ClientScope, 'name' | 'protocol' | 'description'>[] =
  KNOWN_SCOPES.map((name) => ({
    name,
    protocol: 'openid-connect',
    description: SCOPE_DESCRIPTIONS[name],
  }))
type ClientDetailTab = 'settings' | 'credentials' | 'access' | 'branding' | 'tokens' | 'sessions'
const CLIENT_DETAIL_TABS: readonly (readonly [ClientDetailTab, string])[] = [
  ['settings', 'Settings'],
  ['credentials', 'Credentials'],
  ['access', 'Access & My Apps'],
  ['branding', 'Branding'],
  ['tokens', 'Tokens & Scopes'],
  ['sessions', 'Sessions & Activity'],
]
const TOKEN_METHODS: { value: TokenMethod; label: string; short: string }[] = [
  { value: 'client_secret_basic', label: 'Basic Header (Recommended)', short: 'Basic auth' },
  { value: 'client_secret_post', label: 'POST Body', short: 'POST secret' },
  { value: 'client_secret_both', label: 'Basic or POST', short: 'Basic or POST' },
  { value: 'private_key_jwt', label: 'Private Key JWT (RFC 7523)', short: 'Private Key JWT' },
  { value: 'none', label: 'None (Public clients only)', short: 'No secret' },
]
const CLIENT_PRESETS: Record<
  PresetKey,
  {
    title: string
    subtitle: string
    detail: string
    confidential: boolean
    method: TokenMethod
    grants: string[]
    requirePkce: boolean
    scopes: string[]
    redirectPlaceholder: string
  }
> = {
  web: {
    title: 'Web Application',
    subtitle: 'Server / BFF',
    detail: 'Confidential · PKCE S256 · Basic auth',
    confidential: true,
    method: 'client_secret_basic',
    grants: ['authorization_code', 'refresh_token'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    redirectPlaceholder: 'https://app.example.com/callback',
  },
  spa: {
    title: 'Single-Page App (SPA)',
    subtitle: 'Browser',
    detail: 'Public · PKCE S256 · No secret',
    confidential: false,
    method: 'none',
    grants: ['authorization_code', 'refresh_token'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    redirectPlaceholder: 'https://app.example.com/callback',
  },
  native: {
    title: 'Native / Mobile App',
    subtitle: 'iOS, Android, CLI',
    detail: 'Public · PKCE S256 · Loopback/app URI',
    confidential: false,
    method: 'none',
    grants: ['authorization_code', 'refresh_token'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    redirectPlaceholder: 'http://127.0.0.1:8080/callback',
  },
  m2m: {
    title: 'Machine-to-Machine',
    subtitle: 'Service Account',
    detail: 'Confidential · Client credentials',
    confidential: true,
    method: 'client_secret_basic',
    grants: ['client_credentials'],
    requirePkce: false,
    scopes: [],
    redirectPlaceholder: 'https://app.example.com/callback',
  },
  custom: {
    title: 'Custom OIDC Client',
    subtitle: 'Manual configuration',
    detail: 'Unlock all valid combinations',
    confidential: true,
    method: 'client_secret_basic',
    grants: ['authorization_code', 'refresh_token', 'client_credentials'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    redirectPlaceholder: 'https://app.example.com/callback',
  },
}

const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k', 'oth'] as const

function validateJwksJson(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return 'Invalid JSON in Inline Public JWKS.'
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'JWKS JSON must be an object with a "keys" array.'
  }
  const keys = (parsed as { keys?: unknown }).keys
  if (!Array.isArray(keys) || keys.length === 0) {
    return 'JWKS JSON must contain a non-empty "keys" array.'
  }
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]
    if (!key || typeof key !== 'object' || Array.isArray(key)) {
      return `Key #${i + 1} must be a JWK object.`
    }
    const rec = key as Record<string, unknown>
    if (typeof rec.kid !== 'string' || !rec.kid.trim()) {
      return `Key #${i + 1} must include a non-empty "kid".`
    }
    for (const priv of PRIVATE_JWK_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rec, priv) && rec[priv] !== undefined) {
        return `Key "${rec.kid}" contains private key field "${priv}". Only public JWKs are allowed.`
      }
    }
  }
  return ''
}

function validateJwksConfig(tokenMethod: TokenMethod, jwksUri: string, jwksJson: string): string {
  const uri = jwksUri.trim()
  const json = jwksJson.trim()
  if (uri) {
    const uriProblem = clientRedirectProblem(uri)
    if (uriProblem) return `JWKS URI: ${uriProblem}`
  }
  if (json) {
    const jsonProblem = validateJwksJson(json)
    if (jsonProblem) return jsonProblem
  }
  if (tokenMethod === 'private_key_jwt' && !uri && !json) {
    return 'Provide a JWKS URI or Inline Public JWKS JSON for private_key_jwt authentication.'
  }
  return ''
}

function formatDurationShort(seconds: number) {
  if (!seconds || seconds <= 0) return ''
  if (seconds % 86400 === 0) return `${seconds / 86400}d`
  if (seconds % 3600 === 0) return `${seconds / 3600}h`
  if (seconds % 60 === 0) return `${seconds / 60}m`
  return `${seconds}s`
}

function buildPostureSummary(opts: {
  confidential: boolean
  requirePkce: boolean
  code: boolean
  refresh: boolean
  credentials: boolean
  tokenMethod: TokenMethod
  requireDpop?: boolean
}) {
  const parts: string[] = [opts.confidential ? 'Confidential' : 'Public']
  if (opts.code) {
    parts.push(!opts.confidential || opts.requirePkce ? 'PKCE S256' : 'PKCE Optional')
  }
  const flows = [
    ...(opts.code ? ['Standard flow'] : []),
    ...(opts.refresh ? ['Refresh tokens'] : []),
    ...(opts.credentials ? ['Client credentials'] : []),
  ]
  parts.push(flows.length ? flows.join(' + ') : 'No flows selected')
  const methodInfo = TOKEN_METHODS.find((m) => m.value === (opts.confidential ? opts.tokenMethod : 'none'))
  parts.push(methodInfo?.short ?? (opts.confidential ? opts.tokenMethod : 'No secret'))
  if (opts.requireDpop) parts.push('DPoP')
  return parts.join(' · ')
}

function slugifyClientId(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

function clientRedirectProblem(raw: string) {
  const uri = raw.trim()
  if (!uri) return 'Enter a redirect URI.'
  if (/\s/.test(uri)) return 'Whitespace is not allowed in a URI.'
  if (uri.includes('\\')) return 'Backslashes are not allowed in a URI.'
  if (uri.includes('*')) return 'Wildcards are not allowed.'
  if (uri.includes('#')) return 'Fragments are not allowed.'
  let parsed: URL
  try {
    parsed = new URL(uri)
  } catch {
    return 'Enter a valid absolute URL.'
  }
  if (parsed.username || parsed.password) return 'Credentials are not allowed in a URI.'
  const host = parsed.hostname
  const loopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback))) {
    return 'Use https:// or loopback http:// (localhost, 127.0.0.1, [::1]).'
  }
  for (const reserved of ['code', 'state', 'error', 'iss']) {
    if (parsed.searchParams.has(reserved)) {
      return `Reserved OAuth query parameter "${reserved}" is not allowed.`
    }
  }
  return ''
}

function readUriLines(value: string) {
  return value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function clientOriginProblem(raw: string) {
  if (!raw) return 'Enter a valid HTTPS or loopback http:// origin.'
  if (raw.length > 2048 || /[\s\\*#?]/.test(raw)) {
    return 'Specify an exact origin without paths, wildcards, query strings, or fragments.'
  }
  try {
    const url = new URL(raw)
    if (!url.hostname || url.username || url.password || raw !== `${url.protocol}//${url.host}`) {
      return 'Specify an exact origin like https://app.example.com (no trailing slash or path).'
    }
    if (url.protocol === 'https:') return ''
    if (url.protocol !== 'http:') return 'Use https:// (or http://localhost / loopback for local dev).'
    if (
      url.hostname === 'localhost' ||
      url.hostname === '::1' ||
      url.hostname === '[::1]' ||
      /^127(?:\.\d+){3}$/.test(url.hostname)
    ) {
      return ''
    }
    return 'HTTP origins are restricted to localhost or loopback addresses.'
  } catch {
    return 'Enter a valid origin like https://app.example.com.'
  }
}

function validateUriText(value: string, required: boolean, enforceRequired: boolean) {
  const uris = readUriLines(value)
  const errors: string[] = []
  if (required && enforceRequired && uris.length === 0) {
    errors.push('Add at least one redirect URI for the Authorization Code flow.')
  }
  uris.forEach((uri, index) => {
    const problem = clientRedirectProblem(uri)
    if (problem) errors.push(`Line ${index + 1}: ${problem}`)
  })
  return errors.join(' ')
}

function validLaunchURL(raw: string) {
  const value = raw.trim()
  if (!value || value.length > 2048 || /[\s\\*#]/.test(value)) return false
  try {
    const url = new URL(value)
    if (!url.hostname || url.username || url.password || url.hash) return false
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    return (
      url.hostname === 'localhost' ||
      url.hostname === '::1' ||
      url.hostname === '[::1]' ||
      /^127(?:\.\d+){3}$/.test(url.hostname)
    )
  } catch {
    return false
  }
}

const APP_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
const CANONICAL_LOGO = /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/

function safeLogo(value: string | undefined) {
  const logo = String(value ?? '').trim()
  if (!logo) return ''
  if (logo.length <= 132000 && CANONICAL_LOGO.test(logo)) return logo
  if (logo.length > 2048 || /[\s\\*#]/.test(logo)) return ''
  try {
    const parsed = new URL(logo)
    const isHttps = parsed.protocol === 'https:'
    const isLoopback = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    return (isHttps || isLoopback) && parsed.hostname && !parsed.username && !parsed.password && !parsed.hash ? parsed.href : ''
  } catch {
    return ''
  }
}
const APP_ICON_PRESETS = [
  { id: 'portal', label: 'Portal', bg: '#ede9fe', fg: '#5039f6', path: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { id: 'dashboard', label: 'Dashboard', bg: '#e0f2fe', fg: '#0369a1', path: 'M3 13h4v8H3zM10 9h4v12h-4zM17 4h4v17h-4z' },
  { id: 'docs', label: 'Docs', bg: '#dcfce7', fg: '#15803d', path: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8M8 17h6' },
  { id: 'analytics', label: 'Analytics', bg: '#fef3c7', fg: '#b45309', path: 'M3 3v18h18M7 15l4-4 4 3 5-6' },
  { id: 'billing', label: 'Billing', bg: '#fce7f3', fg: '#be185d', path: 'M2 7h20v12H2zM2 11h20M6 15h4' },
  { id: 'code', label: 'Developer', bg: '#e2e8f0', fg: '#1e293b', path: 'm8 8-5 4 5 4M16 8l5 4-5 4M13 5l-2 14' },
  { id: 'chat', label: 'Messaging', bg: '#e0e7ff', fg: '#4338ca', path: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1.4-4.7A8 8 0 1 1 21 12Z' },
  { id: 'support', label: 'Support', bg: '#ffedd5', fg: '#c2410c', path: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.9 4.9l4.3 4.3M14.8 14.8l4.3 4.3M19.1 4.9l-4.3 4.3M9.2 14.8l-4.3 4.3' },
  { id: 'cloud', label: 'Cloud', bg: '#ccfbf1', fg: '#0f766e', path: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.1 8.6 4.5 4.5 0 0 0 7 18Z' },
  { id: 'security', label: 'Security', bg: '#fee2e2', fg: '#b91c1c', path: 'M12 2 4 5v6c0 5.2 3.4 9.7 8 11 4.6-1.3 8-5.8 8-11V5l-8-3Z' },
]

function renderPresetLogoPNG(preset: (typeof APP_ICON_PRESETS)[number]) {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create a logo preview.')
  ctx.fillStyle = preset.bg
  ctx.fillRect(0, 0, size, size)
  ctx.save()
  const scale = 2.6
  const offset = (size - 24 * scale) / 2
  ctx.translate(offset, offset)
  ctx.scale(scale, scale)
  ctx.strokeStyle = preset.fg
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke(new Path2D(preset.path))
  ctx.restore()
  return canvas.toDataURL('image/png')
}

function trimTransparentCanvas(canvas: HTMLCanvasElement) {
  const w = canvas.width
  const h = canvas.height
  if (!w || !h) return canvas
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const data = ctx.getImageData(0, 0, w, h).data
  let minX = w
  let minY = h
  let maxX = 0
  let maxY = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x
        if (x + 1 > maxX) maxX = x + 1
        if (y < minY) minY = y
        if (y + 1 > maxY) maxY = y + 1
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return canvas
  if (minX === 0 && minY === 0 && maxX === w && maxY === h) return canvas
  const cw = maxX - minX
  const ch = maxY - minY
  const pad = cw < 8 && ch < 8 ? 0 : 2
  const out = document.createElement('canvas')
  out.width = cw + pad * 2
  out.height = ch + pad * 2
  out.getContext('2d')?.drawImage(canvas, minX, minY, cw, ch, pad, pad, cw, ch)
  return out
}

function scaleCanvasToEdge(canvas: HTMLCanvasElement, edge: number) {
  const maxSide = Math.max(canvas.width, canvas.height)
  if (!maxSide || maxSide <= edge) return canvas
  const scale = edge / maxSide
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(canvas.width * scale))
  out.height = Math.max(1, Math.round(canvas.height * scale))
  out.getContext('2d')?.drawImage(canvas, 0, 0, out.width, out.height)
  return out
}

function drawToLogoCanvas(source: CanvasImageSource, width: number, height: number, maxEdge: number) {
  const maxSide = Math.max(width, height)
  if (!maxSide) throw new Error('Could not read image dimensions.')
  const scale = maxSide < 64 ? maxEdge / maxSide : Math.min(1, maxEdge / maxSide)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function readFileDataURL(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read logo file.'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode logo image.'))
    img.src = src
  })
}

async function logoForFile(file: File) {
  if (!APP_LOGO_TYPES.includes(file.type) || file.size > 2 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, WebP or SVG up to 2 MB.')
  }
  const edge = 256
  const workEdge = 512
  let canvas: HTMLCanvasElement
  if (file.type === 'image/svg+xml') {
    const img = await loadImage(await readFileDataURL(file))
    const width = img.naturalWidth || edge
    const height = img.naturalHeight || edge
    canvas = drawToLogoCanvas(img, width, height, workEdge)
  } else {
    const bitmap = await createImageBitmap(file)
    try {
      canvas = drawToLogoCanvas(bitmap, bitmap.width, bitmap.height, workEdge)
    } finally {
      bitmap.close()
    }
  }
  return scaleCanvasToEdge(trimTransparentCanvas(canvas), edge).toDataURL('image/png')
}

const attemptedAutoIconFetches = new Set<string>()

function autoIconFetchCandidates(client: Client, launchUrl: string) {
  const seen = new Set<string>()
  const out: string[] = []
  const addUrl = (raw: string | undefined, originOnly = false) => {
    if (out.length >= 3) return
    const trimmed = (raw ?? '').trim()
    if (!trimmed || trimmed.includes('*')) return
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:') return
      const candidate = originOnly ? parsed.origin : parsed.toString()
      if (!seen.has(candidate)) {
        seen.add(candidate)
        out.push(candidate)
      }
    } catch {
      // Ignore invalid URLs.
    }
  }
  addUrl(launchUrl)
  addUrl(client.homeUrl)
  addUrl(client.rootUrl)
  for (const redir of client.redirectUris ?? []) addUrl(redir, true)
  return out
}

function clientIconFetchCandidates(client: Client, launchUrl: string, overrideUrl: string) {
  const seen = new Set<string>()
  const out: string[] = []
  const addUrl = (raw: string | undefined, originOnly = false) => {
    const trimmed = (raw ?? '').trim()
    if (!trimmed || trimmed.includes('*')) return
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:') return
      const candidate = originOnly ? parsed.origin : parsed.toString()
      if (!seen.has(candidate)) {
        seen.add(candidate)
        out.push(candidate)
      }
    } catch {
      // Ignore invalid URLs.
    }
  }

  addUrl(overrideUrl)
  addUrl(launchUrl)
  addUrl(client.homeUrl)
  addUrl(client.rootUrl)
  for (const origin of client.webOrigins ?? []) addUrl(origin)
  for (const redir of client.redirectUris ?? []) addUrl(redir, true)
  for (const postLogout of client.postLogoutRedirectUris ?? []) addUrl(postLogout, true)
  addUrl(client.adminUrl)
  return out
}

function ClientAppFields({
  client,
  onLogoSaved,
  onDirtyChange,
}: {
  client: Client
  onLogoSaved?: () => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const interactive = client.grantTypes.includes('authorization_code')
  const rolesLoad = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const usersLoad = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))
  const fileRef = useRef<HTMLInputElement>(null)
  const menuWrapRef = useRef<HTMLDivElement>(null)
  const [description, setDescription] = useState(client.description ?? '')
  const [launchUrl, setLaunchUrl] = useState(client.launchUrl || client.homeUrl || client.rootUrl || '')
  const [iconSourceUrl, setIconSourceUrl] = useState('')
  const [logo, setLogo] = useState(() => safeLogo(client.logo))
  const manualOverrideRef = useRef(Boolean(safeLogo(client.logo)))
  const autoFetchAbortRef = useRef<AbortController | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [showFetchInput, setShowFetchInput] = useState(false)
  const [published, setPublished] = useState(Boolean(client.published))
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(() => new Set(client.roles ?? []))
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(() => new Set(client.userIds ?? []))
  const [status, setStatus] = useState('')
  const [statusError, setStatusError] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [uploading, setUploading] = useState(false)
  const buildAppSnapshot = (values: {
    description: string
    launchUrl: string
    published: boolean
    logo: string
    roles: Iterable<string>
    userIds: Iterable<string>
  }) =>
    JSON.stringify({
      description: values.description.trim(),
      launchUrl: interactive ? values.launchUrl.trim() : '',
      published: interactive && values.published,
      logo: values.logo,
      roles: interactive ? Array.from(values.roles).sort() : [],
      userIds: interactive ? Array.from(values.userIds).sort() : [],
    })
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    buildAppSnapshot({
      description: client.description ?? '',
      launchUrl: client.launchUrl || client.homeUrl || client.rootUrl || '',
      published: Boolean(client.published),
      logo: safeLogo(client.logo),
      roles: client.roles ?? [],
      userIds: client.userIds ?? [],
    }),
  )

  useEffect(() => {
    setSavedSnapshot(
      buildAppSnapshot({
        description: client.description ?? '',
        launchUrl: client.launchUrl || client.homeUrl || client.rootUrl || '',
        published: Boolean(client.published),
        logo: safeLogo(client.logo),
        roles: client.roles ?? [],
        userIds: client.userIds ?? [],
      }),
    )
  }, [client])

  useEffect(() => {
    const currentSnapshot = buildAppSnapshot({
      description,
      launchUrl,
      published,
      logo,
      roles: selectedRoles,
      userIds: selectedUsers,
    })
    onDirtyChange?.(currentSnapshot !== savedSnapshot)
  }, [description, launchUrl, published, logo, selectedRoles, selectedUsers, savedSnapshot, onDirtyChange])

  function cancelAutoFetch() {
    autoFetchAbortRef.current?.abort()
    autoFetchAbortRef.current = null
  }

  function applyLogo(next: string, manual = true) {
    if (manual) {
      manualOverrideRef.current = true
      cancelAutoFetch()
    }
    setLogo(next)
  }

  async function persistLogo(nextLogo: string, successText: string) {
    try {
      const saved = await unwrap(
        api.PUT('/api/v1/admin/clients/{id}/app', {
          params: { path: { id: client.id } },
          body: {
            description: description.trim(),
            logo: nextLogo,
            launchUrl: interactive ? launchUrl.trim() : '',
            published: interactive && published,
            roles: interactive ? Array.from(selectedRoles) : [],
            userIds: interactive ? Array.from(selectedUsers) : [],
          },
        }),
      )
      const persistedLogo = saved && typeof saved.logo === 'string' ? safeLogo(saved.logo) : nextLogo
      if (saved && typeof saved.logo === 'string') {
        setLogo(persistedLogo)
      }
      setSavedSnapshot(
        buildAppSnapshot({
          description,
          launchUrl,
          published,
          logo: persistedLogo,
          roles: selectedRoles,
          userIds: selectedUsers,
        }),
      )
      setLogoMessage(successText)
      onLogoSaved?.()
    } catch {
      setLogoMessage('Icon loaded. Save My Apps settings to apply.')
    }
  }

  useEffect(() => {
    if (!menuOpen) return
    function onDocClick(event: MouseEvent) {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!interactive || logo || manualOverrideRef.current) return
    const candidates = autoIconFetchCandidates(client, launchUrl)
    if (candidates.length === 0) return
    const attemptKey = `${client.id}|${candidates.join('|')}`
    if (attemptedAutoIconFetches.has(attemptKey)) return
    attemptedAutoIconFetches.add(attemptKey)

    const controller = new AbortController()
    autoFetchAbortRef.current = controller
    let cancelled = false
    setFetching(true)

    void (async () => {
      try {
        for (const target of candidates) {
          if (cancelled || controller.signal.aborted || manualOverrideRef.current) return
          try {
            const result = await unwrap(
              api.POST('/api/v1/admin/apps/fetch-icon', {
                body: { url: target },
                signal: controller.signal,
              }),
            )
            if (cancelled || controller.signal.aborted || manualOverrideRef.current) return
            const fetchedLogo = safeLogo(result.logo)
            if (fetchedLogo) {
              applyLogo(fetchedLogo, false)
              await persistLogo(fetchedLogo, `Icon loaded from ${result.sourceUrl || target} and saved.`)
              return
            }
          } catch {
            // Try next candidate silently during auto-fetch.
          }
        }
      } finally {
        if (autoFetchAbortRef.current === controller) {
          autoFetchAbortRef.current = null
          if (!cancelled) setFetching(false)
        }
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [client.id, client.homeUrl, client.rootUrl, interactive, launchUrl])

  function setLogoMessage(message: string, error = false) {
    setStatus(message)
    setStatusError(error)
  }

  function toggleSet(setter: typeof setSelectedRoles, value: string) {
    setter((current) => {
      const next = new Set(current)
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return next
    })
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return
    setUploading(true)
    setLogoMessage('')
    try {
      const nextLogo = await logoForFile(file)
      applyLogo(nextLogo, true)
      await persistLogo(nextLogo, 'Logo uploaded and saved.')
    } catch (error) {
      setLogoMessage(error instanceof Error ? error.message : 'Could not read logo file.', true)
    } finally {
      setUploading(false)
    }
  }

  async function fetchIcon() {
    const candidates = clientIconFetchCandidates(client, launchUrl, iconSourceUrl)
    if (candidates.length === 0) {
      setLogoMessage('Enter an HTTPS icon URL, sign-in initiation URL, or configure an HTTPS URL in Access settings first.', true)
      return
    }
    cancelAutoFetch()
    setFetching(true)
    setLogoMessage('')
    let lastError = 'Could not fetch an icon.'
    try {
      for (const target of candidates) {
        try {
          const result = await unwrap(
            api.POST('/api/v1/admin/apps/fetch-icon', { body: { url: target } }),
          )
          const fetchedLogo = safeLogo(result.logo)
          if (fetchedLogo) {
            applyLogo(fetchedLogo, true)
            setMenuOpen(false)
            await persistLogo(fetchedLogo, `Icon loaded from ${result.sourceUrl || target} and saved.`)
            return
          }
          if (result.logo) {
            lastError = 'The fetched icon was not a valid PNG. Try another URL or upload a logo.'
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : 'Could not fetch an icon.'
        }
      }
      setLogoMessage(lastError, true)
    } finally {
      setFetching(false)
    }
  }

  return (
    <div className="stack">
      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Application logo</legend>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void chooseFile(file)
          }}
        />
        <div className="flex flex-wrap items-start gap-4">
          <div ref={menuWrapRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Change application logo"
              onClick={() => setMenuOpen((open) => !open)}
              className="group relative flex min-w-36 items-center gap-3 rounded-xl border bg-muted/30 p-3 text-left transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex h-14 max-w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-card px-1">
                {logo ? (
                  <img src={logo} alt="" className="max-h-14 max-w-full object-contain" />
                ) : (
                  <AppWindow size={24} className="text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate font-medium">{client.name}</p>
                <p className="muted truncate">{client.clientId}</p>
              </div>
              <span
                className={`absolute top-1.5 right-1.5 rounded-full border bg-background/90 px-2 py-0.5 text-[10px] font-medium transition ${
                  fetching || menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                }`}
              >
                {fetching ? 'Fetching…' : uploading ? 'Reading…' : 'Change logo'}
              </span>
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute top-full left-0 z-30 mt-2 flex w-64 flex-col gap-1 rounded-xl border bg-popover p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploading}
                  onClick={() => {
                    setMenuOpen(false)
                    fileRef.current?.click()
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted"
                >
                  <Upload size={14} /> Upload logo
                </button>
                {interactive && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setShowFetchInput((open) => !open)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted"
                    >
                      <ImagePlus size={14} /> Fetch from URL
                    </button>
                    {showFetchInput && (
                      <div className="flex items-center gap-1.5 px-1.5 pb-1.5">
                        <Input
                          type="url"
                          value={iconSourceUrl}
                          disabled={fetching}
                          onChange={(event) => setIconSourceUrl(event.target.value)}
                          placeholder="https://example.com"
                          aria-label="Website or image URL to fetch logo from"
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={fetching}
                          onClick={() => void fetchIcon()}
                        >
                          {fetching ? '…' : 'Fetch'}
                        </Button>
                      </div>
                    )}
                  </>
                )}
                {logo && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      applyLogo('', true)
                      setMenuOpen(false)
                      void persistLogo('', 'Logo removed.')
                    }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm text-destructive hover:bg-muted"
                  >
                    Remove logo
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="min-w-52 flex-1">
            <p className="muted mb-2">Or choose a preset icon:</p>
            <div className="flex flex-wrap gap-2">
              {APP_ICON_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  aria-label={`Use ${preset.label} preset icon`}
                  onClick={() => {
                    setMenuOpen(false)
                    setLogoMessage('')
                    try {
                      const nextLogo = renderPresetLogoPNG(preset)
                      applyLogo(nextLogo, true)
                      void persistLogo(nextLogo, 'Preset logo saved.')
                    } catch (error) {
                      setLogoMessage(error instanceof Error ? error.message : 'Could not apply preset icon.', true)
                    }
                  }}
                  className="flex size-9 items-center justify-center rounded-lg border"
                  style={{ background: preset.bg, color: preset.fg }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={preset.path} />
                  </svg>
                </button>
              ))}
            </div>
          </div>
        </div>
        <input type="hidden" name="logo" value={logo} />
        {status && (
          <p role="status" className={statusError ? 'text-xs text-destructive' : 'muted'}>
            {status}
          </p>
        )}
        <Field label="Description" hint="Shown on the My Apps tile. Up to 240 characters.">
          <Textarea
            name="description"
            rows={2}
            maxLength={240}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Customer portal for support and billing."
          />
        </Field>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Publishing</legend>
        {!interactive && (
          <Alert>Only authorization code applications can appear in My Apps.</Alert>
        )}
        <Field
          label="Sign-in initiation URL"
          hint="HTTPS URL, or loopback HTTP for local development. Opened when a user clicks the tile."
        >
          <Input
            name="launchUrl"
            type="url"
            value={launchUrl}
            disabled={!interactive}
            onChange={(event) => setLaunchUrl(event.target.value)}
            placeholder="https://app.example.com/login"
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="published"
            checked={published}
            disabled={!interactive}
            onChange={(event) => setPublished(event.target.checked)}
          />
          Publish to My Apps
        </label>
        {published && !launchUrl.trim() && (
          <p role="alert" className="text-xs text-destructive">
            Enter a sign-in initiation URL before publishing.
          </p>
        )}
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Visibility</legend>
        <p className="muted">
          Leave both lists empty to show this app to every authenticated user in the tenant.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid content-start gap-2 rounded-lg border p-3">
            <span className="text-xs font-medium">Roles</span>
            {rolesLoad.error ? (
              <Alert>{rolesLoad.error}</Alert>
            ) : rolesLoad.loading ? (
              <Loading />
            ) : rolesLoad.data?.length ? (
              <div className="grid max-h-36 gap-1 overflow-auto text-sm">
                {rolesLoad.data.map((role) => (
                  <label key={role.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedRoles.has(role.name)}
                      onChange={() => toggleSet(setSelectedRoles, role.name)}
                    />
                    {role.name}
                  </label>
                ))}
              </div>
            ) : (
              <span className="muted">No roles defined yet.</span>
            )}
          </div>
          <div className="grid content-start gap-2 rounded-lg border p-3">
            <span className="text-xs font-medium">Users</span>
            {usersLoad.error ? (
              <Alert>{usersLoad.error}</Alert>
            ) : usersLoad.loading ? (
              <Loading />
            ) : usersLoad.data?.length ? (
              <div className="grid max-h-36 gap-1 overflow-auto text-sm">
                {usersLoad.data.map((user) => (
                  <label key={user.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedUsers.has(user.id)}
                      onChange={() => toggleSet(setSelectedUsers, user.id)}
                    />
                    <span className="truncate">{user.email}</span>
                  </label>
                ))}
              </div>
            ) : (
              <span className="muted">No users yet.</span>
            )}
          </div>
        </div>
        {[...selectedRoles].map((role) => (
          <input key={`role-${role}`} type="hidden" name="appRole" value={role} />
        ))}
        {[...selectedUsers].map((id) => (
          <input key={`user-${id}`} type="hidden" name="appUser" value={id} />
        ))}
      </fieldset>
    </div>
  )
}

function ClientCreateFields({
  preset,
  onPresetChange,
}: {
  preset: PresetKey
  onPresetChange: (preset: PresetKey) => void
}) {
  const chosen = CLIENT_PRESETS[preset]
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientIdTouched, setClientIdTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [redirectUri, setRedirectUri] = useState('')
  const [confidential, setConfidential] = useState(chosen.confidential)
  const [tokenMethod, setTokenMethod] = useState<TokenMethod>(chosen.method)
  const [requirePkce, setRequirePkce] = useState(chosen.requirePkce)
  const [code, setCode] = useState(chosen.grants.includes('authorization_code'))
  const [refresh, setRefresh] = useState(chosen.grants.includes('refresh_token'))
  const [credentials, setCredentials] = useState(chosen.grants.includes('client_credentials'))
  const [requireDpop, setRequireDpop] = useState(false)
  const [jwksUri, setJwksUri] = useState('')
  const [jwksJson, setJwksJson] = useState('')
  const [scopeChecked, setScopeChecked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(KNOWN_SCOPES.map((scope) => [scope, chosen.scopes.includes(scope)])),
  )
  const [customScopes, setCustomScopes] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(preset === 'custom')

  function selectPreset(key: PresetKey) {
    const next = CLIENT_PRESETS[key]
    onPresetChange(key)
    setConfidential(next.confidential)
    setTokenMethod(next.method)
    setRequirePkce(next.requirePkce)
    setCode(next.grants.includes('authorization_code'))
    setRefresh(next.grants.includes('refresh_token'))
    setCredentials(next.grants.includes('client_credentials'))
    setScopeChecked(Object.fromEntries(KNOWN_SCOPES.map((scope) => [scope, next.scopes.includes(scope)])))
    setAdvancedOpen(key === 'custom')
  }

  function changeConfidential(next: boolean) {
    setConfidential(next)
    if (!next) {
      setTokenMethod('none')
      setRequirePkce(true)
      setCredentials(false)
      setCode(true)
    } else if (tokenMethod === 'none') {
      setTokenMethod('client_secret_basic')
    }
  }

  const posture = buildPostureSummary({
    confidential,
    requirePkce,
    code,
    refresh,
    credentials,
    tokenMethod,
    requireDpop,
  })
  const jwksJsonProblem = jwksJson.trim() ? validateJwksJson(jwksJson) : ''
  const jwksUriProblem = jwksUri.trim() ? clientRedirectProblem(jwksUri) : ''

  return (
    <div className="stack">
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Application type</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(CLIENT_PRESETS) as PresetKey[]).map((key) => {
            const option = CLIENT_PRESETS[key]
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectPreset(key)}
                className={cn(
                  'rounded-lg border bg-card p-3 text-left text-sm transition-colors hover:bg-muted',
                  preset === key && 'border-primary bg-primary/5',
                  key === 'custom' && 'sm:col-span-2',
                )}
              >
                <span className="block font-medium">{option.title}</span>
                <span className="muted block text-xs">{option.subtitle}</span>
                <span className="muted block text-xs">{option.detail}</span>
              </button>
            )
          })}
        </div>
        <div
          aria-live="polite"
          className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        >
          <span className="font-medium text-foreground">Posture:</span> {posture}
        </div>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">General settings</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Application name">
            <Input
              required
              name="name"
              value={name}
              autoFocus
              placeholder="Customer Portal"
              onChange={(event) => {
                const next = event.target.value
                setName(next)
                if (!clientIdTouched) setClientId(slugifyClientId(next))
              }}
            />
          </Field>
          <Field label="Client ID" hint="Auto-generated from the name until edited.">
            <div className="flex gap-2">
              <Input
                required
                name="clientId"
                value={clientId}
                onChange={(event) => {
                  setClientId(event.target.value)
                  setClientIdTouched(true)
                }}
                placeholder="customer-portal"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setClientId(`client-${Math.random().toString(36).slice(2, 10)}`)
                  setClientIdTouched(true)
                }}
              >
                Generate
              </Button>
            </div>
          </Field>
        </div>
        <Field label="Description" hint="Optional summary shown in My Apps and client settings (max 240 chars).">
          <Input
            name="description"
            value={description}
            maxLength={240}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Internal portal or customer dashboard"
          />
        </Field>
      </fieldset>

      {code && (
        <Field
          label="Valid redirect URI(s)"
          hint="Exact HTTPS or loopback http:// callback URL(s), one per line or comma-separated."
        >
          <Textarea
            required
            name="redirectUris"
            rows={2}
            className="min-h-16"
            value={redirectUri}
            onChange={(event) => setRedirectUri(event.target.value)}
            placeholder={chosen.redirectPlaceholder}
          />
        </Field>
      )}

      <details
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
        className="rounded-lg border bg-muted/20 p-3"
      >
        <summary className="cursor-pointer text-sm font-medium">
          Customize OAuth capabilities &amp; scopes
        </summary>
        <div className="stack mt-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="confidential"
              checked={confidential}
              onChange={(event) => changeConfidential(event.target.checked)}
            />
            Client authentication (confidential client)
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Token auth method">
              <Select
                name="tokenEndpointAuthMethod"
                value={confidential ? tokenMethod : 'none'}
                disabled={!confidential}
                onChange={(event) => setTokenMethod(event.target.value as TokenMethod)}
              >
                {TOKEN_METHODS.map((method) => (
                  <option
                    key={method.value}
                    value={method.value}
                    disabled={confidential && method.value === 'none'}
                  >
                    {method.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="PKCE method">
              <Select
                name="requirePkce"
                value={confidential ? (requirePkce ? 'S256' : '') : 'S256'}
                disabled={!confidential}
                onChange={(event) => setRequirePkce(event.target.value === 'S256')}
              >
                <option value="S256">S256 (Required)</option>
                <option value="">Not required (legacy confidential)</option>
              </Select>
            </Field>
          </div>

          {confidential && tokenMethod === 'private_key_jwt' && (
            <div className="grid gap-3 rounded-lg border bg-card p-3">
              <p className="text-xs font-medium">Client Public Keys (JWKS)</p>
              <Field
                label="JWKS URI"
                hint="HTTPS or loopback URL serving this client's public JWK Set."
              >
                <Input
                  name="jwksUri"
                  value={jwksUri}
                  onChange={(event) => setJwksUri(event.target.value)}
                  placeholder="https://app.example.com/.well-known/jwks.json"
                />
                {jwksUriProblem && (
                  <span role="alert" className="text-xs text-destructive">
                    {jwksUriProblem}
                  </span>
                )}
              </Field>
              <Field
                label="Inline Public JWKS JSON"
                hint="Alternative to JWKS URI. Must be a public JWK Set ({keys:[...]}) with kid; private key fields are rejected."
              >
                <Textarea
                  name="jwksJson"
                  rows={4}
                  className="font-mono text-xs"
                  value={jwksJson}
                  onChange={(event) => setJwksJson(event.target.value)}
                  placeholder={'{"keys":[{"kty":"RSA","kid":"key-1","use":"sig","alg":"RS256","n":"...","e":"AQAB"}]}'}
                />
                {jwksJsonProblem && (
                  <span role="alert" className="text-xs text-destructive">
                    {jwksJsonProblem}
                  </span>
                )}
              </Field>
            </div>
          )}

          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-1 font-medium">Authentication flow</legend>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="grant"
                value="authorization_code"
                checked={code}
                onChange={(event) => {
                  setCode(event.target.checked)
                  if (!event.target.checked) {
                    setRefresh(false)
                    setScopeChecked((current) => ({ ...current, offline_access: false }))
                  }
                }}
              />
              Standard flow (Authorization Code)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="grant"
                value="refresh_token"
                checked={refresh}
                disabled={!code}
                onChange={(event) => {
                  setRefresh(event.target.checked)
                  setScopeChecked((current) => ({ ...current, offline_access: event.target.checked }))
                }}
              />
              Refresh tokens
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="grant"
                value="client_credentials"
                checked={credentials}
                disabled={!confidential}
                onChange={(event) => setCredentials(event.target.checked)}
              />
              Service account (Client credentials)
            </label>
          </fieldset>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="requireDpop"
              checked={requireDpop}
              onChange={(event) => setRequireDpop(event.target.checked)}
            />
            Require DPoP-bound access tokens
          </label>

          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-1 font-medium">Scopes</legend>
            <div className="flex flex-wrap gap-4">
              {KNOWN_SCOPES.map((scope) => {
                const locked = scope === 'offline_access' && !refresh
                return (
                  <label key={scope} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="scope"
                      value={scope}
                      checked={!!scopeChecked[scope]}
                      disabled={locked}
                      onChange={(event) =>
                        setScopeChecked((current) => ({ ...current, [scope]: event.target.checked }))
                      }
                    />
                    <code>{scope}</code>
                  </label>
                )
              })}
            </div>
            <Field label="Custom scopes" hint="Space- or comma-separated.">
              <Input
                name="customScopes"
                value={customScopes}
                onChange={(event) => setCustomScopes(event.target.value)}
                placeholder="read:users"
              />
            </Field>
          </fieldset>
        </div>
      </details>
    </div>
  )
}

function KcRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="grid gap-1.5 text-sm md:grid-cols-[12rem_minmax(0,40rem)] md:gap-x-6">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="font-medium md:pt-2">
          {label}
        </label>
      ) : (
        <span className="font-medium md:pt-2">{label}</span>
      )}
      <div className="grid min-w-0 gap-1.5">
        {children}
        {hint && <span className="muted text-xs">{hint}</span>}
      </div>
    </div>
  )
}

function KcSwitch({
  id,
  checked,
  onChange,
  disabled,
  label,
  hideState,
}: {
  id?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label: string
  hideState?: boolean
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex h-9 w-fit items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-muted-foreground/40',
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </span>
      {!hideState && <span className="text-sm text-muted-foreground">{checked ? 'On' : 'Off'}</span>}
    </button>
  )
}

function KcToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  id: string
  label: string
  hint?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <KcRow label={label} hint={hint} htmlFor={id}>
      <KcSwitch id={id} label={label} checked={checked} onChange={onChange} disabled={disabled} />
    </KcRow>
  )
}

function UriRowEditor({
  label,
  hint,
  values,
  onChange,
  placeholder,
  addLabel,
  validate,
}: {
  label: string
  hint: string
  values: string[]
  onChange: (next: string[]) => void
  placeholder: string
  addLabel: string
  validate: (value: string) => string
}) {
  const rows = values.length ? values : ['']
  const errors = rows.map((item) => (item.trim() ? validate(item.trim()) : '')).filter(Boolean)
  return (
    <KcRow label={label} hint={hint}>
      <div className="grid gap-2">
        {rows.map((value, index) => (
          <div key={`${label}-${index}`} className="flex items-center gap-2">
            <Input
              value={value}
              placeholder={placeholder}
              aria-label={`${label} ${index + 1}`}
              onChange={(event) => {
                const next = [...rows]
                next[index] = event.target.value
                onChange(next)
              }}
            />
            <button
              type="button"
              aria-label={`Remove ${label} ${index + 1}`}
              disabled={rows.length === 1 && value === ''}
              onClick={() => {
                const next = rows.filter((_, i) => i !== index)
                onChange(next.length ? next : [''])
              }}
              className="grid size-7 shrink-0 place-items-center rounded-full border text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              −
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => onChange([...rows, ''])}
          className="link inline-flex w-fit items-center gap-1 text-sm"
        >
          <Plus size={14} />
          {addLabel}
        </button>
        {errors[0] && (
          <p role="alert" className="text-xs text-destructive">
            {errors[0]}
          </p>
        )}
      </div>
    </KcRow>
  )
}

const ALLOWED_HTML_TAGS = new Set([
  'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'strong', 'em', 'b', 'i', 'small', 'ul', 'ol', 'li', 'br', 'hr', 'a', 'img',
])
const ALLOWED_CSS_PROPS = new Set([
  'color', 'background', 'background-color', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border', 'border-radius', 'border-color',
  'font-size', 'font-weight', 'line-height', 'text-align', 'display', 'gap', 'justify-content', 'align-items',
])

function validateLoginHTML(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  if (value.length > 4000) return 'Login HTML must be 4000 characters or fewer.'
  const lower = value.toLowerCase()
  for (const blocked of ['<script', '</script', '<style', '<iframe', '<object', '<embed', '<svg', '<link', '<meta', '<form', '</form', '<input', '<button', '<textarea', '<select', 'javascript:', 'vbscript:', 'srcdoc']) {
    if (lower.includes(blocked)) return `Disallowed HTML or URI construct: ${blocked}`
  }
  const doc = new DOMParser().parseFromString(value, 'text/html')
  const walk = (el: Element): string => {
    const tag = el.tagName.toLowerCase()
    if (!ALLOWED_HTML_TAGS.has(tag)) return `Tag <${tag}> is not allowed.`
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) return `Inline event handler ${name} is not allowed.`
      if (name === 'href' && !attr.value.startsWith('https://')) return 'Links must use https://.'
      if (name === 'src' && !attr.value.startsWith('data:image/png;base64,')) return 'Images must use data:image/png;base64, URLs.'
      if (!['class', 'id', 'alt', 'title', 'href', 'src'].includes(name)) return `Attribute ${name} is not allowed.`
    }
    for (const child of Array.from(el.children)) {
      const err = walk(child)
      if (err) return err
    }
    return ''
  }
  for (const child of Array.from(doc.body.children)) {
    const err = walk(child)
    if (err) return err
  }
  return ''
}

function LoginBrandingPreview({
  variant = 'login',
  clientName,
  displayClientOnScreen = true,
  html,
  css,
  consentRequired,
  consentText,
  scopes = [],
}: {
  variant?: 'login' | 'consent'
  clientName: string
  displayClientOnScreen?: boolean
  html: string
  css: string
  consentRequired: boolean
  consentText: string
  scopes?: string[]
}) {
  const hostRef = (node: HTMLDivElement | null) => {
    if (!node) return
    node.replaceChildren()
    if (!html.trim() || validateLoginHTML(html)) return
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const cloneSafe = (el: Element): HTMLElement => {
      const tag = el.tagName.toLowerCase()
      const out = document.createElement(ALLOWED_HTML_TAGS.has(tag) ? tag : 'div')
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        if (['class', 'id', 'alt', 'title'].includes(name)) out.setAttribute(name, attr.value)
        else if (name === 'href' && attr.value.startsWith('https://')) {
          out.setAttribute('href', attr.value)
          out.setAttribute('rel', 'noopener noreferrer')
          out.setAttribute('target', '_blank')
        } else if (name === 'src' && attr.value.startsWith('data:image/png;base64,')) {
          out.setAttribute('src', attr.value)
        }
      }
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) out.append(document.createTextNode(child.textContent ?? ''))
        else if (child.nodeType === Node.ELEMENT_NODE) out.append(cloneSafe(child as Element))
      }
      return out
    }
    for (const child of Array.from(doc.body.children)) node.append(cloneSafe(child))
    if (!css.trim() || validateLoginCSS(css)) return
    const ruleRegex = /([^{}]+)\{([^{}]*)\}/g
    let match: RegExpExecArray | null
    while ((match = ruleRegex.exec(css)) !== null) {
      const selector = match[1].trim()
      const body = match[2]
      try {
        const targets = node.querySelectorAll(selector)
        for (const decl of body.split(';')) {
          const colon = decl.indexOf(':')
          if (colon <= 0) continue
          const prop = decl.slice(0, colon).trim().toLowerCase()
          const val = decl.slice(colon + 1).trim()
          if (!ALLOWED_CSS_PROPS.has(prop) || !val) continue
          targets.forEach((el) => {
            ;(el as HTMLElement).style.setProperty(prop, val)
          })
        }
      } catch {
        /* Ignore invalid selector during typing */
      }
    }
  }

  const appName = clientName.trim() || 'Application'
  // Purely presentational: nothing below is interactive or submits anywhere.
  return (
    <div className="rounded-lg border bg-muted/40 p-4 sm:p-6" aria-label={`${variant === 'login' ? 'Login' : 'Consent'} page preview`}>
      <div className="mx-auto max-w-md rounded-xl border bg-card p-6 shadow-xs">
        <div ref={hostRef} className="mb-4 empty:hidden" />
        {variant === 'login' ? (
          <>
            <div className="text-lg font-semibold">Sign in</div>
            <div className="muted mb-4 text-sm">
              {displayClientOnScreen ? `Continue to ${appName}` : 'Use your account to continue'}
            </div>
            <div className="mb-1 text-xs font-medium">Email</div>
            <div className="mb-4 h-9 rounded-md border bg-background px-3 py-2 text-sm text-muted-foreground">
              user@example.com
            </div>
            <div className="rounded-md bg-primary py-2 text-center text-sm font-medium text-primary-foreground">
              Continue
            </div>
          </>
        ) : (
          <>
            <div className="text-lg font-semibold">Authorize {appName}</div>
            <div className="muted mb-3 text-sm">{appName} is requesting access to:</div>
            {scopes.length ? (
              <ul className="mb-3 grid gap-1.5 text-sm">
                {scopes.map((scope) => (
                  <li key={scope} className="flex items-center gap-2">
                    <Check size={14} className="shrink-0 text-primary" />
                    <code className="text-xs">{scope}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted mb-3 text-xs">No scopes assigned.</p>
            )}
            <p className="muted mb-4 text-xs">
              {consentText.trim() || `${appName} wants to access your account.`}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border py-2 text-center text-sm font-medium">Deny</div>
              <div className="rounded-md bg-primary py-2 text-center text-sm font-medium text-primary-foreground">
                Allow
              </div>
            </div>
            {!consentRequired && (
              <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                Consent is turned off for this client, so users skip this screen.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function AssignedAccessPicker({
  selectedRoles,
  selectedUsers,
  onToggleRole,
  onToggleUser,
}: {
  selectedRoles: Set<string>
  selectedUsers: Set<string>
  onToggleRole: (role: string) => void
  onToggleUser: (userId: string) => void
}) {
  const rolesLoad = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const usersLoad = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="grid content-start gap-2 rounded-lg border p-3">
        <span className="text-xs font-medium">Allowed roles</span>
        {rolesLoad.error ? (
          <Alert>{rolesLoad.error}</Alert>
        ) : rolesLoad.loading ? (
          <Loading />
        ) : rolesLoad.data?.length ? (
          <div className="grid max-h-44 gap-1 overflow-auto text-sm">
            {rolesLoad.data.map((role) => (
              <label key={role.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedRoles.has(role.name)}
                  onChange={() => onToggleRole(role.name)}
                />
                {role.name}
              </label>
            ))}
          </div>
        ) : (
          <span className="muted text-xs">No roles defined yet.</span>
        )}
      </div>
      <div className="grid content-start gap-2 rounded-lg border p-3">
        <span className="text-xs font-medium">Allowed users</span>
        {usersLoad.error ? (
          <Alert>{usersLoad.error}</Alert>
        ) : usersLoad.loading ? (
          <Loading />
        ) : usersLoad.data?.length ? (
          <div className="grid max-h-44 gap-1 overflow-auto text-sm">
            {usersLoad.data.map((user) => (
              <label key={user.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedUsers.has(user.id)}
                  onChange={() => onToggleUser(user.id)}
                />
                <span className="truncate">{user.email}</span>
              </label>
            ))}
          </div>
        ) : (
          <span className="muted text-xs">No users yet.</span>
        )}
      </div>
    </div>
  )
}

function DurationSettingRow({
  id,
  label,
  hint,
  value,
  onChange,
  presets,
}: {
  id: string
  label: string
  hint: string
  value: number
  onChange: (next: number) => void
  presets: readonly { value: number; label: string }[]
}) {
  const [customMode, setCustomMode] = useState(
    () => value !== 0 && !presets.some((preset) => preset.value === value),
  )

  return (
    <KcRow label={label} htmlFor={id} hint={hint}>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Select
          id={id}
          value={customMode ? 'custom' : String(value)}
          onChange={(event) => {
            const raw = event.target.value
            if (raw === 'custom') {
              setCustomMode(true)
              if (value <= 0) onChange(presets[1]?.value ?? 300)
            } else {
              setCustomMode(false)
              onChange(Number(raw))
            }
          }}
        >
          {presets.map((preset) => (
            <option key={preset.value} value={String(preset.value)}>
              {preset.label}
            </option>
          ))}
          <option value="custom">Custom (seconds)</option>
        </Select>
        {customMode && (
          <Input
            type="number"
            min={1}
            step={1}
            aria-label={`${label} in seconds`}
            value={value > 0 ? String(value) : ''}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10)
              onChange(Number.isNaN(parsed) ? 0 : parsed)
            }}
            placeholder="Seconds"
          />
        )}
      </div>
    </KcRow>
  )
}

function ClientSessionsCard({ clientId }: { clientId: string }) {
  const sessionsLoad = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/clients/{id}/sessions', { params: { path: { id: clientId } } })),
  )
  const [busyGrantId, setBusyGrantId] = useState('')
  const [revokingAll, setRevokingAll] = useState(false)
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false)
  const [actionError, setActionError] = useState('')

  const sessions = sessionsLoad.data ?? []

  async function revokeOne(grantId: string) {
    if (busyGrantId || revokingAll) return
    setBusyGrantId(grantId)
    setActionError('')
    try {
      await unwrap(
        api.DELETE('/api/v1/admin/clients/{id}/sessions/{grantId}', {
          params: { path: { id: clientId, grantId } },
        }),
      )
      sessionsLoad.reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not revoke session.')
    } finally {
      setBusyGrantId('')
    }
  }

  async function revokeAll() {
    if (revokingAll || busyGrantId) return
    setRevokingAll(true)
    setActionError('')
    try {
      await unwrap(
        api.DELETE('/api/v1/admin/clients/{id}/sessions', {
          params: { path: { id: clientId } },
        }),
      )
      setConfirmRevokeAll(false)
      sessionsLoad.reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not revoke all sessions.')
    } finally {
      setRevokingAll(false)
    }
  }

  return (
    <Card className="stack p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Active client sessions</h3>
          <p className="muted text-sm">
            Active refresh tokens and authorization grants issued to this client.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={sessionsLoad.loading}
            onClick={() => sessionsLoad.reload()}
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={sessions.length === 0 || revokingAll || !!busyGrantId}
            onClick={() => setConfirmRevokeAll(true)}
          >
            Revoke all sessions
          </Button>
        </div>
      </div>

      {actionError && <Alert>{actionError}</Alert>}

      {confirmRevokeAll && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <span>
            Revoke all {sessions.length} active session{sessions.length === 1 ? '' : 's'} for this
            client? Users and services will need to re-authenticate.
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={revokingAll}
              onClick={() => setConfirmRevokeAll(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={revokingAll}
              onClick={() => void revokeAll()}
            >
              {revokingAll ? 'Revoking…' : 'Confirm revoke all'}
            </Button>
          </div>
        </div>
      )}

      {sessionsLoad.error ? (
        <Alert>{sessionsLoad.error}</Alert>
      ) : sessionsLoad.loading ? (
        <Loading />
      ) : sessions.length === 0 ? (
        <Empty
          title="No active sessions"
          description="No active refresh or authorization grants exist for this client."
        />
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>User / Subject</th>
                <th>Scopes</th>
                <th>Grant type</th>
                <th>Issued</th>
                <th>Expires</th>
                <th className="w-24">Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.grantId}>
                  <td>
                    <span className="text-sm font-medium">
                      {session.email || session.userId || 'Service account'}
                    </span>
                    {session.email && session.userId && (
                      <div className="muted text-xs">{session.userId}</div>
                    )}
                  </td>
                  <td>
                    <code className="text-xs">{session.scope || '—'}</code>
                  </td>
                  <td className="text-xs">{session.grantType}</td>
                  <td className="muted text-xs">
                    {new Date(session.issuedAt).toLocaleString()}
                  </td>
                  <td className="muted text-xs">
                    {new Date(session.expiresAt).toLocaleString()}
                  </td>
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10"
                      disabled={busyGrantId === session.grantId || revokingAll}
                      onClick={() => void revokeOne(session.grantId)}
                    >
                      {busyGrantId === session.grantId ? 'Revoking…' : 'Revoke'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function ClientDetail({
  client,
  issuer: propIssuer,
  onBack,
  onReload,
  onRotate,
  onDelete,
}: {
  client: Client
  issuer?: string
  onBack: () => void
  onReload: () => void
  onRotate: () => void
  onDelete: () => void
}) {
  const [tab, setTab] = useState<ClientDetailTab>('settings')
  const [name, setName] = useState(client.name)
  const [description, setDescription] = useState(client.description ?? '')
  const [alwaysDisplayInUi, setAlwaysDisplayInUi] = useState(client.alwaysDisplayInUi ?? false)
  const [enabled, setEnabled] = useState(client.enabled ?? true)
  const [consentRequired, setConsentRequired] = useState(client.consentRequired ?? true)
  const [tokenMethod, setTokenMethod] = useState<TokenMethod>(
    client.tokenEndpointAuthMethod ?? (client.confidential ? 'client_secret_basic' : 'none'),
  )
  const [jwksUri, setJwksUri] = useState(client.jwksUri ?? '')
  const [jwksJson, setJwksJson] = useState(client.jwksJson ?? '')
  const [requirePkce, setRequirePkce] = useState(client.requirePkce ?? true)
  const [code, setCode] = useState(client.grantTypes.includes('authorization_code'))
  const [refresh, setRefresh] = useState(client.grantTypes.includes('refresh_token'))
  const [credentials, setCredentials] = useState(client.grantTypes.includes('client_credentials'))
  const [deviceCode, setDeviceCode] = useState(
    client.grantTypes.includes('urn:ietf:params:oauth:grant-type:device_code'),
  )
  const [tokenExchange, setTokenExchange] = useState(
    client.grantTypes.includes('urn:ietf:params:oauth:grant-type:token-exchange'),
  )
  const [requireDpop, setRequireDpop] = useState(client.requireDpop ?? false)
  const [rootUrl, setRootUrl] = useState(client.rootUrl ?? '')
  const [homeUrl, setHomeUrl] = useState(client.homeUrl ?? '')
  const [adminUrl, setAdminUrl] = useState(client.adminUrl ?? '')
  const [loginTheme, setLoginTheme] = useState(client.loginTheme || 'klock.v1')
  const [displayClientOnScreen, setDisplayClientOnScreen] = useState(
    client.displayClientOnScreen ?? false,
  )
  const [consentScreenText, setConsentScreenText] = useState(client.consentScreenText ?? '')
  const [loginHtml, setLoginHtml] = useState(client.loginHtml ?? '')
  const [loginCss, setLoginCss] = useState(client.loginCss ?? '')
  const [frontChannelLogoutEnabled, setFrontChannelLogoutEnabled] = useState(
    client.frontChannelLogoutEnabled ?? false,
  )
  const [backchannelLogoutUrl, setBackchannelLogoutUrl] = useState(client.backchannelLogoutUrl ?? '')
  const [backchannelLogoutSessionRequired, setBackchannelLogoutSessionRequired] = useState(
    client.backchannelLogoutSessionRequired ?? true,
  )
  const [backchannelLogoutRevokeOffline, setBackchannelLogoutRevokeOffline] = useState(
    client.backchannelLogoutRevokeOffline ?? false,
  )
  const [logoutConfirmation, setLogoutConfirmation] = useState(client.logoutConfirmation ?? true)
  const [accessPolicy, setAccessPolicy] = useState<'everyone' | 'assigned'>(
    client.accessPolicy === 'assigned' ? 'assigned' : 'everyone',
  )
  const [allowedRoles, setAllowedRoles] = useState<Set<string>>(
    () => new Set(client.allowedRoles ?? []),
  )
  const [allowedUserIds, setAllowedUserIds] = useState<Set<string>>(
    () => new Set(client.allowedUserIds ?? []),
  )
  const [accessTokenTtlSeconds, setAccessTokenTtlSeconds] = useState(
    client.accessTokenTtlSeconds ?? 0,
  )
  const [idTokenTtlSeconds, setIdTokenTtlSeconds] = useState(client.idTokenTtlSeconds ?? 0)
  const [refreshTokenTtlSeconds, setRefreshTokenTtlSeconds] = useState(
    client.refreshTokenTtlSeconds ?? 0,
  )
  const [defaultMaxAgeSeconds, setDefaultMaxAgeSeconds] = useState(client.defaultMaxAgeSeconds ?? 0)
  const [idTokenSignedResponseAlg, setIdTokenSignedResponseAlg] = useState<'' | 'EdDSA' | 'RS256'>(
    client.idTokenSignedResponseAlg ?? '',
  )
  const clientScopesQuery = useLoad(() => unwrap(api.GET('/api/v1/admin/client-scopes')))
  const availableScopes = clientScopesQuery.data?.length
    ? clientScopesQuery.data
    : BUILTIN_SCOPE_FALLBACKS
  const availableScopeNames = new Set(availableScopes.map((s) => s.name))

  const [defaultScopes, setDefaultScopes] = useState<Set<string>>(
    () => new Set(client.defaultScopes ?? []),
  )
  const [optionalScopes, setOptionalScopes] = useState<Set<string>>(() => {
    const defaults = new Set(client.defaultScopes ?? [])
    return new Set(client.scopes.filter((scope) => !defaults.has(scope)))
  })
  const [customScopes, setCustomScopes] = useState(
    client.scopes.filter((scope) => !(KNOWN_SCOPES as readonly string[]).includes(scope)).join(' '),
  )

  useEffect(() => {
    if (!clientScopesQuery.data?.length) return
    const loadedNames = new Set(clientScopesQuery.data.map((s) => s.name))
    setCustomScopes((prev) =>
      prev
        .split(/[\s,]+/)
        .filter((s) => s && !loadedNames.has(s))
        .join(' '),
    )
  }, [clientScopesQuery.data])

  function scopeAssignment(scopeName: string): ClientScopeAssignment {
    if (defaultScopes.has(scopeName)) return 'default'
    if (optionalScopes.has(scopeName)) return 'optional'
    return 'unassigned'
  }

  function setScopeAssignment(scopeName: string, next: ClientScopeAssignment) {
    setDefaultScopes((prev) => {
      const copy = new Set(prev)
      if (next === 'default') copy.add(scopeName)
      else copy.delete(scopeName)
      return copy
    })
    setOptionalScopes((prev) => {
      const copy = new Set(prev)
      if (next === 'optional') copy.add(scopeName)
      else copy.delete(scopeName)
      return copy
    })
  }
  const [redirects, setRedirects] = useState<string[]>(
    client.redirectUris.length ? client.redirectUris : [''],
  )
  const [postLogout, setPostLogout] = useState<string[]>(
    client.postLogoutRedirectUris?.length ? client.postLogoutRedirectUris : [''],
  )
  const [webOrigins, setWebOrigins] = useState<string[]>(
    client.webOrigins?.length ? client.webOrigins : [''],
  )
  const [saving, setSaving] = useState(false)
  const [appSaving, setAppSaving] = useState(false)
  const [appDirty, setAppDirty] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')
  const [copiedIdBadge, setCopiedIdBadge] = useState(false)

  function switchTab(next: ClientDetailTab) {
    setTab(next)
    setError('')
    setSavedMsg('')
  }

  // Shows a validation error and moves to the tab that owns the offending field.
  function fail(message: string, owner: ClientDetailTab) {
    setSavedMsg('')
    setError(message)
    setTab(owner)
  }

  function toggleAccessRole(role: string) {
    setAllowedRoles((current) => {
      const next = new Set(current)
      if (next.has(role)) next.delete(role)
      else next.add(role)
      return next
    })
  }

  function toggleAccessUser(userId: string) {
    setAllowedUserIds((current) => {
      const next = new Set(current)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const cleanRedirects = redirects.map((s) => s.trim()).filter(Boolean)
    const cleanPostLogout = postLogout.map((s) => s.trim()).filter(Boolean)
    const cleanOrigins = webOrigins.map((s) => s.trim()).filter(Boolean)
    if (!name.trim()) {
      fail('Enter a client name.', 'settings')
      return
    }
    if (description.trim().length > 240) {
      fail('Description must be 240 characters or fewer.', 'settings')
      return
    }
    if (code && cleanRedirects.length === 0) {
      fail('Add at least one valid redirect URI for the Authorization Code flow.', 'settings')
      return
    }
    for (const uri of [...cleanRedirects, ...cleanPostLogout]) {
      const problem = clientRedirectProblem(uri)
      if (problem) {
        fail(problem, 'settings')
        return
      }
    }
    for (const origin of cleanOrigins) {
      const problem = clientOriginProblem(origin)
      if (problem) {
        fail(problem, 'settings')
        return
      }
    }
    const urlChecks: [string, string, (value: string) => string][] = [
      ['Root URL', rootUrl, clientOriginProblem],
      ['Home URL', homeUrl, clientRedirectProblem],
      ['Admin URL', adminUrl, clientRedirectProblem],
      ['Backchannel logout URL', backchannelLogoutUrl, clientRedirectProblem],
    ]
    for (const [label, value, check] of urlChecks) {
      const problem = value.trim() ? check(value.trim()) : ''
      if (problem) {
        fail(`${label}: ${problem}`, 'settings')
        return
      }
    }
    const effectiveMethod: TokenMethod = client.confidential ? tokenMethod : 'none'
    const jwksProblem = validateJwksConfig(effectiveMethod, jwksUri, jwksJson)
    if (jwksProblem) {
      fail(jwksProblem, 'credentials')
      return
    }
    const loginHtmlProblem = validateLoginHTML(loginHtml)
    if (loginHtmlProblem) {
      fail(`Login HTML: ${loginHtmlProblem}`, 'branding')
      return
    }
    const loginCssProblem = validateLoginCSS(loginCss)
    if (loginCssProblem) {
      fail(`Login CSS: ${loginCssProblem}`, 'branding')
      return
    }
    for (const [label, ttl] of [
      ['Access token TTL', accessTokenTtlSeconds],
      ['ID token TTL', idTokenTtlSeconds],
      ['Refresh token TTL', refreshTokenTtlSeconds],
      ['Default max age', defaultMaxAgeSeconds],
    ] as const) {
      if (!Number.isInteger(ttl) || ttl < 0) {
        fail(`${label} must be a non-negative integer in seconds.`, 'tokens')
        return
      }
    }
    const grantTypes = [
      ...(code ? ['authorization_code'] : []),
      ...(refresh ? ['refresh_token'] : []),
      ...(credentials ? ['client_credentials'] : []),
      ...(deviceCode ? ['urn:ietf:params:oauth:grant-type:device_code'] : []),
      ...(tokenExchange ? ['urn:ietf:params:oauth:grant-type:token-exchange'] : []),
    ]
    const extraCustomScopes = customScopes
      .split(/[\s,]+/)
      .filter((s) => s && !availableScopeNames.has(s))
    const tableDefaultScopes = availableScopes
      .map((s) => s.name)
      .filter((name) => defaultScopes.has(name))
    const tableOptionalScopes = availableScopes
      .map((s) => s.name)
      .filter((name) => !defaultScopes.has(name) && optionalScopes.has(name))
    const scopes = Array.from(
      new Set([...tableDefaultScopes, ...tableOptionalScopes, ...extraCustomScopes]),
    )
    const nextDefaultScopes = Array.from(
      new Set([...tableDefaultScopes, ...extraCustomScopes.filter((s) => defaultScopes.has(s))]),
    )
    setSaving(true)
    setError('')
    setSavedMsg('')
    try {
      await unwrap(
        api.PUT('/api/v1/admin/clients/{id}', {
          params: { path: { id: client.id } },
          body: {
            clientId: client.clientId,
            name: name.trim(),
            description: description.trim(),
            alwaysDisplayInUi,
            confidential: client.confidential,
            enabled,
            consentRequired,
            grantTypes,
            scopes,
            defaultScopes: nextDefaultScopes,
            redirectUris: code ? cleanRedirects : [],
            postLogoutRedirectUris: code ? cleanPostLogout : [],
            webOrigins: cleanOrigins,
            rootUrl: rootUrl.trim(),
            homeUrl: homeUrl.trim(),
            adminUrl: adminUrl.trim(),
            loginTheme: loginTheme.trim() || 'klock.v1',
            displayClientOnScreen,
            consentScreenText: consentScreenText.trim(),
            loginHtml: loginHtml.trim(),
            loginCss: loginCss.trim(),
            frontChannelLogoutEnabled,
            backchannelLogoutUrl: backchannelLogoutUrl.trim(),
            backchannelLogoutSessionRequired,
            backchannelLogoutRevokeOffline,
            logoutConfirmation,
            requireDpop,
            requirePkce: client.confidential ? requirePkce : true,
            tokenEndpointAuthMethod: effectiveMethod,
            jwksUri: jwksUri.trim(),
            jwksJson: jwksJson.trim(),
            accessPolicy,
            allowedRoles: accessPolicy === 'assigned' ? [...allowedRoles] : [],
            allowedUserIds: accessPolicy === 'assigned' ? [...allowedUserIds] : [],
            accessTokenTtlSeconds,
            idTokenTtlSeconds,
            refreshTokenTtlSeconds,
            defaultMaxAgeSeconds,
            idTokenSignedResponseAlg,
          },
        }),
      )
      setSavedMsg('Client settings saved.')
      onReload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save client settings.')
    } finally {
      setSaving(false)
    }
  }

  async function saveApp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (appSaving) return
    const form = new FormData(event.currentTarget)
    const text = (field: string) => String(form.get(field) ?? '').trim()
    const interactive = client.grantTypes.includes('authorization_code')
    const launchUrl = interactive ? text('launchUrl') : ''
    const published = interactive && form.get('published') === 'on'
    if (published && !launchUrl) {
      setError('Enter a sign-in initiation URL before publishing.')
      return
    }
    if (launchUrl && !validLaunchURL(launchUrl)) {
      setError('Specify an HTTPS launch URL or a loopback HTTP URL.')
      return
    }
    setAppSaving(true)
    setError('')
    setSavedMsg('')
    try {
      await unwrap(
        api.PUT('/api/v1/admin/clients/{id}/app', {
          params: { path: { id: client.id } },
          body: {
            description: text('description'),
            logo: text('logo'),
            launchUrl,
            published,
            roles: interactive ? form.getAll('appRole').map(String) : [],
            userIds: interactive ? form.getAll('appUser').map(String) : [],
          },
        }),
      )
      setSavedMsg('My Apps settings saved.')
      setAppDirty(false)
      onReload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save My Apps settings.')
    } finally {
      setAppSaving(false)
    }
  }

  const [activeSection, setActiveSection] = useState('client-general')
  const [previewVariant, setPreviewVariant] = useState<'login' | 'consent'>('login')
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (tab !== 'settings' || typeof IntersectionObserver === 'undefined') return
    const ids = ['client-general', 'client-access', 'client-capabilities', 'client-signin-logout']
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visible) setActiveSection(visible.target.id)
      },
      { rootMargin: '-20% 0px -65% 0px' },
    )
    for (const id of ids) {
      const node = document.getElementById(id)
      if (node) observer.observe(node)
    }
    return () => observer.disconnect()
  }, [tab])

  useEffect(() => {
    if (!menuOpen) return
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    )
    if (!items.length) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'ArrowDown'
        ? (current + 1) % items.length
        : (current - 1 + items.length) % items.length
    items[next]?.focus()
  }

  async function copyClientId(fromStrip = false) {
    setMenuOpen(false)
    try {
      await navigator.clipboard.writeText(client.clientId)
      if (fromStrip) {
        setCopiedIdBadge(true)
        setTimeout(() => setCopiedIdBadge(false), 1500)
      } else {
        setError('')
        setSavedMsg('Client ID copied to clipboard.')
      }
    } catch {
      setSavedMsg('')
      setError('Could not copy the client ID to the clipboard.')
    }
  }

  function exportJson() {
    setMenuOpen(false)
    // Never export credential material, even if a future schema adds it.
    const safe = Object.fromEntries(
      Object.entries(client).filter(([key]) => !/secret|password|token$/i.test(key)),
    )
    const blob = new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${(client.clientId || 'client').replace(/[^a-zA-Z0-9._-]/g, '_')}.json`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const sections = [
    { id: 'client-general', label: 'General' },
    { id: 'client-access', label: 'Access URLs' },
    { id: 'client-capabilities', label: 'Capability config' },
    { id: 'client-signin-logout', label: 'Sign-in & Logout' },
  ]

  const extraCustomScopes = customScopes
    .split(/[\s,]+/)
    .filter((s) => s && !availableScopeNames.has(s))
  const assignedScopes = Array.from(
    new Set([
      ...availableScopes
        .map((s) => s.name)
        .filter((name) => defaultScopes.has(name) || optionalScopes.has(name)),
      ...extraCustomScopes,
    ]),
  )
  const issuer = propIssuer || location.origin + tenantBase
  const primaryRedirectUri =
    redirects.map((s) => s.trim()).filter(Boolean)[0] ||
    client.redirectUris?.[0] ||
    (code ? 'https://app.example.com/callback' : '')
  const envSnippet = [
    `KLOCK_ISSUER_URL=${issuer}`,
    `KLOCK_CLIENT_ID=${client.clientId}`,
    `KLOCK_REDIRECT_URI=${primaryRedirectUri}`,
  ].join('\n')
  const [copiedEnv, setCopiedEnv] = useState(false)

  async function copyEnv() {
    try {
      await navigator.clipboard.writeText(envSnippet)
      setCopiedEnv(true)
      window.setTimeout(() => setCopiedEnv(false), 1800)
    } catch {
      setCopiedEnv(false)
    }
  }

  const quickstartPreset: PresetKey =
    client.grantTypes.includes('client_credentials') && !client.grantTypes.includes('authorization_code')
      ? 'm2m'
      : client.confidential
        ? 'web'
        : 'spa'
  const effectiveAuthMethod: TokenMethod = client.confidential ? tokenMethod : 'none'
  const quickstartClient: Client = {
    ...client,
    tokenEndpointAuthMethod: effectiveAuthMethod,
  }
  const quickstartExamples = buildClientExamples(quickstartClient, quickstartPreset, issuer)
  const htmlProblem = validateLoginHTML(loginHtml)
  const cssProblem = validateLoginCSS(loginCss)
  const jwksUriProblem = jwksUri.trim() ? clientRedirectProblem(jwksUri) : ''
  const jwksJsonProblem = jwksJson.trim() ? validateJwksJson(jwksJson) : ''
  const canRotateSecret =
    client.confidential &&
    (client.tokenEndpointAuthMethod ?? 'client_secret_basic') !== 'private_key_jwt' &&
    tokenMethod !== 'private_key_jwt'

  const accessTtlLabel = accessTokenTtlSeconds > 0 ? formatDurationShort(accessTokenTtlSeconds) : '10m'
  const refreshTtlLabel =
    refreshTokenTtlSeconds > 0 ? formatDurationShort(refreshTokenTtlSeconds) : '30d'
  const clientTypeLabel =
    client.grantTypes.includes('client_credentials') && !client.grantTypes.includes('authorization_code')
      ? 'M2M'
      : client.confidential
        ? 'Confidential'
        : 'Public'

  const initialSettingsSnapshot = (() => {
    const initDefaultSet = new Set(client.defaultScopes ?? [])
    const initOptionalSet = new Set(client.scopes.filter((scope) => !initDefaultSet.has(scope)))
    const initCustom = client.scopes
      .filter((scope) => !(KNOWN_SCOPES as readonly string[]).includes(scope))
      .join(' ')
      .split(/[\s,]+/)
      .filter((s) => s && !availableScopeNames.has(s))
    const initTableDefaults = availableScopes.map((s) => s.name).filter((n) => initDefaultSet.has(n))
    const initTableOptionals = availableScopes
      .map((s) => s.name)
      .filter((n) => !initDefaultSet.has(n) && initOptionalSet.has(n))
    const initScopes = Array.from(new Set([...initTableDefaults, ...initTableOptionals, ...initCustom])).sort()
    const initDefaults = Array.from(
      new Set([...initTableDefaults, ...initCustom.filter((s) => initDefaultSet.has(s))]),
    ).sort()
    const initCode = client.grantTypes.includes('authorization_code')
    const initEffectiveMethod: TokenMethod = client.confidential
      ? (client.tokenEndpointAuthMethod ?? 'client_secret_basic')
      : 'none'
    const initPolicy = client.accessPolicy === 'assigned' ? 'assigned' : 'everyone'
    return JSON.stringify({
      name: client.name.trim(),
      description: (client.description ?? '').trim(),
      alwaysDisplayInUi: client.alwaysDisplayInUi ?? false,
      enabled: client.enabled ?? true,
      consentRequired: client.consentRequired ?? true,
      grantTypes: [...client.grantTypes].sort(),
      scopes: initScopes,
      defaultScopes: initDefaults,
      redirectUris: initCode ? client.redirectUris.map((s) => s.trim()).filter(Boolean) : [],
      postLogoutRedirectUris: initCode
        ? (client.postLogoutRedirectUris ?? []).map((s) => s.trim()).filter(Boolean)
        : [],
      webOrigins: (client.webOrigins ?? []).map((s) => s.trim()).filter(Boolean),
      rootUrl: (client.rootUrl ?? '').trim(),
      homeUrl: (client.homeUrl ?? '').trim(),
      adminUrl: (client.adminUrl ?? '').trim(),
      loginTheme: (client.loginTheme || 'klock.v1').trim() || 'klock.v1',
      displayClientOnScreen: client.displayClientOnScreen ?? false,
      consentScreenText: (client.consentScreenText ?? '').trim(),
      loginHtml: (client.loginHtml ?? '').trim(),
      loginCss: (client.loginCss ?? '').trim(),
      frontChannelLogoutEnabled: client.frontChannelLogoutEnabled ?? false,
      backchannelLogoutUrl: (client.backchannelLogoutUrl ?? '').trim(),
      backchannelLogoutSessionRequired: client.backchannelLogoutSessionRequired ?? true,
      backchannelLogoutRevokeOffline: client.backchannelLogoutRevokeOffline ?? false,
      logoutConfirmation: client.logoutConfirmation ?? true,
      requireDpop: client.requireDpop ?? false,
      requirePkce: client.confidential ? (client.requirePkce ?? true) : true,
      tokenEndpointAuthMethod: initEffectiveMethod,
      jwksUri: (client.jwksUri ?? '').trim(),
      jwksJson: (client.jwksJson ?? '').trim(),
      accessPolicy: initPolicy,
      allowedRoles: initPolicy === 'assigned' ? [...(client.allowedRoles ?? [])].sort() : [],
      allowedUserIds: initPolicy === 'assigned' ? [...(client.allowedUserIds ?? [])].sort() : [],
      accessTokenTtlSeconds: client.accessTokenTtlSeconds ?? 0,
      idTokenTtlSeconds: client.idTokenTtlSeconds ?? 0,
      refreshTokenTtlSeconds: client.refreshTokenTtlSeconds ?? 0,
      defaultMaxAgeSeconds: client.defaultMaxAgeSeconds ?? 0,
      idTokenSignedResponseAlg: client.idTokenSignedResponseAlg ?? '',
    })
  })()

  const currentSettingsSnapshot = (() => {
    const curGrants = [
      ...(code ? ['authorization_code'] : []),
      ...(refresh ? ['refresh_token'] : []),
      ...(credentials ? ['client_credentials'] : []),
      ...(deviceCode ? ['urn:ietf:params:oauth:grant-type:device_code'] : []),
      ...(tokenExchange ? ['urn:ietf:params:oauth:grant-type:token-exchange'] : []),
    ].sort()
    const curTableDefaults = availableScopes.map((s) => s.name).filter((n) => defaultScopes.has(n))
    const curTableOptionals = availableScopes
      .map((s) => s.name)
      .filter((n) => !defaultScopes.has(n) && optionalScopes.has(n))
    const curScopes = Array.from(new Set([...curTableDefaults, ...curTableOptionals, ...extraCustomScopes])).sort()
    const curDefaults = Array.from(
      new Set([...curTableDefaults, ...extraCustomScopes.filter((s) => defaultScopes.has(s))]),
    ).sort()
    const curEffectiveMethod: TokenMethod = client.confidential ? tokenMethod : 'none'
    return JSON.stringify({
      name: name.trim(),
      description: description.trim(),
      alwaysDisplayInUi,
      enabled,
      consentRequired,
      grantTypes: curGrants,
      scopes: curScopes,
      defaultScopes: curDefaults,
      redirectUris: code ? redirects.map((s) => s.trim()).filter(Boolean) : [],
      postLogoutRedirectUris: code ? postLogout.map((s) => s.trim()).filter(Boolean) : [],
      webOrigins: webOrigins.map((s) => s.trim()).filter(Boolean),
      rootUrl: rootUrl.trim(),
      homeUrl: homeUrl.trim(),
      adminUrl: adminUrl.trim(),
      loginTheme: loginTheme.trim() || 'klock.v1',
      displayClientOnScreen,
      consentScreenText: consentScreenText.trim(),
      loginHtml: loginHtml.trim(),
      loginCss: loginCss.trim(),
      frontChannelLogoutEnabled,
      backchannelLogoutUrl: backchannelLogoutUrl.trim(),
      backchannelLogoutSessionRequired,
      backchannelLogoutRevokeOffline,
      logoutConfirmation,
      requireDpop,
      requirePkce: client.confidential ? requirePkce : true,
      tokenEndpointAuthMethod: curEffectiveMethod,
      jwksUri: jwksUri.trim(),
      jwksJson: jwksJson.trim(),
      accessPolicy,
      allowedRoles: accessPolicy === 'assigned' ? [...allowedRoles].sort() : [],
      allowedUserIds: accessPolicy === 'assigned' ? [...allowedUserIds].sort() : [],
      accessTokenTtlSeconds,
      idTokenTtlSeconds,
      refreshTokenTtlSeconds,
      defaultMaxAgeSeconds,
      idTokenSignedResponseAlg,
    })
  })()

  const settingsDirty = currentSettingsSnapshot !== initialSettingsSnapshot

  const saveBar = (
    <div className="actions">
      <Button type="submit" disabled={saving || !settingsDirty}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  )

  const menuItemClass =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-50'

  return (
    <div className="stack">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            className="link mb-1 inline-flex items-center gap-1 text-xs"
            onClick={onBack}
          >
            ← Back to OAuth clients
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {safeLogo(client.logo) ? (
              <img
                src={safeLogo(client.logo)}
                alt=""
                className="size-7 rounded-lg border object-contain"
              />
            ) : (
              <span className="flex size-7 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
                <AppWindow size={15} />
              </span>
            )}
            <h2 className="text-xl font-semibold">{client.name}</h2>
            <Badge variant="secondary">OpenID Connect</Badge>
            <Badge variant="default">{clientTypeLabel}</Badge>
          </div>
          {client.description && <p className="muted mt-1 text-xs">{client.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1 text-sm">
            <KcSwitch label="Enabled" hideState checked={enabled} onChange={setEnabled} />
            <span>Enabled</span>
            {enabled !== (client.enabled ?? true) && <span className="muted text-xs">(save to apply)</span>}
          </span>
          <div className="relative" ref={menuRef} onKeyDown={onMenuKeyDown}>
            <Button
              ref={menuButtonRef}
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="client-action-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              Action
              <ChevronDown size={14} />
            </Button>
            {menuOpen && (
              <div
                id="client-action-menu"
                role="menu"
                aria-label="Client actions"
                className="absolute right-0 z-20 mt-1 grid w-52 gap-0.5 rounded-lg border bg-card p-1 shadow-lg"
              >
                <button type="button" role="menuitem" className={menuItemClass} onClick={() => void copyClientId()}>
                  <Copy size={14} />
                  Copy client ID
                </button>
                <button type="button" role="menuitem" className={menuItemClass} onClick={exportJson}>
                  <Download size={14} />
                  Export JSON
                </button>
                {canRotateSecret && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItemClass}
                    onClick={() => {
                      setMenuOpen(false)
                      onRotate()
                    }}
                  >
                    <RefreshCw size={14} />
                    Rotate secret
                  </button>
                )}
                <div role="separator" className="my-0.5 border-t" />
                <button
                  type="button"
                  role="menuitem"
                  className={cn(menuItemClass, 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10')}
                  onClick={() => {
                    setMenuOpen(false)
                    onDelete()
                  }}
                >
                  <Trash2 size={14} />
                  Delete client
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
        <button
          type="button"
          onClick={() => void copyClientId(true)}
          title="Copy client ID"
          className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-0.5 font-mono text-xs hover:bg-muted"
        >
          <span>{client.clientId}</span>
          {copiedIdBadge ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
        </button>
        <Badge variant="secondary">{effectiveAuthMethod}</Badge>
        <Badge variant={accessPolicy === 'assigned' ? 'default' : 'secondary'}>
          {accessPolicy === 'assigned' ? 'Assigned' : 'Everyone'}
        </Badge>
        <Badge variant="secondary">
          {accessTtlLabel} access · {refreshTtlLabel} refresh
        </Badge>
      </div>

      <div role="tablist" aria-label="Client sections" className="flex flex-wrap gap-1 border-b">
        {CLIENT_DETAIL_TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => switchTab(key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <Alert>{error}</Alert>}
      {savedMsg && (
        <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {savedMsg}
        </p>
      )}

      {tab === 'settings' && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_12rem]">
          <form className="stack" onSubmit={saveSettings}>
            <Card id="client-general" className="stack scroll-mt-20 p-5">
              <h3 className="font-semibold">General</h3>
              <KcRow label="Client ID" hint="Immutable identifier used in OAuth requests.">
                <Input value={client.clientId} disabled />
              </KcRow>
              <KcRow label="Name" htmlFor="client-settings-name">
                <Input
                  id="client-settings-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </KcRow>
              <KcRow
                label="Description"
                htmlFor="client-settings-description"
                hint="Optional summary shown in client settings and My Apps (max 240 chars)."
              >
                <Textarea
                  id="client-settings-description"
                  rows={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Customer portal for support and billing."
                />
              </KcRow>
              <KcToggleRow
                id="client-settings-always-display"
                label="Always display in UI"
                hint="Show this client in My Apps automatically when it has a Launch URL, Home URL, or Root URL."
                checked={alwaysDisplayInUi}
                onChange={setAlwaysDisplayInUi}
              />
            </Card>

            <Card id="client-access" className="stack scroll-mt-20 p-5">
              <h3 className="font-semibold">Access URLs</h3>
              <KcRow label="Root URL" htmlFor="client-settings-root-url" hint="Base origin for this application.">
                <Input
                  id="client-settings-root-url"
                  value={rootUrl}
                  onChange={(e) => setRootUrl(e.target.value)}
                  placeholder="https://app.example.com"
                />
              </KcRow>
              <KcRow label="Home URL" htmlFor="client-settings-home-url" hint="Default landing URL for this application.">
                <Input
                  id="client-settings-home-url"
                  value={homeUrl}
                  onChange={(e) => setHomeUrl(e.target.value)}
                  placeholder="https://app.example.com/home"
                />
              </KcRow>
              {code ? (
                <>
                  <UriRowEditor
                    label="Valid redirect URIs"
                    hint="Exact HTTPS or loopback http:// callback URIs."
                    values={redirects}
                    onChange={setRedirects}
                    placeholder="https://app.example.com/callback"
                    addLabel="Add valid redirect URIs"
                    validate={clientRedirectProblem}
                  />
                  <UriRowEditor
                    label="Valid post logout redirect URIs"
                    hint="Optional exact URIs allowed for RP-Initiated Logout."
                    values={postLogout}
                    onChange={setPostLogout}
                    placeholder="https://app.example.com/"
                    addLabel="Add valid post logout redirect URIs"
                    validate={clientRedirectProblem}
                  />
                </>
              ) : (
                <KcRow label="Valid redirect URIs">
                  <p className="muted pt-2 text-xs">
                    Enable Standard flow under Capability config to register redirect URIs.
                  </p>
                </KcRow>
              )}
              <UriRowEditor
                label="Web origins"
                hint="Optional allowed browser origins for this client (e.g. https://app.example.com)."
                values={webOrigins}
                onChange={setWebOrigins}
                placeholder="https://app.example.com"
                addLabel="Add web origins"
                validate={clientOriginProblem}
              />
              <KcRow label="Admin URL" htmlFor="client-settings-admin-url" hint="Optional application admin callback URL.">
                <Input
                  id="client-settings-admin-url"
                  value={adminUrl}
                  onChange={(e) => setAdminUrl(e.target.value)}
                  placeholder="https://app.example.com/admin"
                />
              </KcRow>
            </Card>

            <Card id="client-capabilities" className="stack scroll-mt-20 p-5">
              <h3 className="font-semibold">Capability config</h3>
              <KcToggleRow
                id="client-settings-client-auth"
                label="Client authentication"
                hint={
                  client.confidential
                    ? 'Confidential client — token endpoint authentication is required. Cannot be changed after creation.'
                    : 'Public client — no client secret; PKCE S256 is required. Cannot be changed after creation.'
                }
                checked={client.confidential}
                onChange={() => {}}
                disabled
              />
              <KcRow
                label="Authentication flow"
                hint="Implicit flow, direct access grants (ROPC), and plain PKCE are disabled per OAuth 2.1."
              >
                <div className="grid gap-x-8 gap-y-2 pt-2 text-sm sm:grid-cols-[repeat(2,max-content)]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={code}
                      onChange={(e) => {
                        setCode(e.target.checked)
                        if (!e.target.checked) {
                          setRefresh(false)
                          setScopeAssignment('offline_access', 'unassigned')
                        }
                      }}
                    />
                    Standard flow
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={credentials}
                      disabled={!client.confidential}
                      onChange={(e) => setCredentials(e.target.checked)}
                    />
                    Service account roles
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={refresh}
                      disabled={!code}
                      onChange={(e) => {
                        setRefresh(e.target.checked)
                        setScopeAssignment(
                          'offline_access',
                          e.target.checked
                            ? scopeAssignment('offline_access') === 'default'
                              ? 'default'
                              : 'optional'
                            : 'unassigned',
                        )
                      }}
                    />
                    Refresh tokens
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={tokenExchange}
                      disabled={!client.confidential}
                      onChange={(e) => setTokenExchange(e.target.checked)}
                    />
                    Standard Token Exchange
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={deviceCode}
                      onChange={(e) => setDeviceCode(e.target.checked)}
                    />
                    OAuth 2.0 Device Authorization Grant
                  </label>
                </div>
              </KcRow>
              <KcRow
                label="PKCE method"
                htmlFor="client-settings-pkce-method"
                hint={
                  client.confidential && !requirePkce
                    ? 'Legacy relying parties only — not recommended.'
                    : undefined
                }
              >
                <Select
                  id="client-settings-pkce-method"
                  value={client.confidential ? (requirePkce ? 'S256' : '') : 'S256'}
                  disabled={!client.confidential}
                  onChange={(e) => setRequirePkce(e.target.value === 'S256')}
                >
                  <option value="">Not required (legacy confidential clients)</option>
                  <option value="S256">S256</option>
                </Select>
              </KcRow>
              <KcToggleRow
                id="client-settings-dpop"
                label="Require DPoP bound tokens"
                checked={requireDpop}
                onChange={setRequireDpop}
              />
            </Card>

            <Card id="client-signin-logout" className="stack scroll-mt-20 p-5">
              <h3 className="font-semibold">Sign-in &amp; Logout</h3>
              <KcToggleRow
                id="client-settings-consent"
                label="Consent required"
                hint="Prompt users to approve the requested scopes before tokens are issued."
                checked={consentRequired}
                onChange={setConsentRequired}
              />
              <p className="muted text-xs">
                Login theme, consent text, and custom HTML/CSS live on the Branding tab.{' '}
                <button type="button" className="link" onClick={() => switchTab('branding')}>
                  Customize the hosted login &amp; consent page in Branding
                </button>
              </p>
              <div className="border-t pt-3">
                <div className="stack">
                  <KcToggleRow
                    id="client-settings-frontchannel"
                    label="Front channel logout"
                    checked={frontChannelLogoutEnabled}
                    onChange={setFrontChannelLogoutEnabled}
                  />
                  <KcRow
                    label="Backchannel logout URL"
                    htmlFor="client-settings-backchannel-url"
                    hint="Optional HTTPS or loopback endpoint notified on logout."
                  >
                    <Input
                      id="client-settings-backchannel-url"
                      value={backchannelLogoutUrl}
                      onChange={(e) => setBackchannelLogoutUrl(e.target.value)}
                      placeholder="https://app.example.com/backchannel-logout"
                    />
                  </KcRow>
                  <KcToggleRow
                    id="client-settings-backchannel-session"
                    label="Backchannel logout session required"
                    checked={backchannelLogoutSessionRequired}
                    onChange={setBackchannelLogoutSessionRequired}
                  />
                  <KcToggleRow
                    id="client-settings-backchannel-offline"
                    label="Backchannel logout revoke offline sessions"
                    checked={backchannelLogoutRevokeOffline}
                    onChange={setBackchannelLogoutRevokeOffline}
                  />
                  <KcToggleRow
                    id="client-settings-logout-confirmation"
                    label="Logout confirmation"
                    checked={logoutConfirmation}
                    onChange={setLogoutConfirmation}
                  />
                </div>
              </div>
            </Card>

            {saveBar}
          </form>

          <aside className="hidden lg:block">
            <div className="sticky top-20 text-xs">
              <p className="mb-2 font-semibold text-muted-foreground">Jump to section</p>
              <nav className="border-l">
                {sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    aria-current={activeSection === section.id ? 'true' : undefined}
                    onClick={() => setActiveSection(section.id)}
                    className={cn(
                      '-ml-px block border-l-2 py-1.5 pl-3',
                      activeSection === section.id
                        ? 'border-primary font-medium text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {section.label}
                  </a>
                ))}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {tab === 'credentials' && (
        <div className="stack">
          <form className="stack" onSubmit={saveSettings}>
            <Card className="stack p-5">
              <h3 className="font-semibold">Client authenticator</h3>
              <KcRow
                label="Client authenticator"
                htmlFor="client-settings-token-method"
                hint={
                  client.confidential
                    ? 'How this client authenticates at the token endpoint.'
                    : 'Public clients do not authenticate at the token endpoint.'
                }
              >
                <Select
                  id="client-settings-token-method"
                  value={effectiveAuthMethod}
                  disabled={!client.confidential}
                  onChange={(e) => setTokenMethod(e.target.value as TokenMethod)}
                >
                  {TOKEN_METHODS.map((method) => (
                    <option
                      key={method.value}
                      value={method.value}
                      disabled={client.confidential && method.value === 'none'}
                    >
                      {method.label}
                    </option>
                  ))}
                </Select>
              </KcRow>
              {client.confidential && tokenMethod !== 'private_key_jwt' && saveBar}
            </Card>

            {!client.confidential ? (
              <Card className="stack p-5">
                <h3 className="font-semibold">Public client (PKCE S256)</h3>
                <p className="muted text-sm">
                  Public client — no client secret is issued; PKCE S256 is required for all
                  authorization code requests.
                </p>
              </Card>
            ) : tokenMethod === 'private_key_jwt' ? (
              <Card className="stack p-5">
                <div>
                  <h3 className="font-semibold">Client Public Keys (JWKS)</h3>
                  <p className="muted text-sm">
                    Configure a remote JWKS URI or paste an inline public JWK Set used to verify{' '}
                    <code>private_key_jwt</code> client assertions.
                  </p>
                </div>
                <KcRow
                  label="JWKS URI"
                  htmlFor="client-settings-jwks-uri"
                  hint="HTTPS or loopback endpoint serving this client's public JWK Set."
                >
                  <Input
                    id="client-settings-jwks-uri"
                    value={jwksUri}
                    onChange={(e) => setJwksUri(e.target.value)}
                    placeholder="https://app.example.com/.well-known/jwks.json"
                  />
                  {jwksUriProblem && (
                    <p role="alert" className="mt-1 text-xs text-destructive">
                      {jwksUriProblem}
                    </p>
                  )}
                </KcRow>
                <KcRow
                  label="Inline Public JWKS JSON"
                  htmlFor="client-settings-jwks-json"
                  hint='JSON object with a non-empty "keys" array where each JWK has a "kid". Private key fields (d, p, q, dp, dq, qi, k, oth) are rejected.'
                >
                  <Textarea
                    id="client-settings-jwks-json"
                    rows={6}
                    className="font-mono text-xs"
                    aria-invalid={jwksJsonProblem ? true : undefined}
                    value={jwksJson}
                    onChange={(e) => setJwksJson(e.target.value)}
                    placeholder={'{"keys":[{"kty":"RSA","kid":"key-1","use":"sig","alg":"RS256","n":"...","e":"AQAB"}]}'}
                  />
                  {jwksJsonProblem && (
                    <p role="alert" className="mt-1 text-xs text-destructive">
                      {jwksJsonProblem}
                    </p>
                  )}
                </KcRow>
                {saveBar}
              </Card>
            ) : (
              <Card className="stack p-5">
                <h3 className="font-semibold">Client secret</h3>
                <p className="muted text-sm">
                  Token endpoint authentication: {client.tokenEndpointAuthMethod ?? 'client_secret_basic'}.
                  Secrets are shown once when created or rotated.
                </p>
                <div className="actions">
                  <Button type="button" variant="outline" onClick={onRotate}>
                    <RefreshCw size={14} />
                    Rotate client secret
                  </Button>
                </div>
              </Card>
            )}
          </form>

          <Card className="stack p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">Quickstart</h3>
                <p className="muted text-sm">
                  Endpoints and integration snippets for this client. Replace placeholder secrets or keys
                  with values from your secret store.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                title="Copy KLOCK_ISSUER_URL, KLOCK_CLIENT_ID, and KLOCK_REDIRECT_URI"
                onClick={() => void copyEnv()}
              >
                {copiedEnv ? <Check size={14} /> : <Copy size={14} />}
                {copiedEnv ? 'Copied .env' : 'Copy .env'}
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <CopyValue label="Client ID" value={client.clientId} />
              <CopyValue label="Issuer URL" value={issuer} />
              <CopyValue label="Discovery URL" value={`${issuer}/.well-known/openid-configuration`} />
            </div>
            <div className="grid gap-2">
              {quickstartExamples.map((example) => (
                <details key={example.label} className="rounded-lg border bg-muted/30 p-3">
                  <summary className="cursor-pointer text-sm font-medium">{example.label}</summary>
                  <pre className="mt-2 overflow-auto text-xs">
                    <code>{example.code}</code>
                  </pre>
                </details>
              ))}
            </div>
            {code && <HostedSignIn client={client} issuer={issuer} />}
          </Card>
        </div>
      )}

      {tab === 'access' && (
        <div className="stack">
          <form onSubmit={saveSettings}>
            <Card className="stack p-5">
              <div>
                <h3 className="font-semibold">Sign-in Access Control</h3>
                <p className="muted text-sm">
                  Control which tenant users are permitted to authenticate into this client.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors',
                    accessPolicy === 'everyone' && 'border-primary bg-primary/5',
                  )}
                >
                  <input
                    type="radio"
                    name="accessPolicy"
                    value="everyone"
                    checked={accessPolicy === 'everyone'}
                    onChange={() => setAccessPolicy('everyone')}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block font-medium">Everyone in tenant</span>
                    <span className="muted block text-xs">
                      Any active user in this tenant can sign in.
                    </span>
                  </span>
                </label>
                <label
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors',
                    accessPolicy === 'assigned' && 'border-primary bg-primary/5',
                  )}
                >
                  <input
                    type="radio"
                    name="accessPolicy"
                    value="assigned"
                    checked={accessPolicy === 'assigned'}
                    onChange={() => setAccessPolicy('assigned')}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block font-medium">Assigned roles &amp; users only</span>
                    <span className="muted block text-xs">
                      Restrict sign-in to selected roles or specific users.
                    </span>
                  </span>
                </label>
              </div>

              {accessPolicy === 'assigned' && (
                <AssignedAccessPicker
                  selectedRoles={allowedRoles}
                  selectedUsers={allowedUserIds}
                  onToggleRole={toggleAccessRole}
                  onToggleUser={toggleAccessUser}
                />
              )}

              <p className="muted text-xs">
                Enforced at /oauth2/authorize. Unassigned users receive access_denied.
              </p>
              {saveBar}
            </Card>
          </form>

          <Card className="p-5">
            <form className="stack" onSubmit={saveApp}>
              <h3 className="font-semibold">My Apps Launcher Tile</h3>
              <ClientAppFields client={client} onLogoSaved={onReload} onDirtyChange={setAppDirty} />
              <div className="actions">
                <Button type="submit" disabled={appSaving || !appDirty}>
                  {appSaving ? 'Saving…' : 'Save My Apps settings'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {tab === 'branding' && (
        <form
          className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:items-start"
          onSubmit={saveSettings}
        >
          <Card className="stack p-5">
            <div>
              <h3 className="font-semibold">Hosted login &amp; consent page</h3>
              <p className="muted text-sm">
                Control how the Klock-hosted sign-in and consent screens look for this client.
              </p>
            </div>
            <KcRow label="Login theme" htmlFor="client-settings-login-theme">
              <Select
                id="client-settings-login-theme"
                value={loginTheme}
                onChange={(e) => setLoginTheme(e.target.value)}
              >
                <option value="klock.v1">klock.v1 (Default)</option>
                <option value="klock.v2">klock.v2 (Compact)</option>
              </Select>
            </KcRow>
            <KcToggleRow
              id="client-settings-display-client"
              label="Display client on screen"
              hint="Show the application name on the hosted sign-in page."
              checked={displayClientOnScreen}
              onChange={setDisplayClientOnScreen}
            />
            <KcRow
              label="Consent screen text"
              htmlFor="client-settings-consent-text"
              hint="Optional message shown on the consent screen (max 500 chars)."
            >
              <Textarea
                id="client-settings-consent-text"
                rows={2}
                maxLength={500}
                value={consentScreenText}
                onChange={(e) => setConsentScreenText(e.target.value)}
                placeholder="By continuing, you allow this application to read your profile."
              />
            </KcRow>
            <KcRow
              label="Login / consent HTML"
              htmlFor="client-settings-login-html"
              hint="Safe structural HTML (div, p, h1-h4, strong, a[https://], img[data:image/png]). Scripts and event handlers are blocked."
            >
              <Textarea
                id="client-settings-login-html"
                rows={6}
                maxLength={4000}
                className="font-mono text-xs"
                aria-invalid={htmlProblem ? true : undefined}
                value={loginHtml}
                onChange={(e) => setLoginHtml(e.target.value)}
                placeholder={'<div class="brand-banner"><strong>Welcome to Acme</strong></div>'}
              />
              {htmlProblem && (
                <p role="alert" className="text-xs text-destructive">
                  {htmlProblem}
                </p>
              )}
            </KcRow>
            <KcRow
              label="Login / consent CSS"
              htmlFor="client-settings-login-css"
              hint="Scoped visual CSS rules. External url() and @import are blocked."
            >
              <Textarea
                id="client-settings-login-css"
                rows={6}
                maxLength={4000}
                className="font-mono text-xs"
                aria-invalid={cssProblem ? true : undefined}
                value={loginCss}
                onChange={(e) => setLoginCss(e.target.value)}
                placeholder={'.brand-banner { padding: 10px; border-radius: 8px; background: #ede9fe; color: #312e81; }'}
              />
              {cssProblem && (
                <p role="alert" className="text-xs text-destructive">
                  {cssProblem}
                </p>
              )}
            </KcRow>
            {saveBar}
          </Card>

          <div className="stack lg:sticky lg:top-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">Live preview</span>
              <div role="group" aria-label="Preview screen" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
                {(
                  [
                    ['login', 'Login'],
                    ['consent', 'Consent'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={previewVariant === key}
                    onClick={() => setPreviewVariant(key)}
                    className={cn(
                      'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                      previewVariant === key
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <LoginBrandingPreview
              variant={previewVariant}
              clientName={name}
              displayClientOnScreen={displayClientOnScreen}
              html={loginHtml}
              css={loginCss}
              consentRequired={consentRequired}
              consentText={consentScreenText}
              scopes={assignedScopes}
            />
          </div>
        </form>
      )}

      {tab === 'tokens' && (
        <div className="stack">
          <form className="stack" onSubmit={saveSettings}>
            <Card className="stack p-5">
              <div>
                <h3 className="font-semibold">Token Lifetimes &amp; Re-authentication Policy</h3>
                <p className="muted text-sm">
                  Override tenant token TTLs, enforce re-authentication age, and select the ID token
                  signing algorithm.
                </p>
              </div>
              <DurationSettingRow
                id="client-settings-access-ttl"
                label="Access token TTL"
                hint="Lifetime of issued access tokens (0 uses tenant default of 10m)."
                value={accessTokenTtlSeconds}
                onChange={setAccessTokenTtlSeconds}
                presets={[
                  { value: 0, label: 'Default (10m)' },
                  { value: 300, label: '5 minutes (300s)' },
                  { value: 900, label: '15 minutes (900s)' },
                  { value: 1800, label: '30 minutes (1800s)' },
                  { value: 3600, label: '1 hour (3600s)' },
                ]}
              />
              <DurationSettingRow
                id="client-settings-id-ttl"
                label="ID token TTL"
                hint="Lifetime of issued OIDC ID tokens (0 matches access token)."
                value={idTokenTtlSeconds}
                onChange={setIdTokenTtlSeconds}
                presets={[
                  { value: 0, label: 'Match access token' },
                  { value: 300, label: '5 minutes (300s)' },
                  { value: 900, label: '15 minutes (900s)' },
                  { value: 3600, label: '1 hour (3600s)' },
                ]}
              />
              <DurationSettingRow
                id="client-settings-refresh-ttl"
                label="Refresh token TTL"
                hint="Lifetime of issued refresh tokens (0 uses tenant default of 30d)."
                value={refreshTokenTtlSeconds}
                onChange={setRefreshTokenTtlSeconds}
                presets={[
                  { value: 0, label: 'Default (30d)' },
                  { value: 86400, label: '1 day (86400s)' },
                  { value: 604800, label: '7 days (604800s)' },
                  { value: 7776000, label: '90 days (7776000s)' },
                  { value: 31536000, label: '365 days (31536000s)' },
                ]}
              />
              <DurationSettingRow
                id="client-settings-default-max-age"
                label="Default max_age"
                hint="Maximum authentication age before re-authentication is required (0 disables)."
                value={defaultMaxAgeSeconds}
                onChange={setDefaultMaxAgeSeconds}
                presets={[
                  { value: 0, label: 'None' },
                  { value: 900, label: '15 minutes (900s)' },
                  { value: 3600, label: '1 hour (3600s)' },
                  { value: 28800, label: '8 hours (28800s)' },
                  { value: 86400, label: '24 hours (86400s)' },
                ]}
              />
              <KcRow
                label="ID token signing algorithm"
                htmlFor="client-settings-id-alg"
                hint="Preferred signing algorithm for ID tokens issued to this client."
              >
                <Select
                  id="client-settings-id-alg"
                  value={idTokenSignedResponseAlg}
                  onChange={(e) =>
                    setIdTokenSignedResponseAlg(e.target.value as '' | 'EdDSA' | 'RS256')
                  }
                >
                  <option value="">Tenant default</option>
                  <option value="EdDSA">EdDSA</option>
                  <option value="RS256">RS256</option>
                </Select>
              </KcRow>
            </Card>

            <Card className="stack p-5">
              <div>
                <h3 className="font-semibold">Allowed Scopes</h3>
                <p className="muted text-sm">Scopes this client is allowed to request.</p>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th>Protocol</th>
                      <th>Description</th>
                      <th className="w-40">Assigned type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {availableScopes.map((scope) => {
                      const locked = scope.name === 'offline_access' && !refresh
                      return (
                        <tr key={scope.name}>
                          <td>
                            <code className="text-xs">{scope.name}</code>
                          </td>
                          <td className="whitespace-nowrap text-sm">
                            {scope.protocol === 'openid-connect' ? 'OpenID Connect' : scope.protocol}
                          </td>
                          <td className="muted text-sm">
                            {scope.description || '—'}
                            {locked && ' Enable Refresh tokens in Settings to assign.'}
                          </td>
                          <td>
                            <Select
                              aria-label={`Assigned type for ${scope.name}`}
                              value={scopeAssignment(scope.name)}
                              disabled={locked}
                              onChange={(e) =>
                                setScopeAssignment(
                                  scope.name,
                                  e.target.value as ClientScopeAssignment,
                                )
                              }
                            >
                              <option value="default">Default</option>
                              <option value="optional">Optional</option>
                              <option value="unassigned">Unassigned</option>
                            </Select>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <KcRow label="Custom scopes" htmlFor="client-settings-custom-scopes" hint="Space- or comma-separated.">
                <Input
                  id="client-settings-custom-scopes"
                  value={customScopes}
                  onChange={(e) => setCustomScopes(e.target.value)}
                  placeholder="read:users"
                />
              </KcRow>
              {saveBar}
            </Card>
          </form>

          <TokenClaimsPreviewCard
            client={client}
            defaultScope={assignedScopes.join(' ') || client.scopes.join(' ')}
          />
        </div>
      )}

      {tab === 'sessions' && (
        <div className="stack">
          <ClientSessionsCard clientId={client.id} />

          <Card className="stack p-5">
            <h3 className="font-semibold">Recent Audit Activity</h3>
            <p className="muted text-sm">
              Inspect sign-in volume, failure reasons, and audit records scoped to{' '}
              <code>{client.clientId}</code>.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                className="link text-sm"
                href={`${consoleBase}/analytics?application_id=${encodeURIComponent(client.clientId)}`}
              >
                Open Analytics for {client.name} →
              </a>
              <a
                className="link text-sm"
                href={`${consoleBase}/audit-logs?application_id=${encodeURIComponent(client.clientId)}`}
              >
                Open Audit Logs for {client.name} →
              </a>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}

function TokenClaimsPreviewCard({
  client,
  defaultScope,
}: {
  client: Client
  defaultScope: string
}) {
  const usersLoad = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))
  const orgsLoad = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })).catch(
      () => [] as components['schemas']['AdminOrganization'][],
    ),
  )
  const [userId, setUserId] = useState('')
  const [orgId, setOrgId] = useState('')
  const [scope, setScope] = useState(defaultScope)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<TokenPreviewResponse>()
  const [payloadTab, setPayloadTab] = useState<'id' | 'access' | 'userinfo'>('id')
  const [copiedJson, setCopiedJson] = useState(false)

  const users = usersLoad.data ?? []
  const organizations = orgsLoad.data ?? []

  useEffect(() => {
    if (!userId && users.length > 0) {
      setUserId(users[0].id)
    }
  }, [userId, users])

  async function runPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!userId || busy) return
    setBusy(true)
    setError('')
    try {
      const preview = await unwrap(
        api.POST('/api/v1/admin/clients/{id}/preview-token', {
          params: { path: { id: client.id } },
          body: {
            userId,
            ...(orgId ? { orgId } : {}),
            ...(scope.trim() ? { scope: scope.trim() } : {}),
          },
        }),
      )
      setResult(preview)
    } catch (cause) {
      setResult(undefined)
      setError(cause instanceof Error ? cause.message : 'Could not preview token claims.')
    } finally {
      setBusy(false)
    }
  }

  const activeClaims =
    payloadTab === 'id'
      ? (result?.idTokenClaims ?? {})
      : payloadTab === 'access'
        ? (result?.accessTokenClaims ?? {})
        : (result?.userinfoClaims ?? {})
  const formattedJson = JSON.stringify(activeClaims, null, 2)

  async function copyPayload() {
    try {
      await navigator.clipboard.writeText(formattedJson)
      setCopiedJson(true)
      window.setTimeout(() => setCopiedJson(false), 1800)
    } catch {
      setCopiedJson(false)
    }
  }

  return (
    <Card className="stack p-5">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Code2 size={16} /> Preview Token Claims
        </h3>
        <p className="muted mt-0.5 text-sm">
          Simulate decoded ID token, access token, and UserInfo payloads for a tenant user without
          minting live tokens or sessions.
        </p>
      </div>

      {usersLoad.error && <Alert>{usersLoad.error}</Alert>}

      <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => void runPreview(e)}>
        <Field label="Tenant user">
          <Select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            disabled={usersLoad.loading || users.length === 0 || busy}
            required
          >
            {usersLoad.loading ? (
              <option value="">Loading users…</option>
            ) : users.length === 0 ? (
              <option value="">No users in tenant</option>
            ) : (
              users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.email}
                  {user.status !== 'active' ? ` [${user.status}]` : ''}
                </option>
              ))
            )}
          </Select>
        </Field>

        <Field label="Organization (optional)">
          <Select
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            disabled={orgsLoad.loading || busy}
          >
            <option value="">None (tenant-level)</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} ({org.slug})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Scope" hint="Space-separated. Leave blank to use client defaults.">
          <Input
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            placeholder="openid profile email"
            spellCheck={false}
          />
        </Field>

        <div className="md:col-span-3 flex justify-end">
          <Button type="submit" disabled={busy || !userId}>
            {busy ? 'Previewing…' : 'Preview token'}
          </Button>
        </div>
      </form>

      {error && <Alert>{error}</Alert>}

      {result && (
        <div className="stack gap-4 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Access decision:</span>
              <Badge variant={result.allowed ? 'success' : 'destructive'}>
                {result.allowed ? 'Allowed' : 'Denied'}
              </Badge>
              {!result.allowed && result.denyReason && (
                <span className="text-xs text-destructive">{result.denyReason}</span>
              )}
            </div>
            <div className="muted text-xs">
              Effective scope: <code>{result.effectiveScope || '(none)'}</code>
            </div>
          </div>

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b">
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Token payload views">
                {(
                  [
                    ['id', 'ID Token'],
                    ['access', 'Access Token'],
                    ['userinfo', 'UserInfo'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={payloadTab === key}
                    onClick={() => setPayloadTab(key)}
                    className={cn(
                      '-mb-px border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                      payloadTab === key
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mb-1.5"
                onClick={() => void copyPayload()}
              >
                {copiedJson ? <Check size={13} /> : <Copy size={13} />}
                {copiedJson ? 'Copied JSON' : 'Copy JSON'}
              </Button>
            </div>
            {payloadTab !== 'access' && Object.keys(activeClaims).length === 0 && (
              <p className="muted text-xs">
                Include the <code>openid</code> scope to populate ID Token and UserInfo claims.
              </p>
            )}
            <pre className="max-h-80 overflow-auto rounded-lg border bg-card p-3.5 font-mono text-xs leading-5 select-all">
              <code>{formattedJson}</code>
            </pre>
          </div>

          <div className="grid gap-2">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Claim Sources
            </span>
            {result.claimSources.length === 0 ? (
              <p className="muted text-xs">No scope-mapped claims for this request.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {result.claimSources.map((src) => (
                  <span
                    key={`${src.scope}:${src.claim}:${src.source}`}
                    title={`Scope: ${src.scope} · Targets: ${src.targets.join(', ')}`}
                    className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1 text-xs"
                  >
                    <code className="font-medium text-foreground">{src.claim}</code>
                    <span className="text-muted-foreground">←</span>
                    <code className="text-brand">{src.source}</code>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="grid min-w-0 gap-1 rounded-lg border bg-card p-3">
      <span className="muted text-xs">{label}</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  )
}

function buildClientExamples(client: Client, preset: PresetKey, issuer: string) {
  const primary = buildCreatedSnippet(client, preset, issuer)
  const clientId = client.clientId || 'your-client-id'
  const grants = client.grantTypes ?? []
  const isM2M = preset === 'm2m' || (grants.includes('client_credentials') && !grants.includes('authorization_code'))
  const method =
    client.tokenEndpointAuthMethod ??
    (client.confidential === false ? 'none' : 'client_secret_basic')
  const redirect = client.redirectUris?.[0] ?? 'https://app.example.com/callback'
  const requirePkce = client.requirePkce !== false
  const examples: { label: string; code: string }[] = []
  if (method === 'private_key_jwt') {
    const grantLine = isM2M
      ? `grant_type: 'client_credentials',`
      : `grant_type: 'authorization_code', code, redirect_uri: ${JSON.stringify(redirect)},`
    examples.push({
      label: 'Node.js (private_key_jwt assertion)',
      code: `import { SignJWT, importPKCS8 } from 'jose';
const privateKey = await importPKCS8(process.env.KLOCK_CLIENT_PRIVATE_KEY, 'RS256');
const assertion = await new SignJWT({})
  .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
  .setIssuer(${JSON.stringify(clientId)})
  .setSubject(${JSON.stringify(clientId)})
  .setAudience(${JSON.stringify(`${issuer}/oauth2/token`)})
  .setJti(crypto.randomUUID())
  .setIssuedAt()
  .setExpirationTime('60s')
  .sign(privateKey);

const token = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    ${grantLine}
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: assertion,
  }),
}).then((r) => r.json());`,
    })
  }
  if (isM2M) {
    if (method !== 'private_key_jwt') {
      examples.push({ label: 'curl', code: primary })
    } else {
      examples.push({
        label: 'curl (private_key_jwt)',
        code: `curl -X POST ${issuer}/oauth2/token \\
  -d "grant_type=client_credentials" \\
  -d "client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer" \\
  -d "client_assertion=YOUR_SIGNED_JWT"`,
      })
    }
    examples.push({
      label: 'Go',
      code:
        method === 'private_key_jwt'
          ? `tokenURL := ${JSON.stringify(`${issuer}/oauth2/token`)}
// Sign a short-lived RS256/ES256 JWT assertion with iss=sub=${JSON.stringify(clientId)}, aud=tokenURL, unique jti, and exp<=5m.
form := url.Values{
    "grant_type":            {"client_credentials"},
    "client_assertion_type": {"urn:ietf:params:oauth:client-assertion-type:jwt-bearer"},
    "client_assertion":      {signedAssertionJWT},
}
req, _ := http.NewRequest("POST", tokenURL, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
resp, _ := http.DefaultClient.Do(req)`
          : method === 'client_secret_post'
            ? `tokenURL := ${JSON.stringify(`${issuer}/oauth2/token`)}
form := url.Values{"grant_type": {"client_credentials"}}
form.Set("client_id", ${JSON.stringify(clientId)})
form.Set("client_secret", os.Getenv("KLOCK_CLIENT_SECRET"))
req, _ := http.NewRequest("POST", tokenURL, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
resp, _ := http.DefaultClient.Do(req)`
            : `tokenURL := ${JSON.stringify(`${issuer}/oauth2/token`)}
form := url.Values{"grant_type": {"client_credentials"}}
req, _ := http.NewRequest("POST", tokenURL, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
req.SetBasicAuth(${JSON.stringify(clientId)}, os.Getenv("KLOCK_CLIENT_SECRET"))
resp, _ := http.DefaultClient.Do(req)`,
    })
    examples.push({
      label: 'Python',
      code:
        method === 'private_key_jwt'
          ? `import httpx
# Sign a short-lived RS256/ES256 JWT assertion with iss=sub=${JSON.stringify(clientId)}, aud=${JSON.stringify(`${issuer}/oauth2/token`)}, unique jti, and exp<=5m.
token = httpx.post(
    ${JSON.stringify(`${issuer}/oauth2/token`)},
    data={
        "grant_type": "client_credentials",
        "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        "client_assertion": signed_assertion_jwt,
    },
).json()`
          : `import os, httpx
token = httpx.post(
    ${JSON.stringify(`${issuer}/oauth2/token`)},
    ${method === 'client_secret_post'
      ? `data={"grant_type": "client_credentials", "client_id": ${JSON.stringify(clientId)}, "client_secret": os.environ["KLOCK_CLIENT_SECRET"]},`
      : `auth=(${JSON.stringify(clientId)}, os.environ["KLOCK_CLIENT_SECRET"]), data={"grant_type": "client_credentials"},`}
).json()`,
    })
    return examples
  }
  if (preset === 'spa' || client.confidential === false) {
    examples.push({ label: 'JavaScript (PKCE)', code: primary })
    examples.push({
      label: 'React (PKCE)',
      code: `// Call startSignIn() from an event handler and exchangeCode(code) in your callback route.
${primary}`,
    })
    return examples
  }
  examples.push({ label: 'Next.js (server-side BFF)', code: primary })
  const goVerifier = requirePkce ? '\nform.Set("code_verifier", verifier) // read from the session cookie set at login' : ''
  examples.push({
    label: 'Go',
    code:
      method === 'private_key_jwt'
        ? `// Sign a short-lived RS256/ES256 JWT assertion with iss=sub=${JSON.stringify(clientId)}, aud=${JSON.stringify(`${issuer}/oauth2/token`)}, unique jti, and exp<=5m.
form := url.Values{
    "grant_type":            {"authorization_code"},
    "code":                  {code},
    "redirect_uri":          {${JSON.stringify(redirect)}},
    "client_assertion_type": {"urn:ietf:params:oauth:client-assertion-type:jwt-bearer"},
    "client_assertion":      {signedAssertionJWT},
}${goVerifier}
req, _ := http.NewRequest("POST", ${JSON.stringify(`${issuer}/oauth2/token`)}, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")`
        : method === 'client_secret_post'
          ? `form := url.Values{
    "grant_type": {"authorization_code"},
    "code": {code},
    "redirect_uri": {${JSON.stringify(redirect)}},
}
form.Set("client_id", ${JSON.stringify(clientId)})
form.Set("client_secret", os.Getenv("KLOCK_CLIENT_SECRET"))${goVerifier}
req, _ := http.NewRequest("POST", ${JSON.stringify(`${issuer}/oauth2/token`)}, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")`
          : `form := url.Values{
    "grant_type": {"authorization_code"},
    "code": {code},
    "redirect_uri": {${JSON.stringify(redirect)}},
}${goVerifier}
req, _ := http.NewRequest("POST", ${JSON.stringify(`${issuer}/oauth2/token`)}, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
req.SetBasicAuth(${JSON.stringify(clientId)}, os.Getenv("KLOCK_CLIENT_SECRET"))`,
  })
  const pyVerifier = requirePkce ? ', "code_verifier": verifier' : ''
  examples.push({
    label: 'Python',
    code:
      method === 'private_key_jwt'
        ? `import httpx
# Sign a short-lived RS256/ES256 JWT assertion with iss=sub=${JSON.stringify(clientId)}, aud=${JSON.stringify(`${issuer}/oauth2/token`)}, unique jti, and exp<=5m.
token = httpx.post(
    ${JSON.stringify(`${issuer}/oauth2/token`)},
    data={
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": ${JSON.stringify(redirect)},
        "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        "client_assertion": signed_assertion_jwt${pyVerifier},
    },
).json()`
        : `import os, httpx
token = httpx.post(
    ${JSON.stringify(`${issuer}/oauth2/token`)},
    ${method === 'client_secret_post'
      ? `data={"grant_type": "authorization_code", "code": code, "redirect_uri": ${JSON.stringify(redirect)}, "client_id": ${JSON.stringify(clientId)}, "client_secret": os.environ["KLOCK_CLIENT_SECRET"]${pyVerifier}},`
      : `auth=(${JSON.stringify(clientId)}, os.environ["KLOCK_CLIENT_SECRET"]), data={"grant_type": "authorization_code", "code": code, "redirect_uri": ${JSON.stringify(redirect)}${pyVerifier}},`}
).json()`,
  })
  return examples
}

function buildCreatedSnippet(client: Client, preset: PresetKey, issuer: string) {
  const clientId = client.clientId || 'your-client-id'
  const grants = client.grantTypes ?? []
  const redirect = client.redirectUris?.[0] ?? 'https://app.example.com/callback'
  const scopes = client.scopes?.length ? client.scopes.join(' ') : 'openid profile email'
  const method =
    client.tokenEndpointAuthMethod ??
    (client.confidential === false ? 'none' : 'client_secret_basic')
  if (preset === 'm2m' || (grants.includes('client_credentials') && !grants.includes('authorization_code'))) {
    if (method === 'private_key_jwt') {
      return `curl -X POST ${issuer}/oauth2/token \\
  -d "grant_type=client_credentials" \\
  -d "client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer" \\
  -d "client_assertion=YOUR_SIGNED_JWT"`
    }
    if (method === 'client_secret_post') {
      return `curl -X POST ${issuer}/oauth2/token \\
  -d "grant_type=client_credentials" \\
  -d "client_id=${clientId}" \\
  -d "client_secret=YOUR_CLIENT_SECRET"`
    }
    return `curl -X POST ${issuer}/oauth2/token \\
  -u "${clientId}:YOUR_CLIENT_SECRET" \\
  -d "grant_type=client_credentials"`
  }
  if (preset === 'spa' || client.confidential === false) {
    return `// Public PKCE client — no client secret
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
sessionStorage.setItem('pkce_verifier', verifier);
const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
authUrl.searchParams.set('code_challenge', challenge);
authUrl.searchParams.set('code_challenge_method', 'S256');
window.location.assign(authUrl);

// On your redirect URI, exchange the authorization code:
async function exchangeCode(code) {
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: ${JSON.stringify(redirect)},
      client_id: ${JSON.stringify(clientId)},
      code_verifier: sessionStorage.getItem('pkce_verifier'),
    }),
  });
  return response.json();
}`
  }
  if (preset === 'web') {
    const requirePkce = client.requirePkce !== false
    const verifierSetup = requirePkce
      ? `\n  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');`
      : ''
    const pkceParams = requirePkce
      ? `\n  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');`
      : ''
    const redirectReturn = requirePkce
      ? `\n  const headers = new Headers({ Location: authUrl.toString() });
  headers.append('Set-Cookie', 'pkce_verifier=' + verifier + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
  return new Response(null, { status: 302, headers });`
      : '\n  return Response.redirect(authUrl);'
    const verifierRead = requirePkce
      ? `\n  const verifier = request.cookies.get('pkce_verifier')?.value;\n  if (!verifier) return Response.json({ error: 'missing_pkce_verifier' }, { status: 400 });`
      : ''
    const verifierLine = requirePkce ? '\n      code_verifier: verifier,' : ''
    if (method === 'private_key_jwt') {
      return `// 1. Start sign-in: app/api/auth/login/route.js
import crypto from 'node:crypto';
export async function GET() {
  const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
  authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
  authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
  authUrl.searchParams.set('state', crypto.randomUUID());${verifierSetup}${pkceParams}${redirectReturn}
}

// 2. Exchange code: app/api/auth/callback/route.js
import { SignJWT, importPKCS8 } from 'jose';
export async function GET(request) {
  const code = new URL(request.url).searchParams.get('code');
  if (!code) return Response.json({ error: 'missing_code' }, { status: 400 });${verifierRead}
  const privateKey = await importPKCS8(process.env.KLOCK_CLIENT_PRIVATE_KEY, 'RS256');
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
    .setIssuer(${JSON.stringify(clientId)})
    .setSubject(${JSON.stringify(clientId)})
    .setAudience(${JSON.stringify(`${issuer}/oauth2/token`)})
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(privateKey);
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: ${JSON.stringify(redirect)},
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,${verifierLine}
    }),
  });
  return Response.json(await response.json());
}`
    }
    if (method === 'client_secret_post') {
      return `// 1. Start sign-in: app/api/auth/login/route.js
import crypto from 'node:crypto';
export async function GET() {
  const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
  authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
  authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
  authUrl.searchParams.set('state', crypto.randomUUID());${verifierSetup}${pkceParams}${redirectReturn}
}

// 2. Exchange code: app/api/auth/callback/route.js
export async function GET(request) {
  const code = new URL(request.url).searchParams.get('code');
  if (!code) return Response.json({ error: 'missing_code' }, { status: 400 });${verifierRead}
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: ${JSON.stringify(clientId)},
      client_secret: process.env.KLOCK_CLIENT_SECRET,
      code,
      redirect_uri: ${JSON.stringify(redirect)},${verifierLine}
    }),
  });
  return Response.json(await response.json());
}`
    }
    return `// 1. Start sign-in: app/api/auth/login/route.js
import crypto from 'node:crypto';
export async function GET() {
  const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
  authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
  authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
  authUrl.searchParams.set('state', crypto.randomUUID());${verifierSetup}${pkceParams}${redirectReturn}
}

// 2. Exchange code: app/api/auth/callback/route.js
export async function GET(request) {
  const code = new URL(request.url).searchParams.get('code');
  if (!code) return Response.json({ error: 'missing_code' }, { status: 400 });${verifierRead}
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(${JSON.stringify(clientId)} + ':' + process.env.KLOCK_CLIENT_SECRET), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: ${JSON.stringify(redirect)},${verifierLine}
    }),
  });
  return Response.json(await response.json());
}`
  }
  const requirePkce = client.requirePkce !== false
  if (requirePkce) {
    return `// Authorization Code + PKCE (S256) request
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
sessionStorage.setItem('pkce_verifier', verifier);
const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
authUrl.searchParams.set('code_challenge', challenge);
authUrl.searchParams.set('code_challenge_method', 'S256');
window.location.assign(authUrl);

// Exchange the code server-side at ${issuer}/oauth2/token with your client credentials and code_verifier.`
  }
  return `// Authorization Code request
const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});`
}

function ClientCreatedCard({
  created,
  issuer,
  onDismiss,
}: {
  created: { client: Client; secret?: string; preset: PresetKey }
  issuer: string
  onDismiss: () => void
}) {
  const examples = buildClientExamples(created.client, created.preset, issuer)
  return (
    <Card className="stack border-emerald-500/30 bg-emerald-500/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Client created — copy credentials now</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <p className="muted text-sm">
        {created.secret
          ? 'Copy these values now. The client secret is shown only once.'
          : 'Copy your client identifier and OIDC endpoints to finish integrating your application.'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <CopyValue label="Client ID" value={created.client.clientId} />
        {created.secret && <CopyValue label="Client Secret" value={created.secret} />}
        <CopyValue label="Issuer URL" value={issuer} />
        <CopyValue label="Discovery URL" value={`${issuer}/.well-known/openid-configuration`} />
      </div>
      {created.secret && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Store the client secret securely — it will not be shown again.
        </p>
      )}
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Integration examples</span>
        <div className="grid gap-2">
          {examples.map((example) => (
            <details key={example.label} className="rounded-lg border bg-card p-3">
              <summary className="cursor-pointer text-sm font-medium">{example.label}</summary>
              <pre className="mt-2 overflow-auto text-xs">
                <code>{example.code}</code>
              </pre>
            </details>
          ))}
        </div>
      </div>
      <HostedSignIn client={created.client} issuer={issuer} />
    </Card>
  )
}

type OidcAppKind = 'web' | 'spa' | 'native' | 'm2m'
type AppTypeFilter = 'all' | 'oidc' | 'oidc_web' | 'oidc_spa' | 'oidc_native' | 'oidc_m2m' | 'saml'
type SelectedApp = { protocol: 'oidc'; id: string } | { protocol: 'saml'; id: string }

function classifyOidcClient(client: Client): OidcAppKind {
  if (!client.grantTypes.includes('authorization_code')) return 'm2m'
  if (client.confidential) return 'web'
  const hasNativeUri = client.redirectUris.some(
    (uri) =>
      uri.startsWith('http://127.0.0.1') ||
      uri.startsWith('http://localhost') ||
      (!uri.startsWith('https://') && !uri.startsWith('http://')),
  )
  return hasNativeUri ? 'native' : 'spa'
}

const OIDC_KIND_LABELS: Record<OidcAppKind, string> = {
  web: 'Web Application',
  spa: 'Single-Page Application',
  native: 'Native Application',
  m2m: 'API Services',
}

function EndpointsDiscoveryPanel({
  issuer,
  samlData,
  samlLoading,
  samlError,
  onRetrySaml,
}: {
  issuer: string
  samlData?: AdminSAMLAppsResponse
  samlLoading: boolean
  samlError?: string
  onRetrySaml: () => void
}) {
  const oidcEndpoints = [
    { label: 'Issuer URL', value: issuer },
    {
      label: 'OIDC Discovery URL',
      value: `${issuer}/.well-known/openid-configuration`,
      href: `${issuer}/.well-known/openid-configuration`,
    },
    {
      label: 'JWKS URI',
      value: `${issuer}/.well-known/jwks.json`,
      href: `${issuer}/.well-known/jwks.json`,
    },
    { label: 'Authorization Endpoint', value: `${issuer}/oauth2/authorize` },
    { label: 'Token Endpoint', value: `${issuer}/oauth2/token` },
    { label: 'UserInfo Endpoint', value: `${issuer}/oauth2/userinfo` },
    { label: 'Introspection Endpoint', value: `${issuer}/oauth2/introspect` },
    { label: 'Revocation Endpoint', value: `${issuer}/oauth2/revoke` },
    { label: 'End Session (Logout) Endpoint', value: `${issuer}/oauth2/logout` },
  ]

  return (
    <div className="stack">
      <Card className="stack p-5">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <AppWindow size={18} /> OIDC &amp; OAuth 2.1 Discovery Endpoints
          </h2>
          <p className="muted mt-0.5">
            Standard OpenID Connect and OAuth 2.1 endpoints for integrating tenant applications.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {oidcEndpoints.map((ep) => (
            <MetadataRow key={ep.label} label={ep.label} value={ep.value} href={ep.href} />
          ))}
        </div>
      </Card>

      {samlError ? (
        <Alert>
          {samlError}{' '}
          <button type="button" className="link" onClick={onRetrySaml}>
            Retry
          </button>
        </Alert>
      ) : samlLoading && !samlData ? (
        <Loading />
      ) : samlData ? (
        <IdpMetadataCard data={samlData} />
      ) : null}
    </div>
  )
}

function CreateAppIntegrationDialog({
  roles,
  users,
  onClose,
  onCreatedOidc,
  onCreatedSaml,
}: {
  roles: components['schemas']['AdminRole'][]
  users: components['schemas']['AdminUser'][]
  onClose: () => void
  onCreatedOidc: (client: Client, secret: string | undefined, preset: PresetKey) => void
  onCreatedSaml: (app: AdminSAMLApp) => void
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [protocol, setProtocol] = useState<'oidc' | 'saml'>('oidc')
  const [oidcType, setOidcType] = useState<OidcAppKind>('web')

  // Step 2A (OIDC) state
  const [oidcName, setOidcName] = useState('')
  const [oidcClientId, setOidcClientId] = useState('')
  const [oidcGrants, setOidcGrants] = useState<string[]>(CLIENT_PRESETS.web.grants)
  const [oidcRedirectUris, setOidcRedirectUris] = useState('')
  const [oidcPostLogoutUris, setOidcPostLogoutUris] = useState('')
  const [oidcAssignment, setOidcAssignment] = useState<
    'everyone' | 'assigned_roles' | 'assigned_users' | 'admin_only'
  >('everyone')
  const [oidcRoleNames, setOidcRoleNames] = useState<string[]>([])
  const [oidcUserIds, setOidcUserIds] = useState<string[]>([])

  // Step 2B (SAML) state
  const [samlName, setSamlName] = useState('')
  const [samlSlug, setSamlSlug] = useState('')
  const [samlAcsUrl, setSamlAcsUrl] = useState('')
  const [samlEntityId, setSamlEntityId] = useState('')
  const [samlNameIdFormat, setSamlNameIdFormat] = useState('email')
  const [samlSignAssertion, setSamlSignAssertion] = useState(true)
  const [samlSignResponse, setSamlSignResponse] = useState(true)
  const [samlAttrRows, setSamlAttrRows] = useState<AttrRow[]>([])
  const [samlAccessPolicy, setSamlAccessPolicy] = useState('everyone')
  const [samlRoleIds, setSamlRoleIds] = useState<string[]>([])
  const [samlUserIds, setSamlUserIds] = useState<string[]>([])
  const [samlAlwaysDisplay, setSamlAlwaysDisplay] = useState(false)
  const [samlLaunchUrl, setSamlLaunchUrl] = useState('')
  const [samlLogoUrl, setSamlLogoUrl] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function chooseOidcType(next: OidcAppKind) {
    setOidcType(next)
    setOidcGrants(CLIENT_PRESETS[next].grants)
  }

  function toggleListItem(list: string[], value: string, setter: (next: string[]) => void) {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
  }

  function toggleGrant(grant: string) {
    setOidcGrants((prev) =>
      prev.includes(grant) ? prev.filter((item) => item !== grant) : [...prev, grant],
    )
  }

  async function submitOidc(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const trimmedName = oidcName.trim()
    if (!trimmedName) {
      setError('Enter an app integration name.')
      return
    }
    if (oidcGrants.length === 0) {
      setError('Select at least one grant type.')
      return
    }
    const preset = CLIENT_PRESETS[oidcType]
    const codeEnabled = oidcGrants.includes('authorization_code')
    const redirectUris = readUriLines(oidcRedirectUris)
    const postLogoutRedirectUris = readUriLines(oidcPostLogoutUris)
    const redirectProblem = validateUriText(redirectUris.join('\n'), codeEnabled, codeEnabled)
    if (redirectProblem) {
      setError(redirectProblem)
      return
    }
    const postLogoutProblem = codeEnabled
      ? validateUriText(postLogoutRedirectUris.join('\n'), false, false)
      : ''
    if (postLogoutProblem) {
      setError(postLogoutProblem)
      return
    }

    const generatedId = slugifyClientId(trimmedName) || `client-${Math.random().toString(36).slice(2, 10)}`
    const finalClientId = oidcClientId.trim() || generatedId

    let accessPolicy: 'everyone' | 'assigned' = 'everyone'
    let allowedRoles: string[] = []
    let allowedUserIds: string[] = []
    if (oidcAssignment === 'assigned_roles') {
      accessPolicy = 'assigned'
      allowedRoles = oidcRoleNames
    } else if (oidcAssignment === 'assigned_users') {
      accessPolicy = 'assigned'
      allowedUserIds = oidcUserIds
    } else if (oidcAssignment === 'admin_only') {
      accessPolicy = 'assigned'
      const adminRoles = resolveAdminRoleNames(roles)
      if (adminRoles.length === 0) {
        setError('No tenant administrator role with klock.admin permission was found.')
        return
      }
      allowedRoles = adminRoles
    }

    const body: components['schemas']['ClientInput'] = {
      name: trimmedName,
      clientId: finalClientId,
      description: '',
      alwaysDisplayInUi: false,
      confidential: preset.confidential,
      grantTypes: oidcGrants,
      scopes: preset.scopes,
      defaultScopes: [],
      redirectUris: codeEnabled ? redirectUris : [],
      postLogoutRedirectUris: codeEnabled ? postLogoutRedirectUris : [],
      enabled: true,
      consentRequired: true,
      webOrigins: [],
      rootUrl: '',
      homeUrl: '',
      adminUrl: '',
      loginTheme: 'klock.v1',
      displayClientOnScreen: false,
      consentScreenText: '',
      loginHtml: '',
      loginCss: '',
      frontChannelLogoutEnabled: false,
      backchannelLogoutUrl: '',
      backchannelLogoutSessionRequired: true,
      backchannelLogoutRevokeOffline: false,
      logoutConfirmation: false,
      requireDpop: false,
      requirePkce: preset.requirePkce,
      tokenEndpointAuthMethod: preset.method,
      jwksUri: '',
      jwksJson: '',
      accessPolicy,
      allowedRoles,
      allowedUserIds,
      accessTokenTtlSeconds: 0,
      idTokenTtlSeconds: 0,
      refreshTokenTtlSeconds: 0,
      defaultMaxAgeSeconds: 0,
      idTokenSignedResponseAlg: '',
    }

    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api.POST('/api/v1/admin/clients', { body }))
      const listAfter = await unwrap(api.GET('/api/v1/admin/clients'))
      const registered = listAfter.find((c) => c.clientId === body.clientId) ?? {
        id: '',
        ...body,
      }
      onCreatedOidc(registered, created.secret, oidcType)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create OIDC application.')
    } finally {
      setBusy(false)
    }
  }

  async function submitSaml(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const attributeMapping: Record<string, string> = {}
    for (const row of samlAttrRows) {
      const k = row.key.trim()
      const v = row.value.trim()
      if (k && v) attributeMapping[k] = v
    }

    const body: SAMLAppInput = {
      name: samlName.trim(),
      ...(samlSlug.trim() ? { slug: samlSlug.trim() } : {}),
      entityId: samlEntityId.trim(),
      acsUrl: samlAcsUrl.trim(),
      nameIdFormat: samlNameIdFormat,
      attributeMapping,
      signAssertion: samlSignAssertion,
      signResponse: samlSignResponse,
      enabled: true,
      accessPolicy: samlAccessPolicy,
      allowedRoleIds: samlAccessPolicy === 'assigned_roles' ? samlRoleIds : [],
      allowedUserIds: samlAccessPolicy === 'assigned_users' ? samlUserIds : [],
      alwaysDisplayInUi: samlAlwaysDisplay,
      ...(samlLaunchUrl.trim() ? { launchUrl: samlLaunchUrl.trim() } : {}),
      ...(samlLogoUrl.trim() ? { logoUrl: samlLogoUrl.trim() } : {}),
    }

    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api.POST('/api/v1/admin/saml-apps', { body }))
      onCreatedSaml(created)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create SAML 2.0 application.')
    } finally {
      setBusy(false)
    }
  }

  const codeEnabled = oidcGrants.includes('authorization_code')

  return (
    <Dialog
      open
      className="w-[min(94vw,42rem)]"
      title={
        step === 1
          ? 'Create a new app integration'
          : protocol === 'oidc'
            ? `New OIDC App Integration · ${OIDC_KIND_LABELS[oidcType]}`
            : 'New SAML 2.0 App Integration'
      }
      description={
        step === 1
          ? 'Choose a sign-in method and application type to configure your integration.'
          : protocol === 'oidc'
            ? 'Configure OpenID Connect settings, redirect URIs, and user assignments.'
            : 'Configure SAML 2.0 Service Provider endpoints, assertions, and assignments.'
      }
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      {step === 1 ? (
        <div className="stack">
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Sign-in method</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setProtocol('oidc')}
                className={cn(
                  'rounded-lg border bg-card p-3.5 text-left text-sm transition-colors hover:bg-muted',
                  protocol === 'oidc' && 'border-primary bg-primary/5',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <AppWindow size={16} /> OIDC - OpenID Connect
                </span>
                <span className="muted mt-1 block text-xs">
                  Token-based OAuth 2.1 authentication for web, SPA, native, and API services.
                </span>
              </button>
              <button
                type="button"
                onClick={() => setProtocol('saml')}
                className={cn(
                  'rounded-lg border bg-card p-3.5 text-left text-sm transition-colors hover:bg-muted',
                  protocol === 'saml' && 'border-primary bg-primary/5',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <ShieldCheck size={16} /> SAML 2.0
                </span>
                <span className="muted mt-1 block text-xs">
                  XML-based SSO federation for enterprise Service Providers.
                </span>
              </button>
            </div>
          </fieldset>

          {protocol === 'oidc' && (
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Application type</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['web', 'spa', 'native', 'm2m'] as const).map((kind) => {
                  const preset = CLIENT_PRESETS[kind]
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => chooseOidcType(kind)}
                      className={cn(
                        'rounded-lg border bg-card p-3 text-left text-sm transition-colors hover:bg-muted',
                        oidcType === kind && 'border-primary bg-primary/5',
                      )}
                    >
                      <span className="block font-medium">{OIDC_KIND_LABELS[kind]}</span>
                      <span className="muted block text-xs">{preset.subtitle}</span>
                      <span className="muted block text-xs">{preset.detail}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}

          <div className="actions">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                setError('')
                setStep(2)
              }}
            >
              Next
            </Button>
          </div>
        </div>
      ) : protocol === 'oidc' ? (
        <form className="stack" onSubmit={(e) => void submitOidc(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="App integration name">
              <Input
                required
                autoFocus
                value={oidcName}
                onChange={(e) => setOidcName(e.target.value)}
                placeholder="Customer Portal"
              />
            </Field>
            <Field label="Client ID" hint="Optional. Auto-generated from name if blank.">
              <Input
                value={oidcClientId}
                onChange={(e) => setOidcClientId(e.target.value)}
                placeholder="customer-portal"
              />
            </Field>
          </div>

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Grant types</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {[
                { value: 'authorization_code', label: 'Authorization Code' },
                { value: 'refresh_token', label: 'Refresh Token' },
                { value: 'client_credentials', label: 'Client Credentials' },
              ].map((grant) => (
                <label
                  key={grant.value}
                  className="flex items-center gap-2 rounded-lg border p-2.5 text-sm"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={oidcGrants.includes(grant.value)}
                    onChange={() => toggleGrant(grant.value)}
                  />
                  <span>{grant.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {codeEnabled && (
            <>
              <Field
                label="Sign-in redirect URIs"
                hint="Exact HTTPS or loopback http:// callback URL(s), one per line."
              >
                <Textarea
                  required
                  value={oidcRedirectUris}
                  onChange={(e) => setOidcRedirectUris(e.target.value)}
                  placeholder={CLIENT_PRESETS[oidcType].redirectPlaceholder}
                />
              </Field>
              <Field label="Sign-out redirect URIs" hint="Optional post-logout redirect URIs, one per line.">
                <Textarea
                  value={oidcPostLogoutUris}
                  onChange={(e) => setOidcPostLogoutUris(e.target.value)}
                  placeholder="https://app.example.com"
                />
              </Field>
            </>
          )}

          <Field label="Assignments">
            <Select
              value={oidcAssignment}
              onChange={(e) =>
                setOidcAssignment(
                  e.target.value as 'everyone' | 'assigned_roles' | 'assigned_users' | 'admin_only',
                )
              }
            >
              {ACCESS_POLICIES.map((policy) => (
                <option key={policy.value} value={policy.value}>
                  {policy.label}
                </option>
              ))}
            </Select>
          </Field>

          {oidcAssignment === 'assigned_roles' && (
            <Field label="Allowed roles">
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                {roles.length === 0 ? (
                  <span className="muted">No roles available.</span>
                ) : (
                  roles.map((role) => (
                    <label key={role.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={oidcRoleNames.includes(role.name)}
                        onChange={() => toggleListItem(oidcRoleNames, role.name, setOidcRoleNames)}
                      />
                      <span>{role.name}</span>
                    </label>
                  ))
                )}
              </div>
            </Field>
          )}

          {oidcAssignment === 'assigned_users' && (
            <Field label="Allowed users">
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                {users.length === 0 ? (
                  <span className="muted">No users available.</span>
                ) : (
                  users.map((user) => (
                    <label key={user.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={oidcUserIds.includes(user.id)}
                        onChange={() => toggleListItem(oidcUserIds, user.id, setOidcUserIds)}
                      />
                      <span className="truncate">{user.email}</span>
                    </label>
                  ))
                )}
              </div>
            </Field>
          )}

          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setError('')
                setStep(1)
              }}
            >
              Back
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      ) : (
        <form className="stack" onSubmit={(e) => void submitSaml(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="App name">
              <Input
                required
                autoFocus
                value={samlName}
                onChange={(e) => setSamlName(e.target.value)}
                placeholder="AWS Console"
              />
            </Field>
            <Field label="Slug" hint="Optional. Auto-generated from name if blank.">
              <Input
                value={samlSlug}
                onChange={(e) => setSamlSlug(e.target.value)}
                placeholder="aws-console"
              />
            </Field>
          </div>

          <Field label="Single sign-on URL (ACS URL)">
            <Input
              required
              type="url"
              value={samlAcsUrl}
              onChange={(e) => setSamlAcsUrl(e.target.value)}
              placeholder="https://signin.aws.amazon.com/saml"
            />
          </Field>

          <Field label="Audience URI (SP Entity ID)">
            <Input
              required
              value={samlEntityId}
              onChange={(e) => setSamlEntityId(e.target.value)}
              placeholder="urn:amazon:webservices"
            />
          </Field>

          <Field label="Name ID format">
            <Select value={samlNameIdFormat} onChange={(e) => setSamlNameIdFormat(e.target.value)}>
              {NAME_ID_FORMATS.map((fmt) => (
                <option key={fmt.value} value={fmt.value}>
                  {fmt.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={samlSignAssertion}
                onChange={(e) => setSamlSignAssertion(e.target.checked)}
              />
              <span>Sign Assertion</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={samlSignResponse}
                onChange={(e) => setSamlSignResponse(e.target.checked)}
              />
              <span>Sign Response</span>
            </label>
          </div>

          <SamlAttributeEditor rows={samlAttrRows} onChange={setSamlAttrRows} />

          <Field label="Assignments">
            <Select value={samlAccessPolicy} onChange={(e) => setSamlAccessPolicy(e.target.value)}>
              {ACCESS_POLICIES.map((policy) => (
                <option key={policy.value} value={policy.value}>
                  {policy.label}
                </option>
              ))}
            </Select>
          </Field>

          {samlAccessPolicy === 'assigned_roles' && (
            <Field label="Allowed roles">
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                {roles.length === 0 ? (
                  <span className="muted">No roles available.</span>
                ) : (
                  roles.map((role) => (
                    <label key={role.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={samlRoleIds.includes(role.id)}
                        onChange={() => toggleListItem(samlRoleIds, role.id, setSamlRoleIds)}
                      />
                      <span>{role.name}</span>
                    </label>
                  ))
                )}
              </div>
            </Field>
          )}

          {samlAccessPolicy === 'assigned_users' && (
            <Field label="Allowed users">
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                {users.length === 0 ? (
                  <span className="muted">No users available.</span>
                ) : (
                  users.map((user) => (
                    <label key={user.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={samlUserIds.includes(user.id)}
                        onChange={() => toggleListItem(samlUserIds, user.id, setSamlUserIds)}
                      />
                      <span className="truncate">{user.email}</span>
                    </label>
                  ))
                )}
              </div>
            </Field>
          )}

          <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={samlAlwaysDisplay}
              onChange={(e) => setSamlAlwaysDisplay(e.target.checked)}
            />
            <span>Always display in My Apps</span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Launch URL" hint="Optional override for My Apps.">
              <Input
                type="url"
                value={samlLaunchUrl}
                onChange={(e) => setSamlLaunchUrl(e.target.value)}
                placeholder="https://app.example.com"
              />
            </Field>
            <Field label="Logo URL" hint="Optional icon URL for My Apps.">
              <Input
                value={samlLogoUrl}
                onChange={(e) => setSamlLogoUrl(e.target.value)}
                placeholder="https://app.example.com/icon.png"
              />
            </Field>
          </div>

          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setError('')
                setStep(1)
              }}
            >
              Back
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  )
}

export function Clients({ issuer: propIssuer }: { issuer?: string } = {}) {
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const samlApps = useLoad(() => unwrap(api.GET('/api/v1/admin/saml-apps')))
  const roles = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const users = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))

  const [action, setAction] = useState<Action>()
  const [deleteSamlTarget, setDeleteSamlTarget] = useState<AdminSAMLApp>()
  const [wizardOpen, setWizardOpen] = useState(false)
  const [selectedApp, setSelectedApp] = useState<SelectedApp>()
  const [subtab, setSubtab] = useState<'apps' | 'discovery'>('apps')
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<AppTypeFilter>('all')
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
  const [secret, setSecret] = useState('')
  const [clientPreset, setClientPreset] = useState<PresetKey>('web')
  const [createdClient, setCreatedClient] = useState<{
    client: Client
    secret?: string
    preset: PresetKey
  }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const issuer = propIssuer || location.origin + tenantBase

  function open(next?: Action) {
    if (busy) return
    setError('')
    if (next?.kind === 'client' && !next.client) setClientPreset('web')
    setAction(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy) return
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const grants = form.getAll('grant').map(String)
    const redirectUris = readUriLines(text('redirectUris'))
    const postLogoutRedirectUris = readUriLines(text('postLogoutRedirectUris'))
    const codeEnabled = grants.includes('authorization_code')
    let body: components['schemas']['ClientInput'] | undefined
    let appBody: components['schemas']['ClientAppInput'] | undefined
    if (action.kind === 'app') {
      const interactive = action.client.grantTypes.includes('authorization_code')
      const launchUrl = interactive ? text('launchUrl') : ''
      const published = interactive && form.get('published') === 'on'
      if (published && !launchUrl) {
        setError('Enter a sign-in initiation URL before publishing.')
        return
      }
      if (launchUrl && !validLaunchURL(launchUrl)) {
        setError(
          'Specify an HTTPS launch URL or a loopback HTTP URL without credentials, fragments, wildcards or whitespace.',
        )
        return
      }
      appBody = {
        description: text('description'),
        logo: text('logo'),
        launchUrl,
        published,
        roles: interactive ? form.getAll('appRole').map(String) : [],
        userIds: interactive ? form.getAll('appUser').map(String) : [],
      }
    }
    if (action.kind === 'client') {
      const redirectProblem = validateUriText(redirectUris.join('\n'), codeEnabled, codeEnabled)
      if (redirectProblem) {
        setError(redirectProblem)
        return
      }
      const postLogoutProblem = codeEnabled
        ? validateUriText(postLogoutRedirectUris.join('\n'), false, false)
        : ''
      if (postLogoutProblem) {
        setError(postLogoutProblem)
        return
      }
      const scopes = [
        ...form.getAll('scope').map(String),
        ...text('customScopes').split(/[\s,]+/).filter(Boolean),
      ]
      const { client } = action
      const confidential = client ? client.confidential : form.get('confidential') === 'on'
      const tokenEndpointAuthMethod: TokenMethod = confidential
        ? ((text('tokenEndpointAuthMethod') as TokenMethod) || 'client_secret_basic')
        : 'none'
      const requirePkce = confidential ? form.get('requirePkce') === 'S256' : true
      const jwksUri = confidential && tokenEndpointAuthMethod === 'private_key_jwt' ? text('jwksUri') : ''
      const jwksJson = confidential && tokenEndpointAuthMethod === 'private_key_jwt' ? text('jwksJson') : ''
      const jwksProblem = validateJwksConfig(tokenEndpointAuthMethod, jwksUri, jwksJson)
      if (jwksProblem) {
        setError(jwksProblem)
        return
      }
      const description = text('description')
      if (description.length > 240) {
        setError('Description must be 240 characters or fewer.')
        return
      }
      body = {
        name: text('name'),
        clientId: client ? client.clientId : text('clientId'),
        description,
        alwaysDisplayInUi: false,
        confidential,
        grantTypes: grants,
        scopes: Array.from(new Set(scopes)),
        defaultScopes: [],
        redirectUris: codeEnabled ? redirectUris : [],
        postLogoutRedirectUris: codeEnabled ? postLogoutRedirectUris : [],
        enabled: true,
        consentRequired: true,
        webOrigins: [],
        rootUrl: '',
        homeUrl: '',
        adminUrl: '',
        loginTheme: 'klock.v1',
        displayClientOnScreen: false,
        consentScreenText: '',
        loginHtml: '',
        loginCss: '',
        frontChannelLogoutEnabled: false,
        backchannelLogoutUrl: '',
        backchannelLogoutSessionRequired: true,
        backchannelLogoutRevokeOffline: false,
        logoutConfirmation: false,
        requireDpop: form.get('requireDpop') === 'on',
        requirePkce,
        tokenEndpointAuthMethod,
        jwksUri,
        jwksJson,
        accessPolicy: 'everyone',
        allowedRoles: [],
        allowedUserIds: [],
        accessTokenTtlSeconds: 0,
        idTokenTtlSeconds: 0,
        refreshTokenTtlSeconds: 0,
        defaultMaxAgeSeconds: 0,
        idTokenSignedResponseAlg: '',
      }
    }
    setBusy(true)
    setError('')
    try {
      switch (action.kind) {
        case 'client': {
          const { client } = action
          const finalBody = body
          if (!finalBody) break
          if (client) {
            await unwrap(
              api.PUT('/api/v1/admin/clients/{id}', {
                params: { path: { id: client.id } },
                body: finalBody,
              }),
            )
          } else {
            const created = await unwrap(api.POST('/api/v1/admin/clients', { body: finalBody }))
            const listAfter = await unwrap(api.GET('/api/v1/admin/clients'))
            const registered = listAfter.find((c) => c.clientId === finalBody.clientId)
            setCreatedClient({
              client: registered ?? {
                id: '',
                ...finalBody,
              },
              secret: created.secret,
              preset: clientPreset,
            })
            if (registered) setSelectedApp({ protocol: 'oidc', id: registered.id })
          }
          clients.reload()
          break
        }
        case 'app': {
          if (!appBody) break
          await unwrap(
            api.PUT('/api/v1/admin/clients/{id}/app', {
              params: { path: { id: action.client.id } },
              body: appBody,
            }),
          )
          clients.reload()
          break
        }
        case 'rotate': {
          const rotated = await unwrap(
            api.POST('/api/v1/admin/clients/{id}/rotate', {
              params: { path: { id: action.client.id } },
            }),
          )
          setSecret(rotated.secret)
          break
        }
        case 'delete':
          await unwrap(
            api.DELETE('/api/v1/admin/clients/{id}', { params: { path: { id: action.client.id } } }),
          )
          if (selectedApp?.protocol === 'oidc' && selectedApp.id === action.client.id) {
            setSelectedApp(undefined)
          }
          clients.reload()
          break
      }
      setAction(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save changes.')
    } finally {
      setBusy(false)
    }
  }

  const selectedClient =
    selectedApp?.protocol === 'oidc'
      ? clients.data?.find((item) => item.id === selectedApp.id)
      : undefined
  const selectedSamlApp =
    selectedApp?.protocol === 'saml'
      ? samlApps.data?.apps.find((item) => item.id === selectedApp.id)
      : undefined

  type UnifiedItem =
    | {
        protocol: 'oidc'
        id: string
        name: string
        identifier: string
        description: string
        oidcKind: OidcAppKind
        client: Client
      }
    | {
        protocol: 'saml'
        id: string
        name: string
        identifier: string
        description: string
        app: AdminSAMLApp
      }

  const unifiedApps: UnifiedItem[] = [
    ...(clients.data ?? []).map((client) => ({
      protocol: 'oidc' as const,
      id: client.id,
      name: client.name,
      identifier: client.clientId,
      description: client.description ?? '',
      oidcKind: classifyOidcClient(client),
      client,
    })),
    ...(samlApps.data?.apps ?? []).map((app) => ({
      protocol: 'saml' as const,
      id: app.id,
      name: app.name,
      identifier: app.entityId,
      description: app.description ?? '',
      app,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name))

  const normalizedQuery = query.trim().toLowerCase()
  const filteredApps = unifiedApps.filter((item) => {
    if (typeFilter === 'saml' && item.protocol !== 'saml') return false
    if (typeFilter === 'oidc' && item.protocol !== 'oidc') return false
    if (typeFilter.startsWith('oidc_')) {
      if (item.protocol !== 'oidc') return false
      if (`oidc_${item.oidcKind}` !== typeFilter) return false
    }
    if (!normalizedQuery) return true
    const haystack = [
      item.name,
      item.identifier,
      item.description,
      item.protocol === 'saml' ? item.app.slug : '',
      item.protocol === 'saml' ? item.app.acsUrl : '',
    ]
    return haystack.some((v) => v.toLowerCase().includes(normalizedQuery))
  })

  const loadingAny = (clients.loading && !clients.data) || (samlApps.loading && !samlApps.data)

  return (
    <div className="stack">
      {selectedClient ? (
        <>
          {createdClient && (
            <ClientCreatedCard created={createdClient} issuer={issuer} onDismiss={() => setCreatedClient(undefined)} />
          )}
          <ClientDetail
            key={selectedClient.id}
            client={selectedClient}
            issuer={issuer}
            onBack={() => setSelectedApp(undefined)}
            onReload={() => clients.reload()}
            onRotate={() => open({ kind: 'rotate', client: selectedClient })}
            onDelete={() => open({ kind: 'delete', client: selectedClient })}
          />
        </>
      ) : selectedSamlApp ? (
        <SamlAppDetail
          key={selectedSamlApp.id}
          app={selectedSamlApp}
          idpData={samlApps.data}
          roles={roles.data ?? []}
          users={users.data ?? []}
          onBack={() => setSelectedApp(undefined)}
          onReload={() => samlApps.reload()}
          onDelete={() => setDeleteSamlTarget(selectedSamlApp)}
        />
      ) : (
        <section className="stack">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 border-b" role="tablist" aria-label="Applications views">
              <button
                type="button"
                role="tab"
                aria-selected={subtab === 'apps'}
                onClick={() => setSubtab('apps')}
                className={cn(
                  '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                  subtab === 'apps'
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                Applications ({unifiedApps.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subtab === 'discovery'}
                onClick={() => setSubtab('discovery')}
                className={cn(
                  '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                  subtab === 'discovery'
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                Endpoints &amp; Discovery
              </button>
            </div>
            <Button onClick={() => setWizardOpen(true)}>
              <Plus />
              Create App Integration
            </Button>
          </div>

          {createdClient && (
            <ClientCreatedCard created={createdClient} issuer={issuer} onDismiss={() => setCreatedClient(undefined)} />
          )}

          {subtab === 'discovery' ? (
            <EndpointsDiscoveryPanel
              issuer={issuer}
              samlData={samlApps.data}
              samlLoading={samlApps.loading}
              samlError={samlApps.error}
              onRetrySaml={() => samlApps.reload()}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <Input
                    type="search"
                    className="max-w-xs"
                    aria-label="Search applications"
                    placeholder="Search by name, client ID, or entity ID"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <Select
                    className="w-auto min-w-44"
                    aria-label="Filter by protocol or type"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as AppTypeFilter)}
                  >
                    <option value="all">All applications</option>
                    <option value="oidc">OIDC (All)</option>
                    <option value="oidc_web">OIDC · Web Application</option>
                    <option value="oidc_spa">OIDC · Single-Page Application</option>
                    <option value="oidc_native">OIDC · Native Application</option>
                    <option value="oidc_m2m">OIDC · API Services</option>
                    <option value="saml">SAML 2.0</option>
                  </Select>
                </div>
                <div className="inline-flex items-center rounded-lg border bg-card p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                    aria-label="List view"
                    aria-pressed={viewMode === 'list'}
                    onClick={() => setViewMode('list')}
                  >
                    <List size={15} />
                    List
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                    aria-label="Grid view"
                    aria-pressed={viewMode === 'grid'}
                    onClick={() => setViewMode('grid')}
                  >
                    <LayoutGrid size={15} />
                    Grid
                  </Button>
                </div>
              </div>

              {clients.error && <Alert>{clients.error}</Alert>}
              {samlApps.error && <Alert>{samlApps.error}</Alert>}

              {loadingAny ? (
                <Card>
                  <Loading />
                </Card>
              ) : filteredApps.length === 0 ? (
                <Card>
                  <Empty
                    title={unifiedApps.length === 0 ? 'No applications' : 'No matching applications'}
                    description={
                      unifiedApps.length === 0
                        ? 'Create an OIDC or SAML 2.0 app integration to get started.'
                        : 'Try adjusting your search query or protocol filter.'
                    }
                    action={
                      unifiedApps.length === 0 ? (
                        <Button onClick={() => setWizardOpen(true)}>
                          <Plus />
                          Create App Integration
                        </Button>
                      ) : undefined
                    }
                  />
                </Card>
              ) : viewMode === 'grid' ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredApps.map((item) => {
                    const isOidc = item.protocol === 'oidc'
                    const enabled = isOidc ? item.client.enabled !== false : item.app.enabled
                    const published = isOidc ? item.client.published : item.app.alwaysDisplayInUi
                    return (
                      <Card
                        key={`${item.protocol}:${item.id}`}
                        className="flex flex-col justify-between gap-4 p-4 transition-colors hover:border-primary/40"
                      >
                        <div className="stack gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              className="link text-left text-base font-semibold"
                              onClick={() => setSelectedApp({ protocol: item.protocol, id: item.id })}
                            >
                              {item.name}
                            </button>
                            <Badge variant="default">{isOidc ? 'OIDC' : 'SAML 2.0'}</Badge>
                          </div>
                          <code className="muted truncate text-xs" title={item.identifier}>
                            {item.identifier}
                          </code>
                          {item.description && (
                            <p className="muted line-clamp-2 text-xs">{item.description}</p>
                          )}
                          <div className="flex flex-wrap gap-1 pt-1">
                            <Badge variant={enabled ? 'success' : 'secondary'}>
                              {enabled ? 'Enabled' : 'Disabled'}
                            </Badge>
                            {isOidc ? (
                              <Badge variant="secondary">{OIDC_KIND_LABELS[item.oidcKind]}</Badge>
                            ) : (
                              <Badge variant="secondary">
                                {accessPolicyLabel(item.app.accessPolicy)}
                              </Badge>
                            )}
                            {published && <Badge variant="success">My Apps</Badge>}
                          </div>
                        </div>
                        <div className="flex items-center justify-between border-t pt-3">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedApp({ protocol: item.protocol, id: item.id })}
                          >
                            Configure
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${item.name}`}
                            onClick={() => {
                              if (isOidc) {
                                open({ kind: 'delete', client: item.client })
                              } else {
                                setDeleteSamlTarget(item.app)
                              }
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </Card>
                    )
                  })}
                </div>
              ) : (
                <Card>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Application</th>
                          <th>Protocol &amp; Type</th>
                          <th>Access / Grants</th>
                          <th>Status</th>
                          <th className="text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredApps.map((item) => {
                          if (item.protocol === 'oidc') {
                            const { client } = item
                            return (
                              <tr key={`oidc:${client.id}`}>
                                <td>
                                  <div className="flex flex-wrap items-center gap-1.5 font-medium">
                                    <button
                                      type="button"
                                      className="link text-left font-medium"
                                      onClick={() =>
                                        setSelectedApp({ protocol: 'oidc', id: client.id })
                                      }
                                    >
                                      {client.name}
                                    </button>
                                    {client.published && <Badge variant="success">My Apps</Badge>}
                                  </div>
                                  <code className="muted">{client.clientId}</code>
                                  {client.description && (
                                    <div className="muted mt-1 max-w-xs truncate text-xs">
                                      {client.description}
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <div className="flex flex-wrap gap-1">
                                    <Badge variant="default">OIDC</Badge>
                                    <Badge variant="secondary">
                                      {OIDC_KIND_LABELS[item.oidcKind]}
                                    </Badge>
                                  </div>
                                </td>
                                <td>
                                  <div className="flex flex-wrap gap-1">
                                    {client.grantTypes.map((type) => (
                                      <Badge key={type} variant="secondary">
                                        {type.replaceAll('_', ' ')}
                                      </Badge>
                                    ))}
                                  </div>
                                </td>
                                <td>
                                  <Badge variant={client.enabled !== false ? 'success' : 'secondary'}>
                                    {client.enabled !== false ? 'Enabled' : 'Disabled'}
                                  </Badge>
                                </td>
                                <td className="text-right">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Application settings"
                                      aria-label={`Edit ${client.name}`}
                                      onClick={() =>
                                        setSelectedApp({ protocol: 'oidc', id: client.id })
                                      }
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Branding & My Apps"
                                      aria-label={`Branding and My Apps for ${client.name}`}
                                      onClick={() => open({ kind: 'app', client })}
                                    >
                                      <AppWindow />
                                    </Button>
                                    {client.confidential &&
                                      client.tokenEndpointAuthMethod !== 'private_key_jwt' && (
                                        <Button
                                          size="icon"
                                          variant="ghost"
                                          title="Rotate secret"
                                          aria-label={`Rotate ${client.name} secret`}
                                          onClick={() => open({ kind: 'rotate', client })}
                                        >
                                          <RefreshCw />
                                        </Button>
                                      )}
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      title="Delete application"
                                      aria-label={`Delete ${client.name}`}
                                      onClick={() => open({ kind: 'delete', client })}
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            )
                          }
                          const { app } = item
                          return (
                            <tr key={`saml:${app.id}`}>
                              <td>
                                <div className="flex flex-wrap items-center gap-1.5 font-medium">
                                  <button
                                    type="button"
                                    className="link text-left font-medium"
                                    onClick={() => setSelectedApp({ protocol: 'saml', id: app.id })}
                                  >
                                    {app.name}
                                  </button>
                                  {app.alwaysDisplayInUi && <Badge variant="success">My Apps</Badge>}
                                </div>
                                <code className="muted block max-w-xs truncate" title={app.entityId}>
                                  {app.entityId}
                                </code>
                                {app.description && (
                                  <div className="muted mt-1 max-w-xs truncate text-xs">
                                    {app.description}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div className="flex flex-wrap gap-1">
                                  <Badge variant="default">SAML 2.0</Badge>
                                  <Badge variant="secondary">{app.nameIdFormat}</Badge>
                                </div>
                              </td>
                              <td>
                                <Badge variant="secondary">{accessPolicyLabel(app.accessPolicy)}</Badge>
                              </td>
                              <td>
                                <Badge variant={app.enabled ? 'success' : 'secondary'}>
                                  {app.enabled ? 'Enabled' : 'Disabled'}
                                </Badge>
                              </td>
                              <td className="text-right">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    title="SAML settings"
                                    aria-label={`Edit ${app.name}`}
                                    onClick={() => setSelectedApp({ protocol: 'saml', id: app.id })}
                                  >
                                    <Pencil />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    title="Delete SAML app"
                                    aria-label={`Delete ${app.name}`}
                                    onClick={() => setDeleteSamlTarget(app)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </>
          )}
        </section>
      )}

      {wizardOpen && (
        <CreateAppIntegrationDialog
          roles={roles.data ?? []}
          users={users.data ?? []}
          onClose={() => setWizardOpen(false)}
          onCreatedOidc={(client, createdSecret, preset) => {
            setWizardOpen(false)
            setCreatedClient({ client, secret: createdSecret, preset })
            if (client.id) setSelectedApp({ protocol: 'oidc', id: client.id })
            clients.reload()
          }}
          onCreatedSaml={(app) => {
            setWizardOpen(false)
            setSelectedApp({ protocol: 'saml', id: app.id })
            samlApps.reload()
          }}
        />
      )}

      {deleteSamlTarget && (
        <DeleteSamlAppDialog
          app={deleteSamlTarget}
          onClose={() => setDeleteSamlTarget(undefined)}
          onDeleted={() => {
            if (selectedApp?.protocol === 'saml' && selectedApp.id === deleteSamlTarget.id) {
              setSelectedApp(undefined)
            }
            setDeleteSamlTarget(undefined)
            samlApps.reload()
          }}
        />
      )}

      {action && (
        <Dialog
          title={action.kind === 'client' && action.client ? 'Edit OAuth client' : titles[action.kind]}
          open
          onOpenChange={(value) => {
            if (!value) open()
          }}
        >
          <form className="stack" onSubmit={submit}>
            {action.kind === 'client' && (
              <ClientCreateFields preset={clientPreset} onPresetChange={setClientPreset} />
            )}
            {action.kind === 'app' && <ClientAppFields client={action.client} />}
            {action.kind === 'delete' && (
              <p>
                Delete <strong>{action.client.name}</strong>? This application will no longer be able to
                sign in users or request tokens.
              </p>
            )}
            {action.kind === 'rotate' && (
              <p>
                Replace the secret for <strong>{action.client.name}</strong>? The current secret will
                stop working immediately.
              </p>
            )}
            {error && <Alert>{error}</Alert>}
            <div className="actions">
              <Button type="button" variant="outline" disabled={busy} onClick={() => open()}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy}
                variant={action.kind === 'delete' ? 'destructive' : 'default'}
              >
                {busy
                  ? 'Saving…'
                  : action.kind === 'client'
                    ? action.client
                      ? 'Save changes'
                      : 'Create client'
                    : action.kind === 'app'
                      ? 'Save branding & visibility'
                      : titles[action.kind]}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}
