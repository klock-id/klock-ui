import { useEffect, useState, type FormEvent } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import type { OrgSection } from './OrganizationConsole'
import { pendingInvites, scimStatus, ssoStatus } from './organizationStatus'
import { Alert, Badge, Button, Card, Dialog, Empty, Field, Input, Loading, Select } from '../components/ui'

type Organization = components['schemas']['AdminOrganization']
type OrganizationSummary = Pick<Organization, 'id' | 'name' | 'slug'>
type OpenConsole = (orgId: string, section?: OrgSection) => void

function navigateToConsole(id: string, section: OrgSection = 'overview') {
  location.assign(`${consoleBase}/orgs/${encodeURIComponent(id)}/${section}`)
}

export function Organizations({
  onOpenOrgConsole = navigateToConsole,
  onOrganizationCreated,
}: {
  onOpenOrgConsole?: OpenConsole
  onOrganizationCreated?: (org: OrganizationSummary) => void
} = {}) {
  const orgRef = new URLSearchParams(location.search).get('org')
  useEffect(() => {
    if (!orgRef) return
    // Back should return to the list, not replay the legacy deep link.
    const url = new URL(location.href)
    url.searchParams.delete('org')
    history.replaceState(history.state, '', url)
    onOpenOrgConsole(orgRef, 'overview')
  }, [orgRef, onOpenOrgConsole])

  if (orgRef) return <Loading />
  return (
    <OrganizationDirectory
      openConsole={onOpenOrgConsole}
      onCreated={onOrganizationCreated ?? ((org) => onOpenOrgConsole(org.id, 'overview'))}
    />
  )
}

function byOrganization<T extends { organizationId?: string }>(items: T[]) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    if (!item.organizationId) continue
    const group = groups.get(item.organizationId)
    if (group) group.push(item)
    else groups.set(item.organizationId, [item])
  }
  return groups
}

function OrganizationDirectory({
  openConsole,
  onCreated,
}: {
  openConsole: OpenConsole
  onCreated: (org: OrganizationSummary) => void
}) {
  // Only the expanded directory includes membership and pending invitation counts.
  const orgs = useLoad(() => unwrap(api.GET('/api/v1/admin/organizations')))
  const brokers = useLoad(async () => byOrganization(await unwrap(api.GET('/api/v1/admin/brokers'))))
  const tokens = useLoad(async () => byOrganization(await unwrap(api.GET('/api/v1/admin/scim/tokens'))))
  const [query, setQuery] = useState('')
  const [sso, setSso] = useState('')
  const [scim, setScim] = useState('')
  const [creating, setCreating] = useState(false)
  const filter = query.trim().toLowerCase()
  const now = Date.now()
  const rows = []
  for (const org of orgs.data ?? []) {
    if (filter && !org.name.toLowerCase().includes(filter) && !org.slug.toLowerCase().includes(filter)) continue
    const ssoState = brokers.loading
      ? 'Loading…'
      : brokers.error || !brokers.data ? 'Unavailable' : ssoStatus(brokers.data.get(org.id) ?? [])
    if (sso && sso !== ssoState) continue
    const scimState = tokens.loading
      ? 'Loading…'
      : tokens.error || !tokens.data ? 'Unavailable' : scimStatus(tokens.data.get(org.id) ?? [], now)
    if (scim && scim !== scimState) continue
    rows.push({ org, ssoState, scimState, pending: pendingInvites(org, now) })
  }
  const filtering = (sso && brokers.loading) || (scim && tokens.loading)

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-auto sm:min-w-[33rem] sm:flex-1 sm:grid-cols-[minmax(12rem,22rem)_10rem_10rem]">
          <Input
            type="search"
            className="col-span-2 sm:col-span-1"
            aria-label="Search organizations"
            placeholder="Search by name or slug"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select aria-label="SSO status" value={sso} onChange={(e) => setSso(e.target.value)}>
            <option value="">All SSO</option>
            <option>Configured</option>
            <option>Not configured</option>
            <option>Disabled</option>
            <option>Unavailable</option>
          </Select>
          <Select aria-label="SCIM status" value={scim} onChange={(e) => setScim(e.target.value)}>
            <option value="">All SCIM</option>
            <option>Configured</option>
            <option>Not configured</option>
            <option>Expiring soon</option>
            <option>Expired</option>
            <option>Revoked</option>
            <option>Unavailable</option>
          </Select>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus size={16} /> Create organization
        </Button>
      </div>
      {[
        { label: 'Organizations', source: orgs },
        { label: 'SSO status', source: brokers },
        { label: 'SCIM status', source: tokens },
      ].map(({ label, source }) => source.error && (
        <Alert key={label}>
          <span>
            {label} unavailable: {source.error}{' '}
            <button className="link" onClick={source.reload}>Retry</button>
          </span>
        </Alert>
      ))}
      {orgs.loading || filtering ? <Loading /> : orgs.data && !orgs.error && (
        <Card>
          {!rows.length ? (
            <Empty
              title={orgs.data?.length ? 'No matching organizations' : 'No organizations yet'}
              description={orgs.data?.length ? 'Try a different name, slug or status.' : 'Create an organization to start inviting members.'}
              action={orgs.data?.length ? (
                <Button variant="outline" size="sm" onClick={() => { setQuery(''); setSso(''); setScim('') }}>
                  Clear filters
                </Button>
              ) : undefined}
            />
          ) : (
            <>
              <div className="hidden grid-cols-[1.6fr_1fr_.7fr_1fr_1fr_1fr] gap-3 rounded-t-xl border-b bg-muted/50 px-5 py-3 text-xs font-medium text-muted-foreground xl:grid">
                <span>Organization</span><span>Access status</span><span>Members</span><span>Pending invites</span><span>SSO</span><span>SCIM</span>
              </div>
              <ul className="divide-y">
                {rows.map(({ org, ssoState, scimState, pending }) => (
                  <li key={org.id} className="grid min-w-0 grid-cols-2 items-center gap-3 px-5 py-4 hover:bg-muted/30 sm:grid-cols-4 xl:grid-cols-[1.6fr_1fr_.7fr_1fr_1fr_1fr]">
                    <div className="min-w-0 sm:col-span-3 xl:col-span-1">
                      <button className="link inline-flex max-w-full items-center gap-1 text-left font-medium" onClick={() => openConsole(org.id, 'overview')}>
                        <span className="wrap-anywhere">{org.name}</span><ArrowUpRight className="shrink-0" size={14} />
                      </button>
                      <div className="muted wrap-anywhere">{org.slug}</div>
                    </div>
                    <div className="justify-self-end xl:justify-self-start">
                      <Badge>{org.members.length ? 'Members added' : pending ? 'Invited' : 'No members'}</Badge>
                    </div>
                    <button className="link text-left" onClick={() => openConsole(org.id, 'members')}>
                      <span className="muted block xl:sr-only">Members </span>{org.members.length}
                    </button>
                    <button className="link text-left" onClick={() => openConsole(org.id, 'invitations')}>
                      <span className="muted block xl:sr-only">Pending invites </span>{pending}
                    </button>
                    <div>
                      <span className="muted block xl:sr-only">SSO </span>
                      <Badge variant={ssoState === 'Configured' ? 'default' : 'secondary'}>{ssoState}</Badge>
                    </div>
                    <div>
                      <span className="muted block xl:sr-only">SCIM </span>
                      <Badge variant={scimState === 'Configured' ? 'default' : 'secondary'}>{scimState}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="muted border-t px-5 py-3">
                SSO and SCIM show organization configuration. Open an organization to check recent sign-ins and syncs.
              </p>
            </>
          )}
        </Card>
      )}
      {creating && (
        <CreateOrganization
          close={(created) => {
            setCreating(false)
            if (created) orgs.reload()
          }}
          onCreated={(org) => {
            setCreating(false)
            onCreated(org)
          }}
        />
      )}
    </div>
  )
}

function CreateOrganization({
  close,
  onCreated,
}: {
  close: (created: boolean) => void
  onCreated: (org: OrganizationSummary) => void
}) {
  const [saving, setSaving] = useState(false)
  const [createdSlug, setCreatedSlug] = useState('')
  const [failure, setFailure] = useState('')
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const slug = createdSlug || String(fields.get('slug')).trim()
    setFailure('')
    setSaving(true)
    try {
      if (!createdSlug) {
        await unwrap(api.POST('/api/v1/admin/organizations', {
          body: { name: String(fields.get('name')).trim(), slug },
        }))
        setCreatedSlug(slug)
      }
      // Creation returns 204. Resolve the assigned ID without downloading memberships again.
      const summaries = await unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } }))
      const org = summaries.find((row) => row.slug === slug)
      if (!org) throw new Error('The organization is not yet visible in the directory.')
      onCreated(org)
    } catch (err) {
      setFailure((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog
      open
      title={createdSlug ? 'Organization created' : 'Create organization'}
      onOpenChange={(open) => {
        if (!open && !saving) close(!!createdSlug)
      }}
    >
      <form onSubmit={create}>
        <fieldset className="stack min-w-0" disabled={saving}>
          {createdSlug ? <p>{saving ? `Opening ${createdSlug}…` : `${createdSlug} was created. Try opening it again.`}</p> : (
            <>
              <Field label="Organization name">
                <Input name="name" required placeholder="Acme Studio" />
              </Field>
              <Field label="Slug" hint="Use lowercase letters, numbers and single hyphens.">
                <Input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="acme-studio" />
              </Field>
            </>
          )}
          {failure && <Alert>{failure}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={() => close(!!createdSlug)}>
              {createdSlug ? 'Close' : 'Cancel'}
            </Button>
            <Button type="submit">{createdSlug ? 'Open organization' : saving ? 'Creating…' : 'Create organization'}</Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}
