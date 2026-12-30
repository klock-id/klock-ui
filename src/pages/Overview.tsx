import { useState } from 'react'
import { ArrowRight, CheckCircle2, Circle, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react'
import { api, consoleBase, tenantBase, tenantSlug, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Loading, Select, cn } from '../components/ui'
import { HostedSignIn } from '../components/HostedSignIn'
import { hasDomainRouting, interactiveClient } from '../lib/setup'
import { formatDateTime } from '../lib/time'
import { rate } from '../lib/monitoring'
import { CopyButton } from './IntegrationGuide'

type Intent = 'workforce' | 'b2b'
type Window = '24h' | '7d' | '30d'
type Navigate = (key: string) => void
type Organization = Pick<components['schemas']['AdminOrganization'], 'id' | 'name' | 'slug'>
type OverviewProps = {
  config: components['schemas']['SystemConfig']
  me: components['schemas']['CurrentSession']
  choices: components['schemas']['TenantInfo'][]
  navigate: Navigate
  organizations?: Organization[]
  organizationError: boolean
  retryScopes: () => void
}

function preference(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function remember(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Private browsing: use in-memory state. */ }
}

function Unavailable({ label, retry }: { label: string; retry: () => void }) {
  return <Alert>{label} unavailable. <button type="button" className="link" onClick={retry}>Retry</button></Alert>
}

function SignInStep({ issuer, clients, failure, retry }: {
  issuer: string; clients: components['schemas']['AdminClient'][]; failure: boolean; retry: () => void
}) {
  const [selected, setSelected] = useState('')
  const client = clients.find((item) => item.id === selected) ?? clients[0]
  return <div className="flex flex-wrap items-center gap-3 border-t pt-4">
    <strong className="text-sm">Try hosted sign-in</strong>
    {failure ? <Unavailable label="Applications" retry={retry} /> : !client ? (
      <p className="muted">Enable an authorization code client with a registered redirect URI first.</p>
    ) : <>
      <Select aria-label="Test application" className="max-w-xs" value={client.id} onChange={(e) => setSelected(e.target.value)}>
        {clients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select>
      <HostedSignIn key={client.id} issuer={issuer} client={client} />
      <ApplicationSignIn key={client.id} clientId={client.clientId} />
    </>}
  </div>
}

function ApplicationSignIn({ clientId }: { clientId: string }) {
  const last = useLoad(() => unwrap(api.GET('/api/v1/admin/audit-logs', {
    params: { query: { application_id: clientId, action: 'auth.signin.success', outcome: 'success', limit: 1 } },
  })))
  const event = last.data?.items[0]
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    {last.loading ? 'Checking sign-ins…' : last.error ? 'Sign-in history unavailable' : event ? (
      <a className="link" href={`${consoleBase}/audit-logs?event=${event.id}`}>Signed in · {formatDateTime(event.createdAt)}</a>
    ) : 'No successful app sign-in recorded yet.'}
    <Button variant="ghost" size="sm" disabled={last.loading} onClick={last.reload}><RefreshCw /> Check again</Button>
  </div>
}

function Setup({ issuer, storageKey, dismiss, navigate, organizations, organizationError, retryScopes }: {
  issuer: string; storageKey: string; dismiss: () => void
} & Pick<OverviewProps, 'navigate' | 'organizations' | 'organizationError' | 'retryScopes'>) {
  const [intent, setIntent] = useState<Intent>(() => preference(storageKey) === 'workforce' ? 'workforce' : 'b2b')
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const apps = clients.data?.filter(interactiveClient) ?? []
  return <Card className="stack border-primary/25 p-4 sm:p-5">
    <div className="toolbar">
      <h2 className="flex items-center gap-2"><Sparkles size={17} className="text-brand" /> Quick Setup</h2>
      <div className="flex flex-wrap items-center gap-1">
        <div role="group" aria-label="Deployment intent" className="flex rounded-lg bg-muted p-1">
          {(['workforce', 'b2b'] as const).map((mode) => <Button key={mode} size="sm" variant={mode === intent ? 'outline' : 'ghost'}
            aria-pressed={mode === intent} onClick={() => { setIntent(mode); remember(storageKey, mode) }}>
            {mode === 'b2b' ? 'B2B SaaS' : 'Workforce IdP'}
          </Button>)}
        </div>
        <Button size="icon" variant="ghost" aria-label="Dismiss Quick Setup" onClick={dismiss}><X /></Button>
      </div>
    </div>
    {intent === 'b2b' ? <CustomerSteps navigate={navigate} organizations={organizations} organizationError={organizationError}
      retryScopes={retryScopes} hasClient={clients.error || !clients.data ? undefined : apps.length > 0} /> :
      <WorkforceSteps navigate={navigate} hasClient={clients.error || !clients.data ? undefined : apps.length > 0} />}
    {clients.loading ? <Loading /> : <SignInStep issuer={issuer} clients={apps} failure={!!clients.error} retry={clients.reload} />}
  </Card>
}

type Step = { title: string; detail: string; target: string; done?: boolean }
function Steps({ items, navigate }: { items: Step[]; navigate: Navigate }) {
  return <div className="grid gap-3 md:grid-cols-3">
    {items.map(({ title, detail, done, target }) => <button key={title} type="button" onClick={() => navigate(target)}
      className="flex flex-col gap-2 rounded-xl border p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/40">
      <span className="flex items-center gap-2 text-sm font-medium">
        {done ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" /> : <Circle size={16} className="shrink-0 text-muted-foreground" />}{title}
      </span>
      <span className="muted">{done === undefined ? 'Checking configuration…' : detail}</span>
      <span className="link mt-auto flex items-center gap-1 pt-1 text-xs">{done ? 'Review' : 'Configure'} <ArrowRight size={13} /></span>
    </button>)}
  </div>
}

function CustomerSteps({ navigate, hasClient, organizations, organizationError, retryScopes }: {
  hasClient?: boolean
} & Pick<OverviewProps, 'navigate' | 'organizations' | 'organizationError' | 'retryScopes'>) {
  const providers = useLoad(() => unwrap(api.GET('/api/v1/admin/brokers')))
  const routed = providers.data?.filter(hasDomainRouting)
  const orgs = organizations?.length
  if (organizationError) return <Unavailable label="Organizations" retry={retryScopes} />
  if (providers.error) return <Unavailable label="Identity providers" retry={providers.reload} />
  return <Steps navigate={navigate} items={[
    { title: 'Register your app', target: 'applications', done: hasClient, detail: hasClient ? 'An interactive OAuth client is enabled.' : 'Add an authorization code client for your web or mobile app.' },
    { title: 'Onboard a customer', target: 'organizations', done: orgs === undefined ? undefined : orgs > 0, detail: orgs ? `${orgs} organization${orgs === 1 ? '' : 's'} created.` : 'Create the first organization and invite its administrator.' },
    { title: 'Route enterprise sign-in', target: 'identity-providers', done: routed && routed.length > 0, detail: routed?.length ? `${routed.length} enabled SSO ${routed.length === 1 ? 'connection' : 'connections'} with domain routing.` : 'Verify a customer domain and route it to SAML or OIDC.' },
  ]} />
}

function WorkforceSteps({ navigate, hasClient }: { navigate: Navigate; hasClient?: boolean }) {
  const sources = useLoad(() => Promise.all([
    unwrap(api.GET('/api/v1/admin/saml-apps')),
    unwrap(api.GET('/api/v1/admin/scim/stats')),
    unwrap(api.GET('/api/v1/admin/security')),
    unwrap(api.GET('/api/v1/admin/directory', { params: { query: { pageSize: 1, status: 'active' } } })),
  ]))
  if (sources.error) return <Unavailable label="Workforce setup" retry={sources.reload} />
  if (!sources.data) return <Loading />
  const [saml, sync, security, directory] = sources.data
  const hasApp = saml.apps.some((app) => app.enabled !== false) || hasClient
  const enforced = security.mfaPolicy === 'required_all' || security.mfaPolicy === 'required_non_sso'
  return <Steps navigate={navigate} items={[
    { title: 'Add a workforce app', target: 'applications', done: hasApp, detail: hasApp ? 'An interactive app is enabled.' : 'Connect an OIDC or SAML application.' },
    { title: 'Provision employees', target: 'scim', done: !!sync.lastSyncAt || directory.total > 1, detail: sync.lastSyncAt ? `Last sync: ${formatDateTime(sync.lastSyncAt)}` : `${directory.total} active users · No successful SCIM sync recorded.` },
    { title: 'Enforce MFA', target: 'security', done: enforced, detail: enforced ? (security.mfaPolicy === 'required_all' ? 'Required for all users.' : 'Required for non-SSO users.') : 'Review sign-in policies before requiring a second factor.' },
  ]} />
}

function Metric({ title, value, detail, href }: { title: string; value: string; detail: string; href: string }) {
  return <a href={href} className="min-w-0 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-primary/50">
    <p className="text-sm font-medium">{title}</p>
    <p className={cn('mt-2 font-semibold tabular-nums', value === 'Unavailable' ? 'text-sm text-muted-foreground' : 'text-2xl')}>{value}</p>
    <p className="muted mt-2">{detail}</p>
  </a>
}

function difference(now?: number, before?: number, unit = '') {
  if (now == null || before == null) return 'No comparison available'
  const change = Number((now - before).toFixed(1))
  return `${change > 0 ? '+' : ''}${change.toLocaleString()}${unit} vs previous period`
}

function Operations({ range }: { range: Window }) {
  const analytics = useLoad(() => unwrap(api.GET('/api/v1/admin/analytics', { params: { query: { range } } })))
  const alerts = useLoad(() => unwrap(api.GET('/api/v1/admin/security-alerts', { params: { query: { status: 'unresolved', limit: 4 } } })))
  const data = analytics.data?.available && !analytics.error ? analytics.data : undefined
  const summary = data?.summary
  const previous = data?.previous
  const total = (s?: typeof summary) => s?.signinsSucceeded == null || s.signinsFailed == null ? undefined : s.signinsSucceeded + s.signinsFailed
  const counts = !alerts.error && alerts.data?.counts
  const analyticsHref = `${consoleBase}/analytics?range=${range}`
  const alertsHref = `${consoleBase}/alerts?status=unresolved`
  const max = data?.daily.reduce((peak, day) => Math.max(peak, total(day) ?? 0), 0)
  return <>
    <div className="grid gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
      <Metric title="Active users" value={summary?.uniqueActiveUsers?.toLocaleString() ?? (analytics.loading ? '…' : 'Unavailable')}
        detail={difference(summary?.uniqueActiveUsers, previous?.uniqueActiveUsers)} href={analyticsHref} />
      <Metric title="Sign-in success" value={analytics.loading ? '…' : rate(summary?.successRate, total(summary))}
        detail={total(summary) && total(previous) ? difference(summary?.successRate, previous?.successRate, ' pp') : 'No comparable sign-ins'} href={analyticsHref} />
      <Metric title="MFA adoption" value={analytics.loading ? '…' : rate(summary?.mfaAdoption, summary?.uniqueActiveUsers)}
        detail={difference(summary?.mfaAdoption, previous?.mfaAdoption, ' pp')} href={analyticsHref} />
      <Metric title="Unresolved alerts" value={counts ? ((counts.open ?? 0) + (counts.acknowledged ?? 0)).toLocaleString() : alerts.loading ? '…' : 'Unavailable'}
        detail={counts ? `${counts.open ?? 0} open · ${counts.acknowledged ?? 0} acknowledged` : 'Current status'} href={alertsHref} />
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <Card className="stack p-5">
        <div className="toolbar"><h2>Authentication activity</h2><a className="link text-xs" href={analyticsHref}>Analytics →</a></div>
        {analytics.loading ? <Loading /> : !data ? <Unavailable label="Analytics" retry={analytics.reload} /> : <>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <span><span className="mr-2 inline-block size-2 rounded-full bg-primary" />{summary?.signinsSucceeded?.toLocaleString() ?? 'Unavailable'} successful</span>
            <span><span className="mr-2 inline-block size-2 rounded-full bg-destructive" />{summary?.signinsFailed?.toLocaleString() ?? 'Unavailable'} failed</span>
          </div>
          {max ? <div className="flex h-36 items-end justify-around gap-1 border-b" aria-label="Daily sign-ins in UTC">
            {data.daily.map((day) => {
              const label = `${day.date}: ${day.signinsSucceeded ?? 'unknown'} successful, ${day.signinsFailed ?? 'unknown'} failed`
              return <div key={day.date} className="flex h-full max-w-12 min-w-0 flex-1 flex-col justify-end" role="img" aria-label={label} title={label}>
                <div className="rounded-t-sm bg-destructive" style={{ height: `${100 * (day.signinsFailed ?? 0) / max}%` }} />
                <div className="bg-primary" style={{ height: `${100 * (day.signinsSucceeded ?? 0) / max}%` }} />
              </div>
            })}
          </div> : <p className="muted py-6">No recorded sign-ins for this period.</p>}
          <div className="muted flex flex-wrap justify-between gap-2"><span>{data.from.slice(0, 10)} – {data.to.slice(0, 10)} UTC</span><span>Updated {formatDateTime(data.freshness)}</span></div>
        </>}
      </Card>
      <Card className="stack p-5">
        <div className="toolbar"><h2 className="flex items-center gap-2"><ShieldAlert size={17} /> Needs attention</h2><a href={alertsHref} className="link text-xs">Review alerts →</a></div>
        {alerts.loading ? <Loading /> : alerts.error || !alerts.data ? <Unavailable label="Alerts" retry={alerts.reload} /> : !alerts.data.items.length ? (
          <p className="muted">No unresolved security alerts.</p>
        ) : <ul className="divide-y">{alerts.data.items.map((item) => <li key={item.id}>
          <a className="flex items-start gap-3 py-3 text-sm hover:text-brand" href={item.eventId ? `${consoleBase}/audit-logs?event=${item.eventId}` : `${alertsHref}&alert_type=${encodeURIComponent(item.alertType)}`}>
            <Badge variant={['critical', 'high'].includes(item.severity) ? 'destructive' : 'secondary'}>{item.severity}</Badge>
            <span className="wrap-anywhere">{item.title}<span className="muted block">{formatDateTime(item.createdAt)}</span></span>
          </a>
        </li>)}</ul>}
      </Card>
    </div>
  </>
}

function CustomerAccess({ organizations, organizationError, retryScopes }: Pick<OverviewProps, 'organizations' | 'organizationError' | 'retryScopes'>) {
  const brokers = useLoad(() => unwrap(api.GET('/api/v1/admin/brokers')))
  const sync = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/stats')))
  const routed = new Set(brokers.data?.filter(hasDomainRouting).map((b) => b.organizationId))
  const assigned = organizations?.filter((org) => routed.has(org.id))
  const lastSync = sync.data?.lastSyncAt
  const failure = sync.data?.lastFailureAt
  const needsReview = failure && (!lastSync || Date.parse(failure) > Date.parse(lastSync))
  return <Card className="grid divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
    <div className="grid content-start gap-2 p-5">
      <h2>Customer onboarding</h2>
      {organizationError ? <Unavailable label="Organizations" retry={retryScopes} /> :
        brokers.error ? <Unavailable label="Domain routes" retry={brokers.reload} /> :
        !organizations || !assigned || brokers.loading ? <Loading /> : <>
          <p className="text-sm">{organizations.length
            ? `${assigned.length} of ${organizations.length} organizations have their own enabled SSO domain route.`
            : 'Create an organization to delegate access to your first customer.'}</p>
          <a className="link text-xs" href={`${consoleBase}/organizations`}>Manage organizations →</a>
        </>}
    </div>
    <div className="grid content-start gap-2 p-5">
      <h2>Directory sync</h2>
      {sync.error ? <Unavailable label="Sync status" retry={sync.reload} /> : !sync.data ? <Loading /> : <>
        <p className="text-sm">{lastSync ? `Last successful sync: ${formatDateTime(lastSync)}` : 'No successful SCIM sync recorded.'}</p>
        {needsReview && <p className="text-sm text-destructive">Latest operation failed · {formatDateTime(failure)}</p>}
        <a className="link text-xs" href={`${consoleBase}/scim`}>Review provisioning →</a>
      </>}
    </div>
  </Card>
}

function RecentEvents() {
  const recent = useLoad(() => unwrap(api.GET('/api/v1/admin/audit-logs', { params: { query: { limit: 6 } } })))
  return <Card className="stack p-5">
    <div className="toolbar"><h2>Recent activity</h2><a className="link text-xs" href={`${consoleBase}/audit-logs`}>View audit logs →</a></div>
    {recent.loading ? <Loading /> : recent.error ? <Unavailable label="Activity" retry={recent.reload} /> : !recent.data?.items.length ? (
      <p className="muted">No audit events recorded yet.</p>
    ) : <ul className="divide-y">{recent.data.items.map((event) => <li key={event.id}>
      <a href={`${consoleBase}/audit-logs?event=${event.id}`} className="grid items-center gap-1 py-3 text-sm wrap-anywhere hover:text-brand md:grid-cols-[1fr_1fr_auto_auto] md:gap-5">
        <span className="font-medium">{event.action.replace(/[._]/g, ' ')}</span>
        <span className="muted">{event.actorEmail || event.actorId || event.actorType}</span>
        <time className="muted" dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
        <Badge className="w-fit" variant={event.outcome === 'success' ? 'success' : 'destructive'}>{event.outcome}</Badge>
      </a>
    </li>)}</ul>}
  </Card>
}

export function Overview(props: OverviewProps) {
  const { config, me, choices, navigate, organizations } = props
  const tenant = choices.find((item) => item.slug === tenantSlug)
  const issuer = tenant?.issuerUrl || location.origin + tenantBase
  const storageKey = `klock.quickSetup:${tenant?.id ?? tenantSlug}:${me.id}`
  const [dismissed, setDismissed] = useState(() => preference(`${storageKey}:dismissed`) === 'true')
  const [range, setRange] = useState<Window>('7d')
  const [revision, setRevision] = useState(0)
  function showSetup(show: boolean) {
    remember(`${storageKey}:dismissed`, String(!show))
    setDismissed(!show)
  }
  return <div className="stack">
    <div className="toolbar">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="wrap-anywhere">{tenant?.name || config.defaultTenant || tenantSlug}</h2>
        {tenant?.status && <Badge variant={tenant.status === 'active' ? 'success' : 'secondary'}>{tenant.status}</Badge>}
        <button className="link text-xs" onClick={() => navigate('organizations')}>
          {organizations
            ? `${organizations.length} ${organizations.length === 1 ? 'Organization' : 'Organizations'}`
            : 'Organizations'}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {dismissed && <Button variant="outline" size="sm" onClick={() => showSetup(true)}><Sparkles /> Quick Setup</Button>}
        <Button size="sm" onClick={() => navigate('integration-guide')}>Integration Guide <ArrowRight /></Button>
      </div>
    </div>
    <details className="rounded-lg border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium">Connection details</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {[['Tenant ID', tenant?.id], ['Issuer URL', issuer]].map(([label, value]) => <div key={label}>
          <p className="muted">{label}</p><div className="flex flex-wrap items-center gap-2"><code className="break-all text-xs">{value || 'Unavailable'}</code>{value && <CopyButton value={value} />}</div>
        </div>)}
      </div>
    </details>
    {!dismissed && <Setup {...props} issuer={issuer} storageKey={`${storageKey}:intent`} dismiss={() => showSetup(false)} />}
    <div className="toolbar">
      <h2>Tenant health</h2>
      <div className="flex items-center gap-2">
        <Select className="h-8 w-auto text-xs" aria-label="Analytics period" value={range} onChange={(e) => setRange(e.target.value as Window)}>
          <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
        </Select>
        <Button variant="ghost" size="sm" onClick={() => setRevision((n) => n + 1)}><RefreshCw /> Refresh</Button>
      </div>
    </div>
    <Operations key={`${range}:${revision}`} range={range} />
    {dismissed && <CustomerAccess key={`customers:${revision}`} {...props} />}
    <RecentEvents key={revision} />
  </div>
}
