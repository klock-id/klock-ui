import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, MailPlus, Plus, UserPlus } from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import type { OrgSection } from './OrganizationConsole'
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

type Organization = components['schemas']['AdminOrganization']

export function Organizations({
  onOpenOrgConsole,
}: {
  onOpenOrgConsole?: (orgId: string, section?: OrgSection) => void
} = {}) {
  const { data, loading, error, reload } = useLoad(() => unwrap(api.GET('/api/v1/admin/organizations')))
  const [orgId, setOrgId] = useState(() => new URLSearchParams(location.search).get('org') || '')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [secret, setSecret] = useState('')
  const org = data?.find((row) => row.id === orgId)
  const filter = query.trim().toLowerCase()
  const visible = data?.filter(
    (row) => row.name.toLowerCase().includes(filter) || row.slug.includes(filter),
  )

  function openConsole(id: string, section: OrgSection = 'overview') {
    if (onOpenOrgConsole) {
      onOpenOrgConsole(id, section)
    } else {
      location.assign(`${consoleBase}/orgs/${encodeURIComponent(id)}/${section}`)
    }
  }

  return (
    <div className="stack">
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={reload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      {org ? (
        <Workspace
          key={org.id}
          org={org}
          back={() => setOrgId('')}
          reload={reload}
          showToken={setSecret}
          onOpenOrgConsole={() => openConsole(org.id, 'overview')}
        />
      ) : (
        <>
          <div className="toolbar">
            <Input
              type="search"
              className="max-w-sm"
              aria-label="Search organizations"
              placeholder="Search by name or slug"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button onClick={() => setCreating(true)}>
              <Plus size={16} /> Create organization
            </Button>
          </div>
          {visible && (
            <Card>
              {visible.length === 0 ? (
                <Empty
                  title={filter ? 'No matching organizations' : 'No organizations yet'}
                  description={
                    filter
                      ? 'Try another name or slug.'
                      : 'Create a workspace to manage members and invitations.'
                  }
                />
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Organization</th>
                        <th>Members</th>
                        <th>Pending invites</th>
                        <th className="text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <button className="link" onClick={() => setOrgId(row.id)}>
                              {row.name}
                            </button>
                            <div className="muted">{row.slug}</div>
                          </td>
                          <td>{row.members.length}</td>
                          <td>{row.invites.length}</td>
                          <td className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="default"
                                onClick={() => openConsole(row.id, 'overview')}
                              >
                                Open Organization Console <ArrowUpRight size={14} />
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => setOrgId(row.id)}>
                                Manage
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
          )}
        </>
      )}
      {creating && <CreateOrganization close={() => setCreating(false)} reload={reload} />}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}

function CreateOrganization({ close, reload }: { close: () => void; reload: () => void }) {
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setFailure('')
    setSaving(true)
    try {
      await unwrap(
        api.POST('/api/v1/admin/organizations', {
          body: {
            name: String(fields.get('name')).trim(),
            slug: String(fields.get('slug')).trim(),
          },
        }),
      )
      close()
      reload()
    } catch (err) {
      setFailure((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog
      open
      title="Create organization"
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <form onSubmit={create}>
        <fieldset className="stack min-w-0" disabled={saving}>
          <Field label="Organization name">
            <Input name="name" required placeholder="Acme Studio" />
          </Field>
          <Field label="Slug" hint="Use lowercase letters, numbers and single hyphens.">
            <Input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="acme-studio" />
          </Field>
          {failure && <Alert>{failure}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit">{saving ? 'Creating…' : 'Create organization'}</Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}

function Workspace({
  org,
  back,
  reload,
  showToken,
  onOpenOrgConsole,
}: {
  org: Organization
  back: () => void
  reload: () => void
  showToken: (token: string) => void
  onOpenOrgConsole: () => void
}) {
  const directory = useLoad(() =>
    Promise.all([unwrap(api.GET('/api/v1/admin/users')), unwrap(api.GET('/api/v1/admin/roles'))]),
  )
  const [mode, setMode] = useState<'member' | 'invite'>()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const [users, roles] = directory.data ?? [[], []]
  const workspaceRoles = roles.filter((role) => !role.permissions.includes('klock.admin'))
  const emails = new Map(users.map((user) => [user.id, user.email]))
  const members = new Set(org.members.map((member) => member.userId))
  const available = users.filter((user) => user.status === 'active' && !members.has(user.id))
  const params = { path: { id: org.id } }

  async function change(operation: () => Promise<unknown>) {
    setFailure('')
    setSaving(true)
    try {
      await operation()
      setMode(undefined)
      reload()
    } catch (err) {
      setFailure((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const roleId = String(fields.get('roleId'))
    if (mode === 'invite') {
      void change(async () => {
        const token = await unwrap(
          api.POST('/api/v1/admin/organizations/{id}/invites', {
            params,
            body: { email: String(fields.get('email')).trim(), roleId },
          }),
        )
        showToken(token.secret)
      })
    } else {
      void change(() =>
        unwrap(
          api.PUT('/api/v1/admin/organizations/{id}/members', {
            params,
            body: { userId: String(fields.get('userId')), roleId },
          }),
        ),
      )
    }
  }

  return (
    <>
      <div className="toolbar">
        <Button variant="ghost" size="sm" onClick={back} disabled={saving}>
          <ArrowLeft size={15} /> All organizations
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold wrap-anywhere">{org.name}</h2>
          <Badge variant="secondary">{org.slug}</Badge>
          <a
            className="link text-xs"
            href={`${consoleBase}/audit-logs?organization_id=${encodeURIComponent(org.id)}`}
          >
            Customer activity
          </a>
          <a className="link text-xs" href={`${consoleBase}/analytics?organization_id=${encodeURIComponent(org.id)}`}>
            Analytics
          </a>
          <Button size="sm" variant="outline" onClick={onOpenOrgConsole}>
            Open Organization Console <ArrowUpRight size={14} />
          </Button>
        </div>
      </div>
      {directory.loading && <Loading />}
      {directory.error && (
        <Alert>
          {directory.error}{' '}
          <button className="link" onClick={directory.reload}>
            Retry
          </button>
        </Alert>
      )}
      {directory.data && (
        <>
          {!workspaceRoles.length && (
            <p className="muted">
              Create a role without klock.admin on the Roles page before adding or inviting members.
            </p>
          )}
          {failure && !mode && <Alert>{failure}</Alert>}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <h3 className="font-semibold">Members ({org.members.length})</h3>
              <Button
                size="sm"
                disabled={saving || !available.length || !workspaceRoles.length}
                onClick={() => {
                  setFailure('')
                  setMode('member')
                }}
              >
                <UserPlus size={15} /> Add member
              </Button>
            </div>
            {!org.members.length ? (
              <Empty
                title="No members yet"
                description="Add an existing tenant user or create an invitation."
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Organization role</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {org.members.map((member) => {
                      const email = emails.get(member.userId) ?? member.userId
                      return (
                        <tr key={member.id}>
                          <td>{email}</td>
                          <td>
                            <Select
                              className="min-w-40 max-w-xs"
                              aria-label={`Role for ${email}`}
                              value={member.roleId}
                              disabled={saving}
                              onChange={(event) => {
                                const roleId = event.target.value
                                void change(() =>
                                  unwrap(
                                    api.PUT('/api/v1/admin/organizations/{id}/members', {
                                      params,
                                      body: { userId: member.userId, roleId },
                                    }),
                                  ),
                                )
                              }}
                            >
                              {workspaceRoles.map((role) => (
                                <option value={role.id} key={role.id}>
                                  {role.name}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() => {
                                if (window.confirm(`Remove ${email} from ${org.name}?`))
                                  void change(() =>
                                    unwrap(
                                      api.DELETE('/api/v1/admin/members/{id}', {
                                        params: { path: { id: member.id } },
                                      }),
                                    ),
                                  )
                              }}
                            >
                              Remove
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <h3 className="font-semibold">Pending invites ({org.invites.length})</h3>
              <Button
                size="sm"
                variant="outline"
                disabled={saving || !workspaceRoles.length}
                onClick={() => {
                  setFailure('')
                  setMode('invite')
                }}
              >
                <MailPlus size={15} /> Invite member
              </Button>
            </div>
            {!org.invites.length ? (
              <Empty title="No pending invites" />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Expires</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {org.invites.map((invite) => (
                      <tr key={invite.id}>
                        <td>{invite.email}</td>
                        <td>{roles.find((role) => role.id === invite.roleId)?.name ?? invite.roleId}</td>
                        <td>{new Date(invite.expiresAt).toLocaleString()}</td>
                        <td className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={saving}
                            onClick={() => {
                              if (window.confirm(`Cancel the invitation for ${invite.email}?`))
                                void change(() =>
                                  unwrap(
                                    api.DELETE('/api/v1/admin/invites/{id}', {
                                      params: { path: { id: invite.id } },
                                    }),
                                  ),
                                )
                            }}
                          >
                            Cancel invite
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
      {mode && (
        <Dialog
          open
          title={mode === 'invite' ? 'Invite member' : 'Add member'}
          description={org.name}
          onOpenChange={(open) => {
            if (!open && !saving) {
              setMode(undefined)
              setFailure('')
            }
          }}
        >
          <form onSubmit={add}>
            <fieldset className="stack min-w-0" disabled={saving}>
              {mode === 'invite' ? (
                <Field
                  label="Email address"
                  hint="Copy the one-time token and share it securely. The recipient needs a matching verified email. Tokens expire in 7 days."
                >
                  <Input name="email" type="email" required />
                </Field>
              ) : (
                <Field label="User">
                  <Select name="userId" defaultValue="" required>
                    <option value="" disabled>
                      Choose a user
                    </option>
                    {available.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.email}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Organization role">
                <Select name="roleId" defaultValue="" required>
                  <option value="" disabled>
                    Choose a role
                  </option>
                  {workspaceRoles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {failure && <Alert>{failure}</Alert>}
              <div className="actions">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setMode(undefined)
                    setFailure('')
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit">
                  {saving ? 'Saving…' : mode === 'invite' ? 'Create invite' : 'Add member'}
                </Button>
              </div>
            </fieldset>
          </form>
        </Dialog>
      )}
    </>
  )
}
