import { useState, type FormEvent } from 'react'
import { Fingerprint, KeyRound, Laptop, Mail, ShieldCheck, Trash2 } from 'lucide-react'
import { api, RequestError, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Dialog, Empty, Field, Input, Loading } from '../components/ui'
import { serializeCredential, toCreationOptions } from '../lib/webauthn'

type Session = components['schemas']['CurrentSession']

export function Account({
  me,
  onSessionChange,
}: {
  me: Session
  onSessionChange?: () => void
}) {
  const passkeys = useLoad(() => unwrap(api.GET('/auth/passkeys')))
  const sessions = useLoad(() => unwrap(api.GET('/auth/sessions')))

  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const [totpSetup, setTotpSetup] = useState<{ url: string; backupCodes: string[] }>()
  const [backupCodes, setBackupCodes] = useState<string[]>()
  const [disableOpen, setDisableOpen] = useState(false)
  const [regenOpen, setRegenOpen] = useState(false)

  const initialLinkToken = new URLSearchParams(location.search).get('klk_link_token') ?? ''

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name)
    setError('')
    setNotice('')
    try {
      await fn()
    } catch (err) {
      if (err instanceof RequestError && err.code === 'step_up_required') {
        setError('Recent MFA verification is required for this change. Verify a second factor or sign in again.')
      } else {
        setError(err instanceof Error ? err.message : 'Request failed')
      }
    } finally {
      setBusy('')
    }
  }

  async function beginTotpEnroll() {
    await run('totp-enroll', async () => {
      const res = await unwrap(api.POST('/auth/mfa/enroll'))
      setTotpSetup({ url: res.url, backupCodes: res.backupCodes })
    })
  }

  async function confirmTotpEnroll(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim()
    await run('totp-confirm', async () => {
      await unwrap(api.POST('/auth/mfa/confirm', { body: { code } }))
      setTotpSetup(undefined)
      setNotice('Authenticator app MFA enabled.')
      onSessionChange?.()
    })
  }

  async function disableTotp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim()
    await run('totp-disable', async () => {
      await unwrap(api.POST('/auth/mfa/disable', { body: { code } }))
      setDisableOpen(false)
      setNotice('Authenticator app MFA disabled.')
      onSessionChange?.()
    })
  }

  async function regenerateCodes(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim()
    await run('totp-regen', async () => {
      const res = await unwrap(api.POST('/auth/mfa/backup-codes/regenerate', { body: { code } }))
      setRegenOpen(false)
      setBackupCodes(res.backupCodes)
      setNotice('Backup codes regenerated. Previous codes are no longer valid.')
    })
  }

  async function registerPasskey() {
    if (typeof navigator === 'undefined' || !navigator.credentials) {
      setError('This browser does not support WebAuthn passkeys.')
      return
    }
    await run('passkey-add', async () => {
      const begin = await unwrap(api.POST('/auth/passkeys/register/begin'))
      const credential = await navigator.credentials.create({
        publicKey: toCreationOptions(begin.options),
      })
      if (!credential) throw new Error('Passkey registration was cancelled.')
      await unwrap(
        api.POST('/auth/passkeys/register/finish', {
          body: { ceremonyId: begin.ceremonyId, credential: serializeCredential(credential) },
        }),
      )
      setNotice('Passkey registered.')
      passkeys.reload()
    })
  }

  async function removePasskey(id: string, name: string) {
    if (!window.confirm(`Remove passkey "${name || id}"?`)) return
    await run(`passkey-del-${id}`, async () => {
      await unwrap(api.DELETE('/auth/passkeys/{id}', { params: { path: { id } } }))
      setNotice('Passkey removed.')
      passkeys.reload()
    })
  }

  async function revokeSession(id: string, current: boolean) {
    if (current && !window.confirm('Revoke your current session? You will be signed out.')) return
    await run(`session-${id}`, async () => {
      await unwrap(api.DELETE('/auth/sessions/{id}', { params: { path: { id } } }))
      if (current) {
        location.reload()
        return
      }
      setNotice('Session revoked.')
      sessions.reload()
    })
  }

  async function switchOrg(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const orgId = String(new FormData(e.currentTarget).get('orgId') ?? '').trim()
    await run('switch-org', async () => {
      await unwrap(api.POST('/auth/session/switch-org', { body: { orgId } }))
      setNotice('Active organization switched.')
      onSessionChange?.()
    })
  }

  async function acceptOrgInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const secret = String(new FormData(form).get('secret') ?? '').trim()
    await run('accept-org', async () => {
      await unwrap(api.POST('/auth/organization/accept', { body: { secret } }))
      await unwrap(api.POST('/auth/session/refresh'))
      form.reset()
      setNotice('Organization membership activated.')
      onSessionChange?.()
    })
  }

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    await run('password', async () => {
      await unwrap(
        api.POST('/auth/password/change', {
          body: {
            currentPassword: String(fields.get('currentPassword') ?? ''),
            newPassword: String(fields.get('newPassword') ?? ''),
          },
        }),
      )
      form.reset()
      setNotice('Password updated.')
    })
  }

  async function changeEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const email = String(new FormData(form).get('email') ?? '').trim()
    await run('email', async () => {
      await unwrap(api.POST('/auth/email/change-request', { body: { email } }))
      form.reset()
      setNotice('Verification link sent to your new email address.')
    })
  }

  async function linkWithToken(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const linkToken = String(new FormData(form).get('linkToken') ?? '').trim()
    await run('link', async () => {
      await unwrap(api.POST('/auth/account/link', { body: { linkToken } }))
      form.reset()
      if (location.search.includes('klk_link_token')) {
        const u = new URL(location.href)
        u.searchParams.delete('klk_link_token')
        history.replaceState(null, '', u.pathname + u.search)
      }
      setNotice('External identity linked to your account.')
    })
  }

  async function unlinkProvider(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const provider = String(new FormData(form).get('provider') ?? '').trim()
    if (!window.confirm(`Unlink "${provider}" from your account?`)) return
    await run('unlink', async () => {
      await unwrap(api.DELETE('/auth/account/link/{provider}', { params: { path: { provider } } }))
      form.reset()
      setNotice(`Unlinked ${provider}.`)
    })
  }

  return (
    <div id="member-view" className="stack">
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          {notice}
        </div>
      )}
      {error && <Alert>{error}</Alert>}

      <div className="grid gap-5 md:grid-cols-2">
        <Card className="stack p-5">
          <h2 className="font-semibold">Profile &amp; Workspace</h2>
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="muted">Email</dt>
              <dd className="font-medium break-all">{me.email}</dd>
            </div>
            <div>
              <dt className="muted">Roles</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {me.roles.length ? me.roles.map((r) => <Badge key={r}>{r}</Badge>) : <span className="muted">Member</span>}
              </dd>
            </div>
            <div>
              <dt className="muted">Authentication methods</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {me.amr.map((m) => (
                  <Badge key={m} variant="secondary">{m}</Badge>
                ))}
              </dd>
            </div>
            <div>
              <dt className="muted">Last strong authentication</dt>
              <dd>{me.authTime ? new Date(me.authTime * 1000).toLocaleString() : '—'}</dd>
            </div>
          </dl>
          <form className="stack border-t pt-4" onSubmit={switchOrg}>
            <Field label="Switch active organization" hint={me.orgId ? `Current org: ${me.orgId}` : 'No active organization'}>
              <div className="flex gap-2">
                <Input name="orgId" placeholder="Organization UUID" required />
                <Button type="submit" variant="outline" disabled={!!busy}>
                  Switch
                </Button>
              </div>
            </Field>
          </form>
          <form className="stack border-t pt-4" onSubmit={acceptOrgInvite}>
            <Field label="Accept organization invite" hint="Paste an organization invitation token.">
              <div className="flex gap-2">
                <Input name="secret" placeholder="Invite token" required />
                <Button type="submit" variant="outline" disabled={!!busy}>
                  Join
                </Button>
              </div>
            </Field>
          </form>
        </Card>

        <Card className="stack p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck size={18} /> Multi-Factor Authentication
          </h2>
          <p className="muted">Manage authenticator app TOTP, backup codes, and Email OTP.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={beginTotpEnroll} disabled={!!busy}>
              <KeyRound size={15} /> Configure TOTP MFA
            </Button>
            <Button variant="outline" onClick={() => setRegenOpen(true)} disabled={!!busy}>
              Regenerate backup codes
            </Button>
            <Button variant="ghost" onClick={() => setDisableOpen(true)} disabled={!!busy}>
              Disable TOTP
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Mail size={16} className="text-muted-foreground" />
            <span className="mr-auto text-sm font-medium">Email OTP second factor</span>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={() =>
                run('email-otp-on', async () => {
                  await unwrap(api.POST('/auth/mfa/email-otp/enroll'))
                  setNotice('Email OTP second factor enabled.')
                })
              }
            >
              Enable
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() =>
                run('email-otp-off', async () => {
                  await unwrap(api.POST('/auth/mfa/email-otp/disable'))
                  setNotice('Email OTP second factor disabled.')
                })
              }
            >
              Disable
            </Button>
          </div>
          <div className="border-t pt-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-medium">
                <Fingerprint size={16} /> Passkeys
              </h3>
              <Button size="sm" variant="outline" onClick={registerPasskey} disabled={!!busy}>
                Register passkey
              </Button>
            </div>
            {passkeys.loading ? (
              <Loading />
            ) : passkeys.error ? (
              <Alert>{passkeys.error}</Alert>
            ) : !passkeys.data?.length ? (
              <p className="muted">No passkeys registered.</p>
            ) : (
              <ul className="divide-y divide-border">
                {passkeys.data.map((pk) => (
                  <li key={pk.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{pk.name || 'Passkey'}</div>
                      <div className="muted">
                        Added {new Date(pk.createdAt).toLocaleDateString()}
                        {pk.lastUsedAt ? ` · Used ${new Date(pk.lastUsedAt).toLocaleDateString()}` : ''}
                      </div>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove passkey ${pk.name || pk.id}`}
                      disabled={!!busy}
                      onClick={() => removePasskey(pk.id, pk.name)}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card className="stack p-5">
          <h2 className="font-semibold">Credentials &amp; Linked Identities</h2>
          <form className="stack" onSubmit={changePassword}>
            <Field label="Current password">
              <Input name="currentPassword" type="password" autoComplete="current-password" required />
            </Field>
            <Field label="New password">
              <Input name="newPassword" type="password" autoComplete="new-password" required />
            </Field>
            <div className="actions">
              <Button type="submit" variant="outline" disabled={!!busy}>
                Update password
              </Button>
            </div>
          </form>
          <form className="stack border-t pt-4" onSubmit={changeEmail}>
            <Field label="Change email address" hint="Requires authentication within the last 15 minutes.">
              <div className="flex gap-2">
                <Input name="email" type="email" placeholder="you@company.com" required />
                <Button type="submit" variant="outline" disabled={!!busy}>
                  Change
                </Button>
              </div>
            </Field>
          </form>
          <form className="stack border-t pt-4" onSubmit={linkWithToken}>
            <Field label="Attach pending SSO identity" hint="Paste a signed link token from a broker sign-in.">
              <div className="flex gap-2">
                <Input name="linkToken" defaultValue={initialLinkToken} placeholder="Signed link token" required />
                <Button type="submit" variant="outline" disabled={!!busy}>
                  Link
                </Button>
              </div>
            </Field>
          </form>
          <form className="stack border-t pt-4" onSubmit={unlinkProvider}>
            <Field label="Unlink secondary identity" hint="Provider slug (e.g. google, github, saml, password).">
              <div className="flex gap-2">
                <Input name="provider" placeholder="github" required />
                <Button type="submit" variant="ghost" disabled={!!busy}>
                  Unlink
                </Button>
              </div>
            </Field>
          </form>
        </Card>

        <Card className="stack p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <Laptop size={18} /> Active Sessions
          </h2>
          {sessions.loading ? (
            <Loading />
          ) : sessions.error ? (
            <Alert>{sessions.error}</Alert>
          ) : !sessions.data?.length ? (
            <Empty title="No active sessions" />
          ) : (
            <ul className="divide-y divide-border">
              {sessions.data.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{new Date(s.createdAt).toLocaleString()}</span>
                      {s.current && <Badge variant="success">Current</Badge>}
                    </div>
                    <div className="muted truncate">
                      {s.amr.join(', ')} · Auth {new Date(s.authTime).toLocaleTimeString()}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={s.current ? 'destructive' : 'outline'}
                    disabled={!!busy}
                    onClick={() => revokeSession(s.id, s.current)}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {totpSetup && (
        <Dialog
          open
          title="Configure authenticator app"
          description="Add this URI to your authenticator app, save the backup codes, then confirm with a 6-digit code."
          onOpenChange={(open) => {
            if (!open && !busy) setTotpSetup(undefined)
          }}
        >
          <form className="stack" onSubmit={confirmTotpEnroll}>
            <Field label="Authenticator URI">
              <Input readOnly value={totpSetup.url} className="font-mono text-xs" />
            </Field>
            <div className="rounded-lg bg-muted p-3">
              <p className="mb-2 text-xs font-medium">Backup codes (shown once)</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs">
                {totpSetup.backupCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </div>
            <Field label="6-digit verification code">
              <Input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
            </Field>
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => setTotpSetup(undefined)} disabled={!!busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={!!busy}>
                {busy === 'totp-confirm' ? 'Confirming…' : 'Enable MFA'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {backupCodes && (
        <Dialog open title="New backup codes" onOpenChange={(open) => { if (!open) setBackupCodes(undefined) }}>
          <div className="stack">
            <p className="muted">Store these recovery codes safely. Each code works once.</p>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-3 font-mono text-xs">
              {backupCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <div className="actions">
              <Button onClick={() => setBackupCodes(undefined)}>Done</Button>
            </div>
          </div>
        </Dialog>
      )}

      {disableOpen && (
        <Dialog
          open
          title="Disable authenticator MFA"
          onOpenChange={(open) => {
            if (!open && !busy) setDisableOpen(false)
          }}
        >
          <form className="stack" onSubmit={disableTotp}>
            <Field label="Current TOTP or backup code">
              <Input name="code" autoComplete="one-time-code" required autoFocus />
            </Field>
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => setDisableOpen(false)} disabled={!!busy}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={!!busy}>
                Disable MFA
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {regenOpen && (
        <Dialog
          open
          title="Regenerate backup codes"
          onOpenChange={(open) => {
            if (!open && !busy) setRegenOpen(false)
          }}
        >
          <form className="stack" onSubmit={regenerateCodes}>
            <Field label="Current TOTP code">
              <Input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
            </Field>
            <div className="actions">
              <Button type="button" variant="outline" onClick={() => setRegenOpen(false)} disabled={!!busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={!!busy}>
                Regenerate
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
