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
} from '../components/ui'

type APIKey = components['schemas']['AdminAPIKey']
type Action = { kind: 'create' } | { kind: 'revoke'; key: APIKey }

function KeyStatus({ item }: { item: APIKey }) {
  if (item.revokedAt) return <Badge variant="secondary">Revoked</Badge>
  if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now())
    return <Badge variant="destructive">Expired</Badge>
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
  const [action, setAction] = useState<Action>()
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
        <p className="muted max-w-2xl">
          Machine keys authenticate backend services against the tenant admin API. Store secrets
          securely and revoke keys that are no longer needed.
        </p>
        <Button onClick={() => open({ kind: 'create' })}>
          <KeyRound size={15} /> Create API key
        </Button>
      </div>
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
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Scopes</th>
                      <th>Expires</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.data.map((key) => (
                      <tr key={key.id}>
                        <td>
                          <div className="font-medium">{key.name}</div>
                          <code className="muted">{key.prefix}…</code>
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
                        <td>{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}</td>
                        <td>
                          <KeyStatus item={key} />
                        </td>
                        <td className="text-right">
                          {!key.revokedAt && (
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
