import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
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

type Token = components['schemas']['ScimToken']
type Group = components['schemas']['ScimGroup']
type Organization = components['schemas']['AdminOrganization']
type Role = components['schemas']['AdminRole']

export function Scim() {
  const tokens = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/tokens')))
  const groups = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/groups')))
  const organizations = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/organizations')).catch(() => [] as Organization[]),
  )
  const roles = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')).catch(() => [] as Role[]))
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
          SCIM 2.0 lets identity providers provision users and groups automatically. Bearer tokens
          are shown once.
        </p>
        <Button disabled={busy} onClick={() => setCreating(true)}>
          <Plus size={16} /> Create SCIM token
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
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
                            {org?.name ?? 'Tenant-wide'}
                            {role ? ` · ${role.name}` : ''}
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
              <Button type="submit" disabled={busy}>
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
