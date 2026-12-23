import { useEffect, useState, type FormEvent } from 'react'
import * as Drawer from '@radix-ui/react-dialog'
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Lock,
  Monitor,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react'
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
  Select,
  Textarea,
} from '../components/ui'

type User = components['schemas']['AdminUser']
type UserDetail = components['schemas']['AdminUserDetail']
type Role = components['schemas']['AdminRole']
type Patch = components['schemas']['UserPatch']
type ImportItem = components['schemas']['UserImportItem']
type ImportResult = components['schemas']['UserImportResult']['results'][number]
type DrawerTab = 'profile' | 'organizations' | 'security' | 'activity'
type Selection = { user: User; mode: 'status' | 'resetMfa' | 'delete' }

const DRAWER_TABS: { key: DrawerTab; label: string }[] = [
  { key: 'profile', label: 'Profile' },
  { key: 'organizations', label: 'Organizations & Roles' },
  { key: 'security', label: 'Auth & Security' },
  { key: 'activity', label: 'Recent Activity' },
]

function readUserDrawerFromSearch(search: string): { userId: string; tab: DrawerTab } | null {
  const params = new URLSearchParams(search)
  const userId = params.get('user')
  if (!userId) return null
  const rawTab = params.get('tab')
  const legacyView = params.get('view')
  const tab: DrawerTab =
    rawTab && DRAWER_TABS.some((t) => t.key === rawTab)
      ? (rawTab as DrawerTab)
      : legacyView === 'sessions'
        ? 'security'
        : 'profile'
  return { userId, tab }
}

export function Users({
  onOpenOrgConsole,
}: {
  navigate?: (key: string) => void
  onOpenOrgConsole?: (orgId: string, section?: OrgSection) => void
} = {}) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [mfaFilter, setMfaFilter] = useState('all')
  const [drawerState, setDrawerState] = useState<{ userId: string; tab: DrawerTab } | null>(() =>
    readUserDrawerFromSearch(location.search),
  )
  const [selected, setSelected] = useState<Selection>()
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
    const onPop = () => {
      setDrawerState(readUserDrawerFromSearch(location.search))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function openUserDrawer(userId: string, tab: DrawerTab = 'profile') {
    const params = new URLSearchParams(location.search)
    params.set('user', userId)
    params.set('tab', tab)
    params.delete('view')
    history.pushState(null, '', `${location.pathname}?${params.toString()}`)
    setDrawerState({ userId, tab })
  }

  function switchDrawerTab(tab: DrawerTab) {
    if (!drawerState) return
    const params = new URLSearchParams(location.search)
    params.set('user', drawerState.userId)
    params.set('tab', tab)
    params.delete('view')
    history.replaceState(null, '', `${location.pathname}?${params.toString()}`)
    setDrawerState({ userId: drawerState.userId, tab })
  }

  function closeDrawer() {
    const params = new URLSearchParams(location.search)
    params.delete('user')
    params.delete('tab')
    params.delete('view')
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params.toString()}` : ''}`)
    setDrawerState(null)
  }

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
                            className="link text-left"
                            onClick={() => openUserDrawer(user.id, 'profile')}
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
                              onClick={() => openUserDrawer(user.id, 'profile')}
                            >
                              Inspect
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openUserDrawer(user.id, 'security')}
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
      {drawerState && (
        <UserIdentityDrawer
          userId={drawerState.userId}
          tab={drawerState.tab}
          roles={roles}
          currentAdminId={me?.id}
          onTabChange={switchDrawerTab}
          onClose={closeDrawer}
          onOpenOrgConsole={(orgId, section = 'overview') => {
            closeDrawer()
            onOpenOrgConsole?.(orgId, section)
          }}
          onMutated={reload}
          onRequestDangerAction={(user, mode) => setSelected({ user, mode })}
        />
      )}
      {selected &&
        (selected.mode === 'resetMfa' || selected.mode === 'delete' ? (
          <UserDangerAction
            user={selected.user}
            mode={selected.mode}
            close={close}
            reload={reload}
          />
        ) : (
          <UserBanDialog
            user={selected.user}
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
            sendSetupEmail: false,
            generateSetupLink: false,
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

function UserBanDialog({
  user,
  close,
  reload,
}: {
  user: User
  close: () => void
  reload: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const ban = user.status === 'active'
  const title = ban ? 'Ban user' : 'Unban user'

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    setSaving(true)
    try {
      const body: Patch = { banned: ban }
      if (ban) {
        const reason = String(fields.get('reason') ?? '').trim()
        if (reason) body.reason = reason
      }
      await unwrap(api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id: user.id } }, body }))
      reload()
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
          {ban ? (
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
            <Button type="submit" variant={ban ? 'destructive' : 'default'}>
              {saving ? 'Saving…' : title}
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}

function UserIdentityDrawer({
  userId,
  tab,
  roles,
  currentAdminId,
  onTabChange,
  onClose,
  onOpenOrgConsole,
  onMutated,
  onRequestDangerAction,
}: {
  userId: string
  tab: DrawerTab
  roles: Role[]
  currentAdminId?: string
  onTabChange: (tab: DrawerTab) => void
  onClose: () => void
  onOpenOrgConsole: (orgId: string, section?: OrgSection) => void
  onMutated: () => void
  onRequestDangerAction: (user: User, mode: 'status' | 'resetMfa' | 'delete') => void
}) {
  const [detail, setDetail] = useState<UserDetail>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailTick, setDetailTick] = useState(0)
  const [copiedId, setCopiedId] = useState(false)

  // Profile form state
  const [roleIds, setRoleIds] = useState<string[]>([])
  const [publicMeta, setPublicMeta] = useState('{}')
  const [privateMeta, setPrivateMeta] = useState('{}')
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileSaved, setProfileSaved] = useState(false)

  // Security action states
  const [unlocking, setUnlocking] = useState(false)
  const [unlockFeedback, setUnlockFeedback] = useState('')
  const [resettingMfa, setResettingMfa] = useState(false)
  const [revokingSessionId, setRevokingSessionId] = useState('')
  const [securityError, setSecurityError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    unwrap(api.GET('/api/v1/admin/users/{id}/details', { params: { path: { id: userId } } }))
      .then((res) => {
        if (!active) return
        setDetail(res)
        setRoleIds(res.user.roleIds)
        setPublicMeta(JSON.stringify(res.user.publicMetadata ?? {}, null, 2))
        setPrivateMeta(JSON.stringify(res.user.privateMetadata ?? {}, null, 2))
        setProfileSaved(false)
        setProfileError('')
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load user details.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId, detailTick])

  const reloadDetail = () => setDetailTick((t) => t + 1)
  const user = detail?.user
  const self = user?.id === currentAdminId

  async function copyUserId() {
    if (!user) return
    try {
      await navigator.clipboard.writeText(user.id)
      setCopiedId(true)
      setTimeout(() => setCopiedId(false), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user) return
    setProfileError('')
    setProfileSaved(false)
    setSavingProfile(true)
    try {
      const body: Patch = {}
      const origPublic = JSON.stringify(user.publicMetadata ?? {}, null, 2)
      const origPrivate = JSON.stringify(user.privateMetadata ?? {}, null, 2)
      if (publicMeta !== origPublic) body.publicMetadata = metadata(publicMeta, 'Public metadata')
      if (privateMeta !== origPrivate) body.privateMetadata = metadata(privateMeta, 'Private metadata')
      if (user.roleIds.length !== roleIds.length || roleIds.some((id) => !user.roleIds.includes(id))) {
        body.roleIds = roleIds
      }
      if (Object.keys(body).length > 0) {
        await unwrap(api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id: user.id } }, body }))
        onMutated()
        reloadDetail()
      }
      setProfileSaved(true)
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save changes.')
    } finally {
      setSavingProfile(false)
    }
  }

  async function unlockAccount() {
    if (!user) return
    setUnlocking(true)
    setSecurityError('')
    setUnlockFeedback('')
    try {
      await unwrap(api.POST('/api/v1/admin/users/{id}/unlock', { params: { path: { id: user.id } } }))
      setUnlockFeedback('Account lockout cleared.')
      onMutated()
      reloadDetail()
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to unlock account.')
    } finally {
      setUnlocking(false)
    }
  }

  async function resetMfa() {
    if (!user) return
    if (!window.confirm(`Remove all enrolled TOTP, Email OTP, and backup MFA factors for ${user.email}?`)) {
      return
    }
    setResettingMfa(true)
    setSecurityError('')
    try {
      await unwrap(api.POST('/api/v1/admin/users/{id}/mfa/reset', { params: { path: { id: user.id } } }))
      onMutated()
      reloadDetail()
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to reset MFA.')
    } finally {
      setResettingMfa(false)
    }
  }

  async function revokeSession(sessionId: string) {
    if (!user) return
    if (
      !window.confirm(
        self
          ? 'Revoke this session? You may be signed out of this browser.'
          : `Revoke this session for ${user.email}?`,
      )
    ) {
      return
    }
    setRevokingSessionId(sessionId)
    setSecurityError('')
    try {
      await unwrap(api.DELETE('/api/v1/admin/sessions/{id}', { params: { path: { id: sessionId } } }))
      reloadDetail()
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to revoke session.')
    } finally {
      setRevokingSessionId('')
    }
  }

  return (
    <Drawer.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l bg-card shadow-xl"
        >
          <div className="shrink-0 border-b bg-card px-5 pt-4 pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Drawer.Title className="truncate text-lg font-semibold">
                  {user ? user.email : 'User details'}
                </Drawer.Title>
                {user && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant={user.status === 'active' ? 'success' : 'destructive'}>
                      {user.status}
                    </Badge>
                    <Badge variant={user.emailVerified ? 'success' : 'secondary'}>
                      {user.emailVerified ? 'Email verified' : 'Unverified'}
                    </Badge>
                    {detail?.lockedOut && (
                      <Badge variant="destructive">
                        <Lock size={11} /> Locked out
                      </Badge>
                    )}
                    <Badge variant={user.mfaEnrolled ? 'success' : 'secondary'}>
                      {user.mfaEnrolled
                        ? `MFA: ${user.mfaMethods?.join(', ') || 'Enrolled'}`
                        : 'No MFA'}
                    </Badge>
                  </div>
                )}
              </div>
              <Drawer.Close asChild>
                <Button size="icon" variant="ghost" aria-label="Close user details">
                  <X size={18} />
                </Button>
              </Drawer.Close>
            </div>
            <div className="mt-4 flex gap-1 overflow-x-auto" role="tablist" aria-label="User details sections">
              {DRAWER_TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => onTabChange(item.key)}
                  className={
                    tab === item.key
                      ? 'border-b-2 border-primary px-3 py-2 text-xs font-semibold whitespace-nowrap text-brand'
                      : 'border-b-2 border-transparent px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground hover:text-foreground'
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 text-sm">
            {loading && !detail && <Loading />}
            {error && (
              <Alert>
                {error}{' '}
                <button type="button" className="link" onClick={reloadDetail}>
                  Retry
                </button>
              </Alert>
            )}
            {detail && user && (
              <>
                {tab === 'profile' && (
                  <div className="stack">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-muted-foreground">User ID</p>
                        <code className="block truncate font-mono text-xs">{user.id}</code>
                      </div>
                      <Button type="button" variant="outline" size="sm" onClick={copyUserId}>
                        {copiedId ? <Check size={14} /> : <Copy size={14} />}
                        {copiedId ? 'Copied' : 'Copy ID'}
                      </Button>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-muted-foreground">Joined</dt>
                        <dd className="mt-0.5 font-medium">{new Date(user.createdAt).toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Last sign-in</dt>
                        <dd className="mt-0.5 font-medium">
                          {user.lastSignInAt ? new Date(user.lastSignInAt).toLocaleString() : 'Never'}
                        </dd>
                      </div>
                      {user.externalId && (
                        <div>
                          <dt className="text-muted-foreground">External ID</dt>
                          <dd className="mt-0.5 truncate font-mono">{user.externalId}</dd>
                        </div>
                      )}
                    </dl>

                    <form onSubmit={saveProfile} className="stack">
                      <fieldset className="grid gap-2" disabled={savingProfile}>
                        <legend className="mb-1 text-sm font-medium">Tenant roles</legend>
                        {roles.length === 0 ? (
                          <p className="muted">No roles defined.</p>
                        ) : (
                          roles.map((role) => (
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
                              <span>{role.name}</span>
                            </label>
                          ))
                        )}
                      </fieldset>

                      <Field label="Public metadata" hint="JSON object visible to the user.">
                        <Textarea
                          className="font-mono text-xs"
                          rows={4}
                          spellCheck={false}
                          value={publicMeta}
                          onChange={(e) => setPublicMeta(e.target.value)}
                        />
                      </Field>
                      <Field label="Private metadata" hint="JSON object for administrators only.">
                        <Textarea
                          className="font-mono text-xs"
                          rows={4}
                          spellCheck={false}
                          value={privateMeta}
                          onChange={(e) => setPrivateMeta(e.target.value)}
                        />
                      </Field>

                      {profileError && <Alert>{profileError}</Alert>}
                      {profileSaved && (
                        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
                          Changes saved.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {!self ? (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onRequestDangerAction(user, 'status')}
                            >
                              {user.status === 'active' ? 'Ban user' : 'Unban user'}
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => onRequestDangerAction(user, 'delete')}
                            >
                              <Trash2 size={14} /> Delete
                            </Button>
                          </div>
                        ) : (
                          <span />
                        )}
                        <Button type="submit" disabled={savingProfile}>
                          {savingProfile ? 'Saving…' : 'Save changes'}
                        </Button>
                      </div>
                    </form>
                  </div>
                )}

                {tab === 'organizations' && (
                  <div className="stack">
                    <div>
                      <h3 className="mb-2 font-semibold">Tenant roles</h3>
                      {detail.roles.length === 0 ? (
                        <p className="muted">No tenant-level roles assigned.</p>
                      ) : (
                        <div className="grid gap-2">
                          {detail.roles.map((role) => (
                            <div
                              key={role.id}
                              className="flex items-start justify-between gap-3 rounded-lg border p-3"
                            >
                              <div>
                                <p className="font-medium">{role.name}</p>
                                {role.description && <p className="muted text-xs">{role.description}</p>}
                              </div>
                              <Badge variant="secondary">{role.permissions.length} perms</Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="mb-2 font-semibold">Organization memberships</h3>
                      {detail.organizations.length === 0 ? (
                        <Empty
                          title="No organization memberships"
                          description="This user does not belong to any customer organizations yet."
                        />
                      ) : (
                        <div className="grid gap-2">
                          {detail.organizations.map((org) => (
                            <div
                              key={`${org.orgId}-${org.roleId}`}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Building2 size={15} className="shrink-0 text-muted-foreground" />
                                  <span className="truncate font-medium">{org.orgName}</span>
                                  <Badge variant="default">{org.roleName}</Badge>
                                </div>
                                <p className="muted mt-0.5 text-xs">
                                  Slug: <code>{org.orgSlug}</code> · Source: {org.source}
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => onOpenOrgConsole(org.orgSlug || org.orgId, 'overview')}
                              >
                                Open Org Console <ExternalLink size={13} />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {tab === 'security' && (
                  <div className="stack">
                    {securityError && <Alert>{securityError}</Alert>}
                    {unlockFeedback && (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
                        {unlockFeedback}
                      </div>
                    )}

                    <div
                      className={
                        detail.lockedOut
                          ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3'
                          : 'flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3'
                      }
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium">
                          {detail.lockedOut ? (
                            <ShieldAlert size={16} className="text-destructive" />
                          ) : (
                            <ShieldCheck size={16} className="text-emerald-600" />
                          )}
                          <span>
                            {detail.lockedOut ? 'Account is currently locked out' : 'Account lockout status: Clear'}
                          </span>
                        </div>
                        <p className="muted mt-0.5 text-xs">
                          {detail.lockedOut
                            ? 'Repeated failed sign-in attempts triggered a temporary lockout.'
                            : 'No active brute-force lockout on this account.'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={detail.lockedOut ? 'default' : 'outline'}
                        disabled={unlocking}
                        onClick={unlockAccount}
                      >
                        <Unlock size={14} />
                        {unlocking ? 'Unlocking…' : 'Unlock Account'}
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                      <div>
                        <p className="font-medium">Multi-Factor Authentication (MFA)</p>
                        <p className="muted mt-0.5 text-xs">
                          {user.mfaEnrolled
                            ? `Enrolled methods: ${user.mfaMethods?.join(', ') || 'Enabled'}`
                            : 'No MFA factors enrolled.'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={resettingMfa || !user.mfaEnrolled}
                        onClick={resetMfa}
                      >
                        <KeyRound size={14} />
                        {resettingMfa ? 'Resetting…' : 'Reset MFA'}
                      </Button>
                    </div>

                    <div>
                      <h3 className="mb-2 font-semibold">Linked Identity Providers</h3>
                      {!detail.identities?.length ? (
                        <p className="muted text-xs">No federated or social identities linked.</p>
                      ) : (
                        <div className="grid gap-2">
                          {detail.identities.map((identity, idx) => (
                            <div
                              key={`${identity.provider}-${identity.providerSub || idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                            >
                              <div className="min-w-0">
                                <p className="font-medium">{identity.provider}</p>
                                {identity.providerSub && (
                                  <p className="muted truncate font-mono text-xs">{identity.providerSub}</p>
                                )}
                              </div>
                              <span className="muted text-xs">
                                Linked {new Date(identity.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="mb-2 font-semibold">Passkeys</h3>
                      {!detail.passkeys.length ? (
                        <p className="muted text-xs">No passkeys registered.</p>
                      ) : (
                        <div className="grid gap-2">
                          {detail.passkeys.map((pk) => (
                            <div
                              key={pk.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                            >
                              <div>
                                <p className="font-medium">{pk.name || 'Passkey'}</p>
                                <p className="muted text-xs">
                                  Added {new Date(pk.createdAt).toLocaleDateString()}
                                  {pk.lastUsedAt
                                    ? ` · Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`
                                    : ''}
                                </p>
                              </div>
                              <Badge variant="secondary">WebAuthn</Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="mb-2 font-semibold">Active Sessions ({detail.sessions.length})</h3>
                      {!detail.sessions.length ? (
                        <p className="muted text-xs">No active sessions.</p>
                      ) : (
                        <div className="divide-y rounded-lg border">
                          {detail.sessions.map((session) => (
                            <div
                              key={session.id}
                              className="flex flex-wrap items-center justify-between gap-3 p-3"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium">
                                  {new Date(session.createdAt).toLocaleString()} ·{' '}
                                  {session.amr.join(', ') || 'session'}
                                </div>
                                <p className="muted break-all font-mono text-xs">{session.id}</p>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={!!revokingSessionId}
                                onClick={() => revokeSession(session.id)}
                              >
                                {revokingSessionId === session.id ? 'Revoking…' : 'Revoke'}
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {tab === 'activity' && (
                  <div className="stack">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold">Recent Activity</h3>
                      <a
                        className="link inline-flex items-center gap-1 text-xs"
                        href={`${consoleBase}/audit-logs?search=${encodeURIComponent(user.email)}`}
                      >
                        <History size={13} /> View authentication history
                      </a>
                    </div>
                    {!detail.activity.length ? (
                      <Empty
                        title="No recent activity"
                        description="Authentication and directory events for this user will appear here."
                      />
                    ) : (
                      <div className="divide-y rounded-lg border">
                        {detail.activity.map((entry) => (
                          <div key={entry.id} className="p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <code className="font-mono text-xs font-medium">{entry.action}</code>
                              <Badge
                                variant={['success', 'ok'].includes(entry.outcome) ? 'success' : 'destructive'}
                              >
                                {entry.outcome}
                              </Badge>
                            </div>
                            {entry.failureReason && (
                              <p className="mt-1 text-xs text-destructive">{entry.failureReason}</p>
                            )}
                            <p className="muted mt-1 text-xs">
                              {new Date(entry.createdAt).toLocaleString()}
                              {entry.ipAddress ? ` · ${entry.ipAddress}` : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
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
