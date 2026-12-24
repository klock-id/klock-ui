import { useEffect, useState } from 'react'
import { api, consoleBase, unwrap } from '../api/client'
import type { components, operations } from '../api/schema'
import { localDateTime, rate } from '../lib/monitoring'
import { activeTimezoneShort, formatDateTime, formatUTCISO } from '../lib/time'
import { Alert, Badge, Button, Card, Empty, Input, Loading, Select } from '../components/ui'

type Response = components['schemas']['AdminAnalyticsResponse']
type Summary = components['schemas']['AdminAnalyticsSummary']
type Range = '24h' | '7d' | '30d' | 'custom'

function initialParams() {
  const q = new URLSearchParams(location.search)
  const range = (['24h', '7d', '30d', 'custom'] as const).find((v) => v === q.get('range')) ?? '7d'
  return {
    range,
    from: localDateTime(q.get('from')),
    to: localDateTime(q.get('to')),
    organizationId: q.get('organization_id') ?? '',
    applicationId: q.get('application_id') ?? '',
    provider: q.get('provider') ?? '',
  }
}

function persist(
  range: Range,
  from: string,
  to: string,
  organizationId: string,
  applicationId: string,
  provider: string,
) {
  const q = new URLSearchParams()
  q.set('range', range)
  if (range === 'custom') {
    q.set('from', new Date(from).toISOString())
    q.set('to', new Date(to).toISOString())
  }
  if (organizationId) q.set('organization_id', organizationId)
  if (applicationId) q.set('application_id', applicationId)
  if (provider) q.set('provider', provider)
  history.replaceState(null, '', `${consoleBase}/analytics?${q.toString()}`)
}

function deltaText(value: number | undefined, baseline: number | undefined) {
  if (value == null || !baseline) return 'No comparable baseline'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)}% vs previous period`
}

function MetricCard({ label, value, delta }: { label: string; value: string; delta?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums wrap-anywhere sm:text-2xl">{value}</p>
      {delta && <p className="mt-1 text-xs text-muted-foreground">{delta}</p>}
    </Card>
  )
}

export function Analytics() {
  const [init] = useState(initialParams)
  const [range, setRange] = useState<Range>(init.range)
  const [from, setFrom] = useState(init.from)
  const [to, setTo] = useState(init.to)
  const [organizationId, setOrganizationId] = useState(init.organizationId)
  const [applicationId, setApplicationId] = useState(init.applicationId)
  const [provider, setProvider] = useState(init.provider)
  const [providerDraft, setProviderDraft] = useState(init.provider)
  const [organizations, setOrganizations] = useState<components['schemas']['AdminOrganization'][]>([])
  const [applications, setApplications] = useState<components['schemas']['AdminClient'][]>([])
  const [data, setData] = useState<Response>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })).then(
      (res) => { if (active) setOrganizations(res) },
      () => undefined,
    )
    unwrap(api.GET('/api/v1/admin/clients')).then(
      (res) => { if (active) setApplications(res) },
      () => undefined,
    )
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setData(undefined)
    const query: NonNullable<operations['getAdminAnalytics']['parameters']['query']> = { range }
    if (range === 'custom') {
      if (!from || !to) {
        setError('Choose both a start and end time for a custom range.')
        setLoading(false)
        return
      }
      if (!(new Date(from) < new Date(to))) {
        setError('Choose an end time after the start time.')
        setLoading(false)
        return
      }
      query.from = new Date(from).toISOString()
      query.to = new Date(to).toISOString()
    }
    if (organizationId) query.organization_id = organizationId
    if (applicationId) query.application_id = applicationId
    if (provider) query.provider = provider
    persist(range, from, to, organizationId, applicationId, provider)
    unwrap(api.GET('/api/v1/admin/analytics', { params: { query } })).then(
      (res) => {
        if (active) setData(res)
      },
      (err) => {
        if (active) setError(err instanceof Error ? err.message : 'Analytics are unavailable.')
      },
    ).finally(() => {
      if (active) setLoading(false)
    })
    return () => {
      active = false
    }
  }, [range, from, to, organizationId, applicationId, provider])

  const summary: Summary = data?.summary ?? {}
  const previous: Summary = data?.previous ?? {}
  const deltas = data?.deltas ?? {}
  const attempts = summary.signinsSucceeded == null || summary.signinsFailed == null
    ? undefined
    : summary.signinsSucceeded + summary.signinsFailed
  const maxDay = data?.available && attempts ? data.daily.reduce((max, day) =>
    Math.max(max, (day.signinsSucceeded ?? 0) + (day.signinsFailed ?? 0)), 0) : 0

  function auditLink(action?: string) {
    const q = new URLSearchParams()
    if (data) {
      q.set('from', data.from)
      q.set('to', data.to)
    }
    if (applicationId) q.set('application_id', applicationId)
    if (organizationId) q.set('organization_id', organizationId)
    if (provider) q.set('provider', provider)
    if (action) q.set('action', action)
    return `${consoleBase}/audit-logs?${q}`
  }

  return (
    <div className="stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['24h', '7d', '30d', 'custom'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              aria-pressed={range === value}
              variant={range === value ? 'default' : 'outline'}
              onClick={() => setRange(value)}
            >
              {value === 'custom' ? 'Custom' : `Last ${value}`}
            </Button>
          ))}
        </div>
        {range === 'custom' && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted-foreground">
              From
              <Input type="datetime-local" step="any" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="text-xs text-muted-foreground">
              To
              <Input type="datetime-local" step="any" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        )}
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto] [&_label]:min-w-0">
        <label className="text-xs text-muted-foreground">
          Organization
          <Select
            aria-label="Filter by organization"
            value={organizationId}
            onChange={(e) => setOrganizationId(e.target.value)}
          >
            <option value="">All organizations</option>
            {organizationId && !organizations.some((org) => org.id === organizationId) && (
              <option value={organizationId}>{organizationId}</option>
            )}
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>{org.name || org.slug || org.id}</option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-muted-foreground">
          Application
          <Select
            aria-label="Filter by application"
            value={applicationId}
            onChange={(e) => setApplicationId(e.target.value)}
          >
            <option value="">All applications</option>
            {applicationId && !applications.some((app) => (app.clientId || app.id) === applicationId) && (
              <option value={applicationId}>{applicationId}</option>
            )}
            {applications.map((app) => {
              const value = app.clientId || app.id || ''
              return <option key={value} value={value}>{app.name || value}</option>
            })}
          </Select>
        </label>
        <label className="text-xs text-muted-foreground">
          Provider
          <Input
            aria-label="Filter by provider"
            placeholder="e.g. google, okta"
            value={providerDraft}
            onChange={(e) => setProviderDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                setProvider(providerDraft.trim())
              }
            }}
          />
        </label>
        <Button size="sm" variant="outline" onClick={() => setProvider(providerDraft.trim())}>Apply provider</Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {loading && !data && <Loading />}
      {data && (!data.available || data.summary.totalEvents == null) && (
        <Alert>Analytics are temporarily unavailable. Try again in a moment.</Alert>
      )}
      {data?.available && data.summary.totalEvents === 0 && (
        <Card>
          <Empty title="No activity in this period" description="Try a wider time range or remove a filter. Metrics appear when events are recorded." />
        </Card>
      )}
      {data?.available && (data.summary.totalEvents ?? 0) > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span title={`${formatUTCISO(data.from)} – ${formatUTCISO(data.to)} (UTC)`}>
              {formatDateTime(data.from)} – {formatDateTime(data.to)}
            </span>
            <span title={data.freshness ? `${formatUTCISO(data.freshness)} (UTC)` : undefined}>
              {data.freshness ? `Updated ${formatDateTime(data.freshness)}` : 'Update time unavailable'}
            </span>
            <a className="link" href={auditLink()}>View matching events</a>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MetricCard label="Successful sign-ins" value={summary.signinsSucceeded?.toLocaleString() ?? 'Unavailable'} delta={deltaText(deltas.signins_succeeded, previous.signinsSucceeded)} />
            <MetricCard label="Failed sign-ins" value={summary.signinsFailed?.toLocaleString() ?? 'Unavailable'} delta={deltaText(deltas.signins_failed, previous.signinsFailed)} />
            <MetricCard label="Success rate" value={rate(summary.successRate, attempts)} delta={attempts === 0 ? 'No sign-in attempts' : deltaText(deltas.success_rate, previous.successRate)} />
            <MetricCard label="Active users" value={summary.uniqueActiveUsers?.toLocaleString() ?? 'Unavailable'} delta={deltaText(deltas.unique_active_users, previous.uniqueActiveUsers)} />
          </div>
          {maxDay > 0 && (
            <Card className="p-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2>Daily sign-ins · {activeTimezoneShort()}</h2>
                <div className="flex items-center gap-2 text-xs">
                  <span className="size-2 rounded-full bg-primary" /> Successful
                  <span className="size-2 rounded-full bg-destructive" /> Failed
                </div>
              </div>
              <div className="max-h-80 space-y-3 overflow-y-auto pr-1 text-xs tabular-nums">
                {data.daily.map((day) => {
                  const ok = day.signinsSucceeded ?? 0
                  const failed = day.signinsFailed ?? 0
                  return (
                    <div key={day.date} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr_auto]">
                      <time dateTime={day.date}>{day.date}</time>
                      <div className="flex h-3 overflow-hidden rounded bg-muted max-sm:col-span-2 max-sm:row-start-2">
                        <div className="bg-primary" style={{ width: `${ok / maxDay * 100}%` }} />
                        <div className="bg-destructive" style={{ width: `${failed / maxDay * 100}%` }} />
                      </div>
                      <span className="text-right sm:min-w-40">{ok.toLocaleString()} ok · {failed.toLocaleString()} failed</span>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}
          <Card className="p-4">
            <h2>Security and provisioning</h2>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-sm xl:grid-cols-4">
              <div>
                <dt className="muted">MFA adoption</dt>
                <dd className="font-semibold">{rate(summary.mfaAdoption, summary.uniqueActiveUsers)}</dd>
                <dd className="muted">{summary.uniqueActiveUsers === 0 ? 'No active users' : 'Active users with verified MFA'}</dd>
                {summary.mfaEnrollments != null && <dd className="muted">{summary.mfaEnrollments} new enrollments</dd>}
              </div>
              <div>
                <dt className="muted">SSO success rate</dt>
                <dd className="font-semibold">{rate(summary.ssoSuccessRate, summary.ssoAttempts)}</dd>
                {summary.ssoAttempts != null && <dd className="muted">{summary.ssoAttempts ? `${summary.ssoAttempts} attempts` : 'No SSO attempts'}</dd>}
              </div>
              <div>
                <dt className="muted">Session theft alerts</dt>
                <dd className="font-semibold">{summary.theftDetected ?? 'Unavailable'}</dd>
                <dd><a className="link text-xs" href={auditLink('session.theft_detected')}>Review events</a></dd>
              </div>
              <div>
                <dt className="muted">SCIM failures</dt>
                <dd className={summary.scimFailures ? 'font-semibold text-destructive' : 'font-semibold'}>{summary.scimFailures ?? 'Unavailable'}</dd>
                <dd><a className="link text-xs" href={`${auditLink()}&search=scim.`}>SCIM activity</a></dd>
              </div>
            </dl>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            {Object.entries(data.breakdown).filter(([, rows]) => rows.length > 0).map(([key, rows]) => (
              <Card key={key} className="p-4">
                <h3 className="font-semibold capitalize">{key.replaceAll('_', ' ')}</h3>
                  <table className="mt-3 w-full text-sm">
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.value} className="border-t">
                          <td className="px-0 py-1.5 text-xs wrap-anywhere">
                            {(key === 'organizations' && organizations.find((org) => org.id === row.value)?.name) ||
                              (key === 'applications' && applications.find((app) => app.clientId === row.value)?.name) ||
                              row.value || 'Unknown'}
                          </td>
                          <td className="py-1.5 text-right tabular-nums">{row.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
              </Card>
            ))}
          </div>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4">
              <h3 className="font-semibold">Event breakdown</h3>
              <Badge variant="secondary">{data.events.length} event types</Badge>
            </div>
            {data.events.length === 0 ? (
              <Empty title="No events" description="No authentication or security events recorded in this period." />
            ) : (
              <div className="overflow-auto">
                <table className="max-sm:[&_td]:px-1.5 max-sm:[&_th]:px-1.5 max-sm:[&_th]:whitespace-normal">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Success</th>
                      <th>Denied / failed</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((row) => (
                      <tr key={row.eventType}>
                        <td className="font-mono text-xs wrap-anywhere">
                          <a className="link" href={auditLink(row.eventType)}>{row.eventType}</a>
                        </td>
                        <td>{row.success ?? 0}</td>
                        <td>{row.denied ?? 0}</td>
                        <td className="font-medium">{row.total ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}
