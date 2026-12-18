import { useState, type FormEvent } from 'react'
import { Download, Pencil, Plus, Trash2 } from 'lucide-react'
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
} from '../components/ui'

type Broker = components['schemas']['Broker']
type Protocol = Broker['protocol']
type Action = { kind: 'save'; broker?: Broker } | { kind: 'delete'; broker: Broker }

const protocols: Record<Protocol, string> = {
  google: 'Google',
  github: 'GitHub',
  oidc: 'OpenID Connect',
  oauth2: 'OAuth 2.0',
  saml: 'SAML 2.0',
}

function BrokerFields({ broker }: { broker?: Broker }) {
  const [protocol, setProtocol] = useState<Protocol>(broker?.protocol ?? 'google')
  const [slug, setSlug] = useState(broker?.slug ?? '')
  const custom = protocol === 'oidc' || protocol === 'oauth2'
  return (
    <>
      <Field label="Provider">
        <Select
          name="protocol"
          value={protocol}
          disabled={!!broker}
          onChange={(e) => setProtocol(e.target.value as Protocol)}
        >
          {Object.entries(protocols).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Connection slug"
        hint="A permanent identifier. Use letters, numbers, underscores or hyphens."
      >
        <Input
          name="slug"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          readOnly={!!broker}
          required
          pattern="[A-Za-z0-9_\-]{1,64}"
          maxLength={64}
          placeholder="work"
        />
      </Field>
      <Field
        label="Verified email domains (optional)"
        hint="Comma- or space-separated domains routed to this provider during pre-auth discovery (e.g. acmecorp.com)."
      >
        <Input
          name="emailDomains"
          defaultValue={broker?.emailDomains?.join(', ') ?? ''}
          placeholder="acmecorp.com"
          spellCheck={false}
        />
      </Field>
      {protocol === 'saml' ? (
        <>
          <Field
            label="IdP metadata XML"
            hint="Upload your identity provider’s XML file with a signing certificate and an HTTPS Redirect SSO endpoint."
          >
            <Input
              name="metadata"
              required
              type="file"
              accept=".xml,text/xml,application/xml,application/samlmetadata+xml"
            />
          </Field>
          <p className="muted">
            {broker
              ? 'Replace metadata for this same IdP entity. The service provider key and certificate will stay the same.'
              : 'A service provider key and certificate will be generated. Download the SP metadata after saving to finish setup at your identity provider.'}
          </p>
        </>
      ) : (
        <div key={protocol} className="stack">
          <p className="muted">
            Register your tenant issuer URL followed by{' '}
            <code className="break-all">/auth/broker/{slug || '{slug}'}/callback</code> as the callback
            URL.
          </p>
          <Field label="Client ID">
            <Input name="clientId" defaultValue={broker?.clientId} required readOnly={!!broker} />
          </Field>
          <Field
            label="Client secret"
            hint={
              broker
                ? 'Leave blank to keep the stored secret.'
                : 'The secret will not be displayed again.'
            }
          >
            <Input name="clientSecret" type="password" autoComplete="new-password" required={!broker} />
          </Field>
          {custom && (
            <>
              {protocol === 'oidc' && (
                <Field label="Issuer URL">
                  <Input
                    name="issuer"
                    type="url"
                    defaultValue={broker?.issuer}
                    readOnly={!!broker}
                    required
                  />
                </Field>
              )}
              <Field label="Authorization URL">
                <Input
                  name="authorizationUrl"
                  type="url"
                  defaultValue={broker?.authorizationUrl}
                  readOnly={!!broker}
                  required
                />
              </Field>
              <Field label="Token URL">
                <Input
                  name="tokenUrl"
                  type="url"
                  defaultValue={broker?.tokenUrl}
                  readOnly={!!broker}
                  required
                />
              </Field>
              {protocol === 'oidc' && (
                <Field label="JWKS URL">
                  <Input
                    name="jwksUrl"
                    type="url"
                    defaultValue={broker?.jwksUrl}
                    readOnly={!!broker}
                    required
                  />
                </Field>
              )}
              <Field label={protocol === 'oauth2' ? 'User info URL' : 'User info URL (optional)'}>
                <Input
                  name="userInfoUrl"
                  type="url"
                  defaultValue={broker?.userInfoUrl}
                  required={protocol === 'oauth2'}
                  readOnly={!!broker}
                />
              </Field>
            </>
          )}
          <Field
            label="Requested scopes"
            hint={
              protocol === 'github'
                ? 'GitHub email verification requires user:email, which is always included.'
                : 'Separate scope names with spaces.'
            }
          >
            <Input
              name="scopes"
              defaultValue={
                broker?.scopes?.join(' ') ??
                (protocol === 'github'
                  ? 'user:email'
                  : protocol === 'oauth2'
                    ? ''
                    : 'openid email profile')
              }
            />
          </Field>
        </div>
      )}
    </>
  )
}

export function Brokers() {
  const { data, loading, error, reload } = useLoad(() => unwrap(api.GET('/api/v1/admin/brokers')))
  const [action, setAction] = useState<Action>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  function open(next?: Action) {
    if (busy) return
    setFailure('')
    setAction(next)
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
        const protocol = action.broker?.protocol ?? (text('protocol') as Protocol)
        const slug = text('slug')
        if (!action.broker && data?.some((item) => item.slug === slug))
          throw new Error('This slug is already in use. Edit that provider or choose another slug.')
        const emailDomains = text('emailDomains')
          .split(/[\s,]+/)
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean)
        const body: Broker = { protocol, slug, emailDomains }
        if (protocol === 'saml') {
          const file = form.get('metadata')
          if (!(file instanceof File) || !file.size) throw new Error('Select a non-empty XML file.')
          body.idpMetadataXml = await file.text()
        } else {
          const secret = form.get('clientSecret')
          if (typeof secret === 'string' && secret) body.clientSecret = secret
          body.clientId = text('clientId')
          body.scopes = text('scopes').split(/\s+/).filter(Boolean)
          if (protocol === 'oidc' || protocol === 'oauth2') {
            body.authorizationUrl = text('authorizationUrl')
            body.tokenUrl = text('tokenUrl')
            body.userInfoUrl = text('userInfoUrl') || undefined
            if (protocol === 'oidc') {
              body.issuer = text('issuer')
              body.jwksUrl = text('jwksUrl')
            }
          }
        }
        await unwrap(
          api.PUT('/api/v1/admin/brokers/{brokerSlug}', {
            params: { path: { brokerSlug: slug } },
            body,
          }),
        )
      }
      setAction(undefined)
      reload()
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'Could not save the provider.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <h2 className="font-semibold">Identity providers</h2>
        <Button onClick={() => open({ kind: 'save' })} disabled={loading || !!error}>
          <Plus />
          Add provider
        </Button>
      </div>
      <Card>
        {error ? (
          <Alert>{error}</Alert>
        ) : loading ? (
          <Loading />
        ) : !data?.length ? (
          <Empty
            title="No identity providers"
            description="Connect Google, GitHub, an OpenID Connect or OAuth provider, or a SAML identity provider."
          />
        ) : (
          <div className="table-scroll">
            <table>
                <thead>
                  <tr>
                    <th>Connection</th>
                    <th>Provider</th>
                    <th>Email domains</th>
                    <th>Configuration</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((broker) => (
                    <tr key={broker.slug}>
                      <td>
                        <div className="font-medium">{broker.slug}</div>
                        {broker.issuer && <div className="muted">{broker.issuer}</div>}
                      </td>
                      <td>
                        <Badge variant="secondary">{protocols[broker.protocol]}</Badge>
                      </td>
                      <td>
                        {broker.emailDomains?.length ? (
                          <div className="flex flex-wrap gap-1">
                            {broker.emailDomains.map((domain) => (
                              <Badge key={domain} variant="default">
                                {domain}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {broker.protocol === 'saml' ? (
                          <div className="grid gap-1">
                            <a
                              className="link inline-flex items-center gap-1.5"
                              href={`${tenantBase}/saml/${encodeURIComponent(broker.slug)}/metadata`}
                              download={`${broker.slug}-sp.xml`}
                            >
                              <Download size={15} />
                              Download SP metadata
                            </a>
                            <code className="muted break-all">
                              ACS: {location.origin}{tenantBase}/saml/{broker.slug}/acs
                            </code>
                          </div>
                        ) : (
                          <code className="block max-w-xs whitespace-normal break-all">
                            {broker.clientId}
                          </code>
                        )}
                      </td>
                    <td>
                      <div className="flex gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${broker.slug}`}
                          title="Edit provider"
                          onClick={() => open({ kind: 'save', broker })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${broker.slug}`}
                          title="Delete provider"
                          onClick={() => open({ kind: 'delete', broker })}
                        >
                          <Trash2 />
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
      {action && (
        <Dialog
          open
          onOpenChange={(value) => {
            if (!value) open()
          }}
          title={
            action.kind === 'delete'
              ? 'Delete provider'
              : action.broker
                ? 'Edit provider'
                : 'Add provider'
          }
        >
          <form className="stack" onSubmit={submit}>
            {action.kind === 'delete' ? (
              <p>
                Delete <strong>{action.broker.slug}</strong>? Users will no longer be able to sign in
                through this connection. Slugs with linked identities cannot be reused.
              </p>
            ) : (
              <BrokerFields broker={action.broker} />
            )}
            {failure && <Alert>{failure}</Alert>}
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => open()} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy}
                variant={action.kind === 'delete' ? 'destructive' : 'default'}
              >
                {busy ? 'Saving…' : action.kind === 'delete' ? 'Delete provider' : 'Save provider'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
