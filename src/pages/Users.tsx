import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Monitor, Plus, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { api, tenantBase, unwrap, useLoad } from '../api/client'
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
  Select,
  Textarea,
} from '../components/ui'

type User = components['schemas']['AdminUser']
type Role = components['schemas']['AdminRole']
type Patch = components['schemas']['UserPatch']
type ImportItem = components['schemas']['UserImportItem']
type ImportResult = components['schemas']['UserImportResult']['results'][number]
type Selection = { user: User; mode: 'profile' | 'sessions' | 'status' | 'resetMfa' | 'delete' }

export function Users() {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [mfaFilter, setMfaFilter] = useState('all')
  const [selected, setSelected] = useState<Selection>()
  const [initialHandled, setInitialHandled] = useState(false)
  const [importing, setImporting] = useState(false)
  const [creating, setCreating] = useState(false)
  const { data, error, loading, reload } = useLoad(() =>
    Promise.all([
      unwrap(api.GET('/api/v1/admin/users')),
      unwrap(api.GET('/api/v1/admin/roles')),
      unwrap(api.GET('/auth/session/me')),
    ]),
  )
  const [users, roles, me] = data ?? [[], [], undefined]
  useEffect(() => {
    if (initialHandled || !data) return
    setInitialHandled(true)
    const params = new URLSearchParams(location.search)
    const userId = params.get('user')
    if (!userId) return
    const match = users.find((user) => user.id === userId)
    if (match) setSelected({ user: match, mode: params.get('view') === 'sessions' ? 'sessions' : 'profile' })
  }, [data, initialHandled, users])
  const roleNames = new Map(roles.map((role) => [role.id, role.name]))
  const filter = query.trim().toLowerCase()
  const visible = users.filter((user) => {
    if (filter && !user.email.toLowerCase().includes(filter) && !user.id.includes(filter)) return false
    if (statusFilter !== 'all' && user.status !== statusFilter) return false
    if (roleFilter !== 'all' && !user.roleIds.includes(roleFilter)) return false
    if (mfaFilter === 'enrolled' && !user.mfaEnrolled) return false
    if (mfaFilter === 'none' && user.mfaEnrolled) return false
    return true
  })
  const close = () => setSelected(undefined)

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <Input
            type="search"
            aria-label="Search users"
            placeholder="Search by email or user ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full max-w-xs"
          />
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-auto min-w-28"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="banned">Banned</option>
          </Select>
          <Select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-auto min-w-32"
          >
            <option value="all">All roles</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by MFA"
            value={mfaFilter}
            onChange={(e) => setMfaFilter(e.target.value)}
            className="w-auto min-w-28"
          >
            <option value="all">Any MFA</option>
            <option value="enrolled">MFA enrolled</option>
            <option value="none">No MFA</option>
          </Select>
          {data && (
            <span className="muted">
              {visible.length} of {users.length} users
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setCreating(true)}>
            <Plus size={15} /> Create user
          </Button>
          <Button variant="outline" onClick={() => setImporting(true)}>
            <Upload size={15} /> Import users
          </Button>
        </div>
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
                    <th>MFA</th>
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
                          {user.mfaEnrolled ? (
                            <Badge variant="success">
                              {user.mfaMethods?.length ? user.mfaMethods.join(', ') : 'Enrolled'}
                            </Badge>
                          ) : (
                            <span className="muted">Not enrolled</span>
                          )}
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
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Reset MFA factors"
                              onClick={() => setSelected({ user, mode: 'resetMfa' })}
                            >
                              <KeyRound size={15} /> Reset MFA
                            </Button>
                            {!self && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setSelected({ user, mode: 'status' })}
                                >
                                  {user.status === 'active' ? 'Ban' : 'Unban'}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Delete ${user.email}`}
                                  title="Delete user"
                                  onClick={() => setSelected({ user, mode: 'delete' })}
                                >
                                  <Trash2 size={15} />
                                </Button>
                              </>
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
        ) : selected.mode === 'resetMfa' || selected.mode === 'delete' ? (
          <UserDangerAction
            user={selected.user}
            mode={selected.mode}
            close={close}
            reload={reload}
          />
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
      {importing && <ImportUsersDialog close={() => setImporting(false)} reload={reload} />}
      {creating && (
        <CreateUserDialog roles={roles} close={() => setCreating(false)} reload={reload} />
      )}
    </div>
  )
}

function CreateUserDialog({
  roles,
  close,
  reload,
}: {
  roles: Role[]
  close: () => void
  reload: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [roleIds, setRoleIds] = useState<string[]>([])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const text = (name: string) => String(fields.get(name) ?? '').trim()
    setSaving(true)
    setError('')
    try {
      await unwrap(
        api.POST('/api/v1/admin/users', {
          body: {
            email: text('email'),
            ...(text('password') ? { password: text('password') } : {}),
            ...(text('name') ? { name: text('name') } : {}),
            ...(text('firstName') ? { firstName: text('firstName') } : {}),
            ...(text('lastName') ? { lastName: text('lastName') } : {}),
            emailVerified: fields.get('emailVerified') === 'on',
            roleIds,
          },
        }),
      )
      reload()
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      title="Create user"
      description="Provision an account directly without an email signup step."
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <form onSubmit={create}>
        <fieldset className="stack min-w-0" disabled={saving}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Email address">
              <Input name="email" type="email" required autoFocus placeholder="user@company.com" />
            </Field>
            <Field label="Initial password" hint="Optional. Must be at least 8 characters.">
              <Input name="password" type="password" minLength={8} autoComplete="new-password" />
            </Field>
            <Field label="Full name">
              <Input name="name" maxLength={120} />
            </Field>
            <Field label="First name">
              <Input name="firstName" maxLength={60} />
            </Field>
            <Field label="Last name">
              <Input name="lastName" maxLength={60} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="emailVerified"
              defaultChecked
              className="size-4 accent-primary"
            />
            Mark email as verified
          </label>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-medium">Tenant roles</legend>
            {roles.length === 0 ? (
              <p className="muted">No roles are available.</p>
            ) : (
              roles.map((role) => (
                <label className="flex items-center gap-2" key={role.id}>
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={roleIds.includes(role.id)}
                    onChange={(event) =>
                      setRoleIds((current) =>
                        event.target.checked
                          ? [...current, role.id]
                          : current.filter((id) => id !== role.id),
                      )
                    }
                  />
                  {role.name}
                </label>
              ))
            )}
          </fieldset>
          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Creating…' : 'Create user'}
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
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
              <a className="link text-xs" href={`${tenantBase}/audit-logs?actor_id=${encodeURIComponent(user.id)}`}>
                View authentication history
              </a>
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
      <a className="link text-xs" href={`${tenantBase}/audit-logs?actor_id=${encodeURIComponent(user.id)}`}>
        View authentication history
      </a>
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

function UserDangerAction({
  user,
  mode,
  close,
  reload,
}: {
  user: User
  mode: 'resetMfa' | 'delete'
  close: () => void
  reload: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deleting = mode === 'delete'

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      if (deleting) {
        await unwrap(api.DELETE('/api/v1/admin/users/{id}', { params: { path: { id: user.id } } }))
      } else {
        await unwrap(
          api.POST('/api/v1/admin/users/{id}/mfa/reset', { params: { path: { id: user.id } } }),
        )
      }
      reload()
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title={deleting ? 'Delete user' : 'Reset MFA factors'}
      description={user.email}
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <div className="stack">
        <p>
          {deleting
            ? 'Permanently delete this user account, active sessions, and linked credentials? This cannot be undone.'
            : 'Remove all enrolled TOTP, Email OTP, and backup MFA factors for this user?'}
        </p>
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={confirm}>
            {busy ? 'Working…' : deleting ? 'Delete user' : 'Reset MFA'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function parseImportItems(raw: string): ImportItem[] {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('Provide JSON array or NDJSON lines to import.')
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown
    if (!Array.isArray(parsed)) throw new Error('Expected a JSON array of users.')
    return parsed as ImportItem[]
  }
  return trimmed
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ImportItem)
}

function ImportUsersDialog({ close, reload }: { close: () => void; reload: () => void }) {
  const [payload, setPayload] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<ImportResult[]>()

  async function runImport(dryRun: boolean) {
    setBusy(true)
    setError('')
    try {
      const users = parseImportItems(payload)
      const res = await unwrap(
        api.POST('/api/v1/admin/users/import', {
          params: { query: { dry_run: dryRun } },
          body: { users },
        }),
      )
      setResults(res.results)
      if (!dryRun) reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title="Bulk import users"
      description="Paste up to 500 users as a JSON array or NDJSON lines (or upload a file)."
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <div className="stack">
        <Field label="Upload JSON / NDJSON file">
          <Input
            type="file"
            accept=".json,.ndjson,.jsonl,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) setPayload(await file.text())
            }}
          />
        </Field>
        <Field
          label="Users payload"
          hint='Example: {"email":"ada@example.com","email_verified":true,"password_hash":"$2a$10$...","password_algorithm":"bcrypt"}'
        >
          <Textarea
            rows={7}
            className="font-mono text-xs"
            spellCheck={false}
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            placeholder='[{"email":"ada@example.com","email_verified":true}]'
          />
        </Field>
        {error && <Alert>{error}</Alert>}
        {results && (
          <div className="max-h-48 overflow-auto rounded-lg border">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={`${r.email}-${i}`}>
                    <td className="break-all">{r.email}</td>
                    <td>
                      <Badge
                        variant={
                          r.status === 'created'
                            ? 'success'
                            : r.status === 'error'
                              ? 'destructive'
                              : 'secondary'
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="muted">{r.message || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="actions">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            Close
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => runImport(true)}>
            {busy ? 'Working…' : 'Dry run'}
          </Button>
          <Button type="button" disabled={busy} onClick={() => runImport(false)}>
            {busy ? 'Importing…' : 'Import users'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
