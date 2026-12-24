import { useEffect, useRef, useState, type FormEvent } from 'react'
import * as Drawer from '@radix-ui/react-dialog'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  LoaderCircle,
  Plus,
  Search,
  ShieldAlert,
  Unlock,
  X,
} from 'lucide-react'
import { auditQuery, auditRoute, type AuditFilters } from '../lib/monitoring'
import { diagnoseAuditEntry, type AuditDiagnosis, type RemediationAction } from '../lib/remediation'
import { activeTimezone, detectedBrowserTimezone, formatDateTime, formatUTCISO, getTimezonePref, setTimezonePref } from '../lib/time'
import { api, consoleBase, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Empty, Input, Loading, Select } from '../components/ui'

type Entry = components['schemas']['AuditEntry']
type Page = components['schemas']['AuditPage']
const pageSize = 50

const columns = [
  'createdAt',
  'id',
  'action',
  'outcome',
  'actorType',
  'actorId',
  'actorEmail',
  'targetType',
  'targetId',
  'failureReason',
  'ipAddress',
  'userAgent',
  'organizationId',
  'clientId',
  'provider',
  'authMethod',
  'traceId',
  'metadata',
] satisfies (keyof Entry)[]

const csvField = (value: unknown) => {
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')
  // Quoting alone does not prevent spreadsheet formula execution.
  return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"'
}

function currentRoute() {
  return auditRoute(location.search, history.state?.auditCursors)
}

async function download(format: string, signal: AbortSignal, filters: AuditFilters) {
  const parts: BlobPart[] = []
  if (format === 'csv') parts.push(columns.join(',') + '\r\n')
  let cursor: string | undefined
  do {
    const page = await unwrap(
      api.GET('/api/v1/admin/audit-logs', {
        params: { query: { ...auditQuery(filters, cursor), limit: 100 } },
        signal,
      }),
    )
    for (const item of page.items)
      parts.push(
        format === 'csv'
          ? columns.map((key) => csvField(item[key])).join(',') + '\r\n'
          : JSON.stringify(item) + '\n',
      )
    cursor = page.nextCursor
  } while (cursor)
  const url = URL.createObjectURL(
    new Blob(parts, { type: format === 'csv' ? 'text/csv' : 'application/x-ndjson' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = `audit-${new Date().toISOString().slice(0, 10)}.${format}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function traceLink(base: string | undefined, id: string) {
  if (!base || !/^https?:\/\//i.test(base)) return null
  return base.replace(/\/$/, '') + '/' + encodeURIComponent(id)
}
function Trace({ item, base }: { item: Entry; base?: string }) {
  if (!item.traceId || /^0+$/.test(item.traceId)) return <>—</>
  const href = traceLink(base, item.traceId)
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="link inline-flex items-center gap-1 font-mono text-xs"
    >
      {item.traceId.slice(0, 8)}
      <ExternalLink size={12} />
    </a>
  ) : (
    <code title={item.traceId}>{item.traceId.slice(0, 8)}</code>
  )
}

export function AuditLogs() {
  const [route, setRoute] = useState(currentRoute)
  const { filters: applied, cursors, event: selected } = route
  const [draft, setDraft] = useState(applied)
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState<Page>()
  const [lookup, setLookup] = useState<{ id: string; item?: Entry; error?: string }>()
  const opener = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [format, setFormat] = useState('ndjson')
  const [exporting, setExporting] = useState<AbortController>()
  const [error, setError] = useState('')
  const [organizations, setOrganizations] = useState<components['schemas']['AdminOrganization'][]>([])
  const [clients, setClients] = useState<components['schemas']['AdminClient'][]>([])
  const cursor = cursors.at(-1)
  const matchingRow = selected ? page?.items.find((item) => item.id === selected) : undefined
  const result = lookup?.id === selected ? lookup : undefined
  const details = matchingRow ?? result?.item

  useEffect(() => {
    function restore() {
      const next = currentRoute()
      // Opening and closing the drawer should not reload the underlying results.
      if (next.cursors.at(-1) === cursor && JSON.stringify(next.filters) === JSON.stringify(applied)) {
        setRoute((current) => ({ ...current, event: next.event }))
      } else {
        setRoute(next)
        setDraft(next.filters)
      }
    }
    window.addEventListener('popstate', restore)
    const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return () => window.removeEventListener('popstate', restore)
  }, [applied, cursor])

  useEffect(() => {
    let active = true
    void Promise.all([
      unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })).catch(
        () => [],
      ),
      unwrap(api.GET('/api/v1/admin/clients')).catch(() => []),
    ]).then(([orgs, apps]) => {
      if (!active) return
      setOrganizations(orgs)
      setClients(apps)
    })
    const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    setPage(undefined)
    setError('')
    const query = { ...auditQuery(applied, cursor), limit: pageSize }
    unwrap(api.GET('/api/v1/admin/audit-logs', { params: { query } })).then(
      (p) => {
        if (active) setPage(p)
      },
      (err) => {
        if (active) setError(err instanceof Error ? err.message : 'Audit logs are unavailable.')
      },
    )
    const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return () => {
      active = false
    }
  }, [applied, cursor])

  useEffect(() => {
    if (!selected || matchingRow) {
      setLookup(undefined)
      return
    }
    const controller = new AbortController()
    unwrap(api.GET('/api/v1/admin/audit-logs', {
      params: { query: { event: selected, limit: 1 } },
      signal: controller.signal,
    })).then(
      (response) => {
        if (controller.signal.aborted) return
        const item = response.items.find((row) => row.id === selected)
        setLookup(item ? { id: selected, item } : { id: selected, error: 'Event not found. It may have expired.' })
      },
      (err) => {
        if (!controller.signal.aborted) setLookup({ id: selected, error: String(err) })
      },
    )
    const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return () => controller.abort()
  }, [selected, matchingRow])

  useEffect(() => () => exporting?.abort(), [exporting])

  async function startExport() {
    const controller = new AbortController()
    setExporting(controller)
    setError('')
    try {
      await download(format, controller.signal, applied)
    } catch (err) {
      if (!controller.signal.aborted) setError(String(err))
    } finally {
      setExporting(undefined)
    }
  }

  function navigate(filters: AuditFilters, cursors: string[] = [], event = '', replace = false) {
    const q = new URLSearchParams(auditQuery(filters, cursors.at(-1)))
    if (event) q.set('event', event)
    const url = `${consoleBase}/audit-logs${q.size ? `?${q}` : ''}`
    const state = { auditCursors: cursors, auditOpener: !!event }
    if (replace) history.replaceState(state, '', url)
    else history.pushState(state, '', url)
    setRoute({ filters, cursors, event })
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault()
    navigate(draft)
  }

  function closeDetails() {
    if (history.state?.auditOpener) history.back()
    else navigate(applied, cursors, '', true)
  }

  function resetFilters() {
    const { filters } = auditRoute('')
    setDraft(filters)
    navigate(filters)
    setExpanded(false)
  }

  const extraFilters = [applied.action, applied.actorId, applied.outcome, applied.organizationId,
    applied.applicationId, applied.provider].filter(Boolean)
  const rows = page?.items
  const offset = cursors.length * pageSize
  const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return (
    <div className="stack">
      <form className="flex flex-wrap items-end gap-2 [&_label]:min-w-0" onSubmit={applyFilters}>
        <label className="grid flex-[1_1_14rem] gap-1 text-xs text-muted-foreground">
          Search
          <div className="relative">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              ref={search}
              placeholder="Email, IP, event, trace ID…"
              aria-label="Search audit logs"
              value={draft.search}
              onChange={(e) => setDraft({ ...draft, search: e.target.value })}
            />
          </div>
        </label>
        <label className="grid flex-[1_1_13rem] gap-1 text-xs text-muted-foreground">
          From
          <Input
            type="datetime-local"
            aria-label="From"
            step="any"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="grid flex-[1_1_13rem] gap-1 text-xs text-muted-foreground">
          To
          <Input
            type="datetime-local"
            aria-label="To"
            step="any"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <Button type="button" variant="outline" aria-expanded={expanded} aria-controls="audit-filters" onClick={() => setExpanded(!expanded)}>
          Filters{extraFilters.length ? ` (${extraFilters.length})` : ''}
        </Button>
        <Button type="submit">Apply</Button>
        <Button type="button" variant="ghost" onClick={resetFilters}>Reset</Button>
        <div id="audit-filters" hidden={!expanded} className="grid w-full gap-3 rounded-lg border p-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1">
            Event
            <Input placeholder="auth.signin.success" aria-label="Event type" value={draft.action}
              onChange={(e) => setDraft({ ...draft, action: e.target.value })} />
          </label>
          <label className="grid gap-1">
            Actor ID
            <Input value={draft.actorId} onChange={(e) => setDraft({ ...draft, actorId: e.target.value })} />
          </label>
          <label className="grid gap-1">
            Outcome
            <Select aria-label="Outcome" value={draft.outcome} onChange={(e) => setDraft({ ...draft, outcome: e.target.value })}>
              <option value="">All outcomes</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failure">Failure</option>
              <option value="error">Error</option>
            </Select>
          </label>
        <label className="grid gap-1">
          Organization
          <Select
            aria-label="Filter by organization"
            value={draft.organizationId}
            onChange={(e) => setDraft({ ...draft, organizationId: e.target.value })}
          >
            <option value="">All organizations</option>
            {draft.organizationId && !organizations.some((org) => org.id === draft.organizationId) && (
              <option value={draft.organizationId}>{draft.organizationId}</option>
            )}
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name || org.slug || org.id}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Application
          <Select
            aria-label="Filter by application"
            value={draft.applicationId}
            onChange={(e) => setDraft({ ...draft, applicationId: e.target.value })}
          >
            <option value="">All applications</option>
            {draft.applicationId && !clients.some((client) => (client.clientId || client.id) === draft.applicationId) && (
              <option value={draft.applicationId}>{draft.applicationId}</option>
            )}
            {clients.map((client) => (
              <option key={client.id} value={client.clientId || client.id}>
                {client.name || client.clientId || client.id}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Provider
          <Input
            placeholder="e.g. okta"
            aria-label="Filter by provider"
            value={draft.provider}
            onChange={(e) => setDraft({ ...draft, provider: e.target.value })}
          />
        </label>
        </div>
      </form>
      {!expanded && extraFilters.length > 0 && (
        <button className="link self-start text-left text-xs wrap-anywhere" onClick={() => setExpanded(true)}>
          Filtered by {extraFilters.join(' · ')}
        </button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          Showing{' '}
          {rows?.length ? `${offset + 1}–${offset + rows.length}` : '0'}{' '}
          events
        </span>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Timestamp timezone">
            <Button size="sm" variant={tzPref !== 'UTC' ? 'default' : 'ghost'} aria-pressed={tzPref !== 'UTC'} onClick={() => toggleTz('local')}>Local</Button>
            <Button size="sm" variant={tzPref === 'UTC' ? 'default' : 'ghost'} aria-pressed={tzPref === 'UTC'} onClick={() => toggleTz('UTC')}>UTC</Button>
          </div>
          <Select
            aria-label="Export format"
            className="w-28"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            disabled={!!exporting}
          >
            <option value="ndjson">NDJSON</option>
            <option value="csv">CSV</option>
          </Select>
          <Button variant="outline" onClick={() => (exporting ? exporting.abort() : startExport())}>
            <Download />
            {exporting ? 'Cancel export' : 'Export filtered'}
          </Button>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      <Card>
        {!page && !error && <Loading />}
        {rows?.length === 0 && (
          <Empty
            title="No matching events"
            description="Try widening the date range or removing a filter."
          />
        )}
        {!!rows?.length && (
          <div className="overflow-x-auto rounded-xl">
            <table className="max-md:block max-md:[&_td]:p-0 max-md:[&_td]:wrap-anywhere md:[&_td]:px-3 md:[&_th]:px-3">
              <thead className="max-md:sr-only">
                <tr>
                  <th>Event</th>
                  <th>Actor</th>
                  <th>Outcome</th>
                  <th>IP</th>
                  <th>Trace</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody className="max-md:block">
                {rows.map((r) => (
                  <tr key={r.id} className="max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-2 max-md:p-4">
                    <td className="max-md:col-span-2">
                      <button className="link text-left font-medium wrap-anywhere" onClick={(e) => {
                        opener.current = e.currentTarget
                        navigate(applied, cursors, r.id)
                      }}>
                        {r.action}
                      </button>
                      {r.failureReason && <p className="text-xs text-muted-foreground">{r.failureReason}</p>}
                    </td>
                    <td>
                      {r.actorEmail || r.actorType}
                      {r.actorId && r.actorEmail !== r.actorId && (
                        <p className="muted font-mono" title={r.actorId}>
                          {r.actorId.slice(0, 8)}
                        </p>
                      )}
                    </td>
                    <td>
                      <Badge variant={['success', 'ok'].includes(r.outcome) ? 'success' : 'destructive'}>
                        {r.outcome}
                      </Badge>
                    </td>
                    <td className="font-mono text-xs">{r.ipAddress || '—'}</td>
                    <td>
                      <Trace item={r} base={page?.traceUrl} />
                    </td>
                    <td className="muted max-md:col-span-2" title={`${formatUTCISO(r.createdAt)} (UTC)`}>{formatDateTime(r.createdAt, tz)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
          <span className="muted">Page {cursors.length + 1}</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!cursor}
              onClick={() => navigate(applied, cursors.slice(0, -1))}
            >
              <ChevronLeft />
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!page?.nextCursor}
              onClick={() => page?.nextCursor && navigate(applied, [...cursors, page.nextCursor])}
            >
              Next
              <ChevronRight />
            </Button>
          </div>
        </div>
      </Card>
      <Drawer.Root open={!!selected} onOpenChange={(open) => { if (!open) closeDetails() }}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/45" />
          <Drawer.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 w-full max-w-xl overflow-y-auto border-l bg-card shadow-xl"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              const target = opener.current?.isConnected ? opener.current : search.current
              target?.focus({ preventScroll: true })
            }}
          >
            <div className="sticky top-0 flex items-center justify-between border-b bg-card px-5 py-3">
              <Drawer.Title className="text-lg font-semibold">Event details</Drawer.Title>
              <Drawer.Close asChild>
                <Button size="icon" variant="ghost" aria-label="Close event details"><X /></Button>
              </Drawer.Close>
            </div>
            {!details && (result?.error ? <Alert>{result.error}</Alert> : <Loading />)}
        {details && (
          <div className="stack p-5 text-sm wrap-anywhere">
            <DiagnosisCard key={details.id} entry={details} />
            <dl className="grid grid-cols-[minmax(6rem,30%)_minmax(0,1fr)] gap-3">
              <dt className="text-muted-foreground">Event</dt><dd className="font-mono">{details.action}</dd>
              <dt className="text-muted-foreground">Event ID</dt><dd className="font-mono">{details.id}</dd>
              <dt className="text-muted-foreground">Timestamp</dt><dd title={`${formatUTCISO(details.createdAt)} (UTC)`}>{formatDateTime(details.createdAt, tz)}</dd>
              <dt className="text-muted-foreground">Outcome</dt><dd>{details.outcome}</dd>
              <dt className="text-muted-foreground">Actor</dt>
              <dd>
                {details.actorEmail || details.actorType}
                {details.actorId && details.actorEmail !== details.actorId && (
                  <code className="block select-all">{details.actorId}</code>
                )}
              </dd>
              <dt className="text-muted-foreground">Target</dt><dd className="font-mono">{details.targetType || '—'} {details.targetId || ''}</dd>
              <dt className="text-muted-foreground">Organization</dt><dd className="font-mono">{details.organizationId || '—'}</dd>
              <dt className="text-muted-foreground">Application</dt><dd className="font-mono">{details.clientId || '—'}</dd>
              <dt className="text-muted-foreground">Provider</dt><dd>{details.provider || '—'}</dd>
              <dt className="text-muted-foreground">Authentication method</dt><dd>{details.authMethod || '—'}</dd>
              <dt className="text-muted-foreground">Device</dt><dd>{details.userAgent || '—'}</dd>
              <dt className="text-muted-foreground">IP address</dt><dd className="font-mono">{details.ipAddress || '—'}</dd>
              <dt className="text-muted-foreground">Failure reason</dt><dd>{details.failureReason || '—'}</dd>
              <dt className="text-muted-foreground">Trace ID</dt><dd className="font-mono">{details.traceId || '—'}</dd>
            </dl>
            <div className="flex flex-wrap gap-3 text-xs">
              {details.actorId && details.actorType === 'user' && (
                <a className="link" href={`${consoleBase}/users?user=${encodeURIComponent(details.actorId)}`}>
                  View user
                </a>
              )}
              {details.targetType === 'user' && details.targetId && details.targetId !== details.actorId && (
                <a className="link" href={`${consoleBase}/users?user=${encodeURIComponent(details.targetId)}`}>View affected user</a>
              )}
              {details.provider && (
                <a className="link" href={`${consoleBase}/analytics?provider=${encodeURIComponent(details.provider)}`}>View provider activity</a>
              )}
              {details.organizationId && (
                <a
                  className="link"
                  href={`${consoleBase}/orgs/${encodeURIComponent(details.organizationId)}/overview`}
                >
                  View organization
                </a>
              )}
              {details.clientId && (
                <a
                  className="link"
                  href={`${consoleBase}/analytics?application_id=${encodeURIComponent(details.clientId)}`}
                >
                  View application activity
                </a>
              )}
              {details.actorId && details.actorType === 'user' && (
                <a
                  className="link"
                  href={`${consoleBase}/users?user=${encodeURIComponent(details.actorId)}&tab=security`}
                >
                  View user sessions
                </a>
              )}
            </div>
            <pre className="overflow-auto rounded-lg bg-muted p-4 text-xs leading-6">
              {JSON.stringify(details.metadata ?? {}, null, 2)}
            </pre>
          </div>
        )}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  )
}

function DiagnosisCard({ entry }: { entry: Entry }) {
  const diagnosis: AuditDiagnosis | null = diagnoseAuditEntry(entry)
  const [status, setStatus] = useState<Record<number, { state: 'idle' | 'loading' | 'success' | 'error'; message?: string }>>({})

  if (!diagnosis) return null

  async function runAction(index: number, action: RemediationAction) {
    if (action.type === 'navigate') return
    setStatus((prev) => ({ ...prev, [index]: { state: 'loading' } }))
    try {
      if (action.type === 'unlock_user') {
        await unwrap(api.POST('/api/v1/admin/users/{id}/unlock', { params: { path: { id: action.userId } } }))
        setStatus((prev) => ({ ...prev, [index]: { state: 'success', message: 'User unlocked.' } }))
      } else if (action.type === 'add_redirect_uri') {
        const list = await unwrap(api.GET('/api/v1/admin/clients'))
        const client = list.find((c) => c.clientId === action.clientId || c.id === action.clientId)
        if (!client) {
          throw new Error(`Application "${action.clientId}" was not found.`)
        }
        const {
          id: _id,
          logo: _logo,
          launchUrl: _launchUrl,
          published: _published,
          roles: _roles,
          userIds: _userIds,
          ...clientInput
        } = client
        const nextUris = Array.from(new Set([...(client.redirectUris ?? []), action.redirectUri]))
        await unwrap(
          api.PUT('/api/v1/admin/clients/{id}', {
            params: { path: { id: client.id } },
            body: { ...clientInput, redirectUris: nextUris },
          }),
        )
        setStatus((prev) => ({
          ...prev,
          [index]: { state: 'success', message: `Added ${action.redirectUri}` },
        }))
      }
    } catch (err) {
      setStatus((prev) => ({
        ...prev,
        [index]: {
          state: 'error',
          message: err instanceof Error ? err.message : 'Remediation action failed.',
        },
      }))
    }
  }

  const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return (
    <div
      className={
        diagnosis.severity === 'high'
          ? 'stack rounded-xl border border-destructive/40 bg-destructive/5 p-4'
          : 'stack rounded-xl border border-amber-500/40 bg-amber-500/5 p-4'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <ShieldAlert
            size={16}
            className={diagnosis.severity === 'high' ? 'shrink-0 text-destructive' : 'shrink-0 text-amber-600'}
          />
          <span>Diagnosis &amp; Remediation: {diagnosis.title}</span>
        </div>
        <Badge variant={diagnosis.severity === 'high' ? 'destructive' : 'secondary'}>
          {diagnosis.severity}
        </Badge>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{diagnosis.summary}</p>
      <div className="flex flex-wrap items-center gap-2">
        {diagnosis.actions.map((action, index) => {
          if (action.type === 'navigate') {
            const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return (
              <Button key={`${action.type}-${index}`} asChild size="sm" variant="outline">
                <a href={action.path}>
                  {action.label} <ExternalLink size={13} />
                </a>
              </Button>
            )
          }
          const actState = status[index]?.state ?? 'idle'
          const [tzPref, setTzPref] = useState(() => getTimezonePref())
  const tz = tzPref === 'UTC' ? 'UTC' : tzPref === 'local' ? detectedBrowserTimezone() : tzPref || activeTimezone()
  function toggleTz(next: 'local' | 'UTC') {
    setTimezonePref(next)
    setTzPref(next)
  }
  return (
            <Button
              key={`${action.type}-${index}`}
              type="button"
              size="sm"
              variant={actState === 'success' ? 'outline' : 'default'}
              disabled={actState === 'loading' || actState === 'success'}
              onClick={() => runAction(index, action)}
            >
              {actState === 'loading' ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : actState === 'success' ? (
                <Check size={13} />
              ) : action.type === 'unlock_user' ? (
                <Unlock size={13} />
              ) : (
                <Plus size={13} />
              )}
              {actState === 'success'
                ? status[index]?.message || 'Done'
                : actState === 'loading'
                  ? 'Applying…'
                  : action.label}
            </Button>
          )
        })}
      </div>
      {Object.values(status).some((s) => s.state === 'error' && s.message) && (
        <Alert>
          {Object.values(status)
            .filter((s) => s.state === 'error' && s.message)
            .map((s) => s.message)
            .join(' ')}
        </Alert>
      )}
    </div>
  )
}
