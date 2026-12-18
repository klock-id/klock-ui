import { useState, type FormEvent } from 'react'
import { ExternalLink, KeyRound, RotateCw, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { api, RequestError, tenantBase, unwrap, useLoad } from '../api/client'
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
} from '../components/ui'

type Policy = components['schemas']['SecurityPolicy']
type Features = components['schemas']['TenantFeatures']['features']

export function Security() {
  const policy = useLoad(() => unwrap(api.GET('/api/v1/admin/security')))
  const features = useLoad(() => unwrap(api.GET('/api/v1/admin/features')))
  return (
    <div className="stack">
      {policy.error && (
        <Alert>
          {policy.error}{' '}
          <button className="link" onClick={policy.reload}>
            Retry
          </button>
        </Alert>
      )}
      {policy.loading && <Loading />}
      {policy.data && <PolicyEditor initial={policy.data} />}
      {features.error && (
        <Alert>
          {features.error}{' '}
          <button className="link" onClick={features.reload}>
            Retry
          </button>
        </Alert>
      )}
      {features.data && <FeaturesEditor initial={features.data.features} />}
      <SigningKeys />
    </div>
  )
}

function PolicyEditor({ initial }: { initial: Policy }) {
  const [current, setCurrent] = useState(initial)
  const [provider, setProvider] = useState(initial.botProvider)
  const [siteKey, setSiteKey] = useState(initial.siteKey)
  const [mfaPolicy, setMfaPolicy] = useState<NonNullable<Policy['mfaPolicy']>>(
    initial.mfaPolicy ?? 'optional',
  )
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const needsSecret = provider !== current.botProvider || siteKey.trim() !== current.siteKey

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const body: Policy = {
      blockBreachedPasswords: fields.has('blockBreachedPasswords'),
      selfSignup: fields.has('selfSignup'),
      autoLinkVerifiedEmails: fields.has('autoLinkVerifiedEmails'),
      smsOtpEnabled: fields.has('smsOtpEnabled'),
      mfaPolicy,
      maxConcurrentSessions: Number(fields.get('maxConcurrentSessions')),
      failedLoginLimit: Number(fields.get('failedLoginLimit') || 0),
      failedLoginWindowSeconds: Number(fields.get('failedLoginWindowSeconds') || 0),
      lockoutSeconds: Number(fields.get('lockoutSeconds') || 0),
      credentialIpRateLimit: Number(fields.get('credentialIpRateLimit') || 0),
      credentialIpRateWindowSeconds: Number(fields.get('credentialIpRateWindowSeconds') || 0),
      preTokenWebhookUrl: String(fields.get('preTokenWebhookUrl') ?? '').trim(),
      preTokenWebhookFailOpen: fields.has('preTokenWebhookFailOpen'),
      allowedOrigins: String(fields.get('allowedOrigins'))
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      botProvider: provider,
      siteKey: provider ? siteKey.trim() : '',
    }
    const secret = String(fields.get('botSecret') ?? '').trim()
    const preTokenSecret = String(fields.get('preTokenWebhookSecret') ?? '').trim()
    if (secret) body.botSecret = secret
    if (preTokenSecret) body.preTokenWebhookSecret = preTokenSecret
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(api.PUT('/api/v1/admin/security', { body }))
      for (const name of ['botSecret', 'preTokenWebhookSecret']) {
        const field = form.elements.namedItem(name)
        if (field instanceof HTMLInputElement) field.value = ''
      }
      setCurrent(body)
      setSiteKey(body.siteKey)
      setSaved(true)
    } catch (err) {
      if (err instanceof RequestError && err.code === 'step_up_required') {
        setError(
          'Relaxing MFA policy requires recent strong MFA authentication. Verify MFA or re-authenticate and retry.',
        )
      } else {
        setError((err as Error).message)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <fieldset className="stack min-w-0" disabled={saving}>
        <Card className="stack p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck size={18} /> Sign-in &amp; MFA policy
          </h2>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="selfSignup"
              defaultChecked={initial.selfSignup}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              Allow self-signup
              <span className="muted block">Let new users create their own accounts.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="blockBreachedPasswords"
              defaultChecked={initial.blockBreachedPasswords}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              Block breached passwords
              <span className="muted block">
                Check new passwords against Have I Been Pwned without sharing the full password or hash.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="autoLinkVerifiedEmails"
              defaultChecked={Boolean(initial.autoLinkVerifiedEmails)}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              Auto-link verified SSO emails
              <span className="muted block">
                Automatically attach an incoming verified OIDC/SAML identity when the existing user’s email is already verified.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="smsOtpEnabled"
              defaultChecked={Boolean(initial.smsOtpEnabled)}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              Enable SMS passwordless OTP
              <span className="muted block">
                Allow phone number sign-in when an SMS provider is configured on the server.
              </span>
            </span>
          </label>
          <div className="grid gap-5 border-t border-border pt-5 md:grid-cols-2">
            <Field
              label="MFA enforcement policy"
              hint="Relaxing an active MFA policy requires recent MFA verification."
            >
              <Select
                value={mfaPolicy}
                onChange={(e) => setMfaPolicy(e.target.value as NonNullable<Policy['mfaPolicy']>)}
              >
                <option value="optional">Optional</option>
                <option value="required_all">Required for all users</option>
                <option value="required_non_sso">Required for non-SSO users</option>
              </Select>
            </Field>
            <Field
              label="Concurrent sessions per user"
              hint="0 means unlimited. At sign-in, the oldest sessions are revoked first."
            >
              <Input
                name="maxConcurrentSessions"
                type="number"
                min={0}
                step={1}
                required
                defaultValue={initial.maxConcurrentSessions}
              />
            </Field>
          </div>
          <Field
            label="Allowed origins"
            hint="One exact origin per line, including the scheme. No paths or wildcards."
          >
            <Textarea
              name="allowedOrigins"
              rows={3}
              spellCheck={false}
              placeholder="https://app.example.com"
              defaultValue={initial.allowedOrigins.join('\n')}
            />
          </Field>
        </Card>
        <Card className="stack p-5">
          <div>
            <h2 className="font-semibold">Brute-force &amp; rate protection</h2>
            <p className="muted">Configure per-account lockout and per-IP credential limits (0 uses defaults).</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            <Field label="Failed login limit">
              <Input
                name="failedLoginLimit"
                type="number"
                min={0}
                max={1000}
                defaultValue={initial.failedLoginLimit ?? 0}
              />
            </Field>
            <Field label="Failure window (seconds)">
              <Input
                name="failedLoginWindowSeconds"
                type="number"
                min={0}
                max={86400}
                defaultValue={initial.failedLoginWindowSeconds ?? 0}
              />
            </Field>
            <Field label="Lockout duration (seconds)">
              <Input
                name="lockoutSeconds"
                type="number"
                min={0}
                max={86400}
                defaultValue={initial.lockoutSeconds ?? 0}
              />
            </Field>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Credential IP rate limit">
              <Input
                name="credentialIpRateLimit"
                type="number"
                min={0}
                max={10000}
                defaultValue={initial.credentialIpRateLimit ?? 0}
              />
            </Field>
            <Field label="IP rate window (seconds)">
              <Input
                name="credentialIpRateWindowSeconds"
                type="number"
                min={0}
                max={86400}
                defaultValue={initial.credentialIpRateWindowSeconds ?? 0}
              />
            </Field>
          </div>
        </Card>
        <Card className="stack p-5">
          <div>
            <h2 className="font-semibold">Pre-token webhook hook</h2>
            <p className="muted">Enrich JWT claims via an HTTPS webhook before issuing tokens.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Webhook URL" hint="Must be a public HTTPS URL.">
              <Input
                name="preTokenWebhookUrl"
                type="url"
                spellCheck={false}
                placeholder="https://api.example.com/klock/pre-token"
                defaultValue={initial.preTokenWebhookUrl ?? ''}
              />
            </Field>
            <Field label="Signing secret" hint="Leave blank to keep the stored secret.">
              <Input
                name="preTokenWebhookSecret"
                type="password"
                autoComplete="new-password"
              />
            </Field>
          </div>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="preTokenWebhookFailOpen"
              defaultChecked={Boolean(initial.preTokenWebhookFailOpen)}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              Fail open on webhook timeout or error
              <span className="muted block">Issue tokens without custom claims if the hook is unreachable.</span>
            </span>
          </label>
        </Card>
        <Card className="stack p-5">
          <div>
            <h2 className="font-semibold">Bot protection</h2>
            <p className="muted">Require a CAPTCHA on public sign-in and signup forms.</p>
          </div>
          <Field label="Provider">
            <Select
              value={provider}
              onChange={(event) => {
                const next = event.target.value
                setProvider(next)
                setSiteKey(next === current.botProvider ? current.siteKey : '')
              }}
            >
              <option value="">Disabled</option>
              <option value="turnstile">Cloudflare Turnstile</option>
              <option value="recaptcha">Google reCAPTCHA</option>
            </Select>
          </Field>
          {provider && (
            <div key={provider} className="grid gap-5 md:grid-cols-2">
              <Field label="Site key">
                <Input
                  required
                  value={siteKey}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setSiteKey(event.target.value)}
                />
              </Field>
              <Field
                label="Secret key"
                hint={
                  needsSecret
                    ? 'Required for a new provider or site key.'
                    : 'Leave blank to keep the stored secret.'
                }
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  name="botSecret"
                  required={needsSecret}
                />
              </Field>
            </div>
          )}
          {!provider && current.botProvider && (
            <p className="muted">Saving will remove the stored site key and secret.</p>
          )}
        </Card>
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          {saved && (
            <span role="status" className="muted">
              Security settings saved.
            </span>
          )}
          <Button type="submit">{saving ? 'Saving…' : 'Save settings'}</Button>
        </div>
      </fieldset>
    </form>
  )
}

const featureLabels: Record<string, { label: string; description: string }> = {
  multiTenancy: { label: 'Multi-tenancy', description: 'Allow organizations and multi-tenant isolation.' },
  enterpriseSSO: { label: 'Enterprise SSO', description: 'Enable SAML and OIDC identity brokering.' },
  accountLinking: { label: 'Account linking', description: 'Allow linking secondary identities to existing accounts.' },
  mfa: { label: 'Multi-factor authentication', description: 'Allow TOTP, Email OTP, and passkey second factors.' },
  m2m: { label: 'Machine-to-machine OAuth', description: 'Allow client_credentials grants and API keys.' },
  attackProtection: { label: 'Attack protection', description: 'Enforce brute-force lockouts and credential rate limits.' },
}

function FeaturesEditor({ initial }: { initial: Features }) {
  const [values, setValues] = useState<Features>(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(api.PUT('/api/v1/admin/features', { body: { features: values } }))
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save feature flags.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <fieldset className="stack min-w-0" disabled={saving}>
        <Card className="stack p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <SlidersHorizontal size={18} /> Tenant feature flags
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {Object.entries(values).map(([key, enabled]) => {
              const meta = featureLabels[key] ?? { label: key, description: '' }
              return (
                <label key={key} className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={Boolean(enabled)}
                    onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>
                    {meta.label}
                    {meta.description && <span className="muted block">{meta.description}</span>}
                  </span>
                </label>
              )
            })}
          </div>
        </Card>
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          {saved && (
            <span role="status" className="muted">
              Feature flags saved.
            </span>
          )}
          <Button type="submit">{saving ? 'Saving…' : 'Save features'}</Button>
        </div>
      </fieldset>
    </form>
  )
}

function SigningKeys() {
  const keys = useLoad(() => unwrap(api.GET('/.well-known/jwks.json', { cache: 'no-store' })))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rotated, setRotated] = useState(false)
  const [error, setError] = useState('')
  async function rotate() {
    setBusy(true)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/admin/security/rotate'))
      setOpen(false)
      setRotated(true)
      keys.reload()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="stack p-5">
      <div className="toolbar">
        <h2 className="flex items-center gap-2 font-semibold">
          <KeyRound size={18} /> Signing keys
        </h2>
        <a
          className="link inline-flex items-center gap-1"
          href={`${tenantBase}/.well-known/jwks.json`}
          target="_blank"
          rel="noreferrer"
        >
          View JWKS <ExternalLink size={14} />
        </a>
      </div>
      <p className="muted">
        Public keys for verifying tokens. A retired key stays published for one hour after rotation.
      </p>
      {keys.error && (
        <Alert>
          {keys.error}{' '}
          <button className="link" onClick={keys.reload}>
            Retry
          </button>
        </Alert>
      )}
      {keys.loading ? (
        <Loading />
      ) : (
        keys.data &&
        (keys.data.keys.length ? (
          <ul className="divide-y divide-border">
            {keys.data.keys.map((key) => (
              <li className="flex flex-wrap items-center gap-3 py-2" key={key.kid}>
                <Badge variant="secondary">{key.alg}</Badge>
                <code className="break-all text-sm">{key.kid}</code>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No public keys published" />
        ))
      )}
      <div className="actions">
        {rotated && (
          <span role="status" className="muted">
            Signing key rotated.
          </span>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setError('')
            setOpen(true)
          }}
        >
          <RotateCw size={16} /> Rotate signing key
        </Button>
      </div>
      <Dialog
        title="Rotate signing key?"
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next)
        }}
        description="New tokens will use the new key immediately. Verifiers that cache JWKS may need to refresh before accepting these tokens."
      >
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={rotate}>
            {busy ? 'Rotating…' : 'Rotate signing key'}
          </Button>
        </div>
      </Dialog>
    </Card>
  )
}
