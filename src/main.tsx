import { createRoot } from 'react-dom/client'
import { useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import {
  AppWindow,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronsUpDown,
  ExternalLink,
  Fingerprint,
  History,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserRound,
  Users as UsersIcon,
  Webhook,
  X,
} from 'lucide-react'
import { api, RequestError, tenantSlug, tenantBase, unwrap, useLoad } from './api/client'
import type { components } from './api/schema'
import { Alert, Button, Card, Dialog, Field, Input, Loading, cn } from './components/ui'
import { Overview } from './pages/Overview'
import { ApiKeys } from './pages/ApiKeys'
import { Features } from './pages/Features'
import { Users } from './pages/Users'
import { Organizations } from './pages/Organizations'
import { Roles } from './pages/Roles'
import { Clients } from './pages/Clients'
import { MyApps } from './pages/MyApps'
import { Brokers } from './pages/Brokers'
import { AuditLogs } from './pages/AuditLogs'
import { Analytics } from './pages/Analytics'
import { SecurityAlerts } from './pages/SecurityAlerts'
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
type PageView = (props: { navigate: (key: string) => void; issuer: string }) => ReactNode

const groupDefs = {
  applications: { title: 'Applications', hint: 'OIDC clients, API keys and webhooks', icon: AppWindow },
  directory: { title: 'Directory', hint: 'App users, organizations, roles and SCIM', icon: UsersIcon },
  authentication: { title: 'Authentication', hint: 'Sign-in, SSO and MFA', icon: ShieldCheck },
  customization: { title: 'Customization', hint: 'Email and SMS delivery', icon: Bell },
  monitoring: { title: 'Monitoring', hint: 'Analytics, audit logs and security alerts', icon: History },
  settings: { title: 'Settings', hint: 'Tenant features and capabilities', icon: SlidersHorizontal },
} as const
type GroupKey = keyof typeof groupDefs

const pages: {
  key: string
  title: string
  icon: typeof UsersIcon
  view: PageView
  group: GroupKey | 'top' | 'personal'
  description: string
}[] = [
  {
    key: 'overview',
    title: 'Dashboard',
    icon: LayoutDashboard,
    view: Overview as unknown as PageView,
    group: 'top',
    description: 'Monitor tenant activity, review recent changes and connect applications.',
  },
  {
    key: 'my-apps',
    title: 'My Apps',
    icon: AppWindow,
    view: MyApps as unknown as PageView,
    group: 'applications',
    description: 'Launch published single sign-on applications assigned to your role or account.',
  },
  {
    key: 'clients',
    title: 'OIDC Clients',
    icon: AppWindow,
    view: Clients,
    group: 'applications',
    description: 'Register and manage OAuth 2.1 and OpenID Connect applications for this tenant.',
  },
  {
    key: 'api-keys',
    title: 'API Keys',
    icon: KeyRound,
    view: ApiKeys as unknown as PageView,
    group: 'applications',
    description: 'Give backend services scoped access to the tenant API and revoke keys when no longer needed.',
  },
  {
    key: 'webhooks',
    title: 'Webhooks',
    icon: Webhook,
    view: Webhooks as unknown as PageView,
    group: 'applications',
    description: 'Send identity events to your endpoints and inspect delivery attempts.',
  },
  {
    key: 'users',
    title: 'App Users',
    icon: UsersIcon,
    view: Users as unknown as PageView,
    group: 'directory',
    description: 'Invite, import and manage the people who sign in to your applications.',
  },
  {
    key: 'roles',
    title: 'Roles & Permissions',
    icon: KeyRound,
    view: Roles as unknown as PageView,
    group: 'directory',
    description: 'Define what app users can do with roles that apply across the tenant or an organization.',
  },
  {
    key: 'scim',
    title: 'SCIM Provisioning',
    icon: Fingerprint,
    view: Scim,
    group: 'directory',
    description: 'Issue SCIM 2.0 tokens for directory sync and map identity provider groups to roles.',
  },
  {
    key: 'organizations',
    title: 'Organizations',
    icon: Building2,
    view: Organizations as unknown as PageView,
    group: 'directory',
    description: 'Manage customer members, invitations and organization roles.',
  },
  {
    key: 'brokers',
    title: 'Identity Providers',
    icon: Fingerprint,
    view: Brokers as unknown as PageView,
    group: 'authentication',
    description: 'Connect social sign-in or route users to enterprise SSO by email domain.',
  },
  {
    key: 'security',
    title: 'Security & MFA',
    icon: ShieldCheck,
    view: Security as unknown as PageView,
    group: 'authentication',
    description: 'Set sign-up and MFA policies, limit sessions and protect sign-in against automated attacks.',
  },
  {
    key: 'notifications',
    title: 'Email & SMS',
    icon: Bell,
    view: Notifications as unknown as PageView,
    group: 'customization',
    description: 'Connect an SMTP server or SMS provider, customize email templates and send test messages.',
  },
  {
    key: 'analytics',
    title: 'Analytics',
    icon: BarChart3,
    view: Analytics as unknown as PageView,
    group: 'monitoring',
    description: 'Track successful and failed sign-ins, MFA adoption, SSO success and security signals over time.',
  },
  {
    key: 'audit-logs',
    title: 'Audit Logs',
    icon: History,
    view: AuditLogs as unknown as PageView,
    group: 'monitoring',
    description: 'Investigate sign-ins and administrative changes, and export records for security reviews.',
  },
  {
    key: 'security-alerts',
    title: 'Security Alerts',
    icon: ShieldAlert,
    view: SecurityAlerts as unknown as PageView,
    group: 'monitoring',
    description: 'Triage refresh-token replay, repeated sign-in failures, MFA removal and privilege changes.',
  },
  {
    key: 'features',
    title: 'All Features',
    icon: SlidersHorizontal,
    view: Features as unknown as PageView,
    group: 'settings',
    description: 'Enable sign-in methods, account linking and access controls for this tenant.',
  },
  {
    key: 'account',
    title: 'My account & security',
    icon: UserRound,
    view: Account as unknown as PageView,
    group: 'personal',
    description: 'Update your profile, avatar, sign-in methods, passkeys and security credentials.',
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
function storedTheme(): 'dark' | 'light' | null {
  const match = document.cookie.match(/(?:^|;\s*)klk_theme=(dark|light)/)
  if (match) return match[1] as 'dark' | 'light'
  const local = localStorage.getItem('theme')
  return local === 'dark' || local === 'light' ? local : null
}
function writeTheme(value: 'dark' | 'light') {
  localStorage.setItem('theme', value)
  const parts = location.hostname.split('.')
  const domain = parts.length > 1 ? `; domain=.${parts.slice(-2).join('.')}` : ''
  document.cookie = `klk_theme=${value}; path=/; max-age=31536000; samesite=lax${domain}`
}
function ModeButton() {
  const [dark, setDark] = useState(() => {
    const stored = storedTheme()
    return stored ? stored === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      title={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={() => {
        const next = dark ? 'light' : 'dark'
        writeTheme(next)
        setDark(next === 'dark')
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
              href={`/t/${encodeURIComponent(t.slug)}/overview`}
            >
              {t.name}
              <span className="muted">{t.slug}</span>
            </a>
          ))}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              location.assign(`/t/${new FormData(e.currentTarget).get('slug')}/overview`)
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
function safeAvatarUrl(raw: string | undefined) {
  const value = String(raw ?? '').trim()
  if (!value || value.length > 2048) return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}
function initials(name: string | undefined, email: string) {
  const clean = String(name ?? '').trim()
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean)
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase()
  }
  return (email.trim().slice(0, 2) || 'U').toUpperCase()
}
function Avatar({ me, size = 'size-8' }: { me: Session; size?: string }) {
  const [failed, setFailed] = useState(false)
  const url = safeAvatarUrl(me.picture)
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-brand',
        size,
      )}
      aria-hidden="true"
    >
      {url && !failed ? (
        <img
          src={url}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(me.name, me.email)
      )}
    </span>
  )
}
function WorkspaceMenu({ choices }: { choices: Tenant[] }) {
  const current = choices.find((choice) => choice.slug === tenantSlug) ?? choices[0]
  const label = current?.name || tenantSlug || 'Tenant'
  return (
    <details className="relative">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Building2 size={15} className="text-muted-foreground" />
        <span className="max-w-40 truncate">{label}</span>
        <span className="muted hidden max-w-32 truncate font-mono sm:inline">{current?.slug || tenantSlug}</span>
        <ChevronsUpDown size={14} className="text-muted-foreground" />
      </summary>
      <div className="absolute top-full left-0 z-50 mt-2 w-80 rounded-xl border bg-card p-2 shadow-xl">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Tenants</p>
        {choices.length === 0 ? (
          <p className="muted px-2 py-2">No other tenants available.</p>
        ) : (
          choices.map((choice) => (
            <a
              key={choice.slug}
              href={`/t/${encodeURIComponent(choice.slug)}/overview`}
              className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{choice.name}</span>
                <span className="muted block truncate font-mono">{choice.slug}</span>
              </span>
              {choice.slug === tenantSlug && <Check size={15} className="shrink-0 text-brand" />}
            </a>
          ))
        )}
        <form
          className="mt-2 border-t pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            const slug = String(new FormData(event.currentTarget).get('slug') ?? '').trim()
            if (slug) location.assign(`/t/${encodeURIComponent(slug)}/overview`)
          }}
        >
          <div className="flex gap-2">
            <Input
              name="slug"
              aria-label="Switch to tenant slug"
              placeholder="tenant-slug"
              pattern="[a-z0-9][a-z0-9\-]{0,62}"
              required
              className="h-8 text-xs"
            />
            <Button type="submit" size="sm" variant="outline">
              Switch
            </Button>
          </div>
        </form>
      </div>
    </details>
  )
}
function UserMenu({
  me,
  onAccount,
  onMyApps,
}: {
  me: Session
  onAccount: () => void
  onMyApps?: () => void
}) {
  function close(event: MouseEvent) {
    event.currentTarget.closest('details')?.removeAttribute('open')
  }
  return (
    <details className="relative">
      <summary
        className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-2 hover:bg-muted [&::-webkit-details-marker]:hidden"
        aria-label="Account menu"
      >
        <Avatar me={me} />
        <span className="hidden max-w-40 truncate text-sm font-medium md:inline">{me.email}</span>
        <ChevronDown size={14} className="hidden text-muted-foreground md:inline" />
      </summary>
      <div className="absolute top-full right-0 z-50 mt-2 w-64 rounded-xl border bg-card p-2 shadow-xl">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <Avatar me={me} size="size-9" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{me.name || me.email}</p>
            <p className="muted truncate">{me.email}</p>
          </div>
        </div>
        <div className="my-1 border-t" />
        {onMyApps && (
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted"
            onClick={(event) => {
              close(event)
              onMyApps()
            }}
          >
            <AppWindow size={15} /> My Apps
          </button>
        )}
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted"
          onClick={(event) => {
            close(event)
            onAccount()
          }}
        >
          <UserRound size={15} /> My account &amp; security
        </button>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-destructive hover:bg-destructive/10"
          onClick={signOutCurrent}
        >
          <LogOut size={15} /> Sign out
        </button>
      </div>
    </details>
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
function RolePill({ admin }: { admin: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium',
        admin
          ? 'border-primary/25 bg-primary/10 text-brand'
          : 'border-border bg-muted text-muted-foreground',
      )}
      title={admin ? 'Tenant administrator' : 'Member account'}
    >
      {admin ? 'Admin' : 'Member'}
    </span>
  )
}

function MemberConsole({ me, onSessionChange }: { me: Session; onSessionChange: () => void }) {
  const [section, setSection] = useState<'account' | 'my-apps'>(() =>
    location.pathname.endsWith('/my-apps') ? 'my-apps' : 'account',
  )
  useEffect(() => {
    document.title = `${section === 'my-apps' ? 'My Apps' : 'My account & security'} · Klock.id`
  }, [section])
  useEffect(() => {
    const onPop = () =>
      setSection(location.pathname.endsWith('/my-apps') ? 'my-apps' : 'account')
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  function navigate(next: 'account' | 'my-apps') {
    if (next !== section) history.pushState(null, '', `${tenantBase}/${next}`)
    setSection(next)
  }
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur md:px-6">
        <a
          href={`${tenantBase}/${section}`}
          className="flex items-center"
          aria-label="Klock.id"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            navigate(section)
          }}
        >
          <Brand />
        </a>
        <span className="hidden text-sm text-muted-foreground sm:inline">/</span>
        <span className="hidden max-w-48 truncate text-sm font-medium sm:inline">
          {tenantSlug || 'Account'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="My Apps"
            title="My Apps"
            onClick={() => navigate('my-apps')}
          >
            <AppWindow size={17} />
          </Button>
          <RolePill admin={false} />
          <ModeButton />
          <UserMenu
            me={me}
            onMyApps={() => navigate('my-apps')}
            onAccount={() => navigate('account')}
          />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-7 md:px-8 md:py-9">
        <div className="mb-7">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Personal
          </p>
          <h1 className="mt-1">{section === 'my-apps' ? 'My Apps' : 'My account & security'}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            {section === 'my-apps'
              ? 'Launch published single sign-on applications assigned to your account.'
              : 'Manage your profile, authentication factors, passkeys, linked identities, and active sessions.'}
          </p>
        </div>
        {section === 'my-apps' ? (
          <MyApps userId={me.id} />
        ) : (
          <Account me={me} onSessionChange={onSessionChange} />
        )}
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
  const [slug, setSlug] = useState(() => {
    const raw = location.pathname.split('/').filter(Boolean).at(-1) || 'overview'
    return pages.some((item) => item.key === raw) ? raw : 'overview'
  })
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('klock.sidebar.collapsed') === 'true',
  )
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.keys(groupDefs).map((key) => [key, true])),
  )
  const isAccount = slug === 'account'
  const page = pages.find((item) => item.key === slug) ?? pages[0]
  const Page = page.view

  useEffect(() => {
    const onPop = () => {
      const raw = location.pathname.split('/').filter(Boolean).at(-1) || 'overview'
      setSlug(pages.some((item) => item.key === raw) ? raw : 'overview')
      setOpen(false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    document.title = `${page.title} · Klock.id`
    window.scrollTo(0, 0)
  }, [page])

  function persistCollapsed(value: boolean) {
    setCollapsed(value)
    localStorage.setItem('klock.sidebar.collapsed', String(value))
  }

  function navigate(key: string) {
    const next = pages.find((item) => item.key === key) ?? pages[0]
    if (next.key !== slug) history.pushState(null, '', `${tenantBase}/${next.key}`)
    setSlug(next.key)
    setOpen(false)
    if (next.group !== 'top' && next.group !== 'personal') {
      setOpenGroups((previous) => ({ ...previous, [next.group]: true }))
    }
  }

  function toggleGroup(key: GroupKey) {
    if (collapsed) {
      persistCollapsed(false)
      setOpenGroups((previous) => ({ ...previous, [key]: true }))
      return
    }
    setOpenGroups((previous) => ({ ...previous, [key]: !previous[key] }))
  }

  const topItem = pages.find((item) => item.group === 'top') ?? pages[0]
  const TopIcon = topItem.icon

  return (
    <div id="admin-view" className="min-h-dvh bg-background">
      <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur md:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Open navigation"
          onClick={() => setOpen(true)}
        >
          <Menu />
        </Button>
        <a
          href={`${tenantBase}/overview`}
          className="flex shrink-0 items-center"
          aria-label="Klock.id dashboard"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            navigate('overview')
          }}
        >
          <Brand />
        </a>
        <span className="hidden h-6 w-px bg-border sm:block" />
        <div className="hidden min-w-0 sm:block">
          <WorkspaceMenu choices={choices} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="My Apps"
            title="My Apps"
            onClick={() => navigate('my-apps')}
          >
            <AppWindow size={17} />
          </Button>
          <RolePill admin />
          <ModeButton />
          <UserMenu
            me={me}
            onMyApps={() => navigate('my-apps')}
            onAccount={() => navigate('account')}
          />
        </div>
      </header>
      {open && (
        <button
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={cn(
          'fixed top-16 bottom-0 left-0 z-30 flex w-64 flex-col border-r bg-sidebar transition-transform lg:translate-x-0',
          collapsed ? 'lg:w-16' : 'lg:w-64',
          !open && '-translate-x-full',
        )}
        aria-label="Administration navigation"
      >
        <div
          className={cn(
            'flex h-12 shrink-0 items-center gap-2 border-b px-3',
            collapsed && 'lg:justify-center',
          )}
        >
          {!collapsed && (
            <span className="text-xs font-medium text-muted-foreground">Navigation</span>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto hidden size-8 lg:inline-flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => persistCollapsed(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-8 lg:hidden"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          >
            <X size={16} />
          </Button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          <a
            href={`${tenantBase}/${topItem.key}`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              navigate(topItem.key)
            }}
            aria-current={page.key === topItem.key ? 'page' : undefined}
            title={collapsed ? topItem.title : undefined}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-normal transition-colors',
              collapsed && 'lg:justify-center lg:px-2',
              page.key === topItem.key
                ? 'bg-primary/10 font-medium text-brand'
                : 'text-foreground hover:bg-muted',
            )}
          >
            <TopIcon size={17} strokeWidth={1.8} />
            {!collapsed && <span className="truncate">{topItem.title}</span>}
          </a>
          {(Object.keys(groupDefs) as GroupKey[]).map((key) => {
            const group = groupDefs[key]
            const GroupIcon = group.icon
            const items = pages.filter((item) => item.group === key)
            const active = items.some((item) => item.key === page.key)
            const expanded = Boolean(openGroups[key])
            return (
              <div key={key} className="mt-3">
                {collapsed ? (
                  <button
                    type="button"
                    title={group.title}
                    aria-label={group.title}
                    onClick={() => toggleGroup(key)}
                    className={cn(
                      'flex w-full items-center justify-center rounded-lg px-2 py-2.5 text-sm transition-colors',
                      active ? 'bg-primary/10 text-brand' : 'text-foreground/70 hover:bg-muted',
                    )}
                  >
                    <GroupIcon size={18} strokeWidth={1.8} />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggleGroup(key)}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-normal text-foreground hover:bg-muted"
                      title={`${group.title}: ${group.hint}`}
                    >
                      <GroupIcon size={16} />
                      <span className="grow text-left">{group.title}</span>
                      <ChevronDown
                        size={13}
                        className={cn('transition-transform', !expanded && '-rotate-90')}
                      />
                    </button>
                    {expanded && (
                      <div className="mt-1 space-y-0.5">
                        {items.map((item) => {
                          const Icon = item.icon
                          return (
                            <a
                              key={item.key}
                              href={`${tenantBase}/${item.key}`}
                              onClick={(event) => {
                                if (
                                  event.metaKey ||
                                  event.ctrlKey ||
                                  event.shiftKey ||
                                  event.altKey
                                )
                                  return
                                event.preventDefault()
                                navigate(item.key)
                              }}
                              aria-current={page.key === item.key ? 'page' : undefined}
                              className={cn(
                                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-normal transition-colors',
                                page.key === item.key
                                  ? 'bg-primary/10 font-medium text-brand'
                                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                              )}
                            >
                              <Icon size={16} strokeWidth={1.8} />
                              <span className="truncate">{item.title}</span>
                            </a>
                          )
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </nav>
        <div className="border-t p-2">
          {collapsed ? (
            <button
              type="button"
              title="My account & security"
              aria-label="My account & security"
              onClick={() => navigate('account')}
              className="flex w-full items-center justify-center rounded-lg p-2 hover:bg-muted"
            >
              <Avatar me={me} size="size-8" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('account')}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-muted',
                isAccount && 'bg-primary/10',
              )}
            >
              <Avatar me={me} size="size-8" />
              <span className="min-w-0 grow">
                <span className="block truncate text-sm font-medium">{me.name || me.email}</span>
                <span className="muted block truncate">My account &amp; security</span>
              </span>
            </button>
          )}
        </div>
      </aside>
      <div className={cn('transition-[margin]', collapsed ? 'lg:ml-16' : 'lg:ml-64')}>
        <main className="mx-auto w-full max-w-7xl px-4 py-7 md:px-8 md:py-9">
          <div className="mb-7">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {isAccount
                ? 'Personal'
                : page.group === 'top'
                  ? 'Tenant'
                  : groupDefs[page.group as GroupKey]?.title}
            </p>
            <h1 className="mt-1">{page.title}</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{page.description}</p>
          </div>
          {isAccount ? (
            <Account me={me} onSessionChange={onSessionChange} />
          ) : page.key === 'overview' ? (
            <Overview config={config} me={me} choices={choices} navigate={navigate} />
          ) : page.key === 'my-apps' ? (
            <MyApps userId={me.id} admin onOpenClients={() => navigate('clients')} />
          ) : (
            <Page
              navigate={navigate}
              issuer={choices.find((choice) => choice.slug === tenantSlug)?.issuerUrl || location.origin + tenantBase}
            />
          )}
        </main>
      </div>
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
          location.replace(required === false ? '/t/default/overview' : '/')
          return
        }
      }
      const cfg = await unwrap(api.GET('/api/v1/system/config'))
      if (!tenantSlug) {
        location.replace(
          `/t/${cfg.deploymentMode === 'standalone' ? 'default' : encodeURIComponent(cfg.defaultTenant)}/overview`,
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
