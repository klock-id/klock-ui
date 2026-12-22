import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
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
} from '../components/ui'

type Token = components['schemas']['ScimToken']
type Group = components['schemas']['ScimGroup']
type Organization = components['schemas']['AdminOrganization']
type Role = components['schemas']['AdminRole']

export function Scim({ issuer }: { issuer: string }) {
  const tokens = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/tokens')))
  const groups = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/groups')))
  const stats = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/stats')))
  const organizations = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })),
  )
  const roles = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const [copyStatus, setCopyStatus] = useState('')
  const [provider, setProvider] = useState('Okta')
  const provisioningURL = `${issuer.replace(/\/$/, '')}/scim/v2`
  const [creating, setCreating] = useState(false)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function revoke(token: Token) {
    setBusy(true)
    setError('')
    try {
      await unwrap(
        api.DELETE('/api/v1/admin/scim/tokens/{id}', { params: { path: { id: token.id } } }),
      )
      tokens.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const organizationId = String(form.get('organizationId') ?? '')
    const roleId = String(form.get('roleId') ?? '')
    const expiresAt = String(form.get('expiresAt') ?? '')
    setBusy(true)
    setError('')
    try {
      const created = await unwrap(
        api.POST('/api/v1/admin/scim/tokens', {
          body: {
            name: String(form.get('name') ?? '').trim(),
            ...(organizationId ? { organizationId } : {}),
            ...(roleId ? { roleId } : {}),
            ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
          },
        }),
      )
      setSecret(created.secret)
      setCreating(false)
      tokens.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted">
          Inbound SCIM 2.0 directory sync lets identity providers provision users and groups
          automatically for both Workforce IdP (tenant-wide) and org-scoped B2B SaaS. Bearer tokens
          are shown once.
        </p>
        <div className="flex flex-wrap gap-2">
          <a className="link self-center text-sm" href={`${consoleBase}/audit-logs?search=scim.`}>
            Provisioning history
          </a>
          <a className="link self-center text-sm" href={`${consoleBase}/security-alerts?alert_type=scim_failure`}>
            Unresolved failures
          </a>
          <Button disabled={busy} onClick={() => setCreating(true)}>
            <Plus size={16} /> Create SCIM token
          </Button>
        </div>
      </div>
      {!creating && error && <Alert>{error}</Alert>}
      {stats.error && <Alert>Provisioning statistics unavailable. <button className="link" onClick={stats.reload}>Retry</button></Alert>}
      {(organizations.error || roles.error) && (
        <Alert>
          Some scope options are unavailable. Existing scopes are retained.
          <button className="link" onClick={() => { organizations.reload(); roles.reload() }}>Retry</button>
        </Alert>
      )}
      {stats.data && !stats.data.lastSyncAt && (
        <Card className="stack p-5 text-sm">
          <div className="toolbar">
            <h2>Connect your directory</h2>
            <Select className="w-auto" aria-label="Identity provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option>Okta</option>
              <option>Microsoft Entra ID</option>
              <option>Other SCIM 2.0 client</option>
            </Select>
          </div>
          <ol className="list-decimal space-y-3 pl-5">
            <li>
              {provider === 'Okta' ? 'In Okta, open Provisioning → Integration and enable API integration.'
                : provider === 'Microsoft Entra ID' ? 'In your enterprise application, open Provisioning and choose automatic provisioning.'
                : 'Open the provisioning settings in your identity provider.'}
              {' '}Enter this {provider === 'Microsoft Entra ID' ? 'tenant' : 'SCIM base'} URL:
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="select-all wrap-anywhere">{provisioningURL}</code>
                <Button size="sm" variant="outline" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(provisioningURL)
                    setCopyStatus('Copied.')
                  } catch {
                    setCopyStatus('Select the URL and copy it manually.')
                  }
                }}>Copy URL</Button>
                <span role="status" className="muted">{copyStatus}</span>
              </div>
            </li>
            <li>
              Create a tenant-wide token (Workforce IdP) or a token scoped to a customer
              organization (B2B SaaS) and paste it as the bearer token.
            </li>
            <li>Test the connection, then sync a user or group. Configure role mappings below after the first sync.</li>
          </ol>
          {stats.data.lastFailureAt && <p className="text-destructive">Last failure: {new Date(stats.data.lastFailureAt).toLocaleString()}</p>}
          <Button className="self-start" variant="outline" disabled={stats.loading} onClick={() => { stats.reload(); groups.reload(); tokens.reload() }}>
            Check sync status
          </Button>
        </Card>
      )}
      {stats.data?.lastSyncAt && (
        <Card className="flex flex-wrap gap-6 p-4 text-sm">
          <span>
            <strong>{stats.data.provisionedUsers}</strong> provisioned users
          </span>
          <span>
            <strong>{stats.data.deactivatedUsers}</strong> deactivated
          </span>
          <span>
            <strong>{stats.data.groups}</strong> groups · <strong>{stats.data.members}</strong> members
          </span>
          <span>
            <strong className={stats.data.failedOperations ? 'text-destructive' : ''}>{stats.data.failedOperations ?? 'Unavailable'}</strong> failed operations
          </span>
          <span>
            Last sync:{' '}
            {new Date(stats.data.lastSyncAt).toLocaleString()}
          </span>
          {stats.data.lastFailureAt && (
            <span>Last failure: {new Date(stats.data.lastFailureAt).toLocaleString()}</span>
          )}
        </Card>
      )}
      {tokens.error && (
        <Alert>
          {tokens.error}{' '}
          <button className="link" onClick={tokens.reload}>
            Retry
          </button>
        </Alert>
      )}
      {tokens.loading ? (
        <Loading />
      ) : (
        tokens.data && (
          <Card>
            {tokens.data.length === 0 ? (
              <Empty
                title="No SCIM tokens"
                description="Create a bearer token for Okta, Entra ID, or another SCIM 2.0 client."
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Prefix</th>
                      <th>Scope</th>
                      <th>Last used</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tokens.data.map((token) => {
                      const org = organizations.data?.find((row) => row.id === token.organizationId)
                      const role = roles.data?.find((row) => row.id === token.roleId)
                      const revoked = Boolean(token.revokedAt)
                      return (
                        <tr key={token.id}>
                          <td>
                            {token.name}{' '}
                            {revoked && <Badge variant="destructive">Revoked</Badge>}
                          </td>
                          <td>
                            <code>{token.prefix}…</code>
                          </td>
                          <td>
                            {org?.name ?? token.organizationId ?? 'Tenant-wide'}
                            {token.roleId && ` · ${role?.name ?? token.roleId}`}
                          </td>
                          <td>
                            {token.lastUsedAt ? new Date(token.lastUsedAt).toLocaleString() : 'Never'}
                          </td>
                          <td className="text-right">
                            {!revoked && (
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Revoke SCIM token"
                                aria-label={`Revoke ${token.name}`}
                                disabled={busy}
                                onClick={() => void revoke(token)}
                              >
                                <Trash2 size={16} />
                              </Button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )
      )}

      <h2 className="font-semibold">Group mappings</h2>
      {groups.error && (
        <Alert>
          {groups.error}{' '}
          <button className="link" onClick={groups.reload}>
            Retry
          </button>
        </Alert>
      )}
      {groups.loading ? (
        <Loading />
      ) : (
        groups.data && (
          <Card>
            {groups.data.length === 0 ? (
              <Empty
                title="No SCIM groups synced"
                description="Groups pushed by your identity provider appear here for role mapping."
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Group</th>
                      <th>Members</th>
                      <th>Organization</th>
                      <th>Role</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.data.map((group) => (
                      <GroupRow
                        key={`${group.id}:${group.organizationId ?? ''}:${group.roleId ?? ''}`}
                        group={group}
                        organizations={organizations.data ?? []}
                        roles={roles.data ?? []}
                        onSaved={groups.reload}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )
      )}

      {creating && (
        <Dialog open title="Create SCIM token" onOpenChange={(open) => !open && setCreating(false)}>
          <form className="stack" onSubmit={(event) => void create(event)}>
            {error && <Alert>{error}</Alert>}
            {(organizations.error || roles.error) && <Alert>Reload the scope options before creating a token.</Alert>}
            <Field label="Token name">
              <Input name="name" required placeholder="Okta production" />
            </Field>
            <Field label="Organization scope" hint="Leave empty for a tenant-wide token.">
              <Select name="organizationId">
                <option value="">Tenant-wide</option>
                {(organizations.data ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Default role" hint="Applied to users provisioned by this token.">
              <Select name="roleId">
                <option value="">No default role</option>
                {(roles.data ?? []).map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Expires at" hint="Optional.">
              <Input name="expiresAt" type="datetime-local" />
            </Field>
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !organizations.data || !roles.data}>
                {busy ? 'Creating…' : 'Create token'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}

function GroupRow({
  group,
  organizations,
  roles,
  onSaved,
}: {
  group: Group
  organizations: Organization[]
  roles: Role[]
  onSaved: () => void
}) {
  const [organizationId, setOrganizationId] = useState(group.organizationId ?? '')
  const [roleId, setRoleId] = useState(group.roleId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    try {
      await unwrap(
        api.PUT('/api/v1/admin/scim/groups/{id}', {
          params: { path: { id: group.id } },
          body: {
            ...(organizationId ? { organizationId } : {}),
            ...(roleId ? { roleId } : {}),
          },
        }),
      )
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr>
      <td>{group.displayName}</td>
      <td>{group.memberCount}</td>
      <td>
        <Select
          aria-label={`Organization for ${group.displayName}`}
          value={organizationId}
          onChange={(event) => setOrganizationId(event.target.value)}
        >
          <option value="">Tenant-wide</option>
          {organizationId && !organizations.some((org) => org.id === organizationId) && (
            <option value={organizationId}>{organizationId}</option>
          )}
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
        </Select>
      </td>
      <td>
        <Select
          aria-label={`Role for ${group.displayName}`}
          value={roleId}
          onChange={(event) => setRoleId(event.target.value)}
        >
          <option value="">No role</option>
          {roleId && !roles.some((role) => role.id === roleId) && <option value={roleId}>{roleId}</option>}
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </Select>
        {error && <span className="muted block text-destructive">{error}</span>}
      </td>
      <td className="text-right">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save mapping'}
        </Button>
      </td>
    </tr>
  )
}
