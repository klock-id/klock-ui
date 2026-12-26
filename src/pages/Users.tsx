import { useEffect, useMemo, useState, type FormEvent } from 'react'
import * as Drawer from '@radix-ui/react-dialog'
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  History,
  KeyRound,
  Lock,
  Monitor,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
import type { components, operations } from '../api/schema'
import { ImportUsersDialog } from './DirectoryImport'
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
type DirectoryQuery = NonNullable<operations['listDirectory']['parameters']['query']>
type DrawerTab = 'profile' | 'organizations' | 'security' | 'activity'
type StatusChange = { users: User[]; banned: boolean }
type Selection = { user: User; mode: 'resetMfa' | 'delete' }

const pageSizes = [10, 25, 50, 100]

function directoryQuery(params: URLSearchParams) {
  const page = Number(params.get('page'))
  const size = Number(params.get('pageSize'))
  const mfa = params.get('mfa')
  const status = params.get('status')
  return {
    search: params.get('search')?.trim() || undefined,
    roleId: params.get('roleId') || undefined,
    organizationId: params.get('organizationId') || undefined,
    status: status === 'active' || status === 'banned' ? status : undefined,
    mfa: mfa === 'enrolled' || mfa === 'not_enrolled' ? mfa : undefined,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: Number.isInteger(size) && size > 0 && size <= 100 ? size : 25,
  } satisfies DirectoryQuery
}

function userName(user: User) {
  const { name, firstName, lastName } = user.publicMetadata
  if (typeof name === 'string' && name.trim()) return name.trim()
  return [firstName, lastName].filter((value) => typeof value === 'string').join(' ').trim()
}

function UserAvatar({ user, name }: { user: User; name: string }) {
  const [failed, setFailed] = useState<string>()
  const picture = user.publicMetadata.picture
  let src = ''
  if (picture !== failed && typeof picture === 'string' && picture.length <= 2048) {
    try {
      const url = new URL(picture)
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) src = url.href
    } catch {
      // Public metadata can contain arbitrary values. Fall back to initials.
    }
  }
  const parts = (name || user.email).split(/\s+/, 2)
  return (
    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-brand">
      {src ? (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          className="size-full object-cover"
          onError={() => { if (typeof picture === 'string') setFailed(picture) }}
        />
      ) : (
        (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase()
      )}
    </span>
  )
}

const DRAWER_TABS: { key: DrawerTab; label: string }[] = [
  { key: 'profile', label: 'Profile' },
  { key: 'organizations', label: 'Organizations & Roles' },
  { key: 'security', label: 'Auth & Security' },
  { key: 'activity', label: 'Recent Activity' },
]

function readUserDrawerFromSearch(params: URLSearchParams): { userId: string; tab: DrawerTab } | null {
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
  const [params, setParams] = useState(() => new URLSearchParams(location.search))
  const query = useMemo(() => directoryQuery(params), [params])
  const [search, setSearch] = useState(query.search ?? '')
  const drawer = readUserDrawerFromSearch(params)
  const [selected, setSelected] = useState<Selection>()
  const [statusChange, setStatusChange] = useState<StatusChange>()
  const [importing, setImporting] = useState(false)
  const [creating, setCreating] = useState(false)
  const [revision, setRevision] = useState(0)
  const [drawerRevision, setDrawerRevision] = useState(0)
  const reload = () => setRevision((current) => current + 1)
  const context = useLoad(() =>
    Promise.all([unwrap(api.GET('/api/v1/admin/roles')), unwrap(api.GET('/auth/session/me'))]),
  )
  const organizations = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })),
  )
  const [roles, me] = context.data ?? [[], undefined]
  const filtered = !!(query.search || query.status || query.roleId || query.organizationId || query.mfa)
  const pending = search.trim() !== (query.search ?? '')

  useEffect(() => {
    const restore = () => {
      const next = new URLSearchParams(location.search)
      setParams(next)
      setSearch(next.get('search')?.trim() ?? '')
      setSelected(undefined)
      setCreating(false)
      setImporting(false)
      setStatusChange(undefined)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  function navigate(next: URLSearchParams, replace = false, state = history.state) {
    const url = new URL(location.href)
    url.search = next.toString()
    if (url.href !== location.href) {
      if (replace) history.replaceState(state, '', url)
      else history.pushState(state, '', url)
    }
    setParams(next)
    setSearch(next.get('search') ?? '')
  }

  function apply(changes: DirectoryQuery) {
    const next = new URLSearchParams(params)
    const values = { search: search.trim(), page: 1, ...changes }
    for (const [key, value] of Object.entries(values)) {
      if (!value || (key === 'page' && value === 1) || (key === 'pageSize' && value === 25)) next.delete(key)
      else next.set(key, String(value))
    }
    navigate(next)
  }

  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => apply({}), 350)
    return () => window.clearTimeout(timer)
  }, [search, params])

  function clearFilters() {
    apply({ search: '', roleId: '', organizationId: '', status: '', mfa: undefined })
  }

  function openDrawer(userId: string, tab: DrawerTab = 'profile') {
    const next = new URLSearchParams(params)
    next.set('user', userId)
    next.set('tab', tab)
    next.delete('view')
    navigate(next, !!drawer, drawer ? history.state : { ...history.state, directoryDrawer: true })
  }

  function closeDrawer() {
    if (history.state?.directoryDrawer) {
      history.back()
      return
    }
    const next = new URLSearchParams(params)
    next.delete('user')
    next.delete('tab')
    next.delete('view')
    navigate(next, true)
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="relative min-w-0 basis-full sm:max-w-md sm:flex-1">
          <Search size={16} aria-hidden className="absolute top-2.5 left-3 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search users"
            placeholder="Search by email or user ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && pending) apply({}) }}
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!me} onClick={() => setCreating(true)}>
            <Plus /> Create user
          </Button>
          <Button variant="outline" onClick={() => setImporting(true)}>
            <Upload /> Import users
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 items-end gap-2 md:grid-cols-4 xl:grid-cols-[1fr_1.2fr_1.5fr_1fr_auto]">
        <Field label="Status">
          <Select value={query.status ?? ''} onChange={(e) => apply({ status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="banned">Suspended</option>
          </Select>
        </Field>
        <Field label="Tenant role">
          <Select disabled={!context.data} value={query.roleId ?? ''} onChange={(e) => apply({ roleId: e.target.value })}>
            <option value="">All tenant roles</option>
            {query.roleId && !roles.some((role) => role.id === query.roleId) && <option value={query.roleId}>{query.roleId}</option>}
            {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </Select>
        </Field>
        <Field label="Organization">
          <Select
            disabled={!organizations.data && !query.organizationId}
            value={query.organizationId ?? ''}
            onChange={(e) => apply({ organizationId: e.target.value })}
          >
            <option value="">All organizations</option>
            {query.organizationId && !organizations.data?.some((org) => org.id === query.organizationId) && (
              <option value={query.organizationId}>{query.organizationId}</option>
            )}
            {organizations.data?.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
          </Select>
        </Field>
        <Field label="MFA">
          <Select value={query.mfa ?? ''} onChange={(e) => apply({ mfa: e.target.value as DirectoryQuery['mfa'] || undefined })}>
            <option value="">Any MFA</option>
            <option value="enrolled">Enrolled</option>
            <option value="not_enrolled">Not enrolled</option>
          </Select>
        </Field>
        {(filtered || pending) && <Button variant="ghost" onClick={clearFilters}><X /> Clear filters</Button>}
      </div>
      {organizations.error && (
        <Alert>
          <span>Organization filter unavailable: {organizations.error} <button className="link" onClick={organizations.reload}>Retry</button></span>
        </Alert>
      )}
      {context.error && (
        <Alert><span>{context.error} <button className="link" onClick={context.reload}>Retry</button></span></Alert>
      )}
      {pending ? <Loading /> : !context.error && (
        <DirectoryResults
          key={`${revision}:${JSON.stringify(query)}`}
          query={query}
          roles={roles}
          currentAdminId={me?.id}
          clearFilters={filtered ? clearFilters : undefined}
          apply={apply}
          openDrawer={openDrawer}
          changeStatus={setStatusChange}
        />
      )}
      {drawer && me && (
        <UserIdentityDrawer
          key={drawer.userId}
          userId={drawer.userId}
          revision={drawerRevision}
          tab={drawer.tab}
          roles={roles}
          currentAdminId={me.id}
          onTabChange={(tab) => openDrawer(drawer.userId, tab)}
          onClose={closeDrawer}
          onOpenOrgConsole={onOpenOrgConsole}
          onMutated={reload}
          onRequestDangerAction={(user, mode) => {
            if (mode === 'status') setStatusChange({ users: [user], banned: user.status === 'active' })
            else setSelected({ user, mode })
          }}
        />
      )}
      {selected && (
        <UserDangerAction
          user={selected.user}
          mode={selected.mode}
          close={() => setSelected(undefined)}
          reload={() => {
            reload()
            if (selected.mode === 'delete') closeDrawer()
            else setDrawerRevision((value) => value + 1)
          }}
        />
      )}
      {statusChange && (
        <UserStatusDialog
          change={statusChange}
          close={() => setStatusChange(undefined)}
          reload={() => {
            reload()
            if (drawer) setDrawerRevision((value) => value + 1)
          }}
        />
      )}
      {importing && <ImportUsersDialog close={() => setImporting(false)} reload={reload} />}
      {creating && <CreateUserDialog roles={roles} close={() => setCreating(false)} reload={reload} />}
    </div>
  )
}

// The parent keys this view by query and revision so late loads and page-local
// selections can never be applied to a different set of users.
function DirectoryResults({
  query,
  roles,
  currentAdminId,
  clearFilters,
  apply,
  openDrawer,
  changeStatus,
}: {
  query: DirectoryQuery
  roles: Role[]
  currentAdminId?: string
  clearFilters?: () => void
  apply: (changes: DirectoryQuery) => void
  openDrawer: (id: string, tab?: DrawerTab) => void
  changeStatus: (change: StatusChange) => void
}) {
  const { data, error, loading, reload } = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/directory', { params: { query } })),
  )
  const [checked, setChecked] = useState(() => new Set<string>())
  const roleNames = useMemo(() => new Map(roles.map((role) => [role.id, role.name])), [roles])
  if (loading || !currentAdminId) return <Loading />
  if (error) return <Alert><span>{error} <button className="link" onClick={reload}>Retry</button></span></Alert>
  if (!data) return null
  const { page, pageSize, total, users } = data
  const last = Math.max(1, Math.ceil(total / pageSize))
  const offset = (page - 1) * pageSize
  const eligible = new Set<string>()
  const active: User[] = []
  const suspended: User[] = []
  for (const user of users) {
    if (user.id === currentAdminId || (user.status !== 'active' && user.status !== 'banned')) continue
    eligible.add(user.id)
    if (checked.has(user.id)) {
      if (user.status === 'active') active.push(user)
      else suspended.push(user)
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="toolbar border-b p-3">
        <span role="status" className="text-sm font-medium tabular-nums">
          {users.length ? `${offset + 1}–${offset + users.length} of ` : ''}{total} {total === 1 ? 'user' : 'users'}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Per page
            <Select className="h-8 w-auto" value={pageSize} onChange={(e) => apply({ pageSize: Number(e.target.value) })}>
              {!pageSizes.includes(pageSize) && <option value={pageSize}>{pageSize}</option>}
              {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </Select>
          </label>
          {users.length > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                disabled={!eligible.size}
                checked={checked.size > 0 && checked.size === eligible.size}
                ref={(node) => { if (node) node.indeterminate = checked.size > 0 && checked.size < eligible.size }}
                onChange={(e) => setChecked(e.target.checked ? eligible : new Set())}
              />
              Select page
            </label>
          )}
        </div>
      </div>
      {checked.size > 0 && (
        <div className="toolbar border-b bg-primary/5 p-3">
          <span className="font-medium">{checked.size} selected on this page</span>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!active.length} onClick={() => changeStatus({ users: active, banned: true })}>
              Suspend ({active.length})
            </Button>
            <Button variant="outline" size="sm" disabled={!suspended.length} onClick={() => changeStatus({ users: suspended, banned: false })}>
              Restore ({suspended.length})
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())}>Clear selection</Button>
          </div>
        </div>
      )}
      {!users.length ? (
        page > 1 ? (
          <Empty title="This page is empty" description="The number of matching users has changed."
            action={<Button variant="outline" onClick={() => apply({ page: last })}>Go to page {last}</Button>} />
        ) : (
          <Empty
            title={clearFilters ? 'No matching users' : 'No users yet'}
            description={clearFilters ? 'Try another email or ID, or clear the filters.' : 'Create an account or import existing users to get started.'}
            action={clearFilters && <Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
          />
        )
      ) : (
        <table className="block lg:table lg:table-fixed [&_td]:p-0 lg:[&_td]:px-3 lg:[&_td]:py-4 [&_th]:px-3">
          <thead className="hidden lg:table-header-group">
            <tr>
              <th className="w-[36%]">User</th>
              <th className="w-[19%]">Status & MFA</th>
              <th>Access</th>
              <th className="w-[19%]">Last sign-in</th>
              <th className="w-14"><span className="sr-only">Sessions</span></th>
            </tr>
          </thead>
          <tbody className="block lg:table-row-group">
            {users.map((user) => {
              const self = user.id === currentAdminId
              const name = userName(user)
              const orgCount = user.organizationIds?.length
              return (
                <tr key={user.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 lg:table-row">
                  <td className="col-span-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        aria-label={`Select ${user.email}`}
                        className="size-4 shrink-0 accent-primary"
                        type="checkbox"
                        disabled={!eligible.has(user.id)}
                        checked={checked.has(user.id)}
                        onChange={(e) => {
                          const next = new Set(checked)
                          if (e.target.checked) next.add(user.id)
                          else next.delete(user.id)
                          setChecked(next)
                        }}
                      />
                      <UserAvatar user={user} name={name} />
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <button className="link text-left font-medium" onClick={() => openDrawer(user.id)}>
                          {name || user.email}{self && ' (you)'}
                        </button>
                        {name && <p className="muted">{user.email}</p>}
                        <div className="muted flex flex-wrap items-center gap-1">
                          {user.emailVerified && <ShieldCheck size={13} />}
                          {user.emailVerified ? 'Verified' : 'Unverified'}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Badge variant={user.status === 'active' ? 'success' : 'destructive'}>
                      {user.status === 'banned' ? 'Suspended' : user.status === 'active' ? 'Active' : user.status}
                    </Badge>
                    <p className="muted mt-1 [overflow-wrap:anywhere]">
                      {user.mfaEnrolled ? `MFA: ${user.mfaMethods?.join(', ') || 'Enrolled'}` : 'No MFA'}
                    </p>
                  </td>
                  <td className="col-span-2 row-start-3">
                    <p className="muted">Tenant roles</p>
                    <div className="flex flex-wrap gap-1">
                      {user.roleIds.length ? user.roleIds.map((id) => (
                        <Badge className="max-w-full [overflow-wrap:anywhere]" key={id}>{roleNames.get(id) ?? id}</Badge>
                      )) : <span className="text-xs">None</span>}
                    </div>
                    <button className="link mt-1 text-left text-xs" onClick={() => openDrawer(user.id, 'organizations')}>
                      Organization roles{orgCount !== undefined && ` (${orgCount} ${orgCount === 1 ? 'org' : 'orgs'})`}
                    </button>
                  </td>
                  <td className="col-start-2 row-start-2 text-right text-xs lg:text-left">
                    <span className="muted block lg:hidden">Last sign-in</span>
                    {user.lastSignInAt ? (
                      <time dateTime={user.lastSignInAt}>{new Date(user.lastSignInAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>
                    ) : 'No record'}
                    <p className="muted mt-1">Joined {new Date(user.createdAt).toLocaleDateString()}</p>
                  </td>
                  <td className="col-span-2">
                    <Button variant="outline" size="sm" className="lg:hidden" onClick={() => openDrawer(user.id)}>Inspect</Button>
                    <Button variant="ghost" size="sm" title="Sessions" aria-label={`Sessions for ${user.email}`} className="lg:px-2" onClick={() => openDrawer(user.id, 'security')}>
                      <Monitor /><span className="lg:sr-only">Sessions</span>
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {last > 1 && users.length > 0 && (
        <nav aria-label="User pages" className="toolbar border-t p-3">
          <span className="muted tabular-nums">Page {page} of {last}</span>
          <div className="flex flex-wrap gap-1">
            <Button variant="outline" size="sm" disabled={page === 1} onClick={() => apply({ page: 1 })}>First</Button>
            <Button variant="outline" size="sm" disabled={page === 1} onClick={() => apply({ page: page - 1 })}><ChevronLeft /> Previous</Button>
            <Button variant="outline" size="sm" disabled={page === last} onClick={() => apply({ page: page + 1 })}>Next <ChevronRight /></Button>
            <Button variant="outline" size="sm" disabled={page === last} onClick={() => apply({ page: last })}>Last</Button>
          </div>
        </nav>
      )}
    </Card>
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

function UserStatusDialog({
  change: { users, banned },
  close,
  reload,
}: {
  change: StatusChange
  close: () => void
  reload: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [processed, setProcessed] = useState(0)
  const [failures, setFailures] = useState<Map<string, string>>()
  const targets = failures ? users.filter((user) => failures.has(user.id)) : users
  const verb = banned ? 'Suspend' : 'Restore'
  const title = `${verb} ${targets.length} ${targets.length === 1 ? 'user' : 'users'}`

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    const body: Patch = { banned }
    if (banned && reason) body.reason = reason
    setProcessed(0)
    setSaving(true)
    const failed = new Map<string, string>()
    // The API updates one user at a time. Bound concurrency and retry only failures.
    for (let start = 0; start < targets.length; start += 4) {
      await Promise.all(targets.slice(start, start + 4).map(async ({ id }) => {
        try {
          await unwrap(api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id } }, body }))
        } catch (err) {
          failed.set(id, err instanceof Error ? err.message : 'Update failed.')
        }
      }))
      setProcessed(Math.min(start + 4, targets.length))
    }
    setFailures(failed)
    setSaving(false)
    reload()
  }

  return (
    <Dialog
      open
      title={!targets.length ? 'Access updated' : title}
      description={banned ? 'Suspension signs these users out and blocks new sign-ins across this tenant.' : 'Restoring access allows sign-in again. Revoked sessions stay signed out.'}
      onOpenChange={(open) => { if (!open && !saving) close() }}
    >
      {failures && (
        <p className="mb-3" role="status">
          {users.length - failures.size} of {users.length} {banned ? 'suspended' : 'restored'}.
          {failures.size > 0 && ` ${failures.size} failed. Review the errors below.`}
        </p>
      )}
      {!targets.length ? (
        <div className="actions"><Button onClick={close}>Done</Button></div>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={saving} className="stack min-w-0">
            <ul className="max-h-52 divide-y overflow-auto rounded-lg border">
              {targets.map((user) => (
                <li key={user.id} className="p-2 [overflow-wrap:anywhere]">
                  {user.email}
                  {failures && <p className="text-xs text-destructive">{failures.get(user.id)}</p>}
                </li>
              ))}
            </ul>
            {banned && <Field label="Reason (optional)"><Input name="reason" /></Field>}
            <div className="actions">
              <Button type="button" variant="outline" onClick={close}>{failures ? 'Close' : 'Cancel'}</Button>
              <Button type="submit" variant={banned ? 'destructive' : 'default'}>
                {saving ? `Updating ${processed} of ${targets.length}…` : failures ? `Retry ${targets.length} failed` : title}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </Dialog>
  )
}

function UserIdentityDrawer({
  userId,
  revision,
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
  revision: number
  tab: DrawerTab
  roles: Role[]
  currentAdminId: string
  onTabChange: (tab: DrawerTab) => void
  onClose: () => void
  onOpenOrgConsole?: (orgId: string, section?: OrgSection) => void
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
  }, [userId, revision, detailTick])

  const reloadDetail = () => setDetailTick((t) => t + 1)
  const user = detail?.user
  const self = user?.id === currentAdminId
  const name = user && userName(user)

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
              {user && <UserAvatar user={user} name={name ?? ''} />}
              <div className="min-w-0 flex-1">
                <Drawer.Title className="text-lg font-semibold [overflow-wrap:anywhere]">
                  {name || user?.email || 'User details'}{self && ' (you)'}
                </Drawer.Title>
                {name && <p className="muted break-all">{user?.email}</p>}
                {user && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant={user.status === 'active' ? 'success' : 'destructive'}>
                      {user.status === 'banned' ? 'Suspended' : user.status === 'active' ? 'Active' : user.status}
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
                          {user.lastSignInAt ? new Date(user.lastSignInAt).toLocaleString() : 'No record'}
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
                        <p className="muted">These roles apply across the tenant. Manage organization roles in each organization’s console.</p>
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
                                  user.managedRoleIds?.includes(role.id) ||
                                  (self && user.roleIds.includes(role.id) && role.permissions.includes('klock.admin'))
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
                              {user.managedRoleIds?.includes(role.id) && <Badge>Directory managed</Badge>}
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
                              {user.status === 'active' ? 'Suspend user' : 'Restore user'}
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
                      <h3 className="mb-2 font-semibold">Organization roles</h3>
                      <p className="muted mb-2">Each role below applies only within the named organization.</p>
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
                              {onOpenOrgConsole && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => onOpenOrgConsole(org.orgSlug || org.orgId, 'overview')}
                                >
                                  Open Org Console <ExternalLink size={13} />
                                </Button>
                              )}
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
                        disabled={!user.mfaEnrolled}
                        onClick={() => onRequestDangerAction(user, 'resetMfa')}
                      >
                        <KeyRound size={14} /> Reset MFA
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

