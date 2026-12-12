import { useState, type FormEvent } from 'react'
import { Monitor, ShieldCheck } from 'lucide-react'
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
  Textarea,
} from '../components/ui'

type User = components['schemas']['AdminUser']
type Role = components['schemas']['AdminRole']
type Patch = components['schemas']['UserPatch']
type Selection = { user: User; mode: 'profile' | 'sessions' | 'status' }

export function Users() {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Selection>()
  const { data, error, loading, reload } = useLoad(() =>
    Promise.all([
      unwrap(api.GET('/api/v1/admin/users')),
      unwrap(api.GET('/api/v1/admin/roles')),
      unwrap(api.GET('/auth/session/me')),
    ]),
  )
  const [users, roles, me] = data ?? [[], [], undefined]
  const roleNames = new Map(roles.map((role) => [role.id, role.name]))
  const filter = query.trim().toLowerCase()
  const visible = users.filter(
    (user) => user.email.toLowerCase().includes(filter) || user.id.includes(filter),
  )
  const close = () => setSelected(undefined)

  return (
    <div className="stack">
      <div className="toolbar">
        <Input
          type="search"
          aria-label="Search users"
          placeholder="Search by email or user ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-sm"
        />
        {data && (
          <span className="muted">
            {visible.length} of {users.length} users
          </span>
        )}
      </div>
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={reload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      {data && (
        <Card>
          {visible.length === 0 ? (
            <Empty
              title={filter ? 'No matching users' : 'No users yet'}
              description={
                filter ? 'Try another email or user ID.' : 'Accounts appear here when users sign up.'
              }
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Status</th>
                    <th>Tenant roles</th>
                    <th>Joined</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((user) => {
                    const self = user.id === me?.id
                    return (
                      <tr key={user.id}>
                        <td>
                          <button
                            className="link"
                            onClick={() => setSelected({ user, mode: 'profile' })}
                          >
                            {user.email}
                          </button>
                          {self && <span className="muted"> (you)</span>}
                          <div className="muted mt-1 flex items-center gap-1">
                            {user.emailVerified && <ShieldCheck size={13} />}
                            {user.emailVerified ? 'Verified' : 'Unverified'}
                          </div>
                        </td>
                        <td>
                          <Badge variant={user.status === 'active' ? 'success' : 'destructive'}>
                            {user.status}
                          </Badge>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {user.roleIds.length ? (
                              user.roleIds.map((id) => (
                                <Badge key={id} variant="secondary">
                                  {roleNames.get(id) ?? id}
                                </Badge>
                              ))
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </div>
                        </td>
                        <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                        <td>
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelected({ user, mode: 'profile' })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelected({ user, mode: 'sessions' })}
                            >
                              <Monitor size={15} /> Sessions
                            </Button>
                            {!self && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setSelected({ user, mode: 'status' })}
                              >
                                {user.status === 'active' ? 'Ban' : 'Unban'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {selected &&
        (selected.mode === 'sessions' ? (
          <Sessions user={selected.user} self={selected.user.id === me?.id} close={close} />
        ) : (
          <UserEditor
            user={selected.user}
            roles={roles}
            profile={selected.mode === 'profile'}
            self={selected.user.id === me?.id}
            close={close}
            reload={reload}
          />
        ))}
    </div>
  )
}

function metadata(text: string, label: string): User['publicMetadata'] {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(`${label} must be valid JSON.`)
  }
  if (value === null || Array.isArray(value) || typeof value !== 'object')
    throw new Error(`${label} must be a JSON object.`)
  return value
}

function UserEditor({
  user,
  roles,
  profile,
  self,
  close,
  reload,
}: {
  user: User
  roles: Role[]
  profile: boolean
  self: boolean
  close: () => void
  reload: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [roleIds, setRoleIds] = useState(user.roleIds)
  const ban = user.status === 'active'
  const title = profile ? 'Edit user' : ban ? 'Ban user' : 'Unban user'
  const publicText = JSON.stringify(user.publicMetadata, null, 2)
  const privateText = JSON.stringify(user.privateMetadata, null, 2)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    setSaving(true)
    try {
      const body: Patch = {}
      if (profile) {
        const publicInput = String(fields.get('publicMetadata'))
        const privateInput = String(fields.get('privateMetadata'))
        if (publicInput !== publicText) body.publicMetadata = metadata(publicInput, 'Public metadata')
        if (privateInput !== privateText)
          body.privateMetadata = metadata(privateInput, 'Private metadata')
        if (user.roleIds.length !== roleIds.length || roleIds.some((id) => !user.roleIds.includes(id)))
          body.roleIds = roleIds
      } else {
        body.banned = ban
        if (ban) body.reason = String(fields.get('reason')).trim()
      }
      if (Object.keys(body).length) {
        await unwrap(api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id: user.id } }, body }))
        reload()
      }
      close()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={title}
      description={user.email}
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <form onSubmit={save}>
        <fieldset className="stack min-w-0" disabled={saving}>
          {profile ? (
            <>
              <div className="muted break-all">User ID: {user.id}</div>
              <fieldset className="grid gap-2">
                <legend className="mb-2 font-medium">Tenant roles</legend>
                {roles.map((role) => (
                  <label className="flex items-center gap-2" key={role.id}>
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={roleIds.includes(role.id)}
                      disabled={
                        self &&
                        user.roleIds.includes(role.id) &&
                        role.permissions.includes('klock.admin')
                      }
                      onChange={(event) =>
                        setRoleIds(
                          event.target.checked
                            ? [...roleIds, role.id]
                            : roleIds.filter((id) => id !== role.id),
                        )
                      }
                    />
                    {role.name}
                  </label>
                ))}
              </fieldset>
              <Field label="Public metadata" hint="JSON object visible to the user.">
                <Textarea
                  name="publicMetadata"
                  className="font-mono"
                  rows={5}
                  spellCheck={false}
                  defaultValue={publicText}
                />
              </Field>
              <Field label="Private metadata" hint="JSON object for administrators only.">
                <Textarea
                  name="privateMetadata"
                  className="font-mono"
                  rows={5}
                  spellCheck={false}
                  defaultValue={privateText}
                />
              </Field>
            </>
          ) : ban ? (
            <>
              <p>
                All active sessions will be revoked. This user will not be able to sign in until
                unbanned.
              </p>
              <Field label="Reason (optional)">
                <Input name="reason" />
              </Field>
            </>
          ) : (
            <p>This user will be able to sign in again. Revoked sessions will stay signed out.</p>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant={!profile && ban ? 'destructive' : 'default'}>
              {saving ? 'Saving…' : profile ? 'Save changes' : title}
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}

function Sessions({ user, self, close }: { user: User; self: boolean; close: () => void }) {
  const { data, loading, error, reload } = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/users/{id}/sessions', { params: { path: { id: user.id } } })),
  )
  const [pending, setPending] = useState('')
  const [failure, setFailure] = useState('')
  async function revoke(id: string) {
    if (
      !window.confirm(
        self
          ? 'Revoke this session? You may be signed out of this browser.'
          : `Revoke this session for ${user.email}?`,
      )
    )
      return
    setPending(id)
    setFailure('')
    try {
      await unwrap(api.DELETE('/api/v1/admin/sessions/{id}', { params: { path: { id } } }))
      reload()
    } catch (err) {
      setFailure((err as Error).message)
    } finally {
      setPending('')
    }
  }
  return (
    <Dialog
      open
      title="Active sessions"
      description={user.email}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      {loading && <Loading />}
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={reload}>
            Retry
          </button>
        </Alert>
      )}
      {failure && <Alert>{failure}</Alert>}
      {data?.length === 0 && <Empty title="No active sessions" />}
      {data?.map((session) => (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3"
          key={session.id}
        >
          <div className="min-w-0">
            <div>
              {new Date(session.createdAt).toLocaleString()} · {session.amr.join(', ')}
            </div>
            <p className="muted break-all font-mono">{session.id}</p>
          </div>
          <Button
            size="sm"
            variant="destructive"
            disabled={!!pending || loading}
            onClick={() => revoke(session.id)}
          >
            {pending === session.id ? 'Revoking…' : 'Revoke'}
          </Button>
        </div>
      ))}
    </Dialog>
  )
}
