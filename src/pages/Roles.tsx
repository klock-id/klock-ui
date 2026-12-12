import { useState, type FormEvent } from 'react'
import { LockKeyhole, Plus } from 'lucide-react'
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

type Role = components['schemas']['AdminRole']
type Editor = { mode: 'create' } | { mode: 'edit' | 'delete'; role: Role }

export function Roles() {
  const { data, error, loading, reload } = useLoad(() => unwrap(api.GET('/api/v1/admin/roles')))
  const [editor, setEditor] = useState<Editor>()
  const [query, setQuery] = useState('')
  const filter = query.trim().toLowerCase()
  const roles = data?.filter(
    (role) =>
      role.name.toLowerCase().includes(filter) ||
      role.permissions.some((p) => p.toLowerCase().includes(filter)),
  )

  return (
    <div className="stack">
      <div className="toolbar">
        <Input
          type="search"
          className="max-w-sm"
          aria-label="Search roles"
          placeholder="Search roles or permissions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button onClick={() => setEditor({ mode: 'create' })}>
          <Plus size={16} /> Create role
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
      {roles && (
        <Card>
          {roles.length === 0 ? (
            <Empty
              title={filter ? 'No matching roles' : 'No roles yet'}
              description={
                filter
                  ? 'Try another name or permission.'
                  : 'Create a role to start granting permissions.'
              }
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Role</th>
                    <th>Permissions</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((role) => (
                    <tr key={role.id}>
                      <td>
                        <div className="font-medium">{role.name}</div>
                        {role.description && (
                          <div className="muted mt-1 max-w-sm whitespace-normal break-words">
                            {role.description}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          {role.permissions.length === 0 && (
                            <span className="muted">No permissions</span>
                          )}
                          {role.permissions.map((p) => (
                            <Badge key={p} variant="secondary">
                              <code>{p}</code>
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td>
                        {role.name === 'Klock administrator' ? (
                          <span className="muted flex items-center justify-end gap-1.5">
                            <LockKeyhole size={14} /> Reserved
                          </span>
                        ) : (
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditor({ mode: 'edit', role })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditor({ mode: 'delete', role })}
                            >
                              Delete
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
      )}
      {editor && <RoleEditor editor={editor} close={() => setEditor(undefined)} reload={reload} />}
    </div>
  )
}

function RoleEditor({
  editor,
  close,
  reload,
}: {
  editor: Editor
  close: () => void
  reload: () => void
}) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const role = editor.mode === 'create' ? undefined : editor.role
  const deleting = editor.mode === 'delete'
  const title = deleting ? 'Delete role' : role ? 'Edit role' : 'Create role'

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      if (editor.mode === 'delete') {
        await unwrap(
          api.DELETE('/api/v1/admin/roles/{id}', { params: { path: { id: editor.role.id } } }),
        )
      } else {
        const fields = new FormData(event.currentTarget)
        const body: components['schemas']['RoleInput'] = {
          name: String(fields.get('name')).trim(),
          description: String(fields.get('description')).trim(),
          permissions: String(fields.get('permissions'))
            .split('\n')
            .map((p) => p.trim())
            .filter(Boolean),
        }
        if (
          body.permissions.includes('klock.admin') &&
          !role?.permissions.includes('klock.admin') &&
          !window.confirm(
            'This grants full tenant administration to everyone assigned this role. Continue?',
          )
        )
          return
        if (role)
          await unwrap(api.PUT('/api/v1/admin/roles/{id}', { params: { path: { id: role.id } }, body }))
        else await unwrap(api.POST('/api/v1/admin/roles', { body }))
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
              Delete <strong>{role?.name}</strong> and remove it from all tenant users? Reassign
              organization members and cancel pending invitations first.
            </p>
          ) : (
            <>
              <Field label="Name">
                <Input name="name" required defaultValue={role?.name} placeholder="Support agent" />
              </Field>
              <Field label="Description">
                <Input
                  name="description"
                  defaultValue={role?.description}
                  placeholder="What this role allows"
                />
              </Field>
              <Field
                label="Permissions"
                hint="One permission per line, without spaces. Roles with klock.admin can only be assigned at the tenant level."
              >
                <Textarea
                  className="font-mono"
                  name="permissions"
                  rows={6}
                  spellCheck={false}
                  defaultValue={role?.permissions.join('\n')}
                  placeholder={'tickets.read\ntickets.reply'}
                />
              </Field>
            </>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="actions">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant={deleting ? 'destructive' : 'default'}>
              {saving ? 'Saving…' : editor.mode === 'edit' ? 'Save changes' : title}
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}
