import { useEffect, useState, type FormEvent } from 'react'
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Fingerprint,
  Globe,
  KeyRound,
  LayoutDashboard,
  Link2,
  MailPlus,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { formatDateTime } from '../lib/time'
import { pendingInvites, scimStatus, ssoStatus, tokenStatus } from './organizationStatus'
import { EmailRoutingTester } from '../components/EmailRoutingTester'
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

type Organization = components['schemas']['AdminOrganization']
type DelegatedOrgConsole = components['schemas']['DelegatedOrgConsole']
type OrgSetupLinkInfo = components['schemas']['OrgSetupLinkInfo']
type Role = components['schemas']['AdminRole']
type Broker = components['schemas']['Broker']
type ScimToken = components['schemas']['ScimToken']
type ScimGroup = components['schemas']['ScimGroup']
type DomainVerification = components['schemas']['DomainVerification']
type AuditEntry = components['schemas']['AuditEntry']

export type OrgSection =
  | 'overview'
  | 'members'
  | 'invitations'
  | 'roles'
  | 'sso'
  | 'scim'
  | 'domains'
  | 'activity'
  | 'settings'

export const orgSections: {
  key: OrgSection
  title: string
  icon: typeof LayoutDashboard
  description: string
}[] = [
  {
    key: 'overview',
    title: 'Overview',
    icon: LayoutDashboard,
    description: 'Monitor organization membership, SSO connections, directory sync and onboarding.',
  },
  {
    key: 'members',
    title: 'Members',
    icon: Users,
    description: 'Add tenant users to this organization and manage their organization roles.',
  },
  {
    key: 'invitations',
    title: 'Invitations',
    icon: MailPlus,
    description: 'Create and revoke one-time invitations for new organization members.',
  },
  {
    key: 'roles',
    title: 'Roles',
    icon: KeyRound,
    description: 'Manage organization-assignable roles and permission sets.',
  },
  {
    key: 'sso',
    title: 'SSO Connection',
    icon: ShieldCheck,
    description: 'Configure SAML 2.0 and OpenID Connect identity providers scoped to this organization.',
  },
  {
    key: 'scim',
    title: 'Directory Sync',
    icon: Fingerprint,
    description: 'Manage SCIM 2.0 bearer tokens and group-to-role mappings for this organization.',
  },
  {
    key: 'domains',
    title: 'Domains',
    icon: Globe,
    description: 'Verify DNS ownership for email domains routed to this organization.',
  },
  {
    key: 'activity',
    title: 'Activity',
    icon: Activity,
    description: 'Review recent activity for this organization.',
  },
  {
    key: 'settings',
    title: 'Settings',
    icon: Settings,
    description: 'Review organization identifiers, metadata and configuration summary.',
  },
]

const zeroOrgId = '00000000-0000-0000-0000-000000000000'

const responsiveRows = 'max-sm:block max-sm:min-w-0 max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block max-sm:[&_tr]:grid max-sm:[&_tr]:gap-2 max-sm:[&_tr]:p-4 max-sm:[&_td]:min-w-0 max-sm:[&_td]:p-0 max-sm:[&_td]:wrap-anywhere'

function isTenantWideBroker(broker: Broker) {
  return !broker.organizationId || broker.organizationId === zeroOrgId
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? 'Copied' : label}
    </Button>
  )
}

type OrganizationConsoleProps = {
  orgId: string
  section: OrgSection
  issuer: string
  delegated?: boolean
  onSectionChange: (section: OrgSection) => void
  onOrgLoaded?: (org: Pick<Organization, 'id' | 'name' | 'slug'>) => void
  onBackToTenant: () => void
}

export function OrganizationConsole(props: OrganizationConsoleProps) {
  return <ScopedConsole key={`${props.orgId}:${!!props.delegated}`} {...props} />
}

function ScopedConsole({
  orgId,
  section,
  issuer,
  delegated = false,
  onSectionChange,
  onOrgLoaded,
  onBackToTenant,
}: OrganizationConsoleProps) {
  // Both administrator types can read this single organization, including assignable roles.
  const { data: org, loading, error, reload } = useLoad(() =>
    unwrap(api.GET('/api/v1/orgs/{orgId}', { params: { path: { orgId } } })),
  )
  const [secret, setSecret] = useState('')

  useEffect(() => {
    if (org) onOrgLoaded?.(org)
  }, [org, onOrgLoaded])

  if (!org) {
    if (loading) return <Loading />
    return (
      <Card className="stack p-5">
        <Alert>
          <span>
            {error || 'Organization unavailable.'}{' '}
            <button className="link" onClick={reload}>Retry</button>
          </span>
        </Alert>
        {!delegated && (
          <Button className="self-start" variant="outline" onClick={onBackToTenant}>
            <ArrowLeft size={15} /> Back to Tenant Admin
          </Button>
        )}
      </Card>
    )
  }

  const shared = { org, delegated, loading, error, onReload: reload }
  const roles = org.roles.filter((role) => !role.permissions.includes('klock.admin'))
  const domains = section === 'overview' || section === 'domains' || section === 'settings'
    ? Array.from(new Set(org.brokers.flatMap((broker) => broker.emailDomains ?? [])))
    : []

  return (
    <div className="stack">
      {section === 'overview' && (
        <OverviewSection
          {...shared}
          domains={domains}
          onSectionChange={onSectionChange}
        />
      )}
      {section === 'members' && <MembersSection {...shared} roles={roles} />}
      {section === 'invitations' && (
        <InvitesSection {...shared} roles={roles} showSecret={setSecret} />
      )}
      {section === 'roles' && <RolesSection {...shared} roles={roles} />}
      {section === 'sso' && <SsoSection {...shared} orgBrokers={org.brokers} />}
      {section === 'scim' && (
        <ScimSection
          {...shared}
          issuer={issuer}
          tokens={org.scimTokens}
          groups={org.scimGroups}
          roles={roles}
          showSecret={setSecret}
        />
      )}
      {section === 'domains' && (
        <DomainsSection {...shared} orgBrokers={org.brokers} routedDomains={domains} />
      )}
      {section === 'activity' && <ActivitySection org={org} delegated={delegated} />}
      {section === 'settings' && (
        <SettingsSection
          org={org}
          delegated={delegated}
          orgBrokers={org.brokers}
          orgTokens={org.scimTokens}
          orgDomains={domains}
          setupLinks={org.setupLinks}
          setupLinksLoading={loading}
          setupLinksError={error}
          onReloadSetupLinks={reload}
          onBackToTenant={onBackToTenant}
        />
      )}
      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}

function SetupLinksCard({
  org,
  links,
  loading,
  error,
  onReload,
}: {
  org: Organization
  links: OrgSetupLinkInfo[]
  loading: boolean
  error?: string
  onReload: () => void
}) {
  const [label, setLabel] = useState('')
  const [ttlHours, setTtlHours] = useState('72')
  const [scopes, setScopes] = useState<string[]>(['sso', 'scim', 'domains'])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [createdUrl, setCreatedUrl] = useState('')

  function toggleScope(scope: string) {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    )
  }

  async function generateLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || scopes.length === 0) return
    setBusy(true)
    setFailure('')
    setCreatedUrl('')
    try {
      const created = await unwrap(
        api.POST('/api/v1/orgs/{orgId}/setup-links', {
          params: { path: { orgId: org.id } },
          body: {
            ...(label.trim() ? { label: label.trim() } : {}),
            allowedScopes: scopes,
            ttlHours: Number(ttlHours),
          },
        }),
      )
      const fullUrl = `${window.location.origin}${consoleBase}/org-setup#${created.token}`
      setCreatedUrl(fullUrl)
      setLabel('')
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to generate setup link')
    } finally {
      setBusy(false)
    }
  }

  async function revokeLink(linkId: string, linkLabel?: string) {
    if (!window.confirm(`Revoke setup link "${linkLabel || linkId}"?`)) return
    setBusy(true)
    setFailure('')
    try {
      await unwrap(
        api.DELETE('/api/v1/orgs/{orgId}/setup-links/{linkId}', {
          params: { path: { orgId: org.id, linkId } },
        }),
      )
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to revoke setup link')
    } finally {
      setBusy(false)
    }
  }

  const now = Date.now()

  return (
    <Card className="stack p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <Link2 size={16} className="text-brand" /> Self-Service Setup Links
          </h3>
          <p className="muted mt-0.5 text-xs">
            Generate a time-limited link so a customer IT administrator can configure SSO, domains,
            and SCIM without console login access.
          </p>
        </div>
      </div>

      <form className="stack rounded-lg border bg-muted/30 p-4" onSubmit={generateLink}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Label (optional)">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Acme IT Onboarding"
            />
          </Field>
          <Field label="Expires in">
            <Select value={ttlHours} onChange={(e) => setTtlHours(e.target.value)}>
              <option value="24">24 hours</option>
              <option value="72">72 hours (3 days)</option>
              <option value="168">168 hours (7 days)</option>
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="text-xs font-medium text-muted-foreground">Allowed scopes:</span>
            {(['sso', 'domains', 'scim'] as const).map((scope) => (
              <label key={scope} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={scopes.includes(scope)}
                  onChange={() => toggleScope(scope)}
                  className="size-4 accent-primary"
                />
                <code className="text-xs">{scope}</code>
              </label>
            ))}
          </div>
          <Button type="submit" size="sm" disabled={busy || scopes.length === 0}>
            <Plus size={14} /> {busy ? 'Generating…' : 'Generate setup link'}
          </Button>
        </div>
      </form>

      {failure && <Alert>{failure}</Alert>}
      {error && (
        <Alert>
          <span>Refresh failed: {error} <button className="link" onClick={onReload}>Retry</button></span>
        </Alert>
      )}

      {createdUrl && (
        <div className="stack rounded-lg border border-primary/30 bg-primary/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm">Setup URL (copy now — shown once)</strong>
            <div className="flex items-center gap-2">
              <CopyButton value={createdUrl} label="Copy URL" />
              <Button type="button" size="sm" variant="ghost" onClick={() => setCreatedUrl('')}>
                Dismiss
              </Button>
            </div>
          </div>
          <code className="rounded bg-card px-3 py-2 text-xs break-all border">{createdUrl}</code>
        </div>
      )}

      {loading && !links.length ? (
        <Loading />
      ) : !links.length ? (
        <Empty
          title="No setup links generated"
          description="Create a setup link above to delegate SSO, domain, or SCIM configuration."
        />
      ) : (
        <div className="table-scroll">
          <table className={responsiveRows}>
            <thead>
              <tr>
                <th>Label</th>
                <th>Scopes</th>
                <th>Status</th>
                <th>Expires</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {links.map((link) => {
                const revoked = Boolean(link.revokedAt)
                const expired = !revoked && new Date(link.expiresAt).getTime() <= now
                return (
                  <tr key={link.id}>
                    <td>
                      <div className="font-medium">{link.label || 'Untitled link'}</div>
                      {link.lastUsedAt && (
                        <div className="muted text-xs">
                          Last used {new Date(link.lastUsedAt).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {link.allowedScopes.map((s) => (
                          <Badge key={s} variant="secondary">
                            <code>{s}</code>
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td>
                      <Badge variant={revoked || expired ? 'secondary' : 'default'}>
                        {revoked ? 'Revoked' : expired ? 'Expired' : 'Active'}
                      </Badge>
                    </td>
                    <td className="muted text-xs">
                      <span className="sm:hidden">Expiry: </span>{formatDateTime(link.expiresAt)}
                    </td>
                    <td className="text-right">
                      {!revoked && !expired && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void revokeLink(link.id, link.label)}
                        >
                          Revoke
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
}

function TenantActivityLinks({ orgId }: { orgId: string }) {
  const filter = `organization_id=${encodeURIComponent(orgId)}`
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      <a className="link" href={`${consoleBase}/audit-logs?${filter}`}>Tenant Audit Logs</a>
      <a className="link" href={`${consoleBase}/analytics?${filter}`}>Analytics</a>
    </div>
  )
}

function OverviewSection({
  org,
  delegated,
  domains,
  loading,
  error,
  onReload,
  onSectionChange,
}: {
  org: DelegatedOrgConsole
  delegated: boolean
  domains: string[]
  loading: boolean
  error: string
  onReload: () => void
  onSectionChange: (section: OrgSection) => void
}) {
  const now = Date.now()
  const adminRoles = new Set(
    org.roles.filter((role) => role.permissions.includes('org.admin')).map((role) => role.id),
  )
  const admins = org.members.filter((member) => adminRoles.has(member.roleId))
  const disabled = org.brokers.filter((broker) => broker.enabled === false).length
  const warnings = []
  let usable = 0
  let expired = 0
  for (const token of org.scimTokens) {
    const status = tokenStatus(token, now)
    if (status === 'Active' || status === 'Expiring soon') usable++
    if (status === 'Expired') expired++
    if (token.expiresAt && (status === 'Expired' || status === 'Expiring soon')) {
      warnings.push({ id: token.id, name: token.name, expiresAt: token.expiresAt, status })
    }
  }
  const pending = pendingInvites(org, now)
  const nextInvite = org.invites.find((invite) => Date.parse(invite.expiresAt) > now)

  return (
    <div className="stack">
      {error && (
        <Alert>
          <span>Organization refresh failed. Showing previous configuration. <button className="link" onClick={onReload}>Retry</button></span>
        </Alert>
      )}
      <Card className="stack p-5">
        <div className="toolbar">
          <div className="min-w-0 wrap-anywhere">
            <h2>{org.name}</h2>
            <p className="muted">{org.slug} · <code>{org.id}</code></p>
          </div>
          <div className="actions">
            <Button size="sm" variant="outline" onClick={() => onSectionChange('roles')}>Roles</Button>
            <Button size="sm" variant="outline" onClick={() => onSectionChange('activity')}>Activity</Button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <button className="rounded-lg border p-4 text-left hover:bg-muted/40" onClick={() => onSectionChange('members')}>
            <span className="muted block">Members</span>
            <strong className="text-xl">{org.members.length}</strong>
            <span className="link mt-1 block text-xs">{org.members.length ? 'View members' : 'Add a member'}</span>
          </button>
          <button className="min-w-0 rounded-lg border p-4 text-left hover:bg-muted/40" onClick={() => onSectionChange('members')}>
            <span className="muted block">Organization admins</span>
            <strong className="text-xl">{admins.length}</strong>
            <span className="mt-1 block text-xs wrap-anywhere">
              {admins.length ? admins.slice(0, 2).map((member) => member.email || member.userId).join(', ') : 'No org.admin role assigned'}
              {admins.length > 2 && ` +${admins.length - 2} more`}
            </span>
          </button>
          <button className="rounded-lg border p-4 text-left hover:bg-muted/40" onClick={() => onSectionChange('invitations')}>
            <span className="muted block">Pending invitations</span>
            <strong className="text-xl">{pending}</strong>
            <span className="mt-1 block text-xs">
              {nextInvite ? `Next expiry: ${formatDateTime(nextInvite.expiresAt)}` : 'Invite a member'}
            </span>
          </button>
          <button className="min-w-0 rounded-lg border p-4 text-left hover:bg-muted/40" onClick={() => onSectionChange('domains')}>
            <span className="muted block">Routed domains</span>
            <strong className="text-xl">{domains.length}</strong>
            <span className="mt-1 block text-xs wrap-anywhere">
              {domains.length ? domains.slice(0, 2).join(', ') : 'No domains routed'}
              {domains.length > 2 && ` +${domains.length - 2} more`}
            </span>
          </button>
        </div>
      </Card>

      <Card className="stack p-5">
        <div className="toolbar">
          <h2>Sign-in and provisioning</h2>
          {!delegated && <TenantActivityLinks orgId={org.id} />}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="stack gap-3 rounded-lg border p-4">
            <div className="toolbar">
              <h3 className="font-semibold">Single sign-on</h3>
              <Badge>{ssoStatus(org.brokers)}</Badge>
            </div>
            <p className="muted">{org.brokers.length} organization providers · {disabled} disabled</p>
            {org.brokers.map((broker) => (
              <div key={broker.slug} className="flex flex-wrap justify-between gap-2 text-xs">
                <span className="wrap-anywhere">{broker.slug} · {broker.protocol.toUpperCase()}</span>
                <span>{broker.enabled == null ? 'Unavailable' : broker.enabled ? 'Enabled' : 'Disabled'}</span>
              </div>
            ))}
            <Button size="sm" className="mt-auto self-start" variant="outline" onClick={() => onSectionChange('sso')}>
              {delegated || org.brokers.length ? 'Review SSO' : 'Set up SSO'}
            </Button>
          </div>
          <div className="stack gap-3 rounded-lg border p-4">
            <div className="toolbar">
              <h3 className="font-semibold">Directory sync</h3>
              <Badge>{scimStatus(org.scimTokens, now)}</Badge>
            </div>
            <p className="muted">{usable} active SCIM tokens · {org.scimGroups.length} mapped groups</p>
            {warnings.length > 0 && (
              <div className="space-y-1 text-xs">
                <p className="font-medium">{expired} expired · {warnings.length - expired} expiring within 30 days</p>
                {warnings.map((token) => (
                  <p key={token.id} className="wrap-anywhere">
                    {token.name} · {token.status === 'Expired' ? 'Expired' : 'Expires'} {formatDateTime(token.expiresAt)}
                  </p>
                ))}
              </div>
            )}
            <Button size="sm" className="mt-auto self-start" variant="outline" onClick={() => onSectionChange('scim')}>
              {org.scimTokens.length ? 'Review SCIM' : 'Set up SCIM'}
            </Button>
          </div>
        </div>
        <RecentActivity orgId={org.id} delegated={delegated} />
      </Card>

      <SetupLinksCard org={org} links={org.setupLinks} loading={loading} onReload={onReload} />
    </div>
  )
}

const scimWrites = [
  'scim.user.created', 'scim.user.updated', 'scim.user.reactivated', 'scim.user.deactivated',
  'scim.group.created', 'scim.group.updated', 'scim.group.deleted',
]

function isSsoMethod(method: unknown) {
  return method === 'saml' || method === 'oidc' || method === 'oauth2'
}

function isFailure(event: AuditEntry) {
  return ['failure', 'failed', 'denied', 'error'].includes(event.outcome)
}

function RecentActivity({ orgId, delegated }: { orgId: string; delegated: boolean }) {
  if (delegated) return <DelegatedActivitySummary orgId={orgId} />
  return (
    <div className="stack gap-3">
      <p className="muted">Recent activity · Up to 100 matching organization events per search. Configuration alone does not confirm a sign-in or sync.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <AdminActivitySummary orgId={orgId} kind="SSO" />
        <AdminActivitySummary orgId={orgId} kind="SCIM" />
      </div>
    </div>
  )
}

function DelegatedActivitySummary({ orgId }: { orgId: string }) {
  const recent = useLoad(() => unwrap(api.GET('/api/v1/orgs/{orgId}/audit-logs', {
    params: { path: { orgId }, query: { limit: 100 } },
  })))
  return (
    <div className="stack gap-3">
      <p className="muted">Delegated view · Only the latest 100 organization events are available. Earlier sign-ins, syncs or failures may not appear.</p>
      {recent.error ? (
        <Alert>
          <span>Recent activity unavailable. <button className="link" onClick={recent.reload}>Retry</button></span>
        </Alert>
      ) : recent.data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <ActivityEvidence kind="SSO" events={recent.data.items} />
          <ActivityEvidence kind="SCIM" events={recent.data.items} />
        </div>
      ) : <Loading />}
    </div>
  )
}

function AdminActivitySummary({ orgId, kind }: { orgId: string; kind: 'SSO' | 'SCIM' }) {
  const recent = useLoad(() => unwrap(api.GET('/api/v1/admin/audit-logs', {
    params: { query: { organization_id: orgId, search: kind === 'SSO' ? 'auth.' : 'scim.', limit: 100 } },
  })))
  if (recent.error) {
    return (
      <Alert>
        <span>{kind} activity unavailable. <button className="link" onClick={recent.reload}>Retry</button></span>
      </Alert>
    )
  }
  return recent.data ? <ActivityEvidence kind={kind} events={recent.data.items} /> : <Loading />
}

function ActivityEvidence({ kind, events }: { kind: 'SSO' | 'SCIM'; events: AuditEntry[] }) {
  // Keep the same evidence as tenant analytics and inbound SCIM stats. A token read,
  // provider test or non-SSO sign-in is not a successful provisioning or SSO event.
  let success: AuditEntry | undefined
  let failure: AuditEntry | undefined
  let failures = 0
  for (const event of events) {
    let failed = false
    if (kind === 'SSO') {
      const amr = event.metadata?.amr
      if (!isSsoMethod(event.authMethod ?? event.metadata?.auth_method) && !(Array.isArray(amr) && amr.some(isSsoMethod))) continue
      if (event.outcome === 'success' && ['auth.signin.success', 'auth.login.succeeded'].includes(event.action)) {
        success ??= event
      }
      failed = isFailure(event) && ['auth.signin.failure', 'auth.denied', 'auth.passwordless.failed'].includes(event.action)
    } else if (event.actorType === 'scim') {
      if (event.outcome === 'success' && scimWrites.includes(event.action)) success ??= event
      failed = isFailure(event) && event.action === 'scim.request.failed' && event.failureReason !== '401'
    }
    if (failed) {
      failure ??= event
      failures++
    }
  }
  return (
    <div className="space-y-1 rounded-lg bg-muted/40 p-4 text-xs">
      <p className="font-medium">{kind === 'SSO' ? 'Last successful SSO sign-in' : 'Last successful SCIM sync'}</p>
      <p>{success ? formatDateTime(success.createdAt) : 'Not observed in recent events'}</p>
      <p className={failure ? 'text-destructive' : 'muted'}>
        {failures} recent {kind} failures{failure && ` · Latest ${formatDateTime(failure.createdAt)}`}
      </p>
    </div>
  )
}

function MembersSection({
  org,
  delegated,
  roles,
  loading,
  error,
  onReload,
}: {
  org: DelegatedOrgConsole
  delegated: boolean
  roles: Role[]
  loading: boolean
  error: string
  onReload: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')

  async function mutate(op: () => Promise<unknown>) {
    setFailure('')
    setSaving(true)
    try {
      await op()
      setAdding(false)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Operation failed')
    } finally {
      setSaving(false)
    }
  }

  function submitAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const roleId = String(fields.get('roleId'))
    if (delegated) {
      const email = String(fields.get('email') ?? '').trim()
      void mutate(() =>
        unwrap(
          api.POST('/api/v1/orgs/{orgId}/members', {
            params: { path: { orgId: org.id } },
            body: { email, roleId },
          }),
        ),
      )
      return
    }
    void mutate(() =>
      unwrap(
        api.PUT('/api/v1/admin/organizations/{id}/members', {
          params: { path: { id: org.id } },
          body: {
            userId: String(fields.get('userId')),
            roleId,
          },
        }),
      ),
    )
  }

  return (
    <div className="stack">
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {failure && !adding && <Alert>{failure}</Alert>}
      {loading && <Loading />}
      {!roles.length && !loading && (
        <p className="muted">
          Create an organization-assignable role (without <code>klock.admin</code>) in the Roles tab
          before adding members.
        </p>
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="font-semibold">Members ({org.members.length})</h2>
          <Button
            size="sm"
            disabled={saving || !roles.length}
            onClick={() => {
              setFailure('')
              setAdding(true)
            }}
          >
            <UserPlus size={15} /> Add member
          </Button>
        </div>
        {!org.members.length ? (
          <Empty
            title="No members yet"
            description="Add an existing tenant user or send an invitation."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Organization role</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {org.members.map((member) => {
                  const email = member.email || member.userId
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
                            void mutate(() =>
                              unwrap(
                                delegated
                                  ? api.POST('/api/v1/orgs/{orgId}/members', {
                                      params: { path: { orgId: org.id } },
                                      body: { userId: member.userId, roleId },
                                    })
                                  : api.PUT('/api/v1/admin/organizations/{id}/members', {
                                      params: { path: { id: org.id } },
                                      body: { userId: member.userId, roleId },
                                    }),
                              ),
                            )
                          }}
                        >
                          {roles.map((role) => (
                            <option key={role.id} value={role.id}>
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
                            if (window.confirm(`Remove ${email} from ${org.name}?`)) {
                              void mutate(() =>
                                unwrap(
                                  delegated
                                    ? api.DELETE('/api/v1/orgs/{orgId}/members/{userId}', {
                                        params: { path: { orgId: org.id, userId: member.userId } },
                                      })
                                    : api.DELETE('/api/v1/admin/members/{id}', {
                                        params: { path: { id: member.id } },
                                      }),
                                ),
                              )
                            }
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
      {adding && (
        <Dialog
          open
          title="Add member"
          description={org.name}
          onOpenChange={(open) => {
            if (!open && !saving) {
              setAdding(false)
              setFailure('')
            }
          }}
        >
          <form onSubmit={submitAdd}>
            <fieldset className="stack min-w-0" disabled={saving}>
              {delegated ? (
                <Field label="User email">
                  <Input name="email" type="email" required placeholder="user@acme.com" />
                </Field>
              ) : (
                <TenantUserPicker org={org} />
              )}
              <Field label="Organization role">
                <Select name="roleId" defaultValue="" required>
                  <option value="" disabled>
                    Choose a role
                  </option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {failure && <Alert>{failure}</Alert>}
              <div className="actions">
                <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
                <Button type="submit">{saving ? 'Saving…' : 'Add member'}</Button>
              </div>
            </fieldset>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function TenantUserPicker({ org }: { org: Organization }) {
  const { data, error, loading, reload } = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))
  const memberIds = new Set(org.members.map((member) => member.userId))
  const available = data?.filter((user) => user.status === 'active' && !memberIds.has(user.id))
  return (
    <>
      {error && <Alert><span>{error} <button type="button" className="link" onClick={reload}>Retry</button></span></Alert>}
      <Field label="User">
        <Select name="userId" defaultValue="" required>
          <option value="" disabled>
            {loading ? 'Loading users…' : error ? 'Users unavailable' : available?.length ? 'Choose a user' : 'No other active users'}
          </option>
          {available?.map((user) => (
            <option key={user.id} value={user.id}>{user.email}</option>
          ))}
        </Select>
      </Field>
    </>
  )
}

function InvitesSection({
  org,
  delegated,
  roles,
  loading,
  error,
  onReload,
  showSecret,
}: {
  org: Organization
  delegated: boolean
  roles: Role[]
  loading: boolean
  error: string
  onReload: () => void
  showSecret: (secret: string) => void
}) {
  const [inviting, setInviting] = useState(false)
  const now = Date.now()
  const pending = org.invites.filter((invite) => Date.parse(invite.expiresAt) > now)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setFailure('')
    setSaving(true)
    try {
      const email = String(fields.get('email')).trim()
      const roleId = String(fields.get('roleId'))
      const token = await unwrap(
        delegated
          ? api.POST('/api/v1/orgs/{orgId}/invites', {
              params: { path: { orgId: org.id } },
              body: { email, roleId },
            })
          : api.POST('/api/v1/admin/organizations/{id}/invites', {
              params: { path: { id: org.id } },
              body: { email, roleId },
            }),
      )
      setInviting(false)
      showSecret(token.secret)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to create invitation')
    } finally {
      setSaving(false)
    }
  }

  async function cancelInvite(inviteId: string, email: string) {
    if (!window.confirm(`Cancel the invitation for ${email}?`)) return
    setFailure('')
    setSaving(true)
    try {
      await unwrap(
        delegated
          ? api.DELETE('/api/v1/orgs/{orgId}/invites/{inviteId}', {
              params: { path: { orgId: org.id, inviteId } },
            })
          : api.DELETE('/api/v1/admin/invites/{id}', {
              params: { path: { id: inviteId } },
            }),
      )
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to cancel invitation')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {failure && !inviting && <Alert>{failure}</Alert>}
      {loading && <Loading />}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="font-semibold">Pending invitations ({pending.length})</h2>
          <Button
            size="sm"
            disabled={saving || !roles.length}
            onClick={() => {
              setFailure('')
              setInviting(true)
            }}
          >
            <MailPlus size={15} /> Invite member
          </Button>
        </div>
        {!pending.length ? (
          <Empty
            title="No pending invitations"
            description="Send an invitation to onboard a user into this organization."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Expires</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((invite) => (
                  <tr key={invite.id}>
                    <td>{invite.email}</td>
                    <td>{roles.find((r) => r.id === invite.roleId)?.name ?? invite.roleId}</td>
                    <td><span className="sm:hidden">Expires: </span>{formatDateTime(invite.expiresAt)}</td>
                    <td className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => void cancelInvite(invite.id, invite.email)}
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
      {inviting && (
        <Dialog
          open
          title="Invite member"
          description={org.name}
          onOpenChange={(open) => {
            if (!open && !saving) {
              setInviting(false)
              setFailure('')
            }
          }}
        >
          <form onSubmit={submitInvite}>
            <fieldset className="stack min-w-0" disabled={saving}>
              <Field
                label="Email address"
                hint="Copy the one-time token and share it securely. The recipient needs a matching verified email. Tokens expire in 7 days."
              >
                <Input name="email" type="email" required />
              </Field>
              <Field label="Organization role">
                <Select name="roleId" defaultValue="" required>
                  <option value="" disabled>
                    Choose a role
                  </option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {failure && <Alert>{failure}</Alert>}
              <div className="actions">
                <Button type="button" variant="outline" onClick={() => setInviting(false)}>
                  Cancel
                </Button>
                <Button type="submit">{saving ? 'Sending…' : 'Create invite'}</Button>
              </div>
            </fieldset>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function RolesSection({
  org,
  delegated,
  roles,
  loading,
  error,
  onReload,
}: {
  org: Organization
  delegated: boolean
  roles: Role[]
  loading: boolean
  error: string
  onReload: () => void
}) {
  const [editor, setEditor] = useState<
    { mode: 'create' } | { mode: 'edit' | 'delete'; role: Role } | undefined
  >()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')

  const orgCounts = new Map<string, number>()
  for (const m of org.members) {
    orgCounts.set(m.roleId, (orgCounts.get(m.roleId) ?? 0) + 1)
  }

  async function submitRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor) return
    setFailure('')
    setSaving(true)
    try {
      if (editor.mode === 'delete') {
        await unwrap(
          api.DELETE('/api/v1/admin/roles/{id}', { params: { path: { id: editor.role.id } } }),
        )
      } else {
        const fields = new FormData(event.currentTarget)
        const permissions = String(fields.get('permissions') ?? '')
          .split(/[\s,]+/)
          .map((p) => p.trim())
          .filter(Boolean)
        const body = {
          name: String(fields.get('name') ?? '').trim(),
          description: String(fields.get('description') ?? '').trim(),
          permissions,
        }
        if (editor.mode === 'create') {
          await unwrap(api.POST('/api/v1/admin/roles', { body }))
        } else {
          await unwrap(
            api.PUT('/api/v1/admin/roles/{id}', {
              params: { path: { id: editor.role.id } },
              body,
            }),
          )
        }
      }
      setEditor(undefined)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to save role')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted">
          Organization-assignable roles (excluding tenant administrator roles).
          {delegated ? ' Roles are managed by your tenant administrator.' : ' Changes apply across this tenant.'}
        </p>
        {!delegated && (
          <Button
            size="sm"
            onClick={() => {
              setFailure('')
              setEditor({ mode: 'create' })
            }}
          >
            <Plus size={15} /> Create role
          </Button>
        )}
      </div>
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      <Card>
        {!roles.length && !loading ? (
          <Empty
            title="No organization roles"
            description="Create a role without klock.admin to assign permissions to organization members."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Permissions</th>
                  <th>In {org.name}</th>
                  {!delegated && <th className="text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => (
                  <tr key={role.id}>
                    <td>
                      <div className="font-medium">{role.name}</div>
                      {role.description && <div className="muted">{role.description}</div>}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {role.permissions.length === 0 ? (
                          <span className="muted">No permissions</span>
                        ) : (
                          role.permissions.map((p) => (
                            <Badge key={p} variant="secondary">
                              <code>{p}</code>
                            </Badge>
                          ))
                        )}
                      </div>
                    </td>
                    <td>{orgCounts.get(role.id) ?? 0} members</td>
                    {!delegated && (
                      <td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setFailure('')
                              setEditor({ mode: 'edit', role })
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setFailure('')
                              setEditor({ mode: 'delete', role })
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editor && (
        <Dialog
          open
          title={
            editor.mode === 'create'
              ? 'Create role'
              : editor.mode === 'edit'
                ? 'Edit role'
                : 'Delete role'
          }
          onOpenChange={(open) => {
            if (!open && !saving) setEditor(undefined)
          }}
        >
          <form onSubmit={submitRole}>
            <fieldset className="stack min-w-0" disabled={saving}>
              {editor.mode === 'delete' ? (
                <p>
                  Delete role <strong>{editor.role.name}</strong>? Members currently assigned this
                  role will lose its permissions.
                </p>
              ) : (
                <>
                  <Field label="Name">
                    <Input
                      name="name"
                      required
                      defaultValue={editor.mode === 'edit' ? editor.role.name : ''}
                      placeholder="Organization Member"
                    />
                  </Field>
                  <Field label="Description">
                    <Input
                      name="description"
                      defaultValue={editor.mode === 'edit' ? editor.role.description : ''}
                      placeholder="Standard member access"
                    />
                  </Field>
                  <Field
                    label="Permissions"
                    hint="Comma- or space-separated permission keys (do not include klock.admin)."
                  >
                    <Textarea
                      name="permissions"
                      rows={3}
                      defaultValue={editor.mode === 'edit' ? editor.role.permissions.join(', ') : ''}
                      placeholder="projects.read, projects.write"
                    />
                  </Field>
                </>
              )}
              {failure && <Alert>{failure}</Alert>}
              <div className="actions">
                <Button type="button" variant="outline" onClick={() => setEditor(undefined)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={editor.mode === 'delete' ? 'destructive' : 'default'}
                >
                  {saving ? 'Saving…' : editor.mode === 'delete' ? 'Delete' : 'Save role'}
                </Button>
              </div>
            </fieldset>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function TenantProviderCount() {
  const { data, loading, error, reload } = useLoad(() => unwrap(api.GET('/api/v1/admin/brokers')))
  if (loading) return null
  if (error) return <> · Tenant providers unavailable. <button className="link" onClick={reload}>Retry</button></>
  return <> · Tenant-wide providers: {data?.filter(isTenantWideBroker).length}</>
}

function SsoSection({
  org,
  delegated,
  orgBrokers,
  loading,
  error,
  onReload,
}: {
  org: Organization
  delegated: boolean
  orgBrokers: Broker[]
  loading: boolean
  error: string
  onReload: () => void
}) {
  const [action, setAction] = useState<
    { kind: 'save'; broker?: Broker } | { kind: 'delete'; broker: Broker } | undefined
  >()
  const [protocol, setProtocol] = useState<'saml' | 'oidc'>('saml')
  const [slug, setSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [testing, setTesting] = useState('')
  const [testNotice, setTestNotice] = useState('')

  function openSave(broker?: Broker) {
    setFailure('')
    setProtocol(broker?.protocol === 'oidc' ? 'oidc' : 'saml')
    setSlug(broker?.slug ?? '')
    setAction({ kind: 'save', broker })
  }

  async function testBroker(brokerSlug: string) {
    setTesting(brokerSlug)
    setTestNotice('')
    try {
      const res = await unwrap(
        api.POST('/api/v1/admin/brokers/{brokerSlug}/test', {
          params: { path: { brokerSlug } },
        }),
      )
      setTestNotice(`${brokerSlug}: ${res.message}`)
    } catch (err) {
      setTestNotice(`${brokerSlug}: ${err instanceof Error ? err.message : 'Test failed'}`)
    } finally {
      setTesting('')
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy) return
    setBusy(true)
    setFailure('')
    try {
      if (action.kind === 'delete') {
        await unwrap(
          api.DELETE('/api/v1/admin/brokers/{brokerSlug}', {
            params: { path: { brokerSlug: action.broker.slug } },
          }),
        )
      } else {
        const form = new FormData(event.currentTarget)
        const text = (name: string) => String(form.get(name) ?? '').trim()
        const targetProtocol = action.broker?.protocol ?? protocol
        const targetSlug = text('slug')
        const emailDomains = text('emailDomains')
          .split(/[\s,]+/)
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean)
        const body: Broker = {
          protocol: targetProtocol,
          slug: targetSlug,
          emailDomains,
          enabled: form.has('enabled'),
          organizationId: org.id,
        }
        if (targetProtocol === 'saml') {
          const file = form.get('metadata')
          if (file instanceof File && file.size > 0) {
            body.idpMetadataXml = await file.text()
          } else if (!action.broker) {
            throw new Error('Select a non-empty SAML metadata XML file.')
          }
        } else {
          const clientSecret = form.get('clientSecret')
          if (typeof clientSecret === 'string' && clientSecret) body.clientSecret = clientSecret
          body.clientId = text('clientId')
          body.scopes = text('scopes').split(/\s+/).filter(Boolean)
          body.issuer = text('issuer')
          body.authorizationUrl = text('authorizationUrl')
          body.tokenUrl = text('tokenUrl')
          body.jwksUrl = text('jwksUrl')
          body.userInfoUrl = text('userInfoUrl') || undefined
        }
        await unwrap(
          api.PUT('/api/v1/admin/brokers/{brokerSlug}', {
            params: { path: { brokerSlug: targetSlug } },
            body,
          }),
        )
      }
      setAction(undefined)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to save SSO connection')
    } finally {
      setBusy(false)
    }
  }

  const defaultOrgDomain = orgBrokers.find((b) => b.emailDomains?.length)?.emailDomains?.[0]

  return (
    <div className="stack">
      {!delegated && (
        <EmailRoutingTester
          defaultDomain={defaultOrgDomain}
          description={`Simulate pre-auth email routing to verify whether users for ${org.name} are directed to this organization's SSO provider or local authentication.`}
        />
      )}
      <div className="toolbar">
        <p className="muted">
          Organization-scoped SSO providers ({orgBrokers.length})
          {!delegated && <TenantProviderCount />}
        </p>
        {!delegated && (
          <Button size="sm" onClick={() => openSave()} disabled={loading || !!error}>
            <Plus size={15} /> Add SSO provider
          </Button>
        )}
      </div>
      {testNotice && <Alert>{testNotice}</Alert>}
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      <Card>
        {!orgBrokers.length && !loading ? (
          <Empty
            title="No organization SSO providers"
            description="Connect a SAML 2.0 or OpenID Connect identity provider scoped to this organization."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Connection</th>
                  <th>Protocol</th>
                  <th>Status</th>
                  <th>Domains</th>
                  {!delegated && <th className="text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {orgBrokers.map((broker) => (
                  <tr key={broker.slug}>
                    <td>
                      <div className="font-medium">{broker.slug}</div>
                      {broker.issuer && <div className="muted text-xs">{broker.issuer}</div>}
                    </td>
                    <td>
                      <Badge variant="secondary">{broker.protocol.toUpperCase()}</Badge>
                    </td>
                    <td>
                      <Badge variant={broker.enabled ? 'default' : 'secondary'}>
                        {broker.enabled == null ? 'Unavailable' : broker.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </td>
                    <td>
                      {broker.emailDomains?.length ? (
                        <div className="flex flex-wrap gap-1">
                          {broker.emailDomains.map((d) => (
                            <Badge key={d} variant="secondary">
                              {d}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    {!delegated && (
                      <td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={testing === broker.slug}
                            onClick={() => void testBroker(broker.slug)}
                          >
                            {testing === broker.slug ? 'Testing…' : 'Test'}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${broker.slug}`}
                            onClick={() => openSave(broker)}
                          >
                            <Pencil size={15} />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${broker.slug}`}
                            onClick={() => {
                              setFailure('')
                              setAction({ kind: 'delete', broker })
                            }}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {action && (
        <Dialog
          open
          title={
            action.kind === 'delete'
              ? 'Delete SSO provider'
              : action.broker
                ? 'Edit SSO provider'
                : 'Add SSO provider'
          }
          description={org.name}
          onOpenChange={(open) => {
            if (!open && !busy) setAction(undefined)
          }}
        >
          <form className="stack" onSubmit={submit}>
            {action.kind === 'delete' ? (
              <p>
                Delete <strong>{action.broker.slug}</strong>? Users will no longer be able to sign
                in through this connection.
              </p>
            ) : (
              <>
                <Field label="Protocol">
                  <Select
                    name="protocol"
                    value={protocol}
                    disabled={!!action.broker}
                    onChange={(e) => setProtocol(e.target.value as 'saml' | 'oidc')}
                  >
                    <option value="saml">SAML 2.0</option>
                    <option value="oidc">OpenID Connect</option>
                  </Select>
                </Field>
                <Field label="Connection slug">
                  <Input
                    name="slug"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    readOnly={!!action.broker}
                    required
                    pattern="[A-Za-z0-9_\-]{1,64}"
                    placeholder={`${org.slug}-sso`}
                  />
                </Field>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={action.broker?.enabled ?? true}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>Provider enabled</span>
                </label>
                <Field label="Email domains (optional)" hint="Comma- or space-separated domains.">
                  <Input
                    name="emailDomains"
                    defaultValue={action.broker?.emailDomains?.join(', ') ?? ''}
                    placeholder="acme.com"
                  />
                </Field>
                {protocol === 'saml' ? (
                  <Field
                    label="IdP metadata XML"
                    hint={
                      action.broker
                        ? 'Optional. Leave empty to keep the stored metadata.'
                        : undefined
                    }
                  >
                    <Input
                      name="metadata"
                      type="file"
                      required={!action.broker}
                      accept=".xml,text/xml,application/xml,application/samlmetadata+xml"
                    />
                  </Field>
                ) : (
                  <>
                    <Field label="Client ID">
                      <Input
                        name="clientId"
                        defaultValue={action.broker?.clientId}
                        required
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="Client secret">
                      <Input
                        name="clientSecret"
                        type="password"
                        autoComplete="new-password"
                        required={!action.broker}
                      />
                    </Field>
                    <Field label="Issuer URL">
                      <Input
                        name="issuer"
                        type="url"
                        defaultValue={action.broker?.issuer}
                        required
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="Authorization URL">
                      <Input
                        name="authorizationUrl"
                        type="url"
                        defaultValue={action.broker?.authorizationUrl}
                        required
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="Token URL">
                      <Input
                        name="tokenUrl"
                        type="url"
                        defaultValue={action.broker?.tokenUrl}
                        required
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="JWKS URL">
                      <Input
                        name="jwksUrl"
                        type="url"
                        defaultValue={action.broker?.jwksUrl}
                        required
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="User info URL (optional)">
                      <Input
                        name="userInfoUrl"
                        type="url"
                        defaultValue={action.broker?.userInfoUrl}
                        readOnly={!!action.broker}
                      />
                    </Field>
                    <Field label="Scopes">
                      <Input
                        name="scopes"
                        defaultValue={action.broker?.scopes?.join(' ') ?? 'openid email profile'}
                      />
                    </Field>
                  </>
                )}
              </>
            )}
            {failure && <Alert>{failure}</Alert>}
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => setAction(undefined)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy}
                variant={action.kind === 'delete' ? 'destructive' : 'default'}
              >
                {busy ? 'Saving…' : action.kind === 'delete' ? 'Delete' : 'Save provider'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function ScimSection({
  org,
  delegated,
  issuer,
  tokens,
  groups: scopedGroups,
  roles,
  loading,
  error,
  onReload,
  showSecret,
}: {
  org: Organization
  delegated: boolean
  issuer: string
  tokens: ScimToken[]
  groups: ScimGroup[]
  roles: Role[]
  loading: boolean
  error: string
  onReload: () => void
  showSecret: (secret: string) => void
}) {
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const provisioningURL = `${issuer.replace(/\/$/, '')}/scim/v2`
  // Tenant admins can also map groups provisioned for this org but not yet mapped.
  const allGroups = useLoad(() =>
    delegated ? Promise.resolve(scopedGroups) : unwrap(api.GET('/api/v1/admin/scim/groups')),
  )
  const groups = delegated ? scopedGroups : allGroups.data?.filter(
    (group) => group.organizationId === org.id || group.scopedOrganizationId === org.id,
  )
  const now = Date.now()

  async function createToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const name = String(fields.get('name') ?? '').trim()
    const roleId = String(fields.get('roleId') ?? '')
    setBusy(true)
    setFailure('')
    try {
      const created = await unwrap(
        delegated
          ? api.POST('/api/v1/orgs/{orgId}/scim/tokens', {
              params: { path: { orgId: org.id } },
              body: { name, roleId },
            })
          : api.POST('/api/v1/admin/scim/tokens', {
              body: {
                name,
                organizationId: org.id,
                ...(roleId ? { roleId } : {}),
              },
            }),
      )
      setCreating(false)
      showSecret(created.secret)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to create SCIM token')
    } finally {
      setBusy(false)
    }
  }

  async function rotateToken(id: string) {
    setBusy(true)
    setFailure('')
    try {
      const rotated = await unwrap(
        api.POST('/api/v1/admin/scim/tokens/{id}/rotate', { params: { path: { id } } }),
      )
      showSecret(rotated.secret)
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to rotate token')
    } finally {
      setBusy(false)
    }
  }

  async function revokeToken(id: string, name: string) {
    if (!window.confirm(`Revoke SCIM token "${name}"?`)) return
    setBusy(true)
    setFailure('')
    try {
      await unwrap(
        delegated
          ? api.DELETE('/api/v1/orgs/{orgId}/scim/tokens/{tokenId}', {
              params: { path: { orgId: org.id, tokenId: id } },
            })
          : api.DELETE('/api/v1/admin/scim/tokens/{id}', { params: { path: { id } } }),
      )
      onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to revoke token')
    } finally {
      setBusy(false)
    }
  }

  async function mapGroup(groupId: string, roleId: string) {
    setBusy(true)
    setFailure('')
    try {
      await unwrap(
        api.PUT('/api/v1/admin/scim/groups/{id}', {
          params: { path: { id: groupId } },
          body: { organizationId: org.id, ...(roleId ? { roleId } : {}) },
        }),
      )
      onReload()
      allGroups.reload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to update group mapping')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <Card className="stack p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">SCIM 2.0 Endpoint</h2>
            <p className="muted mt-0.5 text-xs">
              Configure your identity provider with this base URL and an organization-scoped bearer
              token.
            </p>
          </div>
          <CopyButton value={provisioningURL} label="Copy URL" />
        </div>
        <code className="rounded-lg bg-muted px-3 py-2 text-xs break-all">{provisioningURL}</code>
      </Card>

      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {failure && !creating && <Alert>{failure}</Alert>}
      {loading && <Loading />}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h3 className="font-semibold">Organization SCIM tokens ({tokens.length})</h3>
          <Button size="sm" disabled={busy} onClick={() => setCreating(true)}>
            <Plus size={15} /> Create SCIM token
          </Button>
        </div>
        {!tokens.length ? (
          <Empty
            title="No SCIM tokens"
            description="Create a bearer token scoped to this organization."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Prefix</th>
                  <th>Status</th>
                  <th>Last used</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((token) => (
                  <tr key={token.id}>
                    <td className="font-medium">{token.name}</td>
                    <td>
                      <code>{token.prefix}</code>
                    </td>
                    <td>
                      <Badge variant={tokenStatus(token, now) === 'Active' ? 'default' : 'secondary'}>
                        {tokenStatus(token, now)}
                      </Badge>
                      {token.expiresAt && <div className="muted">{formatDateTime(token.expiresAt)}</div>}
                    </td>
                    <td className="muted text-xs">
                      <span className="sm:hidden">Last used: </span>{token.lastUsedAt ? formatDateTime(token.lastUsedAt) : 'Never'}
                    </td>
                    <td className="text-right">
                      {!token.revokedAt && (
                        <div className="flex justify-end gap-1">
                          {!delegated && tokenStatus(token, now) !== 'Expired' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void rotateToken(token.id)}
                            >
                              <RefreshCw size={13} /> Rotate
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void revokeToken(token.id, token.name)}
                          >
                            Revoke
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="p-5">
          <h3 className="font-semibold">Synced groups {groups && `(${groups.length})`}</h3>
        </div>
        {allGroups.error ? (
          <Alert>
            <span>{allGroups.error} <button className="link" onClick={allGroups.reload}>Retry</button></span>
          </Alert>
        ) : !groups ? <Loading /> : !groups.length ? (
          <Empty
            title="No synced groups"
            description="Groups pushed via SCIM for this organization appear here."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Members</th>
                  <th>Mapped role</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.id}>
                    <td className="font-medium">{group.displayName}</td>
                    <td><span className="sm:hidden">Members: </span>{group.memberCount}</td>
                    <td>
                      {delegated ? (
                        <span>{roles.find((r) => r.id === group.roleId)?.name || 'No role mapping'}</span>
                      ) : (
                        <Select
                          className="max-w-xs"
                          aria-label={`Role for group ${group.displayName}`}
                          value={group.roleId ?? ''}
                          disabled={busy}
                          onChange={(e) => void mapGroup(group.id, e.target.value)}
                        >
                          <option value="">No role mapping</option>
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {creating && (
        <Dialog
          open
          title="Create organization SCIM token"
          description={org.name}
          onOpenChange={(open) => {
            if (!open && !busy) setCreating(false)
          }}
        >
          <form onSubmit={createToken}>
            <fieldset className="stack min-w-0" disabled={busy}>
              <Field label="Token name">
                <Input name="name" required placeholder={`${org.slug}-okta`} />
              </Field>
              <Field label={delegated ? 'Default role' : 'Default role (optional)'}>
                <Select name="roleId" defaultValue={delegated ? (roles[0]?.id ?? '') : ''} required={delegated}>
                  {!delegated && <option value="">No default role</option>}
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {failure && <Alert>{failure}</Alert>}
              <div className="actions">
                <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                  Cancel
                </Button>
                <Button type="submit">{busy ? 'Creating…' : 'Create token'}</Button>
              </div>
            </fieldset>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function DomainsSection({
  org,
  delegated,
  orgBrokers,
  routedDomains,
  loading,
  error,
  onReload,
}: {
  org: Organization
  delegated: boolean
  orgBrokers: Broker[]
  routedDomains: string[]
  loading: boolean
  error: string
  onReload: () => void
}) {
  const [domainInput, setDomainInput] = useState('')
  const [brokerSlug, setBrokerSlug] = useState(orgBrokers[0]?.slug ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [verifications, setVerifications] = useState<DomainVerification[]>([])
  const [latest, setLatest] = useState<DomainVerification>()

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = domainInput.trim().toLowerCase()
    if (!clean) return
    setBusy(true)
    setFailure('')
    try {
      const res = await unwrap(
        api.POST('/api/v1/admin/domain-verifications', {
          body: {
            domain: clean,
            ...(brokerSlug ? { brokerSlug } : {}),
          },
        }),
      )
      setLatest(res)
      setVerifications((prev) => [res, ...prev.filter((d) => d.domain !== res.domain)])
      setDomainInput('')
      if (res.verified) onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Domain verification failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {!delegated && (
        <Card className="stack p-5">
          <div>
            <h2 className="font-semibold">Verify a domain for {org.name}</h2>
            <p className="muted mt-0.5 text-xs">
              Enter an email domain and optionally bind it to one of this organization&apos;s SSO
              connections.
            </p>
          </div>
          <form className="flex flex-wrap items-end gap-3" onSubmit={verify}>
            <Field label="Domain">
              <Input
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="acme.com"
                required
              />
            </Field>
            {orgBrokers.length > 0 && (
              <Field label="SSO connection (optional)">
                <Select value={brokerSlug} onChange={(e) => setBrokerSlug(e.target.value)}>
                  <option value="">Verify only</option>
                  {orgBrokers.map((b) => (
                    <option key={b.slug} value={b.slug}>
                      {b.slug}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Create / Check DNS'}
            </Button>
          </form>
          {failure && <Alert>{failure}</Alert>}
          {latest && (
            <div className="rounded-lg border bg-muted/40 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong>{latest.domain}</strong>
                <Badge variant={latest.verified ? 'default' : 'secondary'}>
                  {latest.verified ? 'Verified' : 'Pending DNS'}
                </Badge>
              </div>
              <div className="mt-2 grid gap-1">
                <div>
                  TXT Name: <code>{latest.txtName}</code>
                </div>
                <div>
                  TXT Value: <code>{latest.txtValue}</code>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={onReload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      <Card>
        <div className="p-5">
          <h3 className="font-semibold">
            Organization domains ({routedDomains.length + verifications.filter((v) => !routedDomains.includes(v.domain)).length})
          </h3>
        </div>
        {!routedDomains.length && !verifications.length ? (
          <Empty
            title="No domains configured"
            description="Verify a domain above and associate it with an organization SSO provider."
          />
        ) : (
          <div className="table-scroll">
            <table className={responsiveRows}>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>SSO provider</th>
                  <th>Status</th>
                  <th>TXT record</th>
                </tr>
              </thead>
              <tbody>
                {verifications.map((item) => (
                  <tr key={item.domain}>
                    <td className="font-medium">{item.domain}</td>
                    <td>{item.brokerSlug || '—'}</td>
                    <td>
                      <Badge variant={item.verified ? 'default' : 'secondary'}>
                        {item.verified ? 'Verified' : 'Pending'}
                      </Badge>
                    </td>
                    <td>
                      <code className="text-xs">{item.txtName}</code>
                    </td>
                  </tr>
                ))}
                {routedDomains
                  .filter((domain) => !verifications.some((v) => v.domain === domain))
                  .map((domain) => {
                    const provider = orgBrokers.find((b) => b.emailDomains?.includes(domain))
                    return (
                      <tr key={domain}>
                        <td className="font-medium">{domain}</td>
                        <td>{provider?.slug || '—'}</td>
                        <td>
                          <Badge variant="secondary">{provider?.enabled ? 'Routed' : 'Configured'}</Badge>
                        </td>
                        <td className="muted text-xs"><span className="sm:hidden">TXT record: </span>Not shown</td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function ActivitySection({ org, delegated }: { org: Organization; delegated: boolean }) {
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const serverSearch = delegated ? '' : appliedSearch
  const [items, setItems] = useState<AuditEntry[]>([])
  const [nextCursor, setNextCursor] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    unwrap(
      delegated
        ? api.GET('/api/v1/orgs/{orgId}/audit-logs', {
            params: {
              path: { orgId: org.id },
              query: { limit: 50 },
            },
          })
        : api.GET('/api/v1/admin/audit-logs', {
            params: {
              query: {
                organization_id: org.id,
                limit: 50,
                ...(serverSearch ? { search: serverSearch } : {}),
              },
            },
          }),
    )
      .then((res) => {
        if (!active) return
        setItems(res.items)
        setNextCursor(res.nextCursor)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Unable to load organization activity')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [org.id, delegated, serverSearch])

  async function loadMore() {
    if (!nextCursor || delegated) return
    setLoading(true)
    setError('')
    try {
      const res = await unwrap(
        api.GET('/api/v1/admin/audit-logs', {
          params: {
            query: {
              organization_id: org.id,
              limit: 50,
              cursor: nextCursor,
              ...(appliedSearch ? { search: appliedSearch } : {}),
            },
          },
        }),
      )
      setItems((prev) => [...prev, ...res.items])
      setNextCursor(res.nextCursor)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load more activity')
    } finally {
      setLoading(false)
    }
  }

  const visibleItems =
    delegated && appliedSearch
      ? items.filter((item) => {
          const needle = appliedSearch.toLowerCase()
          return (
            item.action.toLowerCase().includes(needle) ||
            (item.actorId ?? '').toLowerCase().includes(needle) ||
            item.outcome.toLowerCase().includes(needle)
          )
        })
      : items

  return (
    <div className="stack">
      <div className="toolbar">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setAppliedSearch(search.trim())
          }}
        >
          <Input
            type="search"
            className="max-w-xs"
            aria-label="Filter activity"
            placeholder={delegated ? 'Action, actor ID or outcome' : 'Filter activity…'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button type="submit" size="sm" variant="outline">
            Filter
          </Button>
        </form>
        {!delegated && <TenantActivityLinks orgId={org.id} />}
      </div>
      {delegated && (
        <p className="muted">
          Delegated view · Only the latest 50 organization events are shown. Filtering searches this page, not the full audit history.
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      {error && !visibleItems.length ? null : loading && !visibleItems.length ? (
        <Loading />
      ) : (
        <Card>
          {!visibleItems.length ? (
            <Empty
              title={appliedSearch ? 'No matching events' : 'No recent activity'}
              description={delegated ? 'No matches in the latest 50 organization events.' : 'Only events scoped to this organization appear here.'}
            />
          ) : (
            <div className="table-scroll">
              <table className={responsiveRows}>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((item) => (
                    <tr key={item.id}>
                      <td className="muted whitespace-nowrap text-xs">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <code className="text-xs">{item.action}</code>
                      </td>
                      <td className="text-xs"><span className="sm:hidden">Actor: </span>{item.actorId || '—'}</td>
                      <td>
                        <Badge variant={isFailure(item) ? 'destructive' : 'secondary'}>
                          {item.outcome}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {nextCursor && !delegated && (
            <div className="border-t p-4 text-center">
              <Button size="sm" variant="outline" disabled={loading} onClick={() => void loadMore()}>
                {loading ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

function SettingsSection({
  org,
  delegated,
  orgBrokers,
  orgTokens,
  orgDomains,
  setupLinks,
  setupLinksLoading,
  setupLinksError,
  onReloadSetupLinks,
  onBackToTenant,
}: {
  org: Organization
  delegated: boolean
  orgBrokers: Broker[]
  orgTokens: ScimToken[]
  orgDomains: string[]
  setupLinks: OrgSetupLinkInfo[]
  setupLinksLoading: boolean
  setupLinksError: string
  onReloadSetupLinks: () => void
  onBackToTenant: () => void
}) {
  return (
    <div className="stack">
      <Card className="stack p-5">
        <h2 className="font-semibold">Organization details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border p-4">
            <div className="muted text-xs">Display name</div>
            <div className="mt-1 font-medium wrap-anywhere">{org.name}</div>
          </div>
          <div className="rounded-lg border p-4">
            <div className="muted text-xs">Slug</div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <code className="font-mono text-sm wrap-anywhere">{org.slug}</code>
              <CopyButton value={org.slug} />
            </div>
          </div>
          <div className="rounded-lg border p-4 sm:col-span-2">
            <div className="muted text-xs">Organization ID</div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <code className="font-mono text-xs break-all">{org.id}</code>
              <CopyButton value={org.id} label="Copy ID" />
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <div className="muted text-xs">Members &amp; Invites</div>
            <div className="mt-1 text-sm font-medium">
              {org.members.length} members · {pendingInvites(org, Date.now())} pending invites
            </div>
          </div>
          <div className="rounded-lg border p-4">
            <div className="muted text-xs">SSO &amp; Domains</div>
            <div className="mt-1 text-sm font-medium">
              {orgBrokers.length} providers · {orgDomains.length} routed domains
            </div>
          </div>
          <div className="rounded-lg border p-4">
            <div className="muted text-xs">Directory Sync</div>
            <div className="mt-1 text-sm font-medium">
              SCIM · {scimStatus(orgTokens, Date.now())}
            </div>
          </div>
        </div>
        {!delegated && (
          <div className="actions">
            <Button variant="outline" onClick={onBackToTenant}>
              <ArrowLeft size={15} /> Return to Tenant Admin
            </Button>
          </div>
        )}
      </Card>

      <SetupLinksCard
        org={org}
        links={setupLinks}
        loading={setupLinksLoading}
        error={setupLinksError}
        onReload={onReloadSetupLinks}
      />
    </div>
  )
}
