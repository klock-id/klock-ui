import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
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
  Select,
  Textarea,
  cn,
} from '../components/ui'

export type AdminSAMLApp = components['schemas']['AdminSAMLApp']
export type SAMLAppInput = components['schemas']['SAMLAppInput']
export type AdminSAMLAppsResponse = components['schemas']['AdminSAMLAppsResponse']
type Role = components['schemas']['AdminRole']
type User = components['schemas']['AdminUser']
type SamlAssertionPreviewResponse = components['schemas']['SamlAssertionPreviewResponse']

type Editor =
  | { mode: 'create' }
  | { mode: 'edit'; app: AdminSAMLApp }
  | { mode: 'delete'; app: AdminSAMLApp }

export type AttrRow = { key: string; value: string }

export const NAME_ID_FORMATS = [
  { value: 'email', label: 'Email (urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress)' },
  { value: 'persistent', label: 'Persistent (urn:oasis:names:tc:SAML:2.0:nameid-format:persistent)' },
  { value: 'transient', label: 'Transient (urn:oasis:names:tc:SAML:2.0:nameid-format:transient)' },
] as const

export const ACCESS_POLICIES = [
  { value: 'everyone', label: 'Everyone in tenant' },
  { value: 'assigned_roles', label: 'Assigned roles' },
  { value: 'assigned_users', label: 'Assigned users' },
  { value: 'admin_only', label: 'Tenant admins only' },
] as const

export function accessPolicyLabel(policy: string) {
  return ACCESS_POLICIES.find((p) => p.value === policy)?.label ?? policy
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Fallback ignored; input/code remains selectable
    }
  }
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => void copy()} aria-label={label}>
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

export function MetadataRow({
  label,
  value,
  href,
}: {
  label: string
  value: string
  href?: string
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs select-all wrap-anywhere">
          {value}
        </code>
        <CopyButton value={value} label={`Copy ${label}`} />
        {href && (
          <Button type="button" size="sm" variant="ghost" asChild>
            <a href={href} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Open
            </a>
          </Button>
        )}
      </div>
    </div>
  )
}

export function IdpMetadataCard({ data }: { data: AdminSAMLAppsResponse }) {
  const [certCopied, setCertCopied] = useState(false)

  async function copyCert() {
    try {
      await navigator.clipboard.writeText(data.idpCertPem)
      setCertCopied(true)
      setTimeout(() => setCertCopied(false), 1800)
    } catch {
      // Handled by selectable textarea
    }
  }

  function downloadPem() {
    const blob = new Blob([data.idpCertPem], { type: 'application/x-pem-file' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'klock-saml-idp.pem'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <Card className="stack p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck size={18} /> Tenant SAML IdP Metadata
          </h2>
          <p className="muted mt-0.5">
            Provide these Identity Provider endpoints and signing certificate when configuring your
            SAML 2.0 Service Provider.
          </p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <MetadataRow label="IdP Entity ID" value={data.idpEntityId} />
        <MetadataRow label="IdP SSO URL" value={data.idpSsoUrl} />
        <div className="md:col-span-2">
          <MetadataRow
            label="Metadata URL"
            value={data.idpMetadataUrl}
            href={data.idpMetadataUrl}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">X.509 Certificate (PEM)</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void copyCert()}>
              {certCopied ? <Check size={14} /> : <Copy size={14} />}
              {certCopied ? 'Copied' : 'Copy PEM'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={downloadPem}>
              <Download size={14} /> Download .pem
            </Button>
          </div>
        </div>
        <Textarea
          readOnly
          value={data.idpCertPem}
          rows={5}
          aria-label="X.509 Certificate PEM"
          className="font-mono text-xs select-all"
        />
      </div>
    </Card>
  )
}

export function SamlApps() {
  const apps = useLoad(() => unwrap(api.GET('/api/v1/admin/saml-apps')))
  const roles = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const users = useLoad(() => unwrap(api.GET('/api/v1/admin/users')))
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Editor>()
  const [copiedId, setCopiedId] = useState('')

  const filter = query.trim().toLowerCase()
  const visibleApps = (apps.data?.apps ?? []).filter((app) => {
    if (!filter) return true
    return [app.name, app.slug, app.entityId, app.acsUrl, app.description ?? ''].some((v) =>
      v.toLowerCase().includes(filter),
    )
  })

  async function copyIdpInitUrl(app: AdminSAMLApp) {
    try {
      await navigator.clipboard.writeText(app.idpInitUrl)
      setCopiedId(app.id)
      setTimeout(() => setCopiedId((prev) => (prev === app.id ? '' : prev)), 1800)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div className="stack">
      {apps.error && (
        <Alert>
          {apps.error}{' '}
          <button type="button" className="link" onClick={apps.reload}>
            Retry
          </button>
        </Alert>
      )}
      {apps.loading && !apps.data && <Loading />}
      {apps.data && <IdpMetadataCard data={apps.data} />}

      <div className="toolbar">
        <Input
          type="search"
          className="max-w-sm"
          aria-label="Search SAML apps"
          placeholder="Search by name, slug, entity ID, or ACS URL"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button onClick={() => setEditor({ mode: 'create' })}>
          <Plus size={16} /> Create SAML app
        </Button>
      </div>

      {apps.data && (
        <Card>
          {visibleApps.length === 0 ? (
            <Empty
              title={apps.data.apps.length === 0 ? 'No SAML apps' : 'No matching SAML apps'}
              description={
                apps.data.apps.length === 0
                  ? 'Register a SAML 2.0 Service Provider to enable single sign-on from Klock.id.'
                  : 'Try adjusting your search query.'
              }
              action={
                apps.data.apps.length === 0 ? (
                  <Button onClick={() => setEditor({ mode: 'create' })}>
                    <Plus size={16} /> Create SAML app
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>SP Entity ID &amp; ACS URL</th>
                    <th>Access &amp; Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleApps.map((app) => (
                    <tr key={app.id}>
                      <td>
                        <div className="font-medium">{app.name}</div>
                        <div className="muted text-xs">
                          <code>{app.slug}</code>
                          {app.description ? ` · ${app.description}` : ''}
                        </div>
                      </td>
                      <td>
                        <div className="max-w-xs truncate font-mono text-xs" title={app.entityId}>
                          {app.entityId}
                        </div>
                        <div className="muted max-w-xs truncate font-mono text-xs" title={app.acsUrl}>
                          {app.acsUrl}
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={app.enabled ? 'success' : 'secondary'}>
                            {app.enabled ? 'Enabled' : 'Disabled'}
                          </Badge>
                          <Badge variant="default">{accessPolicyLabel(app.accessPolicy)}</Badge>
                          {app.alwaysDisplayInUi && <Badge variant="secondary">My Apps</Badge>}
                        </div>
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            title="Copy IdP-Initiated SSO URL"
                            onClick={() => void copyIdpInitUrl(app)}
                          >
                            {copiedId === app.id ? <Check size={14} /> : <Copy size={14} />}
                            {copiedId === app.id ? 'Copied' : 'IdP SSO URL'}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            title="Edit SAML app"
                            aria-label={`Edit ${app.name}`}
                            onClick={() => setEditor({ mode: 'edit', app })}
                          >
                            <Pencil size={16} />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            title="Delete SAML app"
                            aria-label={`Delete ${app.name}`}
                            onClick={() => setEditor({ mode: 'delete', app })}
                          >
                            <Trash2 size={16} />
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

      {editor && (editor.mode === 'create' || editor.mode === 'edit') && (
        <SamlAppFormDialog
          mode={editor.mode}
          app={editor.mode === 'edit' ? editor.app : undefined}
          roles={roles.data ?? []}
          users={users.data ?? []}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined)
            apps.reload()
          }}
        />
      )}

      {editor?.mode === 'delete' && (
        <DeleteSamlAppDialog
          app={editor.app}
          onClose={() => setEditor(undefined)}
          onDeleted={() => {
            setEditor(undefined)
            apps.reload()
          }}
        />
      )}
    </div>
  )
}

function SamlAppFormDialog({
  mode,
  app,
  roles,
  users,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit'
  app?: AdminSAMLApp
  roles: Role[]
  users: User[]
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(app?.name ?? '')
  const [slug, setSlug] = useState(app?.slug ?? '')
  const [entityId, setEntityId] = useState(app?.entityId ?? '')
  const [acsUrl, setAcsUrl] = useState(app?.acsUrl ?? '')
  const [nameIdFormat, setNameIdFormat] = useState(app?.nameIdFormat ?? 'email')
  const [accessPolicy, setAccessPolicy] = useState(app?.accessPolicy ?? 'everyone')
  const [allowedRoleIds, setAllowedRoleIds] = useState<string[]>(app?.allowedRoleIds ?? [])
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>(app?.allowedUserIds ?? [])
  const [signAssertion, setSignAssertion] = useState(app?.signAssertion ?? true)
  const [signResponse, setSignResponse] = useState(app?.signResponse ?? true)
  const [enabled, setEnabled] = useState(app?.enabled ?? true)
  const [alwaysDisplayInUi, setAlwaysDisplayInUi] = useState(app?.alwaysDisplayInUi ?? false)
  const [launchUrl, setLaunchUrl] = useState(app?.launchUrl ?? '')
  const [logoUrl, setLogoUrl] = useState(app?.logoUrl ?? '')
  const [description, setDescription] = useState(app?.description ?? '')
  const [attrRows, setAttrRows] = useState<AttrRow[]>(() =>
    Object.entries(app?.attributeMapping ?? {}).map(([key, value]) => ({ key, value })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function toggleId(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((item) => item !== id) : [...list, id])
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return

    const attributeMapping: Record<string, string> = {}
    for (const row of attrRows) {
      const k = row.key.trim()
      const v = row.value.trim()
      if (k && v) attributeMapping[k] = v
    }

    const body: SAMLAppInput = {
      name: name.trim(),
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      entityId: entityId.trim(),
      acsUrl: acsUrl.trim(),
      nameIdFormat,
      attributeMapping,
      signAssertion,
      signResponse,
      enabled,
      accessPolicy,
      allowedRoleIds: accessPolicy === 'assigned_roles' ? allowedRoleIds : [],
      allowedUserIds: accessPolicy === 'assigned_users' ? allowedUserIds : [],
      alwaysDisplayInUi,
      ...(launchUrl.trim() ? { launchUrl: launchUrl.trim() } : {}),
      ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
    }

    setBusy(true)
    setError('')
    try {
      if (mode === 'create') {
        await unwrap(api.POST('/api/v1/admin/saml-apps', { body }))
      } else if (app) {
        await unwrap(
          api.PUT('/api/v1/admin/saml-apps/{id}', {
            params: { path: { id: app.id } },
            body,
          }),
        )
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save SAML application.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={mode === 'create' ? 'Create SAML app' : `Edit ${app?.name ?? 'SAML app'}`}
      description="Configure a SAML 2.0 Service Provider application for single sign-on."
    >
      <form className="stack" onSubmit={(e) => void submit(e)}>
        {error && <Alert>{error}</Alert>}

        {app && (
          <MetadataRow label="IdP-Initiated SSO URL" value={app.idpInitUrl} />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <Input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="AWS Console"
            />
          </Field>
          <Field label="Slug" hint="Optional. Auto-generated from name if blank.">
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="aws-console"
            />
          </Field>
        </div>

        <Field label="SP Entity ID (Audience URI)">
          <Input
            required
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            placeholder="urn:amazon:webservices"
          />
        </Field>

        <Field label="ACS URL (Assertion Consumer Service)">
          <Input
            required
            type="url"
            value={acsUrl}
            onChange={(e) => setAcsUrl(e.target.value)}
            placeholder="https://signin.aws.amazon.com/saml"
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="NameID Format">
            <Select value={nameIdFormat} onChange={(e) => setNameIdFormat(e.target.value)}>
              {NAME_ID_FORMATS.map((fmt) => (
                <option key={fmt.value} value={fmt.value}>
                  {fmt.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Access Policy">
            <Select value={accessPolicy} onChange={(e) => setAccessPolicy(e.target.value)}>
              {ACCESS_POLICIES.map((policy) => (
                <option key={policy.value} value={policy.value}>
                  {policy.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {accessPolicy === 'assigned_roles' && (
          <Field label="Allowed roles">
            <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
              {roles.length === 0 ? (
                <span className="muted">No roles available.</span>
              ) : (
                roles.map((role) => (
                  <label key={role.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={allowedRoleIds.includes(role.id)}
                      onChange={() => toggleId(allowedRoleIds, role.id, setAllowedRoleIds)}
                    />
                    <span>{role.name}</span>
                  </label>
                ))
              )}
            </div>
          </Field>
        )}

        {accessPolicy === 'assigned_users' && (
          <Field label="Allowed users">
            <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
              {users.length === 0 ? (
                <span className="muted">No users available.</span>
              ) : (
                users.map((user) => (
                  <label key={user.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={allowedUserIds.includes(user.id)}
                      onChange={() => toggleId(allowedUserIds, user.id, setAllowedUserIds)}
                    />
                    <span className="truncate">{user.email}</span>
                  </label>
                ))
              )}
            </div>
          </Field>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={signAssertion}
              onChange={(e) => setSignAssertion(e.target.checked)}
            />
            <span>Sign Assertion</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={signResponse}
              onChange={(e) => setSignResponse(e.target.checked)}
            />
            <span>Sign Response</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span>Enabled</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={alwaysDisplayInUi}
              onChange={(e) => setAlwaysDisplayInUi(e.target.checked)}
            />
            <span>Always display in My Apps</span>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Launch URL" hint="Optional override for My Apps launcher.">
            <Input
              type="url"
              value={launchUrl}
              onChange={(e) => setLaunchUrl(e.target.value)}
              placeholder="https://app.example.com"
            />
          </Field>
          <Field label="Logo URL" hint="Optional icon URL for My Apps.">
            <Input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://app.example.com/icon.png"
            />
          </Field>
        </div>

        <Field label="Description">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Production AWS SSO access"
          />
        </Field>

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Attribute Mapping</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAttrRows((prev) => [...prev, { key: '', value: '' }])}
            >
              <Plus size={14} /> Add attribute
            </Button>
          </div>
          {attrRows.length === 0 ? (
            <p className="muted text-xs">
              Optional. Map SAML assertion attribute names to user claims (e.g. email → email).
            </p>
          ) : (
            <div className="space-y-2">
              {attrRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    aria-label="SAML attribute name"
                    placeholder="SAML attribute"
                    value={row.key}
                    onChange={(e) =>
                      setAttrRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)),
                      )
                    }
                  />
                  <Input
                    aria-label="User claim"
                    placeholder="User claim (e.g. email)"
                    value={row.value}
                    onChange={(e) =>
                      setAttrRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Remove attribute"
                    onClick={() => setAttrRows((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : mode === 'create' ? 'Create SAML app' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export function DeleteSamlAppDialog({
  app,
  onClose,
  onDeleted,
}: {
  app: AdminSAMLApp
  onClose: () => void
  onDeleted: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirmDelete() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await unwrap(
        api.DELETE('/api/v1/admin/saml-apps/{id}', {
          params: { path: { id: app.id } },
        }),
      )
      onDeleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete SAML app.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Delete SAML app"
      description={`Remove ${app.name} (${app.slug})? Users will no longer be able to sign in to this Service Provider via SAML.`}
    >
      <div className="stack">
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void confirmDelete()}>
            {busy ? 'Deleting…' : 'Delete SAML app'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export function SamlAttributeEditor({
  rows,
  onChange,
}: {
  rows: AttrRow[]
  onChange: (next: AttrRow[]) => void
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Attribute Statements</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...rows, { key: '', value: '' }])}
        >
          <Plus size={14} /> Add attribute
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="muted text-xs">
          Optional. Map SAML assertion attribute names to user claims (e.g. email → email).
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                aria-label="SAML attribute name"
                placeholder="SAML attribute"
                value={row.key}
                onChange={(e) =>
                  onChange(rows.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)))
                }
              />
              <Input
                aria-label="User claim"
                placeholder="User claim (e.g. email)"
                value={row.value}
                onChange={(e) =>
                  onChange(rows.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Remove attribute"
                onClick={() => onChange(rows.filter((_, i) => i !== idx))}
              >
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type SamlDetailTab = 'general' | 'signon' | 'assignments'

const SAML_DETAIL_TABS: readonly (readonly [SamlDetailTab, string])[] = [
  ['general', 'General & SAML Settings'],
  ['signon', 'Sign On & IdP Metadata'],
  ['assignments', 'Assignments & My Apps'],
]

export function SamlAppDetail({
  app,
  idpData,
  roles,
  users,
  onBack,
  onReload,
  onDelete,
}: {
  app: AdminSAMLApp
  idpData?: AdminSAMLAppsResponse
  roles: Role[]
  users: User[]
  onBack: () => void
  onReload: () => void
  onDelete: () => void
}) {
  const [tab, setTab] = useState<SamlDetailTab>('general')
  const [name, setName] = useState(app.name)
  const [slug, setSlug] = useState(app.slug)
  const [entityId, setEntityId] = useState(app.entityId)
  const [acsUrl, setAcsUrl] = useState(app.acsUrl)
  const [nameIdFormat, setNameIdFormat] = useState(app.nameIdFormat)
  const [accessPolicy, setAccessPolicy] = useState(app.accessPolicy)
  const [allowedRoleIds, setAllowedRoleIds] = useState<string[]>(app.allowedRoleIds ?? [])
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>(app.allowedUserIds ?? [])
  const [signAssertion, setSignAssertion] = useState(app.signAssertion)
  const [signResponse, setSignResponse] = useState(app.signResponse)
  const [enabled, setEnabled] = useState(app.enabled)
  const [alwaysDisplayInUi, setAlwaysDisplayInUi] = useState(app.alwaysDisplayInUi)
  const [launchUrl, setLaunchUrl] = useState(app.launchUrl ?? '')
  const [logoUrl, setLogoUrl] = useState(app.logoUrl ?? '')
  const [description, setDescription] = useState(app.description ?? '')
  const [attrRows, setAttrRows] = useState<AttrRow[]>(() =>
    Object.entries(app.attributeMapping ?? {}).map(([key, value]) => ({ key, value })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function toggleId(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((item) => item !== id) : [...list, id])
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const attributeMapping: Record<string, string> = {}
    for (const row of attrRows) {
      const k = row.key.trim()
      const v = row.value.trim()
      if (k && v) attributeMapping[k] = v
    }

    const body: SAMLAppInput = {
      name: name.trim(),
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      entityId: entityId.trim(),
      acsUrl: acsUrl.trim(),
      nameIdFormat,
      attributeMapping,
      signAssertion,
      signResponse,
      enabled,
      accessPolicy,
      allowedRoleIds: accessPolicy === 'assigned_roles' ? allowedRoleIds : [],
      allowedUserIds: accessPolicy === 'assigned_users' ? allowedUserIds : [],
      alwaysDisplayInUi,
      ...(launchUrl.trim() ? { launchUrl: launchUrl.trim() } : {}),
      ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
    }

    setBusy(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(
        api.PUT('/api/v1/admin/saml-apps/{id}', {
          params: { path: { id: app.id } },
          body,
        }),
      )
      setSaved(true)
      onReload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update SAML application.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft size={14} /> Applications
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{app.name}</h2>
              <Badge variant="default">SAML 2.0</Badge>
              <Badge variant={app.enabled ? 'success' : 'secondary'}>
                {app.enabled ? 'Enabled' : 'Disabled'}
              </Badge>
              {app.alwaysDisplayInUi && <Badge variant="secondary">My Apps</Badge>}
            </div>
            <code className="muted text-xs">{app.entityId}</code>
          </div>
        </div>
        <Button type="button" variant="destructive" size="sm" onClick={onDelete}>
          <Trash2 size={14} /> Delete
        </Button>
      </div>

      <div className="flex flex-wrap gap-1 border-b" role="tablist" aria-label="SAML application sections">
        {SAML_DETAIL_TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <Alert>{error}</Alert>}
      {saved && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
          SAML application settings saved.
        </div>
      )}

      {tab === 'general' && (
        <form onSubmit={(e) => void save(e)}>
          <Card className="stack p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="App name">
                <Input required value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Slug">
                <Input value={slug} onChange={(e) => setSlug(e.target.value)} />
              </Field>
            </div>
            <Field label="Description">
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Production AWS SSO access"
              />
            </Field>
            <Field label="Audience URI (SP Entity ID)">
              <Input required value={entityId} onChange={(e) => setEntityId(e.target.value)} />
            </Field>
            <Field label="Single sign-on URL (ACS URL)">
              <Input required type="url" value={acsUrl} onChange={(e) => setAcsUrl(e.target.value)} />
            </Field>
            <Field label="Name ID format">
              <Select value={nameIdFormat} onChange={(e) => setNameIdFormat(e.target.value)}>
                {NAME_ID_FORMATS.map((fmt) => (
                  <option key={fmt.value} value={fmt.value}>
                    {fmt.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={signAssertion}
                  onChange={(e) => setSignAssertion(e.target.checked)}
                />
                <span>Sign Assertion</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={signResponse}
                  onChange={(e) => setSignResponse(e.target.checked)}
                />
                <span>Sign Response</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span>Enabled</span>
              </label>
            </div>
            <SamlAttributeEditor rows={attrRows} onChange={setAttrRows} />
            <div className="actions">
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </Card>
        </form>
      )}

      {tab === 'signon' && (
        <div className="stack">
          <Card className="stack p-5">
            <div>
              <h3 className="font-semibold">Application Sign-On URLs</h3>
              <p className="muted text-sm">
                Use the IdP-Initiated SSO URL to launch this application directly from Klock.id.
              </p>
            </div>
            <MetadataRow label="IdP-Initiated SSO URL" value={app.idpInitUrl} href={app.idpInitUrl} />
            <div className="grid gap-3 sm:grid-cols-2">
              <MetadataRow label="SP Entity ID (Audience URI)" value={app.entityId} />
              <MetadataRow label="ACS URL" value={app.acsUrl} />
            </div>
          </Card>
          <SamlAssertionPreviewCard app={app} users={users} />
          {idpData && <IdpMetadataCard data={idpData} />}
        </div>
      )}

      {tab === 'assignments' && (
        <form onSubmit={(e) => void save(e)}>
          <Card className="stack p-5">
            <Field label="Access Policy">
              <Select value={accessPolicy} onChange={(e) => setAccessPolicy(e.target.value)}>
                {ACCESS_POLICIES.map((policy) => (
                  <option key={policy.value} value={policy.value}>
                    {policy.label}
                  </option>
                ))}
              </Select>
            </Field>
            {accessPolicy === 'assigned_roles' && (
              <Field label="Allowed roles">
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                  {roles.length === 0 ? (
                    <span className="muted">No roles available.</span>
                  ) : (
                    roles.map((role) => (
                      <label key={role.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={allowedRoleIds.includes(role.id)}
                          onChange={() => toggleId(allowedRoleIds, role.id, setAllowedRoleIds)}
                        />
                        <span>{role.name}</span>
                      </label>
                    ))
                  )}
                </div>
              </Field>
            )}
            {accessPolicy === 'assigned_users' && (
              <Field label="Allowed users">
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2.5 text-sm">
                  {users.length === 0 ? (
                    <span className="muted">No users available.</span>
                  ) : (
                    users.map((user) => (
                      <label key={user.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={allowedUserIds.includes(user.id)}
                          onChange={() => toggleId(allowedUserIds, user.id, setAllowedUserIds)}
                        />
                        <span className="truncate">{user.email}</span>
                      </label>
                    ))
                  )}
                </div>
              </Field>
            )}
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={alwaysDisplayInUi}
                onChange={(e) => setAlwaysDisplayInUi(e.target.checked)}
              />
              <span>Always display in My Apps launcher</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Launch URL" hint="Optional override for My Apps launcher.">
                <Input
                  type="url"
                  value={launchUrl}
                  onChange={(e) => setLaunchUrl(e.target.value)}
                  placeholder="https://app.example.com"
                />
              </Field>
              <Field label="Logo URL" hint="Optional icon URL for My Apps.">
                <Input
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://app.example.com/icon.png"
                />
              </Field>
            </div>
            <div className="actions">
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save assignments & My Apps'}
              </Button>
            </div>
          </Card>
        </form>
      )}
    </div>
  )
}

function SamlAssertionPreviewCard({ app, users }: { app: AdminSAMLApp; users: User[] }) {
  const [userId, setUserId] = useState(() => users[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<SamlAssertionPreviewResponse>()
  const [copiedXml, setCopiedXml] = useState(false)

  useEffect(() => {
    if (!userId && users.length > 0) {
      setUserId(users[0].id)
    }
  }, [userId, users])

  async function runPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!userId || busy) return
    setBusy(true)
    setError('')
    try {
      const preview = await unwrap(
        api.POST('/api/v1/admin/saml-apps/{id}/preview-assertion', {
          params: { path: { id: app.id } },
          body: { userId },
        }),
      )
      setResult(preview)
    } catch (cause) {
      setResult(undefined)
      setError(cause instanceof Error ? cause.message : 'Could not generate SAML assertion preview.')
    } finally {
      setBusy(false)
    }
  }

  async function copyXml() {
    if (!result?.assertionXml) return
    try {
      await navigator.clipboard.writeText(result.assertionXml)
      setCopiedXml(true)
      window.setTimeout(() => setCopiedXml(false), 1800)
    } catch {
      setCopiedXml(false)
    }
  }

  const attributeRows = result
    ? Object.entries(result.attributes ?? {}).sort(([a], [b]) => a.localeCompare(b))
    : []

  return (
    <Card className="stack p-5">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Code2 size={16} /> Preview SAML Assertion
        </h3>
        <p className="muted mt-0.5 text-sm">
          Evaluate access policy, NameID formatting, and attribute statements for a tenant user and
          inspect the unsigned SAML 2.0 assertion XML.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void runPreview(e)}>
        <div className="min-w-60 flex-1">
          <Field label="Tenant user">
            <Select
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              disabled={users.length === 0 || busy}
              required
            >
              {users.length === 0 ? (
                <option value="">No users in tenant</option>
              ) : (
                users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.email}
                    {user.status !== 'active' ? ` [${user.status}]` : ''}
                  </option>
                ))
              )}
            </Select>
          </Field>
        </div>
        <Button type="submit" disabled={busy || !userId}>
          {busy ? 'Generating…' : 'Preview assertion'}
        </Button>
      </form>

      {error && <Alert>{error}</Alert>}

      {result && (
        <div className="stack gap-4 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Access decision:</span>
            <Badge variant={result.allowed ? 'success' : 'destructive'}>
              {result.allowed ? 'Allowed' : 'Denied'}
            </Badge>
            {!result.allowed && result.denyReason && (
              <span className="text-xs text-destructive">{result.denyReason}</span>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="grid min-w-0 gap-1 rounded-lg border bg-card p-3">
              <span className="muted text-xs">NameID</span>
              <code className="break-all text-xs font-medium">{result.nameId}</code>
            </div>
            <div className="grid min-w-0 gap-1 rounded-lg border bg-card p-3">
              <span className="muted text-xs">NameID Format</span>
              <code className="break-all text-xs">{result.nameIdFormat}</code>
            </div>
          </div>

          <div className="grid gap-2">
            <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Attribute Statements
            </h4>
            {attributeRows.length === 0 ? (
              <p className="muted text-xs">
                No attribute statements were produced for this user and application configuration.
              </p>
            ) : (
              <div className="table-scroll rounded-lg border bg-card">
                <table>
                  <thead>
                    <tr>
                      <th>Attribute</th>
                      <th>Values</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attributeRows.map(([attrName, values]) => (
                      <tr key={attrName}>
                        <td>
                          <code className="text-xs font-medium">{attrName}</code>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            {values.length === 0 ? (
                              <span className="muted">—</span>
                            ) : (
                              values.map((val, idx) => (
                                <Badge key={`${attrName}-${idx}`} variant="secondary">
                                  <code>{val}</code>
                                </Badge>
                              ))
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                &lt;saml:Assertion&gt; XML
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void copyXml()}>
                {copiedXml ? <Check size={14} /> : <Copy size={14} />}
                {copiedXml ? 'Copied XML' : 'Copy XML'}
              </Button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-lg border bg-card p-3.5 font-mono text-xs leading-5 select-all">
              <code>{result.assertionXml}</code>
            </pre>
          </div>
        </div>
      )}
    </Card>
  )
}
