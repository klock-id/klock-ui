import { useState, type FormEvent } from 'react'
import { Check, Copy, KeyRound, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { api, tenantBase, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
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
type APIKey = components['schemas']['AdminAPIKey']
type Action =
  | { kind: 'client'; client?: Client }
  | { kind: 'rotate' | 'delete'; client: Client }
  | { kind: 'key' }
  | { kind: 'revoke'; key: APIKey }

const titles = {
  client: 'Register OAuth client',
  rotate: 'Rotate client secret',
  delete: 'Delete OAuth client',
  key: 'Create API key',
  revoke: 'Revoke API key',
}

type TokenMethod = 'none' | 'client_secret_basic' | 'client_secret_post' | 'client_secret_both'
type PresetKey = 'web' | 'spa' | 'm2m' | 'custom'
const KNOWN_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const
const TOKEN_METHODS: { value: TokenMethod; label: string }[] = [
  { value: 'client_secret_basic', label: 'Basic Header (Recommended)' },
  { value: 'client_secret_post', label: 'POST Body' },
  { value: 'client_secret_both', label: 'Basic or POST' },
  { value: 'none', label: 'None (Public clients only)' },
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
  }
> = {
  web: {
    title: 'Web Application',
    subtitle: 'Server / BFF',
    detail: 'Confidential · Basic auth · PKCE',
    confidential: true,
    method: 'client_secret_basic',
    grants: ['authorization_code', 'refresh_token'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
  },
  spa: {
    title: 'Single-Page / Mobile App',
    subtitle: 'Public · PKCE',
    detail: 'No secret · S256 required',
    confidential: false,
    method: 'none',
    grants: ['authorization_code', 'refresh_token'],
    requirePkce: true,
    scopes: ['openid', 'profile', 'email', 'offline_access'],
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
  },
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

function ClientFields({
  client,
  preset,
  onPresetChange,
}: {
  client?: Client
  preset: PresetKey
  onPresetChange: (preset: PresetKey) => void
}) {
  const isEdit = !!client
  const initialScopes = client?.scopes ?? CLIENT_PRESETS.web.scopes
  const [name, setName] = useState(client?.name ?? '')
  const [clientId, setClientId] = useState(client?.clientId ?? '')
  const [clientIdTouched, setClientIdTouched] = useState(isEdit)
  const [confidential, setConfidential] = useState(
    client?.confidential ?? CLIENT_PRESETS.web.confidential,
  )
  const [tokenMethod, setTokenMethod] = useState<TokenMethod>(
    client?.tokenEndpointAuthMethod ??
      (client?.confidential === false ? 'none' : CLIENT_PRESETS.web.method),
  )
  const [requirePkce, setRequirePkce] = useState(client?.requirePkce ?? true)
  const [code, setCode] = useState(
    client ? client.grantTypes.includes('authorization_code') : true,
  )
  const [refresh, setRefresh] = useState(
    client ? client.grantTypes.includes('refresh_token') : true,
  )
  const [credentials, setCredentials] = useState(
    client ? client.grantTypes.includes('client_credentials') : false,
  )
  const [scopeChecked, setScopeChecked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(KNOWN_SCOPES.map((scope) => [scope, initialScopes.includes(scope)])),
  )
  const [customScopes, setCustomScopes] = useState(
    initialScopes
      .filter((scope) => !(KNOWN_SCOPES as readonly string[]).includes(scope))
      .join(' '),
  )
  const [redirects, setRedirects] = useState((client?.redirectUris ?? []).join('\n'))
  const [postLogout, setPostLogout] = useState(
    (client?.postLogoutRedirectUris ?? []).join('\n'),
  )

  const redirectError = code ? validateUriText(redirects, true, false) : ''
  const postLogoutError = validateUriText(postLogout, false, false)

  function applyPreset(key: PresetKey) {
    if (isEdit) return
    const chosen = CLIENT_PRESETS[key]
    onPresetChange(key)
    setConfidential(chosen.confidential)
    setTokenMethod(chosen.method)
    setRequirePkce(chosen.requirePkce)
    setCode(chosen.grants.includes('authorization_code'))
    setRefresh(chosen.grants.includes('refresh_token'))
    setCredentials(chosen.grants.includes('client_credentials'))
    setScopeChecked(
      Object.fromEntries(KNOWN_SCOPES.map((scope) => [scope, chosen.scopes.includes(scope)])),
    )
    setCustomScopes('')
    if (key === 'm2m') {
      setRedirects('')
      setPostLogout('')
    }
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

  function changeCode(next: boolean) {
    setCode(next)
    if (!next) {
      setRefresh(false)
      setScopeChecked((current) => ({ ...current, offline_access: false }))
    }
  }

  function changeRefresh(next: boolean) {
    setRefresh(next)
    setScopeChecked((current) => ({ ...current, offline_access: next }))
  }

  return (
    <div className="stack">
      {!isEdit && (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Application type</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(CLIENT_PRESETS) as PresetKey[]).map((key) => {
              const option = CLIENT_PRESETS[key]
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={cn(
                    'rounded-lg border bg-card p-3 text-left text-sm transition-colors hover:bg-muted',
                    preset === key && 'border-primary bg-primary/5',
                  )}
                >
                  <span className="block font-medium">{option.title}</span>
                  <span className="muted block text-xs">{option.subtitle}</span>
                  <span className="muted block text-xs">{option.detail}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">General settings</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client name">
            <Input
              required
              name="name"
              value={name}
              autoFocus
              onChange={(event) => {
                const next = event.target.value
                setName(next)
                if (!isEdit && !clientIdTouched) setClientId(slugifyClientId(next))
              }}
            />
          </Field>
          {isEdit ? (
            <Field
              label="Client ID"
              hint="Client ID and authentication mode cannot be changed after creation."
            >
              <div className="flex flex-wrap gap-2 py-1">
                <Badge>{client.clientId}</Badge>
                <Badge variant="default">
                  {confidential ? 'Confidential' : 'Public · PKCE'}
                </Badge>
              </div>
            </Field>
          ) : (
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
          )}
        </div>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Capability config</legend>
        {isEdit ? (
          <p className="muted text-xs">
            {confidential
              ? 'Confidential — client secret required.'
              : 'Public — no client secret; PKCE S256 required.'}
          </p>
        ) : (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="confidential"
              checked={confidential}
              onChange={(event) => changeConfidential(event.target.checked)}
            />
            Client Authentication (confidential client secret)
          </label>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Token Auth Method">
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
          <div className="grid content-end gap-1.5 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="requirePkce"
                checked={confidential ? requirePkce : true}
                disabled={!confidential}
                onChange={(event) => setRequirePkce(event.target.checked)}
              />
              PKCE (S256) required
            </label>
            {confidential && !requirePkce && (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                Legacy RPs only — not recommended.
              </span>
            )}
          </div>
        </div>
        <p className="muted text-xs">
          Implicit, password (ROPC), and plain PKCE flows are disabled per OAuth 2.1.
        </p>
      </fieldset>

      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1 font-medium">Authentication flows (OAuth 2.1)</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="grant"
            value="authorization_code"
            checked={code}
            onChange={(event) => changeCode(event.target.checked)}
          />
          Standard Flow (Authorization Code)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="grant"
            value="refresh_token"
            checked={refresh}
            disabled={!code}
            onChange={(event) => changeRefresh(event.target.checked)}
          />
          Refresh Tokens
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
          Service Account (Client Credentials)
        </label>
      </fieldset>

      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1 font-medium">Scopes</legend>
        <div className="flex flex-wrap gap-3">
          {KNOWN_SCOPES.map((scope) => (
            <label key={scope} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="scope"
                value={scope}
                checked={!!scopeChecked[scope]}
                disabled={scope === 'offline_access' && !refresh}
                onChange={(event) =>
                  setScopeChecked((current) => ({
                    ...current,
                    [scope]: event.target.checked,
                  }))
                }
              />
              {scope}
            </label>
          ))}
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

      {code && (
        <fieldset className="grid gap-3">
          <legend className="text-sm font-medium">Access settings</legend>
          <Field
            label="Redirect URIs"
            hint="One exact HTTPS or loopback http:// URI per line. No wildcards, fragments, or reserved OAuth query parameters."
          >
            <Textarea
              name="redirectUris"
              required
              rows={3}
              value={redirects}
              onChange={(event) => setRedirects(event.target.value)}
              placeholder="https://app.example.com/callback"
            />
          </Field>
          {redirectError && (
            <p role="alert" className="text-xs text-destructive">
              {redirectError}
            </p>
          )}
          <Field
            label="Post-logout redirect URIs"
            hint="Optional exact URIs allowed for RP-Initiated Logout."
          >
            <Textarea
              name="postLogoutRedirectUris"
              rows={3}
              value={postLogout}
              onChange={(event) => setPostLogout(event.target.value)}
              placeholder="https://app.example.com/signed-out"
            />
          </Field>
          {postLogoutError && (
            <p role="alert" className="text-xs text-destructive">
              {postLogoutError}
            </p>
          )}
        </fieldset>
      )}
    </div>
  )
}

function KeyFields() {
  return (
    <>
      <Field label="Key name">
        <Input name="name" required autoFocus placeholder="Deployment pipeline" />
      </Field>
      <Field label="Scopes" hint="Space-separated. klock.admin grants full tenant administration.">
        <Input name="scopes" required placeholder="klock.admin" />
      </Field>
      <Field label="Expires at" hint="Local time. Leave blank for a key that never expires.">
        <Input type="datetime-local" name="expiresAt" />
      </Field>
    </>
  )
}

function KeyStatus({ item }: { item: APIKey }) {
  if (item.revokedAt) return <Badge variant="secondary">Revoked</Badge>
  if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now())
    return <Badge variant="destructive">Expired</Badge>
  return <Badge variant="success">Active</Badge>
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

function buildCreatedSnippet(client: Client, preset: PresetKey, issuer: string) {
  const clientId = client.clientId || 'your-client-id'
  const grants = client.grantTypes ?? []
  const redirect = client.redirectUris?.[0] ?? 'https://app.example.com/callback'
  const scopes = client.scopes?.length ? client.scopes.join(' ') : 'openid profile email'
  const method =
    client.tokenEndpointAuthMethod ??
    (client.confidential === false ? 'none' : 'client_secret_basic')
  if (preset === 'm2m' || (grants.includes('client_credentials') && !grants.includes('authorization_code'))) {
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
const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});
authUrl.searchParams.set('code_challenge', YOUR_S256_CHALLENGE);
authUrl.searchParams.set('code_challenge_method', 'S256');`
  }
  if (preset === 'web') {
    const requirePkce = client.requirePkce !== false
    const verifierLine = requirePkce ? '\n      code_verifier: body.verifier,' : ''
    if (method === 'client_secret_post') {
      return `// Next.js Route Handler (server-side BFF)
export async function POST(request) {
  const body = await request.json();
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: ${JSON.stringify(clientId)},
      client_secret: process.env.KLOCK_CLIENT_SECRET,
      code: body.code,
      redirect_uri: ${JSON.stringify(redirect)},${verifierLine}
    }),
  });
  return Response.json(await response.json());
}`
    }
    return `// Next.js Route Handler (server-side BFF)
export async function POST(request) {
  const body = await request.json();
  const response = await fetch(${JSON.stringify(`${issuer}/oauth2/token`)}, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(${JSON.stringify(clientId)} + ':' + process.env.KLOCK_CLIENT_SECRET), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: body.code,
      redirect_uri: ${JSON.stringify(redirect)},${verifierLine}
    }),
  });
  return Response.json(await response.json());
}`
  }
  const requirePkce = client.requirePkce !== false
  const pkceLines = requirePkce
    ? `\nauthUrl.searchParams.set('code_challenge', YOUR_S256_CHALLENGE);\nauthUrl.searchParams.set('code_challenge_method', 'S256');`
    : ''
  return `// Authorization Code${requirePkce ? ' + PKCE' : ''} request
const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(scopes)});${pkceLines}`
}

function ClientCreatedCard({
  created,
  onDismiss,
}: {
  created: { client: Client; secret?: string; preset: PresetKey }
  onDismiss: () => void
}) {
  const issuer = location.origin + tenantBase
  const snippet = buildCreatedSnippet(created.client, created.preset, issuer)
  return (
    <Card className="stack p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Client created</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <p className="muted text-sm">
        Copy these values now. The client secret is shown only once.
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
        <span className="text-sm font-medium">Integration snippet</span>
        <pre className="overflow-auto rounded-lg bg-muted p-3 text-xs">
          <code>{snippet}</code>
        </pre>
      </div>
    </Card>
  )
}

export function Clients() {
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const keys = useLoad(() => unwrap(api.GET('/api/v1/admin/api-keys')))
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [clientPreset, setClientPreset] = useState<PresetKey>('web')
  const [createdClient, setCreatedClient] = useState<{
    client: Client
    secret?: string
    preset: PresetKey
  }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
    }
    const scopes = [
      ...form.getAll('scope').map(String),
      ...text('customScopes').split(/[\s,]+/).filter(Boolean),
    ]
    const keyScopes = text('scopes').split(/[\s,]+/).filter(Boolean)
    setBusy(true)
    setError('')
    try {
      switch (action.kind) {
        case 'client': {
          const { client } = action
          const confidential = client ? client.confidential : form.get('confidential') === 'on'
          const tokenEndpointAuthMethod: TokenMethod = confidential
            ? ((text('tokenEndpointAuthMethod') as TokenMethod) || 'client_secret_basic')
            : 'none'
          const requirePkce = confidential ? form.get('requirePkce') === 'on' : true
          const body: components['schemas']['ClientInput'] = {
            name: text('name'),
            clientId: client ? client.clientId : text('clientId'),
            confidential,
            grantTypes: grants,
            scopes: Array.from(new Set(scopes)),
            redirectUris: codeEnabled ? redirectUris : [],
            postLogoutRedirectUris: codeEnabled ? postLogoutRedirectUris : [],
            requirePkce,
            tokenEndpointAuthMethod,
          }
          if (client) {
            await unwrap(
              api.PUT('/api/v1/admin/clients/{id}', { params: { path: { id: client.id } }, body }),
            )
          } else {
            const created = await unwrap(api.POST('/api/v1/admin/clients', { body }))
            setCreatedClient({
              client: {
                id: '',
                clientId: body.clientId,
                name: body.name,
                confidential: body.confidential,
                grantTypes: body.grantTypes,
                redirectUris: body.redirectUris,
                scopes: body.scopes,
                requirePkce: body.requirePkce ?? true,
                postLogoutRedirectUris: body.postLogoutRedirectUris ?? [],
                tokenEndpointAuthMethod: body.tokenEndpointAuthMethod,
              },
              secret: created.secret,
              preset: clientPreset,
            })
          }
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
          clients.reload()
          break
        case 'key': {
          const expiry = text('expiresAt')
          const key = await unwrap(
            api.POST('/api/v1/admin/api-keys', {
              body: {
                name: text('name'),
                scopes: keyScopes,
                expiresAt: expiry ? new Date(expiry).toISOString() : undefined,
              },
            }),
          )
          setSecret(key.secret)
          keys.reload()
          break
        }
        case 'revoke':
          await unwrap(
            api.DELETE('/api/v1/admin/api-keys/{id}', { params: { path: { id: action.key.id } } }),
          )
          keys.reload()
          break
      }
      setAction(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save changes.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <section className="stack">
        <div className="toolbar">
          <h2 className="font-semibold">OAuth clients</h2>
          <Button onClick={() => open({ kind: 'client' })}>
            <Plus />
            Register client
          </Button>
        </div>
        {createdClient && (
          <ClientCreatedCard created={createdClient} onDismiss={() => setCreatedClient(undefined)} />
        )}
        <Card>
          {clients.error ? (
            <Alert>{clients.error}</Alert>
          ) : clients.loading ? (
            <Loading />
          ) : !clients.data?.length ? (
            <Empty
              title="No OAuth clients"
              description="Register an application to let it request access tokens."
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Type &amp; Auth</th>
                    <th>Grant types</th>
                    <th>Scopes</th>
                    <th>Redirect URIs</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.data.map((client) => (
                    <tr key={client.id}>
                      <td>
                        <div className="font-medium">{client.name}</div>
                        <code className="muted">{client.clientId}</code>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="secondary">
                            {client.confidential ? 'Confidential' : 'Public · PKCE'}
                          </Badge>
                          <Badge
                            variant={
                              client.confidential && client.requirePkce === false
                                ? 'secondary'
                                : 'default'
                            }
                          >
                            {client.confidential && client.requirePkce === false
                              ? 'PKCE Optional'
                              : 'PKCE S256 Required'}
                          </Badge>
                          <Badge variant="secondary">
                            {client.tokenEndpointAuthMethod ??
                              (client.confidential ? 'client_secret_basic' : 'none')}
                          </Badge>
                        </div>
                      </td>
                      <td>
                        {client.grantTypes.map((type) => (
                          <div key={type}>{type.replaceAll('_', ' ')}</div>
                        ))}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {client.scopes.map((scope) => (
                            <Badge key={scope} variant="secondary">
                              {scope}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div className="max-w-xs whitespace-normal break-all">
                          {client.redirectUris.length
                            ? client.redirectUris.map((uri) => <div key={uri}>{uri}</div>)
                            : '—'}
                          {client.postLogoutRedirectUris?.length ? (
                            <div className="muted mt-1 text-xs">
                              Post-logout:{' '}
                              {client.postLogoutRedirectUris.map((uri) => (
                                <div key={uri}>{uri}</div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Edit client"
                            aria-label={`Edit ${client.name}`}
                            onClick={() => open({ kind: 'client', client })}
                          >
                            <Pencil />
                          </Button>
                          {client.confidential && (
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
                            title="Delete client"
                            aria-label={`Delete ${client.name}`}
                            onClick={() => open({ kind: 'delete', client })}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
      <section className="stack">
        <div className="toolbar">
          <h2 className="font-semibold">Machine API keys</h2>
          <Button variant="outline" onClick={() => open({ kind: 'key' })}>
            <KeyRound />
            Create API key
          </Button>
        </div>
        <Card>
          {keys.error ? (
            <Alert>{keys.error}</Alert>
          ) : keys.loading ? (
            <Loading />
          ) : !keys.data?.length ? (
            <Empty title="No API keys" description="Create a scoped key for a service or integration." />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scopes</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {keys.data.map((key) => (
                    <tr key={key.id}>
                      <td>
                        <div className="font-medium">{key.name}</div>
                        <code className="muted">{key.prefix}…</code>
                      </td>
                      <td>{key.scopes.join(' ')}</td>
                      <td>{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}</td>
                      <td>
                        <KeyStatus item={key} />
                      </td>
                      <td>
                        {!key.revokedAt && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => open({ kind: 'revoke', key })}
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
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
              <ClientFields
                client={action.client}
                preset={clientPreset}
                onPresetChange={setClientPreset}
              />
            )}
            {action.kind === 'key' && <KeyFields />}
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
            {action.kind === 'revoke' && (
              <p>
                Revoke <strong>{action.key.name}</strong>? Services using this key will immediately lose
                access.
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
                variant={
                  action.kind === 'revoke' || action.kind === 'delete' ? 'destructive' : 'default'
                }
              >
                {busy
                  ? 'Saving…'
                  : action.kind === 'client' && action.client
                    ? 'Save changes'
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
