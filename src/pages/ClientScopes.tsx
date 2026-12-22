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
  Select,
  cn,
} from '../components/ui'

type ClientScope = components['schemas']['AdminClientScope']
type ClientScopeInput = components['schemas']['ClientScopeInput']
type ClaimMapper = components['schemas']['ClientScopeClaimMapper']
type AssignedType = ClientScopeInput['assignedType']
type AssignedFilter = 'all' | AssignedType
type Editor = { mode: 'create' } | { mode: 'edit' | 'delete'; scope: ClientScope }

const ASSIGNED_TYPE_LABELS: Record<AssignedType, string> = {
  default: 'Default',
  optional: 'Optional',
  none: 'None',
}

const ASSIGNED_TYPE_VARIANTS: Record<AssignedType, 'default' | 'secondary'> = {
  default: 'default',
  optional: 'secondary',
  none: 'secondary',
}

function protocolLabel(protocol: ClientScope['protocol']) {
  return protocol === 'openid-connect' ? 'OpenID Connect' : protocol
}

function emptyClaimMapper(): ClaimMapper {
  return {
    claim: '',
    source: '',
    addToIdToken: true,
    addToAccessToken: false,
    addToUserinfo: true,
  }
}

export function ClientScopes() {
  const { data, error, loading, reload } = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/client-scopes')),
  )
  const [editor, setEditor] = useState<Editor>()
  const [query, setQuery] = useState('')
  const [assignedFilter, setAssignedFilter] = useState<AssignedFilter>('all')

  const filter = query.trim().toLowerCase()
  const scopes = data?.filter((scope) => {
    if (assignedFilter !== 'all' && scope.assignedType !== assignedFilter) return false
    if (!filter) return true
    return (
      scope.name.toLowerCase().includes(filter) ||
      scope.description.toLowerCase().includes(filter) ||
      scope.claims.some(
        (mapper) =>
          mapper.claim.toLowerCase().includes(filter) ||
          mapper.source.toLowerCase().includes(filter),
      )
    )
  })

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Input
            type="search"
            className="max-w-sm"
            aria-label="Search client scopes"
            placeholder="Search scopes, descriptions, or claims"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select
            className="w-44"
            aria-label="Filter by assigned type"
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value as AssignedFilter)}
          >
            <option value="all">Assigned type: All</option>
            <option value="default">Assigned type: Default</option>
            <option value="optional">Assigned type: Optional</option>
            <option value="none">Assigned type: None</option>
          </Select>
        </div>
        <Button onClick={() => setEditor({ mode: 'create' })}>
          <Plus size={16} /> Create client scope
        </Button>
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

      {scopes && (
        <Card>
          {scopes.length === 0 ? (
            <Empty
              title={
                filter || assignedFilter !== 'all'
                  ? 'No matching client scopes'
                  : 'No client scopes yet'
              }
              description={
                filter || assignedFilter !== 'all'
                  ? 'Try adjusting your search or assigned type filter.'
                  : 'Create a client scope to map custom claims into tokens and userinfo.'
              }
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Assigned type</th>
                    <th>Protocol</th>
                    <th>Description</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {scopes.map((scope) => (
                    <tr key={scope.id}>
                      <td>
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="font-medium">{scope.name}</code>
                          {scope.builtIn && <Badge variant="secondary">Built-in</Badge>}
                          {scope.claims.length > 0 && (
                            <span className="muted">
                              {scope.claims.length}{' '}
                              {scope.claims.length === 1 ? 'mapper' : 'mappers'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Badge variant={ASSIGNED_TYPE_VARIANTS[scope.assignedType]}>
                          {ASSIGNED_TYPE_LABELS[scope.assignedType]}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap text-sm">{protocolLabel(scope.protocol)}</td>
                      <td className="muted max-w-md whitespace-normal break-words">
                        {scope.description || '—'}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditor({ mode: 'edit', scope })}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={scope.builtIn}
                            title={
                              scope.builtIn ? 'Built-in scopes cannot be deleted.' : undefined
                            }
                            onClick={() => setEditor({ mode: 'delete', scope })}
                          >
                            Delete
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

      {editor && (
        <ClientScopeEditor
          editor={editor}
          close={() => setEditor(undefined)}
          reload={reload}
        />
      )}
    </div>
  )
}

function ScopeSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string
  label: string
  hint?: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border bg-muted/20 px-3 py-2.5">
      <div className="grid gap-0.5 text-sm">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && <span className="muted">{hint}</span>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="inline-flex h-7 w-fit shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span
          className={cn(
            'relative h-5 w-9 shrink-0 rounded-full transition-colors',
            checked ? 'bg-primary' : 'bg-muted-foreground/40',
          )}
        >
          <span
            className={cn(
              'absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform',
              checked && 'translate-x-4',
            )}
          />
        </span>
      </button>
    </div>
  )
}

function ClientScopeEditor({
  editor,
  close,
  reload,
}: {
  editor: Editor
  close: () => void
  reload: () => void
}) {
  const existing = editor.mode === 'create' ? undefined : editor.scope
  const deleting = editor.mode === 'delete'
  const title = deleting
    ? 'Delete client scope'
    : existing
      ? 'Edit client scope'
      : 'Create client scope'

  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [protocol, setProtocol] = useState<ClientScopeInput['protocol']>(
    existing?.protocol ?? 'openid-connect',
  )
  const [assignedType, setAssignedType] = useState<AssignedType>(
    existing?.assignedType ?? 'optional',
  )
  const [includeInTokenScope, setIncludeInTokenScope] = useState(
    existing?.includeInTokenScope ?? true,
  )
  const [displayOnConsentScreen, setDisplayOnConsentScreen] = useState(
    existing?.displayOnConsentScreen ?? true,
  )
  const [consentScreenText, setConsentScreenText] = useState(existing?.consentScreenText ?? '')
  const [claims, setClaims] = useState<ClaimMapper[]>(() =>
    existing?.claims?.length ? existing.claims.map((c) => ({ ...c })) : [],
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function updateClaim(index: number, patch: Partial<ClaimMapper>) {
    setClaims((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  function removeClaim(index: number) {
    setClaims((prev) => prev.filter((_, idx) => idx !== index))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return

    if (deleting && existing) {
      setSaving(true)
      setError('')
      try {
        await unwrap(
          api.DELETE('/api/v1/admin/client-scopes/{id}', {
            params: { path: { id: existing.id } },
          }),
        )
        reload()
        close()
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setSaving(false)
      }
      return
    }

    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Enter a client scope name.')
      return
    }
    if (/\s/.test(trimmedName)) {
      setError('Client scope name cannot contain whitespace.')
      return
    }

    const cleanedClaims: ClaimMapper[] = []
    for (let i = 0; i < claims.length; i += 1) {
      const row = claims[i]
      const claim = row.claim.trim()
      const source = row.source.trim()
      if (!claim && !source) continue
      if (!claim || !source) {
        setError(`Claim mapper #${i + 1} requires both a claim name and a source.`)
        return
      }
      cleanedClaims.push({
        claim,
        source,
        addToIdToken: row.addToIdToken,
        addToAccessToken: row.addToAccessToken,
        addToUserinfo: row.addToUserinfo,
      })
    }

    const body: ClientScopeInput = {
      name: existing?.builtIn ? existing.name : trimmedName,
      description: description.trim(),
      protocol,
      assignedType,
      includeInTokenScope,
      displayOnConsentScreen,
      consentScreenText: consentScreenText.trim(),
      claims: cleanedClaims,
    }

    setSaving(true)
    setError('')
    try {
      if (existing) {
        await unwrap(
          api.PUT('/api/v1/admin/client-scopes/{id}', {
            params: { path: { id: existing.id } },
            body,
          }),
        )
      } else {
        await unwrap(api.POST('/api/v1/admin/client-scopes', { body }))
      }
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
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <form onSubmit={save}>
        <fieldset className="stack min-w-0" disabled={saving}>
          {deleting ? (
            <p>
              Delete client scope <code>{existing?.name}</code>? Clients referencing it will no
              longer receive its mapped claims.
            </p>
          ) : (
            <>
              <Field
                label="Name"
                hint={
                  existing?.builtIn
                    ? 'Built-in scope names cannot be changed.'
                    : 'Space-free OAuth/OIDC scope identifier (e.g. department).'
                }
              >
                <Input
                  name="name"
                  required
                  disabled={!!existing?.builtIn}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="department"
                />
              </Field>

              <Field label="Description">
                <Input
                  name="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Include user department and team claims"
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Protocol">
                  <Select
                    name="protocol"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as ClientScopeInput['protocol'])}
                  >
                    <option value="openid-connect">OpenID Connect (openid-connect)</option>
                  </Select>
                </Field>

                <Field label="Default assigned type">
                  <Select
                    name="assignedType"
                    value={assignedType}
                    onChange={(e) => setAssignedType(e.target.value as AssignedType)}
                  >
                    <option value="default">Default</option>
                    <option value="optional">Optional</option>
                    <option value="none">None</option>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-2">
                <ScopeSwitch
                  id="scope-include-in-token"
                  label="Include in token scope"
                  hint="Include this scope name in the OAuth token scope claim."
                  checked={includeInTokenScope}
                  onChange={setIncludeInTokenScope}
                />
                <ScopeSwitch
                  id="scope-display-consent"
                  label="Display on consent screen"
                  hint="Show this scope to end users when consent is required."
                  checked={displayOnConsentScreen}
                  onChange={setDisplayOnConsentScreen}
                />
              </div>

              <Field label="Consent screen text">
                <Input
                  name="consentScreenText"
                  value={consentScreenText}
                  onChange={(e) => setConsentScreenText(e.target.value)}
                  placeholder="View your department and team membership"
                />
              </Field>

              <div className="grid gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">Claim mappers</div>
                    <p className="muted">
                      Map user or session attributes (e.g. <code>public_metadata.department</code>,{' '}
                      <code>user.email</code>, <code>user.roles</code>, <code>session.org_id</code>)
                      to token claims.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setClaims((prev) => [...prev, emptyClaimMapper()])}
                  >
                    <Plus size={14} /> Add claim mapper
                  </Button>
                </div>

                {claims.length === 0 ? (
                  <p className="muted rounded-lg border border-dashed px-3 py-3 text-center">
                    No claim mappers configured for this scope.
                  </p>
                ) : (
                  <div className="grid gap-2.5">
                    {claims.map((mapper, index) => (
                      <div
                        key={index}
                        className="grid gap-2 rounded-lg border bg-muted/20 p-3"
                      >
                        <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_auto] sm:items-end">
                          <Field label="Claim">
                            <Input
                              value={mapper.claim}
                              onChange={(e) => updateClaim(index, { claim: e.target.value })}
                              placeholder="department"
                            />
                          </Field>
                          <Field label="Source">
                            <Input
                              value={mapper.source}
                              onChange={(e) => updateClaim(index, { source: e.target.value })}
                              placeholder="public_metadata.department"
                            />
                          </Field>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove claim mapper ${index + 1}`}
                            onClick={() => removeClaim(index)}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs">
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={mapper.addToIdToken}
                              onChange={(e) =>
                                updateClaim(index, { addToIdToken: e.target.checked })
                              }
                            />
                            ID token
                          </label>
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={mapper.addToAccessToken}
                              onChange={(e) =>
                                updateClaim(index, { addToAccessToken: e.target.checked })
                              }
                            />
                            Access token
                          </label>
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={mapper.addToUserinfo}
                              onChange={(e) =>
                                updateClaim(index, { addToUserinfo: e.target.checked })
                              }
                            />
                            Userinfo
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant={deleting ? 'destructive' : 'default'}>
              {saving ? 'Saving…' : existing && !deleting ? 'Save changes' : title}
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}
