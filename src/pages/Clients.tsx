import { useState, type FormEvent } from 'react'
import { Check, Copy, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
type Action =
  | { kind: 'client'; client?: Client }
  | { kind: 'rotate' | 'delete'; client: Client }

const titles = {
  client: 'Register OAuth client',
  rotate: 'Rotate client secret',
  delete: 'Delete OAuth client',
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

function ClientReview({ body }: { body: components['schemas']['ClientInput'] }) {
  const rows: [string, string][] = [
    ['Client name', body.name || '—'],
    ['Client ID', body.clientId || '—'],
    ['Authentication', body.confidential ? 'Confidential (client secret)' : 'Public · PKCE'],
    ['Token auth method', body.tokenEndpointAuthMethod ?? '—'],
    ['PKCE', body.requirePkce ? 'S256 required' : 'Optional (legacy RPs)'],
    ['Grant types', (body.grantTypes ?? []).join(', ') || '—'],
    ['Scopes', (body.scopes ?? []).join(', ') || '—'],
  ]
  if (body.redirectUris?.length) rows.push(['Redirect URIs', body.redirectUris.join('\n')])
  if (body.postLogoutRedirectUris?.length) {
    rows.push(['Post-logout redirect URIs', body.postLogoutRedirectUris.join('\n')])
  }
  return (
    <div className="stack rounded-lg border bg-muted/40 p-4 text-sm">
      <h3 className="font-semibold">Review application</h3>
      <div className="grid gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-1 sm:grid-cols-[180px_1fr]">
            <span className="muted text-xs">{label}</span>
            <code className="whitespace-pre-wrap break-all text-xs">{value}</code>
          </div>
        ))}
      </div>
    </div>
  )
}

function base64Url(bytes: Uint8Array) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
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
  const examples: { label: string; code: string }[] = []
  if (isM2M) {
    examples.push({ label: 'curl', code: primary })
    examples.push({
      label: 'Go',
      code: method === 'client_secret_post'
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
      code: `import os, httpx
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
      code: `const authUrl = new URL(${JSON.stringify(`${issuer}/oauth2/authorize`)});
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', ${JSON.stringify(clientId)});
authUrl.searchParams.set('redirect_uri', ${JSON.stringify(redirect)});
authUrl.searchParams.set('scope', ${JSON.stringify(client.scopes?.join(' ') || 'openid profile email')});
authUrl.searchParams.set('code_challenge', await s256Challenge(verifier));
authUrl.searchParams.set('code_challenge_method', 'S256');
window.location.assign(authUrl.toString());`,
    })
    return examples
  }
  examples.push({ label: 'Next.js (server-side BFF)', code: primary })
  examples.push({
    label: 'Go',
    code: method === 'client_secret_post'
      ? `form := url.Values{
    "grant_type": {"authorization_code"},
    "code": {code},
    "redirect_uri": {${JSON.stringify(redirect)}},
}
form.Set("client_id", ${JSON.stringify(clientId)})
form.Set("client_secret", os.Getenv("KLOCK_CLIENT_SECRET"))
req, _ := http.NewRequest("POST", ${JSON.stringify(`${issuer}/oauth2/token`)}, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")`
      : `form := url.Values{
    "grant_type": {"authorization_code"},
    "code": {code},
    "redirect_uri": {${JSON.stringify(redirect)}},
}
req, _ := http.NewRequest("POST", ${JSON.stringify(`${issuer}/oauth2/token`)}, strings.NewReader(form.Encode()))
req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
req.SetBasicAuth(${JSON.stringify(clientId)}, os.Getenv("KLOCK_CLIENT_SECRET"))`,
  })
  examples.push({
    label: 'Python',
    code: `import os, httpx
token = httpx.post(
    ${JSON.stringify(`${issuer}/oauth2/token`)},
    ${method === 'client_secret_post'
      ? `data={"grant_type": "authorization_code", "code": code, "redirect_uri": ${JSON.stringify(redirect)}, "client_id": ${JSON.stringify(clientId)}, "client_secret": os.environ["KLOCK_CLIENT_SECRET"]},`
      : `auth=(${JSON.stringify(clientId)}, os.environ["KLOCK_CLIENT_SECRET"]), data={"grant_type": "authorization_code", "code": code, "redirect_uri": ${JSON.stringify(redirect)}},`}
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
  const examples = buildClientExamples(created.client, created.preset, issuer)
  const interactive = (created.client.grantTypes ?? []).includes('authorization_code')
  const [testStatus, setTestStatus] = useState('')
  async function testSignIn() {
    const redirect = created.client.redirectUris?.[0]
    if (!redirect) {
      setTestStatus('Add a redirect URI before testing sign-in.')
      return
    }
    const url = new URL(`${issuer}/oauth2/authorize`)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', created.client.clientId)
    url.searchParams.set('redirect_uri', redirect)
    url.searchParams.set('scope', (created.client.scopes ?? ['openid']).join(' '))
    url.searchParams.set('state', crypto.randomUUID())
    const requirePkce = created.client.confidential === false || created.client.requirePkce !== false
    if (requirePkce) {
      const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
      sessionStorage.setItem(`klock_pkce_${created.client.clientId}`, verifier)
      url.searchParams.set('code_challenge', await pkceChallenge(verifier))
      url.searchParams.set('code_challenge_method', 'S256')
    }
    window.open(url.toString(), '_blank', 'noopener,noreferrer')
    setTestStatus('Authorization request opened in a new tab. Complete sign-in at your redirect URI.')
  }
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
        <span className="text-sm font-medium">Integration examples</span>
        <div className="grid gap-2">
          {examples.map((example) => (
            <details key={example.label} className="rounded-lg border bg-muted/30 p-3">
              <summary className="cursor-pointer text-sm font-medium">{example.label}</summary>
              <pre className="mt-2 overflow-auto text-xs">
                <code>{example.code}</code>
              </pre>
            </details>
          ))}
        </div>
      </div>
      {interactive && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void testSignIn()}>
            Test sign-in
          </Button>
          {testStatus && <span className="muted text-xs">{testStatus}</span>}
        </div>
      )}
    </Card>
  )
}

export function Clients() {
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [clientPreset, setClientPreset] = useState<PresetKey>('web')
  const [createdClient, setCreatedClient] = useState<{
    client: Client
    secret?: string
    preset: PresetKey
  }>()
  const [review, setReview] = useState<components['schemas']['ClientInput']>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function open(next?: Action) {
    if (busy) return
    setError('')
    setReview(undefined)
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
    if (action.kind === 'client') {
      if (!action.client && review) {
        body = review
      } else {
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
        const requirePkce = confidential ? form.get('requirePkce') === 'on' : true
        body = {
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
        if (!client) {
          setError('')
          setReview(body)
          return
        }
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
            setCreatedClient({
              client: {
                id: '',
                clientId: finalBody.clientId,
                name: finalBody.name,
                confidential: finalBody.confidential,
                grantTypes: finalBody.grantTypes,
                redirectUris: finalBody.redirectUris,
                scopes: finalBody.scopes,
                requirePkce: finalBody.requirePkce ?? true,
                postLogoutRedirectUris: finalBody.postLogoutRedirectUris ?? [],
                tokenEndpointAuthMethod: finalBody.tokenEndpointAuthMethod,
              },
              secret: created.secret,
              preset: clientPreset,
            })
            setReview(undefined)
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
              <>
                <div hidden={!!review}>
                  <ClientFields
                    client={action.client}
                    preset={clientPreset}
                    onPresetChange={setClientPreset}
                  />
                </div>
                {review && <ClientReview body={review} />}
              </>
            )}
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
              {review && action.kind === 'client' && !action.client && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setReview(undefined)}
                >
                  Back to edit
                </Button>
              )}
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
                      : review
                        ? 'Create client'
                        : 'Review & create'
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
