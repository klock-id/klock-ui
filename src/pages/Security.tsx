import { useState, type FormEvent } from 'react'
import { ExternalLink, KeyRound, RotateCw, ShieldCheck } from 'lucide-react'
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
  Textarea,
} from '../components/ui'

type Policy = components['schemas']['SecurityPolicy']

export function Security() {
  const policy = useLoad(() => unwrap(api.GET('/api/v1/admin/security')))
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
      <SigningKeys />
    </div>
  )
}

function PolicyEditor({ initial }: { initial: Policy }) {
  const [current, setCurrent] = useState(initial)
  const [provider, setProvider] = useState(initial.botProvider)
  const [siteKey, setSiteKey] = useState(initial.siteKey)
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
      maxConcurrentSessions: Number(fields.get('maxConcurrentSessions')),
      allowedOrigins: String(fields.get('allowedOrigins'))
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      botProvider: provider,
      siteKey: provider ? siteKey.trim() : '',
    }
    const secret = String(fields.get('botSecret') ?? '').trim()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(
        api.PUT('/api/v1/admin/security', { body: secret ? { ...body, botSecret: secret } : body }),
      )
      const secretField = form.elements.namedItem('botSecret')
      if (secretField instanceof HTMLInputElement) secretField.value = ''
      setCurrent(body)
      setSiteKey(body.siteKey)
      setSaved(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <fieldset className="stack min-w-0" disabled={saving}>
        <Card className="stack p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck size={18} /> Sign-in policy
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
          <div className="grid gap-5 border-t border-border pt-5 md:grid-cols-2">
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
          </div>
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
