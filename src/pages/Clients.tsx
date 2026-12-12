import { useState, type FormEvent } from 'react'
import { KeyRound, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
  Textarea,
} from '../components/ui'

type Client = components['schemas']['AdminClient']
type APIKey = components['schemas']['AdminAPIKey']
type Action =
  | { kind: 'client'; client?: Client }
  | { kind: 'rotate' | 'delete'; client: Client }
  | { kind: 'key' }
  | { kind: 'revoke'; key: APIKey }

const titles = {
  client: 'Register OAuth client',
  rotate: 'Rotate client secret',
  delete: 'Delete OAuth client',
  key: 'Create API key',
  revoke: 'Revoke API key',
}

function ClientFields({ client }: { client?: Client }) {
  const [confidential, setConfidential] = useState(client?.confidential ?? false)
  const [code, setCode] = useState(client?.grantTypes.includes('authorization_code') ?? true)
  const [refresh, setRefresh] = useState(client?.grantTypes.includes('refresh_token') ?? true)
  const [credentials, setCredentials] = useState(
    client?.grantTypes.includes('client_credentials') ?? false,
  )
  return (
    <>
      <Field label="Application name">
        <Input required name="name" defaultValue={client?.name} autoFocus />
      </Field>
      <Field label="Client ID">
        <Input
          required
          name="clientId"
          readOnly={!!client}
          defaultValue={client?.clientId}
          placeholder="customer-portal"
        />
      </Field>
      <Field
        label="Client type"
        hint={
          confidential
            ? 'Keep the client secret on your server.'
            : 'Browser and native apps must use PKCE.'
        }
      >
        <Select
          disabled={!!client}
          name="type"
          value={confidential ? 'confidential' : 'public'}
          onChange={(event) => {
            const server = event.target.value === 'confidential'
            setConfidential(server)
            if (!server) {
              setCredentials(false)
              setCode(true)
            }
          }}
        >
          <option value="public">Public</option>
          <option value="confidential">Confidential</option>
        </Select>
      </Field>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2 font-medium">Grant types</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="grant"
            value="authorization_code"
            checked={code}
            onChange={(e) => {
              setCode(e.target.checked)
              if (!e.target.checked) setRefresh(false)
            }}
            required={!credentials}
          />
          Authorization code
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="grant"
            value="refresh_token"
            checked={refresh}
            onChange={(e) => setRefresh(e.target.checked)}
            disabled={!code}
          />
          Refresh token
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="grant"
            value="client_credentials"
            checked={credentials}
            onChange={(e) => setCredentials(e.target.checked)}
            disabled={!confidential}
          />
          Client credentials
        </label>
      </fieldset>
      <Field label="Redirect URIs" hint="One exact HTTPS or local loopback URL per line. No wildcards.">
        <Textarea
          name="redirectUris"
          required={code}
          rows={3}
          defaultValue={client?.redirectUris.join('\n')}
          placeholder="https://app.example.com/callback"
        />
      </Field>
      <Field label="Allowed scopes" hint="Separate scope names with spaces.">
        <Input name="scopes" defaultValue={client?.scopes.join(' ') ?? 'openid email profile'} />
      </Field>
    </>
  )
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

function KeyStatus({ item }: { item: APIKey }) {
  if (item.revokedAt) return <Badge variant="secondary">Revoked</Badge>
  if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now())
    return <Badge variant="destructive">Expired</Badge>
  return <Badge variant="success">Active</Badge>
}

export function Clients() {
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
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
    const scopes = text('scopes').split(/\s+/).filter(Boolean)
    setBusy(true)
    setError('')
    try {
      switch (action.kind) {
        case 'client': {
          const { client } = action
          const body: components['schemas']['ClientInput'] = {
            name: text('name'),
            clientId: text('clientId'),
            confidential: client?.confidential ?? text('type') === 'confidential',
            grantTypes: form.getAll('grant').map(String),
            scopes,
            redirectUris: text('redirectUris')
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          }
          if (client) {
            await unwrap(
              api.PUT('/api/v1/admin/clients/{id}', { params: { path: { id: client.id } }, body }),
            )
          } else {
            const created = await unwrap(api.POST('/api/v1/admin/clients', { body }))
            setSecret(created.secret)
          }
          clients.reload()
          break
        }
        case 'rotate': {
          const rotated = await unwrap(
            api.POST('/api/v1/admin/clients/{id}/rotate', {
              params: { path: { id: action.client.id } },
            }),
          )
          setSecret(rotated.secret)
          break
        }
        case 'delete':
          await unwrap(
            api.DELETE('/api/v1/admin/clients/{id}', { params: { path: { id: action.client.id } } }),
          )
          clients.reload()
          break
        case 'key': {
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
          break
        }
        case 'revoke':
          await unwrap(
            api.DELETE('/api/v1/admin/api-keys/{id}', { params: { path: { id: action.key.id } } }),
          )
          keys.reload()
          break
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
      <section className="stack">
        <div className="toolbar">
          <h2 className="font-semibold">OAuth clients</h2>
          <Button onClick={() => open({ kind: 'client' })}>
            <Plus />
            Register client
          </Button>
        </div>
        <Card>
          {clients.error ? (
            <Alert>{clients.error}</Alert>
          ) : clients.loading ? (
            <Loading />
          ) : !clients.data?.length ? (
            <Empty
              title="No OAuth clients"
              description="Register an application to let it request access tokens."
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Type</th>
                    <th>Grant types</th>
                    <th>Redirect URIs</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.data.map((client) => (
                    <tr key={client.id}>
                      <td>
                        <div className="font-medium">{client.name}</div>
                        <code className="muted">{client.clientId}</code>
                      </td>
                      <td>
                        <Badge variant="secondary">
                          {client.confidential ? 'Confidential' : 'Public'}
                        </Badge>
                      </td>
                      <td>
                        {client.grantTypes.map((type) => (
                          <div key={type}>{type.replaceAll('_', ' ')}</div>
                        ))}
                      </td>
                      <td>
                        <div className="max-w-xs whitespace-normal break-all">
                          {client.redirectUris.length
                            ? client.redirectUris.map((uri) => <div key={uri}>{uri}</div>)
                            : '—'}
                        </div>
                      </td>
                      <td>
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Edit client"
                            aria-label={`Edit ${client.name}`}
                            onClick={() => open({ kind: 'client', client })}
                          >
                            <Pencil />
                          </Button>
                          {client.confidential && (
                            <Button
                              size="icon"
                              variant="ghost"
                              title="Rotate secret"
                              aria-label={`Rotate ${client.name} secret`}
                              onClick={() => open({ kind: 'rotate', client })}
                            >
                              <RefreshCw />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Delete client"
                            aria-label={`Delete ${client.name}`}
                            onClick={() => open({ kind: 'delete', client })}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
      <section className="stack">
        <div className="toolbar">
          <h2 className="font-semibold">Machine API keys</h2>
          <Button variant="outline" onClick={() => open({ kind: 'key' })}>
            <KeyRound />
            Create API key
          </Button>
        </div>
        <Card>
          {keys.error ? (
            <Alert>{keys.error}</Alert>
          ) : keys.loading ? (
            <Loading />
          ) : !keys.data?.length ? (
            <Empty title="No API keys" description="Create a scoped key for a service or integration." />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scopes</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {keys.data.map((key) => (
                    <tr key={key.id}>
                      <td>
                        <div className="font-medium">{key.name}</div>
                        <code className="muted">{key.prefix}…</code>
                      </td>
                      <td>{key.scopes.join(' ')}</td>
                      <td>{key.expiresAt ? new Date(key.expiresAt).toLocaleString() : 'Never'}</td>
                      <td>
                        <KeyStatus item={key} />
                      </td>
                      <td>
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
      </section>
      {action && (
        <Dialog
          title={action.kind === 'client' && action.client ? 'Edit OAuth client' : titles[action.kind]}
          open
          onOpenChange={(value) => {
            if (!value) open()
          }}
        >
          <form className="stack" onSubmit={submit}>
            {action.kind === 'client' && <ClientFields client={action.client} />}
            {action.kind === 'key' && <KeyFields />}
            {action.kind === 'delete' && (
              <p>
                Delete <strong>{action.client.name}</strong>? This application will no longer be able to
                sign in users or request tokens.
              </p>
            )}
            {action.kind === 'rotate' && (
              <p>
                Replace the secret for <strong>{action.client.name}</strong>? The current secret will
                stop working immediately.
              </p>
            )}
            {action.kind === 'revoke' && (
              <p>
                Revoke <strong>{action.key.name}</strong>? Services using this key will immediately lose
                access.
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
                variant={
                  action.kind === 'revoke' || action.kind === 'delete' ? 'destructive' : 'default'
                }
              >
                {busy
                  ? 'Saving…'
                  : action.kind === 'client' && action.client
                    ? 'Save changes'
                    : titles[action.kind]}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}
