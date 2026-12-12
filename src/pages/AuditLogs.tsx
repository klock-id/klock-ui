import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, Search } from 'lucide-react'
import { api, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Dialog, Empty, Input, Loading, Select } from '../components/ui'

type Entry = components['schemas']['AuditEntry']
type Page = components['schemas']['AuditPage']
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
  'traceId',
  'metadata',
] satisfies (keyof Entry)[]
const csvField = (value: unknown) => {
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')
  // Quoting alone does not prevent spreadsheet formula execution.
  return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"'
}
async function download(format: string, signal: AbortSignal) {
  const parts: BlobPart[] = []
  if (format === 'csv') parts.push(columns.join(',') + '\r\n')
  let cursor: string | undefined
  do {
    const page = await unwrap(
      api.GET('/api/v1/admin/audit-logs', { params: { query: { cursor, limit: 100 } }, signal }),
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
  const [history, setHistory] = useState<string[]>([])
  const [page, setPage] = useState<Page>()
  const [details, setDetails] = useState<Entry>()
  const [search, setSearch] = useState('')
  const [format, setFormat] = useState('ndjson')
  const [exporting, setExporting] = useState<AbortController>()
  const [error, setError] = useState('')
  const cursor = history.at(-1)
  useEffect(() => {
    let active = true
    setPage(undefined)
    setError('')
    unwrap(api.GET('/api/v1/admin/audit-logs', { params: { query: { cursor, limit: 50 } } })).then(
      (p) => {
        if (active) setPage(p)
      },
      (err) => {
        if (active) setError(err.message)
      },
    )
    return () => {
      active = false
    }
  }, [cursor])
  useEffect(() => () => exporting?.abort(), [exporting])
  async function startExport() {
    const controller = new AbortController()
    setExporting(controller)
    setError('')
    try {
      await download(format, controller.signal)
    } catch (err) {
      if (!controller.signal.aborted) setError(String(err))
    } finally {
      setExporting(undefined)
    }
  }
  const rows = page?.items.filter((r) =>
    [r.action, r.actorEmail, r.actorId, r.traceId, r.targetId, r.outcome].some((v) =>
      v?.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  )
  return (
    <div className="stack">
      <div className="toolbar">
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Filter this page…"
            aria-label="Filter this page"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <Select
            aria-label="Export format"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            disabled={!!exporting}
          >
            <option value="ndjson">NDJSON</option>
            <option value="csv">CSV</option>
          </Select>
          <Button variant="outline" onClick={() => (exporting ? exporting.abort() : startExport())}>
            <Download />
            {exporting ? 'Cancel export' : 'Export all'}
          </Button>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      <Card>
        {!page && !error && <Loading />}
        {rows?.length === 0 && (
          <Empty
            title={search ? 'No matching events' : 'No events yet'}
            description={search ? 'Try another filter.' : 'New events will appear here as they occur.'}
          />
        )}
        {!!rows?.length && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Actor</th>
                  <th>Outcome</th>
                  <th>Trace</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button className="link font-medium" onClick={() => setDetails(r)}>
                        {r.action}
                      </button>
                    </td>
                    <td>
                      {r.actorEmail || r.actorType}
                      {r.actorId && (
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
                    <td>
                      <Trace item={r} base={page?.traceUrl} />
                    </td>
                    <td className="muted">{new Date(r.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t px-4 py-3">
          <span className="muted">Page {history.length + 1}</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!history.length}
              onClick={() => setHistory((h) => h.slice(0, -1))}
            >
              <ChevronLeft />
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!page?.nextCursor}
              onClick={() => page?.nextCursor && setHistory([...history, page.nextCursor])}
            >
              Next
              <ChevronRight />
            </Button>
          </div>
        </div>
      </Card>
      <Dialog
        title="Event details"
        open={!!details}
        onOpenChange={(open) => {
          if (!open) setDetails(undefined)
        }}
      >
        <pre className="overflow-auto rounded-lg bg-muted p-4 text-xs leading-6">
          {JSON.stringify(details, null, 2)}
        </pre>
      </Dialog>
    </div>
  )
}
