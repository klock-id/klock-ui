import { createRoot } from 'react-dom/client'
import { useEffect, useState, type FormEvent } from 'react'
import {
  AppWindow,
  ArrowRight,
  Bell,
  Building2,
  ChevronDown,
  ChevronsUpDown,
  ExternalLink,
  Fingerprint,
  History,
  KeyRound,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Users as UsersIcon,
  Webhook,
  X,
} from 'lucide-react'
import { api, RequestError, tenantSlug, tenantBase, unwrap, useLoad } from './api/client'
import type { components } from './api/schema'
import { Alert, Button, Card, Dialog, Field, Input, Loading, cn } from './components/ui'
import { Users } from './pages/Users'
import { Organizations } from './pages/Organizations'
import { Roles } from './pages/Roles'
import { Clients } from './pages/Clients'
import { Brokers } from './pages/Brokers'
import { AuditLogs } from './pages/AuditLogs'
import { Webhooks } from './pages/Webhooks'
import { Security } from './pages/Security'
import { Account } from './pages/Account'
import { Scim } from './pages/Scim'
import { Notifications } from './pages/Notifications'
import { FirstRunSetup, setupRequired } from './pages/FirstRunSetup'
import { serializeCredential, toRequestOptions } from './lib/webauthn'
import './style.css'

type Config = components['schemas']['SystemConfig']
type Tenant = components['schemas']['TenantInfo']
type Session = components['schemas']['CurrentSession']
const pages = [
  {
    key: 'users',
    title: 'Users',
    icon: UsersIcon,
    view: Users,
    group: 'Directory',
    description: 'Manage accounts, access and active sessions.',
  },
  {
    key: 'organizations',
    title: 'Organizations',
    icon: Building2,
    view: Organizations,
    group: 'Directory',
    description: 'Manage workspaces, memberships and invitations.',
  },
  {
    key: 'roles',
    title: 'Roles',
    icon: KeyRound,
    view: Roles,
    group: 'Directory',
    description: 'Define permissions for tenant users and organization members.',
  },
  {
    key: 'clients',
    title: 'Clients',
    icon: AppWindow,
    view: Clients,
    group: 'Integrations',
    description: 'Register applications and manage machine credentials.',
  },
  {
    key: 'brokers',
    title: 'Identity providers',
    icon: Fingerprint,
    view: Brokers,
    group: 'Integrations',
    description: 'Connect social providers, OpenID Connect and SAML.',
  },
  {
    key: 'webhooks',
    title: 'Webhooks',
    icon: Webhook,
    view: Webhooks,
    group: 'Integrations',
    description: 'Deliver signed event notifications to your endpoints.',
  },
  {
    key: 'scim',
    title: 'SCIM provisioning',
    icon: KeyRound,
    view: Scim,
    group: 'Integrations',
    description: 'Manage SCIM 2.0 bearer tokens and group role mappings.',
  },
  {
    key: 'notifications',
    title: 'Notifications',
    icon: Bell,
    view: Notifications,
    group: 'Operations',
    description: 'Configure custom SMTP, email templates, and BYO SMS providers.',
  },
  {
    key: 'audit-logs',
    title: 'Audit logs',
    icon: History,
    view: AuditLogs,
    group: 'Operations',
    description: 'Review authentication events and administrative changes.',
  },
  {
    key: 'security',
    title: 'Security',
    icon: ShieldCheck,
    view: Security,
    group: 'Operations',
    description: 'Configure access policies and manage signing keys.',
  },
]
function Brand() {
  return (
    <div className="brand-word flex items-center gap-2 text-[22px]">
      <svg width="26" height="26" viewBox="6.5 6 52 52" fill="none" className="shrink-0 text-brand" aria-hidden="true">
        <path d="M10 8 H20 V56 H10 Z" fill="currentColor" />
        <path d="M25 29 L44 8 H55 L34 31 Z" fill="currentColor" />
        <path d="M25 35 L34 33 L55 56 H44 Z" fill="currentColor" />
      </svg>
      Klock.id
    </div>
  )
}
function ModeButton() {
  const [dark, setDark] = useState(() =>
    localStorage.getItem('theme')
      ? localStorage.getItem('theme') === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches,
  )
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={() => {
        localStorage.setItem('theme', dark ? 'light' : 'dark')
        setDark(!dark)
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}
function SwitchTenant({ choices }: { choices: Tenant[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="flex w-full items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left text-sm font-medium shadow-xs hover:bg-muted"
        onClick={() => setOpen(true)}
      >
        <Building2 size={16} />
        <span className="grow truncate">{choices[0]?.name || tenantSlug || 'Switch tenant'}</span>
        <ChevronsUpDown size={15} />
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Switch tenant"
        description="Choose an active session or enter another tenant slug."
      >
        <div className="stack">
          {choices.map((t) => (
            <a
              className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted"
              key={t.slug}
              href={`/t/${encodeURIComponent(t.slug)}/users`}
            >
              {t.name}
              <span className="muted">{t.slug}</span>
            </a>
          ))}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              location.assign(`/t/${new FormData(e.currentTarget).get('slug')}/users`)
            }}
          >
            <Field label="Tenant slug">
              <Input name="slug" required pattern="[a-z0-9][a-z0-9\-]{0,62}" placeholder="acme" />
            </Field>
            <div className="actions">
              <Button>
                Continue <ArrowRight />
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </>
  )
}
function Captcha({ config }: { config: Config }) {
  const turnstile = config.botProvider === 'turnstile'
  useEffect(() => {
    const script = document.createElement('script')
    script.src = turnstile
      ? 'https://challenges.cloudflare.com/turnstile/v0/api.js'
      : 'https://www.google.com/recaptcha/api.js'
    script.async = true
    document.head.appendChild(script)
    return () => script.remove()
  }, [turnstile])
  return <div className={turnstile ? 'cf-turnstile' : 'g-recaptcha'} data-sitekey={config.siteKey} />
}
async function signOutCurrent() {
  try {
    await unwrap(api.POST('/auth/session/signout'))
    location.reload()
  } catch {
    location.assign(`${tenantBase}/oauth2/logout`)
  }
}

function finishCookieSession(setError: (msg: string) => void) {
  if (document.cookie.split(/;\s*/).some((c) => c.startsWith(`__Host-klk_csrf_${tenantSlug}=`))) {
    location.reload()
  } else {
    setError('A secure session cookie could not be saved. Open the console over HTTPS.')
  }
}

function Login({ config }: { config: Config }) {
  const [mode, setMode] = useState<'signin' | 'mfa' | 'enroll' | 'forgot' | 'reset'>('signin')
  const [ticket, setTicket] = useState('')
  const [methods, setMethods] = useState<string[]>([])
  const [mfaMode, setMfaMode] = useState<'totp' | 'email_otp'>('totp')
  const [emailOtpSent, setEmailOtpSent] = useState(false)
  const [enrollToken, setEnrollToken] = useState('')
  const [enrollData, setEnrollData] = useState<{ url: string; backupCodes: string[] }>()
  const [pendingCreds, setPendingCreds] = useState<{ email: string; password: string }>()
  const [email, setEmail] = useState('')
  const [ssoStartUrl, setSsoStartUrl] = useState<{ name: string; url: string }>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const brokers = useLoad(() =>
    unwrap(api.GET('/auth/brokers')).catch(
      () => ({ brokers: [] }) as components['schemas']['AuthBrokers'],
    ),
  )

  async function discoverEmail(addr: string) {
    const clean = addr.trim()
    if (!clean.includes('@')) {
      setSsoStartUrl(undefined)
      return
    }
    try {
      const res = await unwrap(api.POST('/auth/discover', { body: { email: clean } }))
      if (res.matched && res.startUrl) {
        setSsoStartUrl({ name: res.name || res.provider || 'SSO', url: res.startUrl })
      } else {
        setSsoStartUrl(undefined)
      }
    } catch {
      setSsoStartUrl(undefined)
    }
  }

  async function startMfaEnrollment(token: string) {
    const res = await unwrap(
      api.POST('/auth/mfa/enroll', {
        headers: { 'X-Klock-Enrollment-Token': token },
      }),
    )
    setEnrollToken(token)
    setEnrollData({ url: res.url, backupCodes: res.backupCodes })
    setMode('enroll')
  }

  async function signInPasskey() {
    if (typeof navigator === 'undefined' || !navigator.credentials) {
      setError('This browser does not support passkeys.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const begin = await unwrap(
        api.POST('/auth/passkeys/login/begin', { body: { email: email.trim() } }),
      )
      const credential = await navigator.credentials.get({
        publicKey: toRequestOptions(begin.options),
      })
      if (!credential) throw new Error('Passkey sign-in cancelled.')
      await unwrap(
        api.POST('/auth/passkeys/login/finish', {
          body: { ceremonyId: begin.ceremonyId, credential: serializeCredential(credential) },
        }),
      )
      finishCookieSession(setError)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with passkey')
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    const form = new FormData(e.currentTarget)
    try {
      if (mode === 'mfa') {
        if (mfaMode === 'email_otp') {
          await unwrap(
            api.POST('/auth/mfa/email-otp/verify', {
              body: { code: String(form.get('code') ?? '').trim() },
            }),
          )
        } else {
          await unwrap(
            api.POST('/auth/mfa/verify', {
              body: { mfaTicket: ticket, code: String(form.get('code') ?? '').trim() },
            }),
          )
        }
        finishCookieSession(setError)
        return
      }
      if (mode === 'enroll') {
        await unwrap(
          api.POST('/auth/mfa/confirm', {
            body: { code: String(form.get('code') ?? '').trim() },
            headers: { 'X-Klock-Enrollment-Token': enrollToken },
          }),
        )
        setEnrollToken('')
        setEnrollData(undefined)
        if (pendingCreds) {
          const retried = await unwrap(api.POST('/auth/signin', { body: pendingCreds }))
          if ('mfaTicket' in retried) {
            setTicket(retried.mfaTicket)
            setMethods(retried.methods ?? [])
            setMode('mfa')
            return
          }
          finishCookieSession(setError)
          return
        }
        setMode('signin')
        setNotice('Authenticator MFA enabled. Sign in to continue.')
        return
      }
      if (mode === 'forgot') {
        const target = String(form.get('email') ?? '').trim()
        await unwrap(
          api.POST('/auth/password/forgot', {
            body: { email: target },
            headers: {
              'X-Captcha-Token': String(
                form.get('cf-turnstile-response') || form.get('g-recaptcha-response') || '',
              ),
            },
          }),
        )
        setEmail(target)
        setMode('reset')
        setNotice('If an account matches that email, a recovery code has been sent.')
        return
      }
      if (mode === 'reset') {
        await unwrap(
          api.POST('/auth/password/reset', {
            body: {
              code: String(form.get('code') ?? '').trim(),
              password: String(form.get('password') ?? ''),
            },
          }),
        )
        setMode('signin')
        setNotice('Password reset. Sign in with your new password.')
        return
      }
      const creds = {
        email: String(form.get('email') ?? ''),
        password: String(form.get('password') ?? ''),
      }
      setPendingCreds(creds)
      const result = await unwrap(
        api.POST('/auth/signin', {
          body: creds,
          headers: {
            'X-Captcha-Token': String(
              form.get('cf-turnstile-response') || form.get('g-recaptcha-response') || '',
            ),
          },
        }),
      )
      if ('mfaTicket' in result) {
        const list = result.methods ?? []
        setTicket(result.mfaTicket)
        setMethods(list)
        setMfaMode(list.includes('totp') || !list.includes('email_otp') ? 'totp' : 'email_otp')
        setMode('mfa')
      } else {
        finishCookieSession(setError)
      }
    } catch (err) {
      if (
        err instanceof RequestError &&
        err.status === 403 &&
        err.code === 'mfa_enrollment_required' &&
        err.enrollmentToken
      ) {
        try {
          await startMfaEnrollment(err.enrollmentToken)
          return
        } catch (enrollErr) {
          setError(enrollErr instanceof Error ? enrollErr.message : 'Unable to start MFA enrollment')
        }
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in')
      }
      setAttempt((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div>
        <h1>
          {mode === 'mfa'
            ? 'Verify your identity'
            : mode === 'enroll'
              ? 'Set up two-factor authentication'
              : mode === 'forgot'
                ? 'Reset password'
                : mode === 'reset'
                  ? 'Enter recovery code'
                  : 'Sign in'}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {mode === 'mfa'
            ? mfaMode === 'email_otp'
              ? 'Enter the 6-digit code sent to your email.'
              : 'Enter your authenticator or recovery code.'
            : mode === 'enroll'
              ? 'Your organization requires MFA before you can access the console.'
              : mode === 'forgot'
                ? 'We will email you a one-time password reset code.'
                : mode === 'reset'
                  ? 'Enter the recovery code from your email and choose a new password.'
                  : 'Sign in to access your Klock.id console.'}
        </p>
      </div>
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-400">
          {notice}
        </div>
      )}
      {mode === 'mfa' ? (
        <>
          {methods.includes('email_otp') && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={mfaMode === 'totp' ? 'default' : 'outline'}
                onClick={() => setMfaMode('totp')}
              >
                Authenticator app
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mfaMode === 'email_otp' ? 'default' : 'outline'}
                onClick={async () => {
                  setMfaMode('email_otp')
                  if (!emailOtpSent) {
                    try {
                      await unwrap(api.POST('/auth/mfa/email-otp/challenge'))
                      setEmailOtpSent(true)
                      setNotice('Verification code sent to your email.')
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to send email OTP')
                    }
                  }
                }}
              >
                Email OTP
              </Button>
            </div>
          )}
          <Field label="Verification code">
            <Input name="code" autoComplete="one-time-code" required autoFocus />
          </Field>
        </>
      ) : mode === 'enroll' && enrollData ? (
        <>
          <Field label="Authenticator URI">
            <Input readOnly value={enrollData.url} className="font-mono text-xs" />
          </Field>
          {enrollData.backupCodes.length > 0 && (
            <div className="rounded-lg bg-muted p-3">
              <p className="mb-1 text-xs font-medium">Backup codes (shown once)</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs">
                {enrollData.backupCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </div>
          )}
          <Field label="6-digit verification code">
            <Input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
          </Field>
        </>
      ) : mode === 'forgot' ? (
        <>
          <Field label="Email address">
            <Input name="email" type="email" defaultValue={email} required autoFocus />
          </Field>
          {config.botProvider && <Captcha key={attempt} config={config} />}
        </>
      ) : mode === 'reset' ? (
        <>
          <Field label="Recovery code">
            <Input name="code" autoComplete="one-time-code" required autoFocus />
          </Field>
          <Field label="New password">
            <Input name="password" type="password" autoComplete="new-password" required />
          </Field>
        </>
      ) : (
        <>
          <Field label="Email address">
            <Input
              name="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={(e) => void discoverEmail(e.target.value)}
              required
            />
          </Field>
          {ssoStartUrl && (
            <Button type="button" variant="outline" asChild>
              <a
                href={`${ssoStartUrl.url}${ssoStartUrl.url.includes('?') ? '&' : '?'}return_to=${encodeURIComponent(location.href)}`}
              >
                Continue with {ssoStartUrl.name} <ArrowRight />
              </a>
            </Button>
          )}
          <Field label="Password">
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>
          {config.botProvider && <Captcha key={attempt} config={config} />}
        </>
      )}
      {error && <Alert>{error}</Alert>}
      <Button disabled={busy} className="h-10">
        {busy
          ? 'Please wait…'
          : mode === 'mfa'
            ? 'Verify'
            : mode === 'enroll'
              ? 'Confirm MFA'
              : mode === 'forgot'
                ? 'Send reset code'
                : mode === 'reset'
                  ? 'Update password'
                  : 'Sign in'}
        <ArrowRight />
      </Button>
      {mode === 'signin' && (
        <>
          <div className="flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              className="link"
              onClick={() => {
                setMode('forgot')
                setError('')
                setNotice('')
              }}
            >
              Forgot password?
            </button>
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={signInPasskey}
            >
              Sign in with a passkey
            </button>
          </div>
          {!!brokers.data?.brokers.length && (
            <div className="stack border-t pt-4">
              {brokers.data.brokers.map((b) => (
                <Button key={b.slug} type="button" variant="outline" asChild>
                  <a href={`${tenantBase}/auth/broker/${encodeURIComponent(b.slug)}/start?return_to=${encodeURIComponent(location.href)}`}>
                    Continue with {b.name || b.slug}
                  </a>
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      {mode !== 'signin' && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setMode('signin')
            setTicket('')
            setEnrollToken('')
            setEnrollData(undefined)
            setError('')
            setNotice('')
          }}
        >
          Back to sign in
        </Button>
      )}
    </form>
  )
}
function MemberConsole({ me, onSessionChange }: { me: Session; onSessionChange: () => void }) {
  useEffect(() => {
    document.title = 'Account & Security · Klock.id'
  }, [])
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 md:px-8">
          <Brand />
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">{me.email}</span>
            <ModeButton />
            <Button variant="outline" size="sm" onClick={signOutCurrent}>
              <LogOut size={15} /> Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-7 md:px-8 md:py-9">
        <div className="mb-7">
          <h1>Account &amp; Security</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your profile, workspaces, authentication factors, and active sessions.
          </p>
        </div>
        <Account me={me} onSessionChange={onSessionChange} />
      </main>
    </div>
  )
}

function Console({
  config,
  me,
  choices,
  onSessionChange,
}: {
  config: Config
  me: Session
  choices: Tenant[]
  onSessionChange: () => void
}) {
  const [slug, setSlug] = useState(() => location.pathname.split('/').at(-1))
  const [open, setOpen] = useState(false)
  const isAccount = slug === 'account'
  const page = pages.find((p) => p.key === slug) ?? pages[0]
  const Page = page.view
  useEffect(() => {
    const onPop = () => {
      setSlug(location.pathname.split('/').at(-1))
      setOpen(false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    document.title = `${isAccount ? 'Account & Security' : page.title} · Klock.id`
    window.scrollTo(0, 0)
  }, [isAccount, page])
  const cloud = config.deploymentMode === 'cloud'
  const plane = cloud && config.cloudControlPlaneUrl?.replace(/\/$/, '')
  return (
    <div id="admin-view" className="min-h-dvh">
      {open && (
        <button
          className="fixed inset-0 z-20 bg-black/40 lg:hidden"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 flex w-62 flex-col overflow-y-auto border-r bg-sidebar transition-transform lg:translate-x-0',
          !open && '-translate-x-full',
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between px-6">
          <Brand />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>
        {cloud && (
          <div className="mx-4 mt-3">
            <SwitchTenant choices={choices} />
          </div>
        )}
        <nav className="flex-1 px-3 pb-4">
          {pages.map((item, i) => (
            <div key={item.key}>
              {item.group !== pages[i - 1]?.group && (
                <p className="mt-6 mb-2 px-3 text-xs font-medium text-muted-foreground">{item.group}</p>
              )}
              <a
                href={`${tenantBase}/${item.key}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                  e.preventDefault()
                  if (slug !== item.key) history.pushState(null, '', e.currentTarget.href)
                  setSlug(item.key)
                  setOpen(false)
                }}
                aria-current={item === page ? 'page' : undefined}
                className={cn(
                  'mb-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium',
                  item === page ? 'bg-primary/10 text-brand' : 'text-foreground/80 hover:bg-muted',
                )}
              >
                <item.icon size={17} strokeWidth={1.8} />
                {item.title}
              </a>
            </div>
          ))}
          {plane && (
            <div className="mt-5 border-t pt-4">
              {[
                ['Billing', 'billing'],
                ['Custom domains', 'custom-domains'],
              ].map(([label, path]) => (
                <a
                  key={path}
                  className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm hover:bg-muted"
                  href={`${plane}/t/${tenantSlug}/${path}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {label}
                  <ExternalLink size={14} />
                </a>
              ))}
            </div>
          )}
        </nav>
        <div className="flex items-center gap-2 border-t p-4">
          <a
            href={`${tenantBase}/account`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
              e.preventDefault()
              if (slug !== 'account') history.pushState(null, '', e.currentTarget.href)
              setSlug('account')
              setOpen(false)
            }}
            className="flex min-w-0 grow items-center gap-2 rounded-lg p-1 hover:bg-muted"
            title="Account & Security"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-brand">
              {me.email.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 grow">
              <p className="truncate text-sm font-medium" title={me.email}>
                {me.email}
              </p>
              <p className="text-xs text-muted-foreground">Administrator</p>
            </div>
          </a>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            title="Sign out"
            onClick={signOutCurrent}
          >
            <LogOut size={16} />
          </Button>
        </div>
      </aside>
      <main className="lg:ml-62">
        <header className="border-b">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 md:px-8">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation"
              onClick={() => setOpen(true)}
            >
              <Menu />
            </Button>
            <span className="text-sm text-muted-foreground">
              {isAccount ? 'Personal' : page.group}
            </span>
            <ChevronDown size={14} className="-rotate-90 text-muted-foreground" />
            <span className="grow text-sm font-medium">
              {isAccount ? 'Account & Security' : page.title}
            </span>
            <ModeButton />
          </div>
        </header>
        <div className="mx-auto max-w-7xl px-4 py-7 md:px-8 md:py-9">
          <div className="mb-7">
            <h1>{isAccount ? 'Account & Security' : page.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {isAccount
                ? 'Manage your personal sessions, passkeys, MFA factors, and credentials.'
                : page.description}
            </p>
          </div>
          {isAccount ? <Account me={me} onSessionChange={onSessionChange} /> : <Page />}
        </div>
      </main>
    </div>
  )
}
function App() {
  const [config, setConfig] = useState<Config>()
  const [state, setState] = useState<{ me: Session; choices: Tenant[]; admin: boolean }>()
  const [reloadTick, setReloadTick] = useState(0)
  const [error, setError] = useState('')
  const [guest, setGuest] = useState(false)
  const [chooseTenant, setChooseTenant] = useState(false)
  const [firstRun, setFirstRun] = useState(false)
  useEffect(() => {
    async function boot() {
      if (!tenantSlug || tenantSlug === 'default') {
        const required = await setupRequired()
        if (required) {
          if (location.pathname === '/setup') setFirstRun(true)
          else location.replace('/setup')
          return
        }
        if (!tenantSlug && (required === false || location.pathname === '/setup')) {
          location.replace(required === false ? '/t/default/users' : '/')
          return
        }
      }
      const cfg = await unwrap(api.GET('/api/v1/system/config'))
      if (!tenantSlug) {
        location.replace(
          `/t/${cfg.deploymentMode === 'standalone' ? 'default' : encodeURIComponent(cfg.defaultTenant)}/users`,
        )
        return
      }
      setConfig(cfg)
      const params = new URLSearchParams(location.search)
      const handoff = params.get('klk_handoff')
      if (handoff) {
        await unwrap(api.POST('/auth/session/handoff', { body: { token: handoff } }))
        params.delete('klk_handoff')
        const clean = params.toString()
        history.replaceState(null, '', location.pathname + (clean ? `?${clean}` : ''))
      }
      const me = await unwrap(api.GET('/auth/session/me'))
      const admin = me.permissions.includes('klock.admin') || me.roles.includes('klock.admin')
      const choices = admin ? await unwrap(api.GET('/api/v1/admin/tenants')) : []
      setState({ me, choices, admin })
    }
    boot().catch((err) => {
      if (err instanceof RequestError && err.status === 404 && !tenantSlug) {
        setChooseTenant(true)
        return
      }
      if (err instanceof RequestError && err.status === 401) setGuest(true)
      else
        setError(
          err instanceof RequestError && err.status === 403
            ? 'Your account does not have access to this tenant.'
            : err.message,
        )
    })
  }, [reloadTick])
  const refreshSession = () => setReloadTick((n) => n + 1)
  if (config && state) {
    return state.admin ? (
      <Console config={config} me={state.me} choices={state.choices} onSessionChange={refreshSession} />
    ) : (
      <MemberConsole me={state.me} onSessionChange={refreshSession} />
    )
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
      <div className="absolute top-4 right-4">
        <ModeButton />
      </div>
      <div className="w-full max-w-[410px]">
        <div className="mb-6 flex justify-center">
          <Brand />
        </div>
        <Card className="stack p-7 sm:p-8">
          {(chooseTenant || config?.deploymentMode === 'cloud') && <SwitchTenant choices={[]} />}
          {chooseTenant ? (
            <p className="muted">Enter your tenant slug to sign in to the console.</p>
          ) : error ? (
            <>
              <h1>Console unavailable</h1>
              <Alert>{error}</Alert>
              <Button onClick={() => location.reload()} variant="outline">
                Try again
              </Button>
              {config && (
                <button type="button" className="link text-center" onClick={signOutCurrent}>
                  Sign out
                </button>
              )}
            </>
          ) : firstRun ? (
            <FirstRunSetup />
          ) : config && guest ? (
            <Login config={config} />
          ) : (
            <Loading />
          )}
        </Card>
        {guest && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <LockKeyhole size={13} /> Protected by Klock.id
          </p>
        )}
      </div>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
