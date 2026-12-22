import { useState } from 'react'
import {
  AppWindow,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Users as UsersIcon,
  Webhook,
  X,
} from 'lucide-react'
import { api, consoleBase, tenantBase, tenantSlug, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Loading, cn } from '../components/ui'

type Config = components['schemas']['SystemConfig']
type Session = components['schemas']['CurrentSession']
type Tenant = components['schemas']['TenantInfo']
type SnippetKey = 'go' | 'react' | 'python' | 'native'
type SetupIntent = 'workforce' | 'b2b'

const INTENT_STORAGE_KEY = 'klock.quickSetup.intent'
const DISMISSED_STORAGE_KEY = 'klock.quickSetup.dismissed'

function readStoredIntent(): SetupIntent {
  try {
    const raw = localStorage.getItem(INTENT_STORAGE_KEY)
    return raw === 'workforce' || raw === 'b2b' ? raw : 'b2b'
  } catch {
    return 'b2b'
  }
}

function readStoredDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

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
      unwrap(api.GET('/api/v1/admin/saml-apps')).catch(() => ({ apps: [] })),
      unwrap(api.GET('/api/v1/admin/scim/tokens')).catch(() => []),
    ]),
  )
  const [snippet, setSnippet] = useState<SnippetKey>('go')
  const [setupIntent, setSetupIntent] = useState<SetupIntent>(readStoredIntent)
  const [quickSetupDismissed, setQuickSetupDismissed] = useState<boolean>(readStoredDismissed)
  const tenant = choices.find((choice) => choice.slug === tenantSlug)
  const issuer = tenant?.issuerUrl || location.origin + tenantBase
  const normalizedIssuer = issuer.replace(/\/+$/, '')
  const discoveryUrl = `${normalizedIssuer}/.well-known/openid-configuration`
  const tenantId = tenant?.id || '—'
  const tenantName = tenant?.name || config.defaultTenant || tenantSlug
  const tenantStatus = tenant?.status || 'active'

  function selectIntent(next: SetupIntent) {
    setSetupIntent(next)
    try {
      localStorage.setItem(INTENT_STORAGE_KEY, next)
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  function setDismissed(next: boolean) {
    setQuickSetupDismissed(next)
    try {
      if (next) localStorage.setItem(DISMISSED_STORAGE_KEY, 'true')
      else localStorage.removeItem(DISMISSED_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  const [users, organizations, clients, keys, brokers, webhooks, audit, security, samlAppsRes, scimTokens] =
    data ?? [[], [], [], [], [], [], { items: [] }, undefined, { apps: [] }, []]
  const samlAppsCount = samlAppsRes.apps.length
  const totalAppsCount = clients.length + samlAppsCount
  const activeScimTokens = scimTokens.filter((token) => !token.revokedAt).length
  const enterpriseBrokers = brokers.filter(
    (broker) => broker.enabled !== false && (broker.protocol === 'saml' || broker.protocol === 'oidc'),
  ).length
  const mfaEnforced = Boolean(security?.mfaPolicy && security.mfaPolicy !== 'optional')

  const quickSetupSteps: {
    id: string
    title: string
    detail: string
    done: boolean
    actionLabel: string
    target: string
  }[] =
    setupIntent === 'workforce'
      ? [
          {
            id: 'workforce-app',
            title: 'Add a workforce application',
            detail:
              totalAppsCount > 0
                ? `${clients.length} OIDC · ${samlAppsCount} SAML app${samlAppsCount === 1 ? '' : 's'} configured`
                : 'Register an OIDC or SAML 2.0 app for employee single sign-on.',
            done: totalAppsCount > 0,
            actionLabel: totalAppsCount > 0 ? 'Manage apps' : 'Add app',
            target: 'applications',
          },
          {
            id: 'workforce-directory',
            title: 'Sync directory (SCIM) or invite users',
            detail:
              activeScimTokens > 0
                ? `${activeScimTokens} active SCIM token${activeScimTokens === 1 ? '' : 's'} · ${users.length} users`
                : users.length > 1
                  ? `${users.length} users in directory`
                  : 'Automate provisioning with SCIM 2.0 or add team accounts.',
            done: activeScimTokens > 0 || users.length > 1,
            actionLabel: activeScimTokens > 0 ? 'Review SCIM' : 'Set up SCIM',
            target: 'scim',
          },
          {
            id: 'workforce-mfa',
            title: 'Enforce MFA & security policies',
            detail: mfaEnforced
              ? `MFA policy: ${mfaPolicyLabel(security?.mfaPolicy)}`
              : 'Require MFA for sign-ins and harden session security.',
            done: mfaEnforced,
            actionLabel: mfaEnforced ? 'Review policy' : 'Configure MFA',
            target: 'security',
          },
        ]
      : [
          {
            id: 'b2b-client',
            title: 'Register your SaaS OIDC client',
            detail:
              clients.length > 0
                ? `${clients.length} OIDC client${clients.length === 1 ? '' : 's'} registered`
                : 'Create an OIDC client for your web, SPA, or mobile app.',
            done: clients.length > 0,
            actionLabel: clients.length > 0 ? 'Manage clients' : 'Create client',
            target: 'applications',
          },
          {
            id: 'b2b-orgs',
            title: 'Create a customer organization',
            detail:
              organizations.length > 0
                ? `${organizations.length} organization${organizations.length === 1 ? '' : 's'} active`
                : 'Isolate B2B customer members, invitations, and org roles.',
            done: organizations.length > 0,
            actionLabel: organizations.length > 0 ? 'Manage orgs' : 'Create org',
            target: 'organizations',
          },
          {
            id: 'b2b-sso',
            title: 'Connect enterprise SSO & routing',
            detail:
              enterpriseBrokers > 0
                ? `${enterpriseBrokers} enterprise SSO provider${enterpriseBrokers === 1 ? '' : 's'} active`
                : 'Verify customer email domains and route to SAML or OIDC.',
            done: enterpriseBrokers > 0,
            actionLabel: enterpriseBrokers > 0 ? 'Review SSO' : 'Add SSO',
            target: 'identity-providers',
          },
        ]
  const quickSetupDoneCount = quickSetupSteps.filter((step) => step.done).length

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
            <Button type="button" onClick={() => navigate('applications')}>
              Register OAuth client <ArrowUpRight />
            </Button>
            {quickSetupDismissed && (
              <Button type="button" variant="outline" asChild>
                <a
                  href={discoveryUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open tenant OIDC discovery at ${discoveryUrl}`}
                >
                  Try Hosted Sign-In <ExternalLink />
                </a>
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => navigate('users')}>
              Manage users
            </Button>
            {quickSetupDismissed && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setDismissed(false)}>
                <Sparkles size={14} /> Show Quick Setup
              </Button>
            )}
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

      {!quickSetupDismissed && (
        <Card className="stack gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="flex items-center gap-2 font-semibold">
                <Sparkles size={16} className="text-brand" /> Quick Setup
              </h2>
              <Badge variant={quickSetupDoneCount === quickSetupSteps.length ? 'success' : 'secondary'}>
                {quickSetupDoneCount}/{quickSetupSteps.length} complete
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-lg border bg-muted/40 p-0.5"
                role="group"
                aria-label="Deployment intent"
              >
                <button
                  type="button"
                  aria-pressed={setupIntent === 'workforce'}
                  onClick={() => selectIntent('workforce')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    setupIntent === 'workforce'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Workforce IdP
                </button>
                <button
                  type="button"
                  aria-pressed={setupIntent === 'b2b'}
                  onClick={() => selectIntent('b2b')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    setupIntent === 'b2b'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  B2B SaaS
                </button>
              </div>
              <Button type="button" size="sm" variant="outline" asChild>
                <a
                  href={discoveryUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open tenant OIDC discovery at ${discoveryUrl}`}
                >
                  Try Hosted Sign-In <ExternalLink size={13} />
                </a>
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Dismiss Quick Setup"
                title="Dismiss Quick Setup"
                onClick={() => setDismissed(true)}
              >
                <X size={15} />
              </Button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {quickSetupSteps.map((step, index) => (
              <div
                key={step.id}
                className={cn(
                  'flex flex-col justify-between gap-3 rounded-lg border p-3.5',
                  step.done ? 'border-emerald-500/30 bg-emerald-500/5' : 'bg-card',
                )}
              >
                <div className="flex items-start gap-2.5">
                  {step.done ? (
                    <CheckCircle2
                      size={16}
                      className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    />
                  ) : (
                    <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border text-[10px] font-semibold text-muted-foreground">
                      {index + 1}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{step.title}</p>
                    <p className="muted mt-0.5 text-xs">{step.detail}</p>
                  </div>
                </div>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant={step.done ? 'ghost' : 'outline'}
                    onClick={() => navigate(step.target)}
                  >
                    {step.actionLabel} <ArrowRight size={13} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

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
          onClick={() => navigate('applications')}
        />
        <StatCard
          label="Identity providers"
          value={brokers.length}
          hint="Social, OIDC and SAML brokers"
          icon={Fingerprint}
          onClick={() => navigate('identity-providers')}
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
            <button type="button" className="link" onClick={() => navigate('applications')}>
              Create an OAuth client
            </button>
            <button type="button" className="link" onClick={() => navigate('identity-providers')}>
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
              <button type="button" className="link text-xs" onClick={() => navigate('alerts')}>Unresolved alerts</button>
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
                      href={`${consoleBase}/audit-logs?event=${encodeURIComponent(event.id)}`}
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
