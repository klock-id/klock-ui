import { useEffect, useState } from 'react'
import { api, consoleBase, unwrap } from '../api/client'
import type { components, operations } from '../api/schema'
import { Alert, Badge, Button, Card, Dialog, Empty, Loading, Select, Textarea } from '../components/ui'
import { activeTimezone, detectedBrowserTimezone, formatDateTime, formatUTCISO, getTimezonePref, setTimezonePref } from '../lib/time'

type Incident = components['schemas']['SecurityAlert']
type Page = components['schemas']['SecurityAlertPage']
type Query = NonNullable<operations['listSecurityAlerts']['parameters']['query']>
type Action = 'acknowledge' | 'resolve'

const statuses = ['unresolved', 'open', 'acknowledged', 'resolved', 'all'] as const
const alertTypes = [
  'account_lockout', 'admin_privilege_change', 'mfa_removed', 'refresh_token_replay',
  'repeated_signin_failures', 'scim_failure', 'security_policy_changed', 'signing_key_rotated',
]
const severities = ['critical', 'high', 'medium', 'info']

function investigationLink(incident: Incident) {
  const query = new URLSearchParams()
  if (incident.eventId) query.set('event', incident.eventId)
  else if (incident.actorId) query.set('actor_id', incident.actorId)
  else if (incident.resourceId) query.set('search', incident.resourceId)
  return `${consoleBase}/audit-logs${query.size ? `?${query}` : ''}`
}

function IncidentHistory({ incident }: { incident: Incident }) {
  return (
    <ol className="space-y-2 border-l-2 pl-3 text-sm wrap-anywhere">
      <li>Created · {formatDateTime(incident.createdAt)}</li>
      {incident.acknowledgedAt && (
        <li>
          Acknowledged · {formatDateTime(incident.acknowledgedAt)}
          {incident.acknowledgedBy && <p className="muted">By <code>{incident.acknowledgedBy}</code></p>}
          {incident.acknowledgmentNote && <p className="mt-1 whitespace-pre-wrap">{incident.acknowledgmentNote}</p>}
        </li>
      )}
      {incident.resolvedAt && (
        <li>
          Resolved · {formatDateTime(incident.resolvedAt)}
          {incident.resolvedBy && <p className="muted">By <code>{incident.resolvedBy}</code></p>}
          {incident.resolutionNote && <p className="mt-1 whitespace-pre-wrap">{incident.resolutionNote}</p>}
        </li>
      )}
    </ol>
  )
}

export function SecurityAlerts() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const [status, setStatus] = useState(() => statuses.find((s) => s === initial.get('status')) ?? 'unresolved')
  const [severity, setSeverity] = useState(() => severities.find((s) => s === initial.get('severity')) ?? '')
  const [alertType, setAlertType] = useState(() => initial.get('alert_type') ?? '')
  const [cursors, setCursors] = useState<string[]>([])
  const [revision, setRevision] = useState(0)
  const [page, setPage] = useState<Page>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<Incident>()
  const [action, setAction] = useState<Action>()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const cursor = cursors.at(-1)

  useEffect(() => {
    const controller = new AbortController()
    setPage(undefined)
    setError('')
    const filters: Omit<Query, 'limit' | 'cursor'> = {}
    if (status !== 'all') filters.status = status
    if (severity) filters.severity = severity
    if (alertType) filters.alert_type = alertType
    const params = new URLSearchParams(filters)
    if (status === 'all') params.set('status', 'all')
    history.replaceState(null, '', `${consoleBase}/security-alerts?${params}`)
    unwrap(api.GET('/api/v1/admin/security-alerts', {
      params: { query: { ...filters, limit: 50, cursor } },
      signal: controller.signal,
    })).then(
      (res) => {
        if (!controller.signal.aborted) setPage(res)
      },
      (err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Security alerts are unavailable.')
      },
    )
    return () => controller.abort()
  }, [status, severity, alertType, cursor, revision])

  function close() {
    setSelected(undefined)
    setAction(undefined)
    setNote('')
    setActionError('')
  }

  async function transition(incident: Incident, action: Action) {
    setBusy(true)
    setActionError('')
    setNotice('')
    const request = { params: { path: { id: incident.id } }, body: { note: note.trim() } }
    try {
      if (action === 'acknowledge') {
        await unwrap(api.POST('/api/v1/admin/security-alerts/{id}/acknowledge', request))
        setNotice('Alert acknowledged.')
      } else {
        await unwrap(api.POST('/api/v1/admin/security-alerts/{id}/resolve', request))
        setNotice('Alert resolved.')
      }
      close()
      setCursors([])
      setRevision((n) => n + 1)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update alert.')
    } finally {
      setBusy(false)
    }
  }

  function actions(incident: Incident) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" asChild>
          <a href={investigationLink(incident)}>{incident.eventId ? 'Investigate' : 'Related activity'}</a>
        </Button>
        {incident.status === 'open' && (
          <Button size="sm" variant="secondary" onClick={() => { setSelected(incident); setAction('acknowledge') }}>
            Acknowledge
          </Button>
        )}
        {incident.status !== 'resolved' && (
          <Button size="sm" variant="ghost" onClick={() => { setSelected(incident); setAction('resolve') }}>
            Resolve
          </Button>
        )}
      </div>
    )
  }

  const counts = page?.counts
  const actionLabel = action === 'acknowledge' ? 'Acknowledge alert' : 'Resolve alert'
  const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return (
    <div className="stack">
      <div className="toolbar">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter status · tenant totals">
          {statuses.map((value) => {
            const total = value === 'unresolved' ? (counts?.open ?? 0) + (counts?.acknowledged ?? 0) : counts?.[value] ?? 0
            return (
              <Button key={value} size="sm" aria-pressed={value === status} className="capitalize"
                variant={value === status ? 'default' : 'outline'}
                onClick={() => { setStatus(value); setCursors([]) }}>
                {value}{value !== 'all' && counts && <span className="tabular-nums">{total}</span>}
              </Button>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Timestamp timezone">
            <Button size="sm" variant={tzPref !== 'UTC' ? 'default' : 'ghost'} aria-pressed={tzPref !== 'UTC'} onClick={() => toggleTz('local')}>Local</Button>
            <Button size="sm" variant={tzPref === 'UTC' ? 'default' : 'ghost'} aria-pressed={tzPref === 'UTC'} onClick={() => toggleTz('UTC')}>UTC</Button>
          </div>
          <Button size="sm" variant="outline" onClick={() => { setCursors([]); setRevision((n) => n + 1); setNotice('') }}>Refresh</Button>
        </div>
      </div>
      <div className="grid max-w-xl gap-2 sm:grid-cols-2">
        <Select aria-label="Filter severity" value={severity} onChange={(e) => { setSeverity(e.target.value); setCursors([]) }}>
          <option value="">All severities</option>
          {severities.map((level) => <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
        </Select>
        <Select aria-label="Filter alert type" value={alertType} onChange={(e) => { setAlertType(e.target.value); setCursors([]) }}>
          <option value="">All alert types</option>
          {alertType && !alertTypes.includes(alertType) && <option value={alertType}>{alertType}</option>}
          {alertTypes.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
        </Select>
      </div>
      {error && <Alert>{error}</Alert>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <Card>
        {!page && !error && <Loading />}
        {page && page.items.length === 0 && (
          <Empty title={status === 'unresolved' && !severity && !alertType ? 'No unresolved alerts' : 'No matching alerts'}
            description="Clear severity and alert type filters and select All to review the full history." />
        )}
        <ul className="divide-y">
          {page?.items.map((incident) => (
            <li key={incident.id} className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
              <div className="min-w-0 flex-[1_1_24rem] space-y-2 wrap-anywhere">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={['critical', 'high'].includes(incident.severity) ? 'destructive' : 'secondary'} className="uppercase">{incident.severity}</Badge>
                  <Badge variant={incident.status === 'resolved' ? 'success' : 'default'}>{incident.status}</Badge>
                  <time className="muted" dateTime={incident.createdAt} title={`${formatUTCISO(incident.createdAt)} (UTC)`}>{formatDateTime(incident.createdAt, tz)}</time>
                </div>
                <button className="link block text-left text-sm font-semibold" onClick={() => setSelected(incident)}>{incident.title}</button>
                {incident.summary && <p className="text-sm text-muted-foreground">{incident.summary}</p>}
                {(incident.acknowledgedAt || incident.resolvedAt) && (
                  <details className="text-sm">
                    <summary className="mb-2 cursor-pointer">Operator history</summary>
                    <IncidentHistory incident={incident} />
                  </details>
                )}
              </div>
              {actions(incident)}
            </li>
          ))}
        </ul>
        {(cursor || page?.nextCursor) && (
          <div className="toolbar border-t px-4 py-3">
            <span className="muted">Page {cursors.length + 1}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={!cursor} onClick={() => setCursors((h) => h.slice(0, -1))}>Previous</Button>
              <Button size="sm" variant="outline" disabled={!page?.nextCursor} onClick={() => page?.nextCursor && setCursors([...cursors, page.nextCursor])}>Next</Button>
            </div>
          </div>
        )}
      </Card>
      <Dialog title={action ? actionLabel : 'Alert details'} open={!!selected} onOpenChange={(open) => { if (!open && !busy) close() }}>
        {selected && (
          <div className="stack text-sm wrap-anywhere">
            <div className="flex flex-wrap gap-2">
              <Badge>{selected.severity}</Badge><Badge>{selected.alertType}</Badge><Badge>{selected.status}</Badge>
            </div>
            <h3 className="font-semibold">{selected.title}</h3>
            {selected.summary && <p className="text-muted-foreground">{selected.summary}</p>}
            <IncidentHistory incident={selected} />
            {action ? (
              <>
                <label className="grid gap-2">
                  {action === 'acknowledge' ? 'Acknowledgment note' : 'Resolution note'} (optional)
                  <Textarea autoFocus value={note} maxLength={1000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
                </label>
                {actionError && <Alert>{actionError}</Alert>}
                <div className="actions">
                  <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
                  <Button disabled={busy} onClick={() => transition(selected, action)}>{busy ? 'Saving…' : actionLabel}</Button>
                </div>
              </>
            ) : (
              <>
                {actions(selected)}
                <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 text-xs">
                  <dt>Alert ID</dt><dd className="font-mono">{selected.id}</dd>
                  <dt>Event ID</dt><dd className="font-mono">{selected.eventId ?? '—'}</dd>
                  <dt>Actor</dt><dd className="font-mono">{selected.actorId ?? '—'}</dd>
                  <dt>Resource</dt><dd className="font-mono">{selected.resourceType} {selected.resourceId}</dd>
                </dl>
                <pre className="overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(selected.metadata ?? {}, null, 2)}</pre>
              </>
            )}
          </div>
        )}
      </Dialog>
    </div>
  )
}
