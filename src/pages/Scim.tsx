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
type OutboundTarget = components['schemas']['OutboundScimTarget']
type OutboundTargetInput = components['schemas']['OutboundScimTargetInput']
type OutboundJob = components['schemas']['OutboundScimJob']
type OutboundTestResult = components['schemas']['OutboundScimTestResult']

export function Scim({ issuer }: { issuer: string }) {
  const [scimTab, setScimTab] = useState<'inbound' | 'outbound'>('inbound')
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
      <div className="flex flex-wrap gap-1 border-b" role="tablist" aria-label="SCIM direction">
        {(
          [
            ['inbound', 'Inbound'],
            ['outbound', 'Outbound'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={scimTab === key}
            onClick={() => setScimTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              scimTab === key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {scimTab === 'outbound' ? (
        <OutboundScimSection />
      ) : (
        <>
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
        </>
      )}
    </div>
  )
}

function OutboundScimSection() {
  const targets = useLoad(() => unwrap(api.GET('/api/v1/admin/scim/outbound')))
  const roles = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const samlApps = useLoad(() => unwrap(api.GET('/api/v1/admin/saml-apps')))

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<OutboundTarget | null>(null)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [authType, setAuthType] = useState<'bearer' | 'oauth2_client_credentials'>('bearer')
  const [secret, setSecret] = useState('')
  const [oauthTokenUrl, setOauthTokenUrl] = useState('')
  const [oauthClientId, setOauthClientId] = useState('')
  const [oauthScopes, setOauthScopes] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [syncUsers, setSyncUsers] = useState(true)
  const [syncGroups, setSyncGroups] = useState(true)
  const [deprovisionAction, setDeprovisionAction] = useState<'deactivate' | 'delete'>('deactivate')
  const [scopeMode, setScopeMode] = useState<'all_users' | 'assigned_roles' | 'app_policy'>('all_users')
  const [allowedRoles, setAllowedRoles] = useState<Set<string>>(new Set())
  const [linkedApp, setLinkedApp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [testResults, setTestResults] = useState<Record<string, OutboundTestResult | { error: string }>>({})
  const [syncNotices, setSyncNotices] = useState<Record<string, string>>({})
  const [jobsByTarget, setJobsByTarget] = useState<Record<string, OutboundJob[] | null>>({})

  function openCreate() {
    setEditing(null)
    setName('')
    setBaseUrl('')
    setAuthType('bearer')
    setSecret('')
    setOauthTokenUrl('')
    setOauthClientId('')
    setOauthScopes('')
    setEnabled(true)
    setSyncUsers(true)
    setSyncGroups(true)
    setDeprovisionAction('deactivate')
    setScopeMode('all_users')
    setAllowedRoles(new Set())
    setLinkedApp('')
    setError('')
    setDialogOpen(true)
  }

  function openEdit(target: OutboundTarget) {
    setEditing(target)
    setName(target.name)
    setBaseUrl(target.baseUrl)
    setAuthType(target.authType)
    setSecret('')
    setOauthTokenUrl(target.oauthTokenUrl ?? '')
    setOauthClientId(target.oauthClientId ?? '')
    setOauthScopes(target.oauthScopes ?? '')
    setEnabled(target.enabled)
    setSyncUsers(target.syncUsers)
    setSyncGroups(target.syncGroups)
    setDeprovisionAction(target.deprovisionAction)
    setScopeMode(target.scopeMode)
    setAllowedRoles(new Set(target.allowedRoleIds ?? []))
    setLinkedApp(
      target.oauthClientIdRef
        ? `oidc:${target.oauthClientIdRef}`
        : target.samlAppIdRef
          ? `saml:${target.samlAppIdRef}`
          : '',
    )
    setError('')
    setDialogOpen(true)
  }

  async function saveTarget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body: OutboundTargetInput = {
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        authType,
        enabled,
        syncUsers,
        syncGroups,
        deprovisionAction,
        scopeMode,
      }
      if (secret.trim()) body.secret = secret.trim()
      if (authType === 'oauth2_client_credentials') {
        body.oauthTokenUrl = oauthTokenUrl.trim()
        body.oauthClientId = oauthClientId.trim()
        body.oauthScopes = oauthScopes.trim()
      }
      if (scopeMode === 'assigned_roles') {
        body.allowedRoleIds = Array.from(allowedRoles)
      }
      if (scopeMode === 'app_policy' && linkedApp) {
        const [proto, id] = linkedApp.split(':')
        if (proto === 'oidc') body.oauthClientIdRef = id
        if (proto === 'saml') body.samlAppIdRef = id
      }
      if (editing) {
        await unwrap(
          api.PUT('/api/v1/admin/scim/outbound/{id}', {
            params: { path: { id: editing.id } },
            body,
          }),
        )
      } else {
        await unwrap(api.POST('/api/v1/admin/scim/outbound', { body }))
      }
      setDialogOpen(false)
      targets.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function removeTarget(target: OutboundTarget) {
    if (!window.confirm(`Delete outbound SCIM target "${target.name}"?`)) return
    setBusy(true)
    setError('')
    try {
      await unwrap(
        api.DELETE('/api/v1/admin/scim/outbound/{id}', { params: { path: { id: target.id } } }),
      )
      targets.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function testTarget(id: string) {
    setBusy(true)
    try {
      const res = await unwrap(
        api.POST('/api/v1/admin/scim/outbound/{id}/test', { params: { path: { id } } }),
      )
      setTestResults((prev) => ({ ...prev, [id]: res }))
    } catch (err) {
      setTestResults((prev) => ({ ...prev, [id]: { error: (err as Error).message } }))
    } finally {
      setBusy(false)
    }
  }

  async function syncTarget(id: string) {
    setBusy(true)
    try {
      await unwrap(
        api.POST('/api/v1/admin/scim/outbound/{id}/sync', { params: { path: { id } } }),
      )
      setSyncNotices((prev) => ({ ...prev, [id]: 'Full reconciliation queued.' }))
      targets.reload()
    } catch (err) {
      setSyncNotices((prev) => ({ ...prev, [id]: (err as Error).message }))
    } finally {
      setBusy(false)
    }
  }

  async function toggleJobs(id: string) {
    if (jobsByTarget[id] !== undefined) {
      setJobsByTarget((prev) => {
        const copy = { ...prev }
        delete copy[id]
        return copy
      })
      return
    }
    setJobsByTarget((prev) => ({ ...prev, [id]: null }))
    try {
      const rows = await unwrap(
        api.GET('/api/v1/admin/scim/outbound/{id}/jobs', { params: { path: { id } } }),
      )
      setJobsByTarget((prev) => ({ ...prev, [id]: rows }))
    } catch {
      setJobsByTarget((prev) => ({ ...prev, [id]: [] }))
    }
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted">
          Push Klock users and roles automatically to downstream SaaS apps (such as AWS IAM Identity
          Center, Slack, GitHub, or Cloudflare) via SCIM 2.0.
        </p>
        <Button disabled={busy} onClick={openCreate}>
          <Plus size={16} /> Add outbound target
        </Button>
      </div>
      {error && !dialogOpen && <Alert>{error}</Alert>}
      {targets.error && <Alert>{targets.error}</Alert>}
      {targets.loading ? (
        <Loading />
      ) : !targets.data?.length ? (
        <Empty
          title="No outbound SCIM targets"
          description="Add a SCIM 2.0 target to provision and deprovision users automatically when changes happen in Klock."
        />
      ) : (
        <div className="stack">
          {targets.data.map((target) => {
            const testRes = testResults[target.id]
            const jobs = jobsByTarget[target.id]
            const scopeLabel =
              target.scopeMode === 'app_policy' && target.linkedAppName
                ? `Linked: ${target.linkedAppName} (${(target.linkedAppProtocol ?? 'app').toUpperCase()})`
                : target.scopeMode === 'assigned_roles'
                  ? `Roles (${target.allowedRoleIds.length})`
                  : 'All active users'
            return (
              <Card key={target.id} className="stack p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{target.name}</strong>
                      <Badge variant={target.enabled ? 'default' : 'secondary'}>
                        {target.enabled ? 'Enabled' : 'Paused'}
                      </Badge>
                      <Badge variant="secondary">
                        {target.authType === 'oauth2_client_credentials' ? 'OAuth2' : 'Bearer'}
                      </Badge>
                      <Badge variant="secondary">{scopeLabel}</Badge>
                    </div>
                    <p className="muted mt-1 text-xs">
                      {target.baseUrl} · Linked users: {target.linkedUsers} · Linked groups:{' '}
                      {target.linkedGroups} · Pending: {target.pendingJobs} · Failed:{' '}
                      {target.failedJobs}
                    </p>
                    <p className="muted text-xs">
                      {target.lastSyncAt
                        ? `Last sync ${new Date(target.lastSyncAt).toLocaleString()} (${target.lastSyncStatus || 'ok'})${target.lastSyncError ? `: ${target.lastSyncError}` : ''}`
                        : 'Not synced yet.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void testTarget(target.id)}>
                      Test connection
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void syncTarget(target.id)}>
                      Sync now
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void toggleJobs(target.id)}>
                      {jobs !== undefined ? 'Hide history' : 'Sync history'}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEdit(target)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${target.name}`}
                      onClick={() => void removeTarget(target)}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                </div>
                {testRes && (
                  <p className={`text-xs ${'ok' in testRes && testRes.ok ? 'text-foreground' : 'text-destructive'}`}>
                    {'error' in testRes ? testRes.error : `${testRes.message} (${testRes.latencyMs}ms)`}
                  </p>
                )}
                {syncNotices[target.id] && <p className="muted text-xs">{syncNotices[target.id]}</p>}
                {jobs !== undefined && (
                  <div className="overflow-x-auto">
                    {jobs === null ? (
                      <Loading />
                    ) : !jobs.length ? (
                      <p className="muted text-xs">No sync jobs recorded yet.</p>
                    ) : (
                      <table>
                        <thead>
                          <tr>
                            <th>Operation</th>
                            <th>Status</th>
                            <th>HTTP</th>
                            <th>Latency</th>
                            <th>Attempts</th>
                            <th>Time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {jobs.slice(0, 20).map((job) => (
                            <tr key={job.id}>
                              <td>
                                {job.operation}
                                {job.errorSummary ? ` — ${job.errorSummary}` : ''}
                              </td>
                              <td>{job.status}</td>
                              <td>{job.httpStatus || '—'}</td>
                              <td>{job.latencyMs ? `${job.latencyMs}ms` : '—'}</td>
                              <td>{job.attempts}</td>
                              <td>{new Date(job.createdAt).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        title={editing ? 'Edit outbound SCIM target' : 'Add outbound SCIM target'}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      >
        <form className="stack" onSubmit={saveTarget}>
          <Field label="Target name">
            <Input
              id="outbound-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="AWS IAM Identity Center"
            />
          </Field>
          <Field label="SCIM 2.0 Base URL">
            <Input
              id="outbound-url"
              type="url"
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://scim.us-east-1.amazonaws.com/.../scim/v2"
            />
          </Field>
          <Field label="Authentication">
            <Select
              id="outbound-auth"
              value={authType}
              onChange={(e) => setAuthType(e.target.value as 'bearer' | 'oauth2_client_credentials')}
            >
              <option value="bearer">Bearer token</option>
              <option value="oauth2_client_credentials">OAuth2 client credentials</option>
            </Select>
          </Field>
          <Field label={editing ? 'Secret (leave blank to keep existing)' : 'Bearer token / Client secret'}>
            <Input
              id="outbound-secret"
              type="password"
              required={!editing}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </Field>
          {authType === 'oauth2_client_credentials' && (
            <>
              <Field label="OAuth2 Token URL">
                <Input
                  id="outbound-token-url"
                  type="url"
                  required
                  value={oauthTokenUrl}
                  onChange={(e) => setOauthTokenUrl(e.target.value)}
                />
              </Field>
              <Field label="OAuth2 Client ID">
                <Input
                  id="outbound-client-id"
                  required
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                />
              </Field>
              <Field label="OAuth2 Scopes (optional)">
                <Input
                  id="outbound-scopes"
                  value={oauthScopes}
                  onChange={(e) => setOauthScopes(e.target.value)}
                  placeholder="scim.write"
                />
              </Field>
            </>
          )}
          <Field label="Deprovision action">
            <Select
              id="outbound-deprov"
              value={deprovisionAction}
              onChange={(e) => setDeprovisionAction(e.target.value as 'deactivate' | 'delete')}
            >
              <option value="deactivate">Deactivate user (active=false)</option>
              <option value="delete">Delete user</option>
            </Select>
          </Field>
          <Field label="User scope">
            <Select
              id="outbound-scope"
              value={scopeMode}
              onChange={(e) => setScopeMode(e.target.value as 'all_users' | 'assigned_roles' | 'app_policy')}
            >
              <option value="all_users">All active tenant users</option>
              <option value="assigned_roles">Users with specific tenant roles</option>
              <option value="app_policy">Follow an OIDC / SAML app access policy</option>
            </Select>
          </Field>
          {scopeMode === 'assigned_roles' && (
            <div className="stack">
              <span className="text-sm font-medium">Allowed roles</span>
              <div className="flex flex-wrap gap-3">
                {(roles.data ?? []).map((r: Role) => (
                  <label key={r.id} className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={allowedRoles.has(r.id)}
                      onChange={(e) => {
                        setAllowedRoles((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(r.id)
                          else next.delete(r.id)
                          return next
                        })
                      }}
                    />
                    {r.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          {scopeMode === 'app_policy' && (
            <Field label="Linked application">
              <Select
                id="outbound-app"
                value={linkedApp}
                onChange={(e) => setLinkedApp(e.target.value)}
                required
              >
                <option value="">Select an OIDC or SAML application</option>
                {(clients.data ?? []).map((c) => (
                  <option key={c.id} value={`oidc:${c.id}`}>
                    {c.name} (OIDC)
                  </option>
                ))}
                {(samlApps.data && !Array.isArray(samlApps.data) ? samlApps.data.apps : []).map((a) => (
                  <option key={a.id} value={`saml:${a.id}`}>
                    {a.name} (SAML)
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Enabled
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={syncUsers} onChange={(e) => setSyncUsers(e.target.checked)} />
              Sync users
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={syncGroups} onChange={(e) => setSyncGroups(e.target.checked)} />
              Sync groups (Roles)
            </label>
          </div>
          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Create outbound target'}
            </Button>
          </div>
        </form>
      </Dialog>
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
