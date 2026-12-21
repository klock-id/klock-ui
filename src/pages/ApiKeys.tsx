import { useState, type FormEvent } from 'react'
import { KeyRound, Plus } from 'lucide-react'
import { api, unwrap, useLoad } from '../api/client'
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
} from '../components/ui'

type APIKey = components['schemas']['AdminAPIKey']
type KeyState = 'active' | 'revoked' | 'expired'
type Action = { kind: 'create' } | { kind: 'revoke'; key: APIKey }

function keyState(item: APIKey): KeyState {
  if (item.revokedAt) return 'revoked'
  if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now()) return 'expired'
  return 'active'
}

function KeyStatus({ item }: { item: APIKey }) {
  const state = keyState(item)
  if (state === 'revoked') return <Badge variant="secondary">Revoked</Badge>
  if (state === 'expired') return <Badge variant="destructive">Expired</Badge>
  return <Badge variant="success">Active</Badge>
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

export function ApiKeys() {
  const keys = useLoad(() => unwrap(api.GET('/api/v1/admin/api-keys')))
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | KeyState>('all')
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const filter = query.trim().toLowerCase()
  const visible = (keys.data ?? []).filter((key) => {
    if (statusFilter !== 'all' && keyState(key) !== statusFilter) return false
    if (!filter) return true
    return [key.name, key.prefix, ...key.scopes].some((value) =>
      String(value ?? '').toLowerCase().includes(filter),
    )
  })

  function open(next?: Action) {
    if (busy) return
    setError('')
    setAction(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy) return
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'create') {
        const scopes = text('scopes').split(/[\s,]+/).filter(Boolean)
        const expiry = text('expiresAt')
        const key = await unwrap(
          api.POST('/api/v1/admin/api-keys', {
            body: {
              name: text('name'),
              scopes,
              expiresAt: expiry ? new Date(expiry).toISOString() : undefined,
            },
          }),
        )
        setSecret(key.secret)
        keys.reload()
      } else {
        await unwrap(
          api.DELETE('/api/v1/admin/api-keys/{id}', {
            params: { path: { id: action.key.id } },
          }),
        )
        keys.reload()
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
      <div className="toolbar">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <Input
            type="search"
            aria-label="Search API keys"
            placeholder="Search name, prefix or scope"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full max-w-xs"
          />
          <Select
            aria-label="API key status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | KeyState)}
            className="w-auto min-w-32"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="revoked">Revoked</option>
            <option value="expired">Expired</option>
          </Select>
          {keys.data && (
            <span className="muted">
              {visible.length} of {keys.data.length} keys
            </span>
          )}
        </div>
        <Button onClick={() => open({ kind: 'create' })}>
          <KeyRound size={15} /> Create API key
        </Button>
      </div>
      <p className="muted">
        Machine keys authenticate backend services against the tenant admin API. Store secrets
        securely and revoke keys that are no longer needed.
      </p>
      {keys.error && (
        <Alert>
          {keys.error}{' '}
          <button className="link" onClick={keys.reload}>
            Retry
          </button>
        </Alert>
      )}
      {keys.loading ? (
        <Loading />
      ) : (
        keys.data && (
          <Card>
            {keys.data.length === 0 ? (
              <Empty
                title="No API keys"
                description="Create a scoped key for a service or integration."
              />
            ) : visible.length === 0 ? (
              <div className="grid justify-items-center pb-10">
                <Empty
                  title="No matching API keys"
                  description="Try a different search or status filter."
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setQuery('')
                    setStatusFilter('all')
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Scopes</th>
                      <th>Last used</th>
                      <th>Expires</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((key) => (
                      <tr key={key.id}>
                        <td>
                          <div className="font-medium">{key.name}</div>
                          <code className="muted">{key.prefix}…</code>
                          {key.createdAt && (
                            <div className="muted">
                              Created {new Date(key.createdAt).toLocaleString()}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {key.scopes.map((scope) => (
                              <Badge key={scope} variant="secondary">
                                {scope}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td>
                          {key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : 'Never'}
                        </td>
                        <td>{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}</td>
                        <td>
                          <KeyStatus item={key} />
                        </td>
                        <td className="text-right">
                          {keyState(key) === 'active' && (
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
        )
      )}
      {action && (
        <Dialog
          title={action.kind === 'create' ? 'Create API key' : 'Revoke API key'}
          open
          onOpenChange={(value) => {
            if (!value) open()
          }}
        >
          <form className="stack" onSubmit={submit}>
            {action.kind === 'create' ? (
              <KeyFields />
            ) : (
              <p>
                Revoke <strong>{action.key.name}</strong>? Services using this key will immediately
                lose access.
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
                variant={action.kind === 'revoke' ? 'destructive' : 'default'}
              >
                {busy
                  ? 'Saving…'
                  : action.kind === 'create'
                    ? 'Create API key'
                    : 'Revoke API key'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}
