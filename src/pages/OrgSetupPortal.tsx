import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Fingerprint,
  Globe,
  KeyRound,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { api, unwrap } from '../api/client'
import type { components } from '../api/schema'
import {
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  Field,
  Input,
  Loading,
  Secret,
  Select,
  cn,
} from '../components/ui'

type OrgSetupSession = components['schemas']['OrgSetupSession']
type Broker = components['schemas']['Broker']
type DomainVerification = components['schemas']['DomainVerification']

type SetupStep = 'sso' | 'domains' | 'scim'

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

function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg className="size-7 shrink-0" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path
          d="M16 4a12 12 0 1 1-8.485 3.515"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          className="text-brand"
        />
        <circle cx="16" cy="14" r="3.2" fill="currentColor" className="text-brand" />
        <path
          d="M16 17v6M16 20h3"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="text-brand"
        />
      </svg>
      <span className="font-semibold tracking-[-0.02em] text-lg">Klock.id</span>
    </span>
  )
}

export function OrgSetupPortal({ token }: { token: string }) {
  const [session, setSession] = useState<OrgSetupSession>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [step, setStep] = useState<SetupStep>('sso')
  const [secret, setSecret] = useState('')

  const loadSession = useCallback(async () => {
    if (!token) {
      setLoading(false)
      setError('No setup token found in this URL. Request a new self-service setup link from your administrator.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await unwrap(
        api.GET('/api/v1/org-setup/session', {
          headers: { 'X-Klock-Setup-Token': token },
        }),
      )
      setSession(data)
      if (!data.allowedScopes.includes('sso')) {
        if (data.allowedScopes.includes('domains')) setStep('domains')
        else if (data.allowedScopes.includes('scim')) setStep('scim')
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'This setup link is invalid, expired, or has been revoked.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadSession()
  }, [loadSession])

  useEffect(() => {
    if (session?.organization.name) {
      document.title = `${session.organization.name} · IT Setup · Klock.id`
    } else {
      document.title = 'Organization Setup · Klock.id'
    }
  }, [session?.organization.name])

  if (loading && !session) {
    return (
      <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
        <div className="w-full max-w-md text-center">
          <div className="mb-6 flex justify-center">
            <BrandMark />
          </div>
          <Card className="p-8">
            <Loading />
          </Card>
        </div>
      </main>
    )
  }

  if (error && !session) {
    return (
      <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
        <div className="w-full max-w-md">
          <div className="mb-6 flex justify-center">
            <BrandMark />
          </div>
          <Card className="stack p-7">
            <h1>Setup link unavailable</h1>
            <Alert>{error}</Alert>
            <p className="muted text-sm">
              Self-service setup links expire automatically or can be revoked by an organization
              administrator. Ask your contact for a fresh link.
            </p>
            {token && (
              <Button variant="outline" onClick={() => void loadSession()}>
                <RefreshCw size={15} /> Try again
              </Button>
            )}
          </Card>
          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <LockKeyhole size={13} /> Protected by Klock.id
          </p>
        </div>
      </main>
    )
  }

  if (!session) return null

  const scopes = new Set(session.allowedScopes)
  const ssoDone = session.brokers.length > 0
  const domainsDone = session.brokers.some((b) => (b.emailDomains?.length ?? 0) > 0)
  const scimDone = session.scimTokens.some((t) => !t.revokedAt)

  const steps: {
    key: SetupStep
    num: number
    title: string
    icon: typeof ShieldCheck
    allowed: boolean
    done: boolean
  }[] = [
    {
      key: 'sso',
      num: 1,
      title: 'Single Sign-On',
      icon: ShieldCheck,
      allowed: scopes.has('sso'),
      done: ssoDone,
    },
    {
      key: 'domains',
      num: 2,
      title: 'Domain Verification',
      icon: Globe,
      allowed: scopes.has('domains'),
      done: domainsDone,
    },
    {
      key: 'scim',
      num: 3,
      title: 'Directory Sync (SCIM)',
      icon: Fingerprint,
      allowed: scopes.has('scim'),
      done: scimDone,
    },
  ]

  return (
    <div className="min-h-dvh bg-muted/30">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 md:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark />
            <span className="hidden h-5 w-px bg-border sm:block" />
            <div className="hidden min-w-0 sm:block">
              <div className="truncate text-sm font-medium">{session.organization.name}</div>
              <div className="muted truncate font-mono text-xs">{session.organization.slug}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant="secondary">Self-Service IT Setup</Badge>
            <span className="hidden text-xs text-muted-foreground md:inline">
              Expires {new Date(session.expiresAt).toLocaleDateString()}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 md:px-6">
        <div className="mb-6">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {session.organization.name}
          </p>
          <h1 className="mt-1">Connect your identity provider</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Complete the steps below to configure enterprise SSO, verify email domains, and enable
            automated SCIM provisioning.
          </p>
        </div>

        <nav
          aria-label="Setup steps"
          className="mb-6 grid gap-3 sm:grid-cols-3"
        >
          {steps.map((item) => {
            const Icon = item.icon
            const active = step === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setStep(item.key)}
                className={cn(
                  'flex items-center gap-3 rounded-xl border bg-card p-4 text-left transition-colors',
                  active ? 'border-primary ring-2 ring-primary/15' : 'hover:bg-muted/50',
                  !item.allowed && 'opacity-65',
                )}
              >
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold',
                    item.done
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                  )}
                >
                  {item.done ? <Check size={15} /> : item.num}
                </span>
                <span className="min-w-0 grow">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Icon size={14} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{item.title}</span>
                  </span>
                  <span className="muted block text-xs">
                    {!item.allowed ? 'Not enabled on link' : item.done ? 'Configured' : 'Pending'}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        {step === 'sso' && (
          <SsoSetupStep
            token={token}
            session={session}
            allowed={scopes.has('sso')}
            onReload={loadSession}
            onNext={() => setStep('domains')}
          />
        )}
        {step === 'domains' && (
          <DomainSetupStep
            token={token}
            session={session}
            allowed={scopes.has('domains')}
            onReload={loadSession}
            onPrev={() => setStep('sso')}
            onNext={() => setStep('scim')}
          />
        )}
        {step === 'scim' && (
          <ScimSetupStep
            token={token}
            session={session}
            allowed={scopes.has('scim')}
            onReload={loadSession}
            onPrev={() => setStep('domains')}
            showSecret={setSecret}
          />
        )}

        <p className="mt-8 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <LockKeyhole size={13} /> Protected by Klock.id
        </p>
      </main>

      {secret && <Secret value={secret} onClose={() => setSecret('')} />}
    </div>
  )
}

function SsoSetupStep({
  token,
  session,
  allowed,
  onReload,
  onNext,
}: {
  token: string
  session: OrgSetupSession
  allowed: boolean
  onReload: () => Promise<void>
  onNext: () => void
}) {
  const existing = session.brokers[0]
  const [editing, setEditing] = useState<Broker | undefined>(existing)
  const [protocol, setProtocol] = useState<'saml' | 'oidc'>(
    existing?.protocol === 'oidc' ? 'oidc' : 'saml',
  )
  const [slug, setSlug] = useState(existing?.slug ?? `${session.organization.slug}-sso`)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [savedNotice, setSavedNotice] = useState('')

  function selectBroker(broker?: Broker) {
    setEditing(broker)
    setProtocol(broker?.protocol === 'oidc' ? 'oidc' : 'saml')
    setSlug(broker?.slug ?? `${session.organization.slug}-sso`)
    setFailure('')
    setSavedNotice('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !allowed) return
    setBusy(true)
    setFailure('')
    setSavedNotice('')
    try {
      const form = new FormData(event.currentTarget)
      const text = (name: string) => String(form.get(name) ?? '').trim()
      const targetProtocol = editing?.protocol ?? protocol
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
        organizationId: session.organization.id,
      }

      if (targetProtocol === 'saml') {
        const file = form.get('metadata')
        if (file instanceof File && file.size > 0) {
          body.idpMetadataXml = await file.text()
        } else if (!editing) {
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
        api.PUT('/api/v1/org-setup/sso/{brokerSlug}', {
          headers: { 'X-Klock-Setup-Token': token },
          params: { path: { brokerSlug: targetSlug } },
          body,
        }),
      )
      setSavedNotice(`Saved SSO provider "${targetSlug}".`)
      await onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to save SSO provider')
    } finally {
      setBusy(false)
    }
  }

  const baseIssuer = session.issuerUrl.replace(/\/$/, '')
  const callbackUrl =
    protocol === 'saml'
      ? `${baseIssuer}/saml/sp/${encodeURIComponent(slug || 'sso')}/acs`
      : `${baseIssuer}/auth/broker/${encodeURIComponent(slug || 'sso')}/callback`

  return (
    <div className="stack">
      {!allowed ? (
        <Card className="stack p-6">
          <Alert>
            SSO configuration is not enabled on this setup link. Contact your administrator if you
            need the <code>sso</code> scope.
          </Alert>
          <div className="actions">
            <Button onClick={onNext}>Continue to Domains</Button>
          </div>
        </Card>
      ) : (
        <>
          {session.brokers.length > 0 && (
            <Card className="stack p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Configured SSO providers ({session.brokers.length})</h2>
                <Button size="sm" variant="outline" onClick={() => selectBroker(undefined)}>
                  <Plus size={14} /> New provider
                </Button>
              </div>
              <div className="divide-y rounded-lg border">
                {session.brokers.map((b) => (
                  <div key={b.slug} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{b.slug}</span>
                        <Badge variant="secondary">{b.protocol.toUpperCase()}</Badge>
                        <Badge variant={b.enabled === false ? 'secondary' : 'default'}>
                          {b.enabled === false ? 'Disabled' : 'Enabled'}
                        </Badge>
                      </div>
                      {b.emailDomains?.length ? (
                        <div className="muted mt-1 text-xs">
                          Domains: {b.emailDomains.join(', ')}
                        </div>
                      ) : null}
                    </div>
                    <Button size="sm" variant="outline" onClick={() => selectBroker(b)}>
                      Edit
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="stack p-6">
            <div>
              <h2 className="font-semibold">
                {editing ? `Edit ${editing.slug}` : 'Configure SAML 2.0 or OIDC provider'}
              </h2>
              <p className="muted mt-0.5 text-xs">
                Use the service provider endpoint below in your identity provider, then upload your
                SAML metadata XML or enter OIDC credentials.
              </p>
            </div>

            <div className="rounded-lg border bg-muted/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium">
                  {protocol === 'saml' ? 'SAML ACS URL' : 'OIDC Redirect URI'}
                </span>
                <CopyButton value={callbackUrl} label="Copy URL" />
              </div>
              <code className="mt-1.5 block text-xs break-all">{callbackUrl}</code>
            </div>

            {savedNotice && (
              <Alert>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={15} /> {savedNotice}
                </span>
              </Alert>
            )}
            {failure && <Alert>{failure}</Alert>}

            <form className="stack" onSubmit={submit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Protocol">
                  <Select
                    name="protocol"
                    value={protocol}
                    disabled={!!editing}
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
                    readOnly={!!editing}
                    required
                    pattern="[A-Za-z0-9_\-]{1,64}"
                    placeholder={`${session.organization.slug}-sso`}
                  />
                </Field>
              </div>

              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={editing?.enabled ?? true}
                  className="mt-1 size-4 accent-primary"
                />
                <span>Provider enabled</span>
              </label>

              <Field label="Email domains (optional)" hint="Comma- or space-separated domains.">
                <Input
                  name="emailDomains"
                  defaultValue={editing?.emailDomains?.join(', ') ?? ''}
                  placeholder="acme.com"
                />
              </Field>

              {protocol === 'saml' ? (
                <Field
                  label="IdP metadata XML"
                  hint={editing ? 'Optional. Leave empty to keep the stored metadata.' : undefined}
                >
                  <Input
                    name="metadata"
                    type="file"
                    required={!editing}
                    accept=".xml,text/xml,application/xml,application/samlmetadata+xml"
                  />
                </Field>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Client ID">
                    <Input
                      name="clientId"
                      defaultValue={editing?.clientId}
                      required
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="Client secret">
                    <Input
                      name="clientSecret"
                      type="password"
                      autoComplete="new-password"
                      required={!editing}
                    />
                  </Field>
                  <Field label="Issuer URL">
                    <Input
                      name="issuer"
                      type="url"
                      defaultValue={editing?.issuer}
                      required
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="Authorization URL">
                    <Input
                      name="authorizationUrl"
                      type="url"
                      defaultValue={editing?.authorizationUrl}
                      required
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="Token URL">
                    <Input
                      name="tokenUrl"
                      type="url"
                      defaultValue={editing?.tokenUrl}
                      required
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="JWKS URL">
                    <Input
                      name="jwksUrl"
                      type="url"
                      defaultValue={editing?.jwksUrl}
                      required
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="User info URL (optional)">
                    <Input
                      name="userInfoUrl"
                      type="url"
                      defaultValue={editing?.userInfoUrl}
                      readOnly={!!editing}
                    />
                  </Field>
                  <Field label="Scopes">
                    <Input
                      name="scopes"
                      defaultValue={editing?.scopes?.join(' ') ?? 'openid email profile'}
                    />
                  </Field>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save SSO provider'}
                </Button>
                <Button type="button" variant="outline" onClick={onNext}>
                  Next: Domain Verification
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  )
}

function DomainSetupStep({
  token,
  session,
  allowed,
  onReload,
  onPrev,
  onNext,
}: {
  token: string
  session: OrgSetupSession
  allowed: boolean
  onReload: () => Promise<void>
  onPrev: () => void
  onNext: () => void
}) {
  const [domainInput, setDomainInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [verifications, setVerifications] = useState<DomainVerification[]>([])
  const [latest, setLatest] = useState<DomainVerification>()

  const configuredDomains = Array.from(
    new Set(session.brokers.flatMap((b) => b.emailDomains ?? [])),
  )

  async function checkDomain(domain: string) {
    const clean = domain.trim().toLowerCase()
    if (!clean || !allowed) return
    setBusy(true)
    setFailure('')
    try {
      const res = await unwrap(
        api.POST('/api/v1/org-setup/domains', {
          headers: { 'X-Klock-Setup-Token': token },
          body: { domain: clean },
        }),
      )
      setLatest(res)
      setVerifications((prev) => [res, ...prev.filter((d) => d.domain !== res.domain)])
      setDomainInput('')
      if (res.verified) {
        await onReload()
      }
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Domain verification failed')
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void checkDomain(domainInput)
  }

  return (
    <div className="stack">
      {!allowed ? (
        <Card className="stack p-6">
          <Alert>
            Domain verification is not enabled on this setup link. Contact your administrator if you
            need the <code>domains</code> scope.
          </Alert>
          <div className="flex justify-between gap-2">
            <Button variant="outline" onClick={onPrev}>
              Back: SSO
            </Button>
            <Button onClick={onNext}>Continue to Directory Sync</Button>
          </div>
        </Card>
      ) : (
        <>
          <Card className="stack p-6">
            <div>
              <h2 className="font-semibold">Verify domain ownership</h2>
              <p className="muted mt-0.5 text-xs">
                Enter your organization&apos;s email domain to generate a DNS TXT record and verify
                ownership.
              </p>
            </div>
            <form className="flex flex-wrap items-end gap-3" onSubmit={handleSubmit}>
              <Field label="Email domain">
                <Input
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="acme.com"
                  required
                />
              </Field>
              <Button type="submit" disabled={busy}>
                {busy ? 'Checking DNS…' : 'Generate / Verify TXT'}
              </Button>
            </form>
            {failure && <Alert>{failure}</Alert>}
            {latest && (
              <div className="stack rounded-lg border bg-muted/40 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">{latest.domain}</strong>
                  <div className="flex items-center gap-2">
                    <Badge variant={latest.verified ? 'default' : 'secondary'}>
                      {latest.verified ? 'Verified' : 'Pending DNS'}
                    </Badge>
                    {!latest.verified && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void checkDomain(latest.domain)}
                      >
                        <RefreshCw size={13} /> Re-check DNS
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="muted mb-1">TXT Record Name</div>
                    <div className="flex items-center justify-between gap-2">
                      <code className="break-all">{latest.txtName}</code>
                      <CopyButton value={latest.txtName} />
                    </div>
                  </div>
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="muted mb-1">TXT Record Value</div>
                    <div className="flex items-center justify-between gap-2">
                      <code className="break-all">{latest.txtValue}</code>
                      <CopyButton value={latest.txtValue} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>

          <Card>
            <div className="p-5">
              <h3 className="font-semibold">
                Domains ({configuredDomains.length + verifications.filter((v) => !configuredDomains.includes(v.domain)).length})
              </h3>
            </div>
            {!configuredDomains.length && !verifications.length ? (
              <Empty
                title="No domains checked yet"
                description="Add an email domain above to verify DNS ownership."
              />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>Status</th>
                      <th>TXT Name</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {verifications.map((item) => (
                      <tr key={item.domain}>
                        <td className="font-medium">{item.domain}</td>
                        <td>
                          <Badge variant={item.verified ? 'default' : 'secondary'}>
                            {item.verified ? 'Verified' : 'Pending'}
                          </Badge>
                        </td>
                        <td>
                          <code className="text-xs">{item.txtName}</code>
                        </td>
                        <td className="text-right">
                          {!item.verified && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void checkDomain(item.domain)}
                            >
                              Verify
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {configuredDomains
                      .filter((d) => !verifications.some((v) => v.domain === d))
                      .map((domain) => (
                        <tr key={domain}>
                          <td className="font-medium">{domain}</td>
                          <td>
                            <Badge variant="default">Configured</Badge>
                          </td>
                          <td className="muted text-xs">Routed via SSO</td>
                          <td />
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={onPrev}>
              Back: Single Sign-On
            </Button>
            <Button type="button" variant="outline" onClick={onNext}>
              Next: Directory Sync (SCIM)
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function ScimSetupStep({
  token,
  session,
  allowed,
  onReload,
  onPrev,
  showSecret,
}: {
  token: string
  session: OrgSetupSession
  allowed: boolean
  onReload: () => Promise<void>
  onPrev: () => void
  showSecret: (secret: string) => void
}) {
  const [name, setName] = useState('')
  const [roleId, setRoleId] = useState(session.roles[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!roleId && session.roles.length > 0) {
      setRoleId(session.roles[0].id)
    }
  }, [roleId, session.roles])

  async function createToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || !roleId || busy || !allowed) return
    setBusy(true)
    setFailure('')
    try {
      const created = await unwrap(
        api.POST('/api/v1/org-setup/scim/tokens', {
          headers: { 'X-Klock-Setup-Token': token },
          body: {
            name: name.trim(),
            roleId,
          },
        }),
      )
      setName('')
      showSecret(created.secret)
      await onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to create SCIM token')
    } finally {
      setBusy(false)
    }
  }

  async function revokeToken(tokenId: string, tokenName: string) {
    if (!window.confirm(`Revoke SCIM token "${tokenName}"?`)) return
    setBusy(true)
    setFailure('')
    try {
      await unwrap(
        api.DELETE('/api/v1/org-setup/scim/tokens/{tokenId}', {
          headers: { 'X-Klock-Setup-Token': token },
          params: { path: { tokenId } },
        }),
      )
      await onReload()
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Failed to revoke SCIM token')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {!allowed ? (
        <Card className="stack p-6">
          <Alert>
            SCIM provisioning is not enabled on this setup link. Contact your administrator if you
            need the <code>scim</code> scope.
          </Alert>
          <div className="actions">
            <Button variant="outline" onClick={onPrev}>
              Back: Domain Verification
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card className="stack p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">SCIM 2.0 Base URL</h2>
                <p className="muted mt-0.5 text-xs">
                  Paste this endpoint and a bearer token below into your identity provider&apos;s
                  SCIM provisioning settings.
                </p>
              </div>
              <CopyButton value={session.scimEndpointUrl} label="Copy URL" />
            </div>
            <code className="rounded-lg bg-muted px-3 py-2 text-xs break-all">
              {session.scimEndpointUrl}
            </code>
          </Card>

          <Card className="stack p-6">
            <div>
              <h2 className="font-semibold">Issue SCIM bearer token</h2>
              <p className="muted mt-0.5 text-xs">
                Tokens are scoped strictly to {session.organization.name}. The secret is displayed
                once upon creation.
              </p>
            </div>
            {failure && <Alert>{failure}</Alert>}
            <form className="flex flex-wrap items-end gap-3" onSubmit={createToken}>
              <Field label="Token label">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`${session.organization.slug}-okta`}
                  required
                />
              </Field>
              <Field label="Default organization role">
                <Select value={roleId} onChange={(e) => setRoleId(e.target.value)} required>
                  {session.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button type="submit" disabled={busy || !session.roles.length}>
                <KeyRound size={15} /> {busy ? 'Creating…' : 'Create SCIM token'}
              </Button>
            </form>
          </Card>

          <Card>
            <div className="p-5">
              <h3 className="font-semibold">SCIM tokens ({session.scimTokens.length})</h3>
            </div>
            {!session.scimTokens.length ? (
              <Empty
                title="No SCIM tokens yet"
                description="Create a bearer token above to authorize directory sync."
              />
            ) : (
              <div className="table-scroll">
                <table>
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
                    {session.scimTokens.map((t) => (
                      <tr key={t.id}>
                        <td className="font-medium">{t.name}</td>
                        <td>
                          <code>{t.prefix}</code>
                        </td>
                        <td>
                          <Badge variant={t.revokedAt ? 'secondary' : 'default'}>
                            {t.revokedAt ? 'Revoked' : 'Active'}
                          </Badge>
                        </td>
                        <td className="muted text-xs">
                          {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : 'Never'}
                        </td>
                        <td className="text-right">
                          {!t.revokedAt && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void revokeToken(t.id, t.name)}
                            >
                              <Trash2 size={14} /> Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="flex justify-start">
            <Button type="button" variant="outline" onClick={onPrev}>
              Back: Domain Verification
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
