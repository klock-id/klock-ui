import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { History, Plus, RotateCw, Trash2 } from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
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
} from '../components/ui'

type Endpoint = components['schemas']['AdminWebhook']
type InputBody = components['schemas']['WebhookInput']
type Delivery = components['schemas']['WebhookDelivery']
type DeliveryStatus = NonNullable<components['schemas']['WebhookDelivery']['status']>
type Action = { kind: 'create' } | { kind: 'edit' | 'rotate' | 'delete'; endpoint: Endpoint }
const suggestions = [
  'auth.signin.success',
  'user.banned',
  'session.revoked',
  'session.org.switched',
  'key.rotated',
]
const titles = {
  create: 'Add endpoint',
  edit: 'Edit endpoint',
  rotate: 'Rotate signing secret?',
  delete: 'Delete endpoint?',
}

export function Webhooks() {
  const endpoints = useLoad(() => unwrap(api.GET('/api/v1/admin/webhooks')))
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState('')
  const [refreshTicks, setRefreshTicks] = useState<Record<string, number>>({})

  async function sendTest(endpoint: Endpoint) {
    setBusy(true)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/admin/webhooks/{id}/test', { params: { path: { id: endpoint.id } } }))
      setExpanded(endpoint.id)
      setRefreshTicks((current) => ({
        ...current,
        [endpoint.id]: (current[endpoint.id] ?? 0) + 1,
      }))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function show(next?: Action) {
    setError('')
    setAction(next)
  }

  async function mutate(request: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await request()
      setAction(undefined)
      endpoints.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function save(body: InputBody, id?: string) {
    return mutate(async () => {
      if (id) {
        await unwrap(api.PUT('/api/v1/admin/webhooks/{id}', { params: { path: { id } }, body }))
      } else {
        const created = await unwrap(api.POST('/api/v1/admin/webhooks', { body }))
        setSecret(created.secret)
      }
    })
  }

  function confirm(kind: 'rotate' | 'delete', id: string) {
    return mutate(async () => {
      const params = { path: { id } }
      if (kind === 'delete') {
        await unwrap(api.DELETE('/api/v1/admin/webhooks/{id}', { params }))
      } else {
        const rotated = await unwrap(api.POST('/api/v1/admin/webhooks/{id}/rotate', { params }))
        setSecret(rotated.secret)
      }
    })
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted">
          POST deliveries are signed with HMAC-SHA256 in <code>X-Klock-Signature</code>.
        </p>
        <div className="flex flex-wrap gap-2">
          <a className="link self-center text-sm" href={`${consoleBase}/audit-logs?search=webhook.`}>
            Webhook activity
          </a>
          <Button disabled={busy} onClick={() => show({ kind: 'create' })}>
            <Plus size={16} /> Add endpoint
          </Button>
        </div>
      </div>
      {endpoints.error && (
        <Alert>
          {endpoints.error}{' '}
          <button className="link" onClick={endpoints.reload}>
            Retry
          </button>
        </Alert>
      )}
      {!action && error && <Alert>{error}</Alert>}
      {endpoints.loading ? (
        <Loading />
      ) : (
        endpoints.data && (
          <Card>
            {endpoints.data.length === 0 ? (
              <Empty
                title="No webhook endpoints"
                description="Add a public HTTPS endpoint to receive tenant events."
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Endpoint</th>
                      <th>Events</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {endpoints.data.map((endpoint) => {
                      const active = endpoint.status === 'active'
                      return (
                        <Fragment key={endpoint.id}>
                        <tr>
                          <td>
                            <button
                              className="link max-w-80 text-left break-all whitespace-normal"
                              disabled={busy}
                              onClick={() => show({ kind: 'edit', endpoint })}
                            >
                              {endpoint.url}
                            </button>
                            <a className="link block text-xs" href={`${consoleBase}/audit-logs?search=${encodeURIComponent(endpoint.id)}`}>
                              Endpoint activity
                            </a>
                          </td>
                          <td>
                            <div className="flex max-w-72 flex-wrap gap-1">
                              {endpoint.eventTypes.map((name) => (
                                <Badge key={name} variant="secondary">
                                  {name === '*' ? 'All events' : name}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td>
                            <Badge variant={active ? 'success' : 'secondary'}>
                              {active ? 'Active' : 'Disabled'}
                            </Badge>
                          </td>
                          <td>
                            <div className="flex items-center justify-end gap-1">
                              {active && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => void sendTest(endpoint)}
                                >
                                  Send test
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => show({ kind: 'edit', endpoint })}
                              >
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() =>
                                  save(
                                    {
                                      url: endpoint.url,
                                      eventTypes: endpoint.eventTypes,
                                      status: active ? 'disabled' : 'active',
                                    },
                                    endpoint.id,
                                  )
                                }
                              >
                                {active ? 'Disable' : 'Enable'}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Delivery history"
                                aria-label={`Delivery history for ${endpoint.url}`}
                                disabled={busy}
                                onClick={() =>
                                  setExpanded((current) => (current === endpoint.id ? '' : endpoint.id))
                                }
                              >
                                <History size={16} />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Rotate secret"
                                aria-label={`Rotate secret for ${endpoint.url}`}
                                disabled={busy}
                                onClick={() => show({ kind: 'rotate', endpoint })}
                              >
                                <RotateCw size={16} />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Delete endpoint"
                                aria-label={`Delete ${endpoint.url}`}
                                disabled={busy}
                                onClick={() => show({ kind: 'delete', endpoint })}
                              >
                                <Trash2 size={16} />
                              </Button>
                            </div>
                          </td>
                        </tr>
                        {expanded === endpoint.id && (
                          <tr>
                            <td colSpan={4}>
                              <Deliveries
                                endpoint={endpoint}
                                refreshTick={refreshTicks[endpoint.id] ?? 0}
                              />
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )
      )}
      {action && (
        <Dialog
          open
          title={titles[action.kind]}
          onOpenChange={(open) => {
            if (!open && !busy) show()
          }}
        >
          <div className="stack">
            {error && <Alert>{error}</Alert>}
            {action.kind === 'create' || action.kind === 'edit' ? (
              <EndpointEditor
                endpoint={action.kind === 'edit' ? action.endpoint : undefined}
                busy={busy}
                save={save}
                cancel={() => show()}
              />
            ) : (
              <>
                <p className="break-all font-medium">{action.endpoint.url}</p>
                <p className="muted">
                  {action.kind === 'delete'
                    ? 'This permanently removes the subscription and its pending deliveries.'
                    : 'The previous signing secret will stop working. Copy the new secret when it appears and update your receiver immediately.'}
                </p>
                <div className="actions">
                  <Button variant="outline" disabled={busy} onClick={() => show()}>
                    Cancel
                  </Button>
                  <Button
                    variant={action.kind === 'delete' ? 'destructive' : 'default'}
                    disabled={busy}
                    onClick={() =>
                      confirm(action.kind === 'delete' ? 'delete' : 'rotate', action.endpoint.id)
                    }
                  >
                    {busy ? 'Working…' : action.kind === 'delete' ? 'Delete endpoint' : 'Rotate secret'}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}

function Deliveries({ endpoint, refreshTick }: { endpoint: Endpoint; refreshTick: number }) {
  const [items, setItems] = useState<Delivery[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [cursor, setCursor] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | DeliveryStatus>('')
  const [eventInput, setEventInput] = useState('')
  const [eventFilter, setEventFilter] = useState('')
  const [error, setError] = useState('')
  const [replaying, setReplaying] = useState('')
  const requestSeqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const load = (nextCursor?: string) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++requestSeqRef.current
    const append = Boolean(nextCursor)
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError('')
    unwrap(
      api.GET('/api/v1/admin/webhooks/{id}/deliveries', {
        params: {
          path: { id: endpoint.id },
          query: {
            limit: 20,
            ...(nextCursor ? { cursor: nextCursor } : {}),
            ...(statusFilter ? { status: statusFilter } : {}),
            ...(eventFilter ? { eventType: eventFilter } : {}),
          },
        },
        signal: controller.signal,
      }),
    )
      .then((page) => {
        if (seq !== requestSeqRef.current || controller.signal.aborted) return
        setItems((current) => (append ? [...current, ...page.items] : page.items))
        setCursor(page.nextCursor ?? '')
      })
      .catch((err) => {
        if (seq !== requestSeqRef.current || controller.signal.aborted) return
        setError((err as Error).message)
      })
      .finally(() => {
        if (seq !== requestSeqRef.current) return
        setLoading(false)
        setLoadingMore(false)
      })
  }
  useEffect(() => {
    load()
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint.id, statusFilter, eventFilter, refreshTick])

  async function replay(delivery: Delivery) {
    setReplaying(delivery.id)
    setError('')
    try {
      await unwrap(
        api.POST('/api/v1/admin/webhooks/{id}/deliveries/{deliveryId}/replay', {
          params: { path: { id: endpoint.id, deliveryId: delivery.id } },
        }),
      )
      load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setReplaying('')
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = eventInput.trim()
    if (clean === eventFilter) load()
    else setEventFilter(clean)
  }

  return (
    <div className="stack py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">Delivery history</span>
        <Button size="sm" variant="outline" onClick={() => load()} disabled={loading}>
          Refresh
        </Button>
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={applyFilters}>
        <Select
          aria-label="Filter deliveries by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | DeliveryStatus)}
          className="w-auto min-w-32"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="delivered">Delivered</option>
          <option value="failed">Failed</option>
        </Select>
        <Input
          type="search"
          aria-label="Filter deliveries by event type"
          placeholder="Filter event type (e.g. user.created)"
          value={eventInput}
          onChange={(e) => setEventInput(e.target.value)}
          className="w-full max-w-xs"
        />
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          Apply filters
        </Button>
      </form>
      {error && <Alert>{error}</Alert>}
      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="muted text-sm">No deliveries match these filters yet.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Status</th>
                  <th>HTTP</th>
                  <th>Attempts</th>
                  <th>When</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((delivery) => (
                  <tr key={delivery.id}>
                    <td>{delivery.eventType}</td>
                    <td>
                      <Badge
                        variant={
                          delivery.status === 'delivered'
                            ? 'success'
                            : delivery.status === 'failed'
                              ? 'destructive'
                              : 'secondary'
                        }
                      >
                        {delivery.status}
                      </Badge>
                      {delivery.errorSummary && (
                        <span className="muted block text-xs">{delivery.errorSummary}</span>
                      )}
                    </td>
                    <td>{delivery.httpStatus ?? '—'}</td>
                    <td>{delivery.attemptCount}</td>
                    <td>
                      {new Date(delivery.createdAt).toLocaleString()}
                      {delivery.status === 'pending' && delivery.nextRetryAt && (
                        <span className="muted block text-xs">
                          Next retry: {new Date(delivery.nextRetryAt).toLocaleString()}
                        </span>
                      )}
                    </td>
                    <td className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={Boolean(replaying)}
                        onClick={() => void replay(delivery)}
                      >
                        {replaying === delivery.id ? 'Replaying…' : 'Replay'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cursor && (
            <div className="actions">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingMore}
                onClick={() => load(cursor)}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function EndpointEditor({
  endpoint,
  busy,
  save,
  cancel,
}: {
  endpoint?: Endpoint
  busy: boolean
  save: (body: InputBody, id?: string) => Promise<void>
  cancel: () => void
}) {
  const [all, setAll] = useState(endpoint?.eventTypes.includes('*') ?? false)
  const [names, setNames] = useState(
    endpoint?.eventTypes.filter((name) => name !== '*').join('\n') ?? '',
  )
  const selected = names.split(/[\s,]+/).filter(Boolean)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void save(
      {
        url: String(form.get('url')).trim(),
        status: form.has('active') ? 'active' : 'disabled',
        eventTypes: all ? ['*'] : selected,
      },
      endpoint?.id,
    )
  }
  return (
    <form onSubmit={submit}>
      <fieldset className="stack min-w-0" disabled={busy}>
        <Field label="Endpoint URL" hint="Use a public HTTPS URL without credentials.">
          <Input
            type="url"
            name="url"
            placeholder="https://app.example.com/webhooks"
            required
            defaultValue={endpoint?.url}
            spellCheck={false}
          />
        </Field>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            name="active"
            defaultChecked={endpoint ? endpoint.status === 'active' : true}
          />{' '}
          Enable deliveries
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={all}
            onChange={(event) => setAll(event.target.checked)}
          />{' '}
          Subscribe to all events
        </label>
        {!all && (
          <div className="stack">
            <Field
              label="Event names"
              hint="Enter event names separated by commas or new lines, or add a suggested event below."
            >
              <Textarea
                rows={3}
                spellCheck={false}
                required
                placeholder="auth.login.succeeded"
                value={names}
                onChange={(event) => setNames(event.target.value)}
              />
            </Field>
            <div className="flex flex-wrap gap-1">
              {suggestions
                .filter((name) => !selected.includes(name))
                .map((name) => (
                  <Button
                    key={name}
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => setNames([...selected, name].join('\n'))}
                  >
                    <Plus size={13} /> {name}
                  </Button>
                ))}
            </div>
          </div>
        )}
        <div className="actions">
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit">{busy ? 'Saving…' : endpoint ? 'Save changes' : 'Add endpoint'}</Button>
        </div>
      </fieldset>
    </form>
  )
}
