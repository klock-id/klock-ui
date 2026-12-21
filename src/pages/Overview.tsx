import { useState } from 'react'
import {
  AppWindow,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Users as UsersIcon,
  Webhook,
} from 'lucide-react'
import { api, tenantBase, tenantSlug, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Loading, cn } from '../components/ui'

type Config = components['schemas']['SystemConfig']
type Session = components['schemas']['CurrentSession']
type Tenant = components['schemas']['TenantInfo']
type SnippetKey = 'go' | 'react' | 'python' | 'native'

const snippetTabs: { key: SnippetKey; label: string; filename: string }[] = [
  { key: 'go', label: 'Go', filename: 'main.go' },
  { key: 'react', label: 'React', filename: 'App.tsx' },
  { key: 'python', label: 'Python', filename: 'app.py' },
  { key: 'native', label: 'React Native', filename: 'App.tsx' },
]

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : label}
    </Button>
  )
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  onClick,
}: {
  label: string
  value: number | string
  hint: string
  icon: typeof UsersIcon
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:border-primary/40 hover:bg-muted/40"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-brand">
        <Icon size={17} />
      </span>
      <span className="min-w-0">
        <span className="block text-2xl font-semibold tracking-tight">{value}</span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="muted block">{hint}</span>
      </span>
    </button>
  )
}

function mfaPolicyLabel(policy: string | undefined) {
  if (policy === 'required_all') return 'Required for all users'
  if (policy === 'required_non_sso') return 'Required for non-SSO users'
  return 'Optional'
}

export function Overview({
  config,
  me,
  choices,
  navigate,
}: {
  config: Config
  me: Session
  choices: Tenant[]
  navigate: (key: string) => void
}) {
  const { data, error, loading, reload } = useLoad(() =>
    Promise.all([
      unwrap(api.GET('/api/v1/admin/users')),
      unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })),
      unwrap(api.GET('/api/v1/admin/clients')),
      unwrap(api.GET('/api/v1/admin/api-keys')),
      unwrap(api.GET('/api/v1/admin/brokers')),
      unwrap(api.GET('/api/v1/admin/webhooks')),
      unwrap(api.GET('/api/v1/admin/audit-logs', { params: { query: { limit: 6 } } })),
      unwrap(api.GET('/api/v1/admin/security')),
    ]),
  )
  const [snippet, setSnippet] = useState<SnippetKey>('go')
  const tenant = choices.find((choice) => choice.slug === tenantSlug)
  const issuer = tenant?.issuerUrl || location.origin + tenantBase
  const tenantId = tenant?.id || '—'
  const tenantName = tenant?.name || config.defaultTenant || tenantSlug
  const tenantStatus = tenant?.status || 'active'

  const [users, organizations, clients, keys, brokers, webhooks, audit, security] = data ?? [
    [],
    [],
    [],
    [],
    [],
    [],
    { items: [] },
    undefined,
  ]

  const snippets: Record<SnippetKey, string> = {
    go: `package main

import (
	"net/http"

	"github.com/klock-id/klock-go"
)

func main() {
	auth := klock.RequireAuth("${issuer}/.well-known/jwks.json")
	http.Handle("/api/", auth(apiHandler))
	http.ListenAndServe(":3000", nil)
}`,
    react: `import { createKlockClient } from '@klock-id/js'
import { KlockProvider, useAuth } from '@klock-id/react'

const client = createKlockClient({ baseUrl: '${issuer}' })

export function App() {
  return (
    <KlockProvider client={client}>
      <Profile />
    </KlockProvider>
  )
}

function Profile() {
  const { isAuthenticated, user } = useAuth()
  return <p>{isAuthenticated ? \`Signed in as \${user?.email}\` : 'Sign in required'}</p>
}`,
    python: `from klock import KlockClient

with KlockClient("${issuer}", access_token="YOUR_ACCESS_TOKEN") as client:
    session = client.get_session()
    print(session.permissions)`,
    native: `import {
  ExpoSecureStoreAdapter,
  KlockProvider,
  SecureTokenStorage,
} from '@klock-id/react-native'

const config = {
  baseUrl: '${issuer}',
  clientId: 'mobile-app',
  redirectUri: 'com.example.app://auth/callback',
  scopes: ['openid', 'profile', 'offline_access'],
  storage: new SecureTokenStorage(new ExpoSecureStoreAdapter()),
}

export function App() {
  return <KlockProvider config={config}>{/* your app */}</KlockProvider>
}`,
  }
  const activeSnippet = snippetTabs.find((item) => item.key === snippet) ?? snippetTabs[0]

  if (loading) return <Loading />
  if (error) {
    return (
      <Alert>
        {error}{' '}
        <button className="link" onClick={reload}>
          Retry
        </button>
      </Alert>
    )
  }

  return (
    <div className="stack">
      <Card className="overflow-hidden">
        <div className="grid gap-5 p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight">{tenantName}</h2>
              <Badge variant={tenantStatus === 'active' ? 'success' : 'destructive'}>
                {tenantStatus}
              </Badge>
              <Badge variant="default">{tenantSlug}</Badge>
            </div>
            <p className="muted mt-2 max-w-2xl">
              Your tenant is ready. Connect an application, invite users, and configure sign-in
              methods from the sidebar.
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="grid min-w-0 gap-1 rounded-lg border bg-card p-3">
                <span className="muted text-xs">Tenant ID</span>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all text-xs">{tenantId}</code>
                  {tenantId !== '—' && <CopyButton value={tenantId} />}
                </div>
              </div>
              <div className="grid min-w-0 gap-1 rounded-lg border bg-card p-3">
                <span className="muted text-xs">Issuer URL</span>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all text-xs">{issuer}</code>
                  <CopyButton value={issuer} />
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 md:flex-col">
            <Button type="button" onClick={() => navigate('clients')}>
              Register OAuth client <ArrowUpRight />
            </Button>
            <Button type="button" variant="outline" onClick={() => navigate('users')}>
              Manage users
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-5 py-3 text-xs">
          <span className="muted">Signed in as</span>
          <span className="font-medium">{me.email}</span>
          {me.roles.map((role) => (
            <Badge key={role} variant="secondary">
              {role}
            </Badge>
          ))}
          {me.orgId && <Badge variant="secondary">Organization {me.orgId.slice(0, 8)}</Badge>}
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Users"
          value={users.length}
          hint="Accounts in this tenant"
          icon={UsersIcon}
          onClick={() => navigate('users')}
        />
        <StatCard
          label="Organizations"
          value={organizations.length}
          hint="B2B workspaces and memberships"
          icon={Building2}
          onClick={() => navigate('organizations')}
        />
        <StatCard
          label="OIDC clients"
          value={clients.length}
          hint="OAuth 2.1 and OpenID Connect apps"
          icon={AppWindow}
          onClick={() => navigate('clients')}
        />
        <StatCard
          label="Identity providers"
          value={brokers.length}
          hint="Social, OIDC and SAML brokers"
          icon={Fingerprint}
          onClick={() => navigate('brokers')}
        />
        <StatCard
          label="Webhook endpoints"
          value={webhooks.length}
          hint="Signed outbound event delivery"
          icon={Webhook}
          onClick={() => navigate('webhooks')}
        />
        <StatCard
          label="API keys"
          value={keys.filter((key) => !key.revokedAt).length}
          hint="Active machine credentials"
          icon={KeyRound}
          onClick={() => navigate('api-keys')}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card className="stack p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Connect your stack</h2>
              <p className="muted">
                Point an SDK at your tenant issuer. The tenant is derived from the{' '}
                <code>/t/{tenantSlug || '{tenant}'}</code> path.
              </p>
            </div>
            <CopyButton value={snippets[snippet]} label="Copy snippet" />
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="SDK quickstarts">
            {snippetTabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={snippet === item.key}
                onClick={() => setSnippet(item.key)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                  snippet === item.key
                    ? 'border-primary bg-primary/10 text-brand'
                    : 'bg-card text-muted-foreground hover:bg-muted',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-lg border">
            <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-2">
              <span className="font-mono text-xs text-muted-foreground">{activeSnippet.filename}</span>
              <span className="muted text-xs">{activeSnippet.label} SDK</span>
            </div>
            <pre className="max-h-96 overflow-auto p-4 text-xs leading-5">
              <code>{snippets[snippet]}</code>
            </pre>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <button type="button" className="link" onClick={() => navigate('clients')}>
              Create an OAuth client
            </button>
            <button type="button" className="link" onClick={() => navigate('brokers')}>
              Add an identity provider
            </button>
            <button type="button" className="link" onClick={() => navigate('webhooks')}>
              Configure webhooks
            </button>
          </div>
        </Card>

        <div className="stack">
          <Card className="stack p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <ShieldCheck size={17} /> Security posture
              </h2>
              <button type="button" className="link text-xs" onClick={() => navigate('security')}>
                Configure
              </button>
            </div>
            {security ? (
              <ul className="grid gap-2 text-sm">
                <PostureRow
                  ok={security.selfSignup}
                  label="Self-signup"
                  detail={security.selfSignup ? 'Allowed' : 'Disabled'}
                />
                <PostureRow
                  ok={security.blockBreachedPasswords}
                  label="Breached password blocking"
                  detail={security.blockBreachedPasswords ? 'Enabled' : 'Disabled'}
                />
                <PostureRow
                  ok={Boolean(security.mfaPolicy && security.mfaPolicy !== 'optional')}
                  label="MFA policy"
                  detail={mfaPolicyLabel(security.mfaPolicy)}
                />
                <PostureRow
                  ok={Boolean(security.botProvider)}
                  label="Bot protection"
                  detail={security.botProvider ? security.botProvider : 'Not configured'}
                />
                <PostureRow
                  ok={Boolean(security.autoLinkVerifiedEmails)}
                  label="Verified-email account linking"
                  detail={security.autoLinkVerifiedEmails ? 'Automatic' : 'Manual confirmation'}
                />
              </ul>
            ) : (
              <p className="muted">Security policy is unavailable.</p>
            )}
          </Card>

          <Card className="stack p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="mr-auto font-semibold">Recent audit events</h2>
              <button type="button" className="link text-xs" onClick={() => navigate('analytics')}>Analytics</button>
              <button type="button" className="link text-xs" onClick={() => navigate('security-alerts')}>Unresolved alerts</button>
              <button type="button" className="link text-xs" onClick={() => navigate('audit-logs')}>
                View all
              </button>
            </div>
            {audit.items.length === 0 ? (
              <p className="muted">No audit events have been recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {audit.items.slice(0, 6).map((event) => (
                  <li key={event.id} className="py-2 first:pt-0 last:pb-0">
                    <a
                      className="flex items-start justify-between gap-3 rounded-md transition-colors hover:text-primary"
                      href={`${tenantBase}/audit-logs?event=${encodeURIComponent(event.id)}`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{event.action}</p>
                        <p className="muted truncate">
                          {event.actorEmail || event.actorId || event.actorType} ·{' '}
                          {new Date(event.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <Badge variant={event.outcome === 'success' ? 'success' : 'destructive'}>
                        {event.outcome}
                      </Badge>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function PostureRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2">
        {ok ? (
          <CheckCircle2 size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <Circle size={15} className="shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{label}</span>
      </span>
      <span className="muted shrink-0">{detail}</span>
    </li>
  )
}
