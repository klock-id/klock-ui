import { createRoot } from 'react-dom/client'
import { Fragment, useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Code2,
  ExternalLink,
  Fingerprint,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  TrendingUp,
  UserRound,
  Users as UsersIcon,
  Webhook,
  X,
} from 'lucide-react'
import { api, consoleBase, personalPath, RequestError, tenantSlug, tenantBase, unwrap, useLoad } from './api/client'
import type { components } from './api/schema'
import { Alert, Button, Card, Dialog, Field, Input, Loading, cn } from './components/ui'
import { Overview } from './pages/Overview'
import { ApiKeys } from './pages/ApiKeys'
import { Features } from './pages/Features'
import { Users } from './pages/Users'
import { Organizations } from './pages/Organizations'
import { OrganizationConsole, orgSections, type OrgSection } from './pages/OrganizationConsole'
import { Roles } from './pages/Roles'
import { Clients } from './pages/Clients'
import { ClientScopes } from './pages/ClientScopes'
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
import { OrgSetupPortal } from './pages/OrgSetupPortal'
import { serializeCredential, toRequestOptions } from './lib/webauthn'
import './style.css'

type Config = components['schemas']['SystemConfig']
type Tenant = components['schemas']['TenantInfo']
type Session = components['schemas']['CurrentSession']
type PageView = (props: { navigate: (key: string) => void; issuer: string }) => ReactNode

const groupDefs = {
  applications: { title: 'Applications', hint: 'OIDC clients, SAML apps and scopes', icon: Package },
  directory: { title: 'Directory', hint: 'App users, roles and SCIM', icon: UsersIcon },
  authentication: { title: 'Authentication', hint: 'Sign-in methods, SSO and policies', icon: ShieldCheck },
  developers: { title: 'Developers', hint: 'API keys and webhooks', icon: Code2 },
  monitoring: { title: 'Monitoring', hint: 'Analytics, audit logs and security alerts', icon: TrendingUp },
  settings: { title: 'Settings', hint: 'Branding, messaging and tenant capabilities', icon: Layers },
  personal: { title: 'Personal', hint: 'Your apps and account security', icon: UserRound },
} as const
type GroupKey = keyof typeof groupDefs

const pages: {
  key: string
  title: string
  icon: typeof UsersIcon
  view: PageView
  group: GroupKey | 'top'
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
    key: 'organizations',
    title: 'Organizations',
    icon: Building2,
    view: Organizations as unknown as PageView,
    group: 'top',
    description: 'Manage customer members, invitations and organization roles.',
  },
  {
    key: 'applications',
    title: 'Applications',
    icon: AppWindow,
    view: Clients,
    group: 'applications',
    description: 'Register and manage OIDC and SAML 2.0 applications for this tenant.',
  },
  {
    key: 'client-scopes',
    title: 'Client Scopes',
    icon: Layers,
    view: ClientScopes,
    group: 'applications',
    description: 'Define reusable OIDC scopes, default assignments and token claim mappers.',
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
    title: 'Directory Sync (SCIM)',
    icon: Fingerprint,
    view: Scim,
    group: 'directory',
    description:
      'Configure inbound SCIM 2.0 directory sync for Workforce IdP or org-scoped B2B SaaS and map groups to roles.',
  },
  {
    key: 'identity-providers',
    title: 'Identity Providers',
    icon: Fingerprint,
    view: Brokers as unknown as PageView,
    group: 'authentication',
    description: 'Connect social sign-in or route users to enterprise SSO by email domain.',
  },
  {
    key: 'security',
    title: 'Security & Policies',
    icon: ShieldCheck,
    view: Security as unknown as PageView,
    group: 'authentication',
    description: 'Set sign-up and MFA policies, limit sessions and protect sign-in against automated attacks.',
  },
  {
    key: 'api-keys',
    title: 'API Keys',
    icon: KeyRound,
    view: ApiKeys as unknown as PageView,
    group: 'developers',
    description: 'Give backend services scoped access to the tenant API and revoke keys when no longer needed.',
  },
  {
    key: 'webhooks',
    title: 'Webhooks',
    icon: Webhook,
    view: Webhooks as unknown as PageView,
    group: 'developers',
    description: 'Send identity events to your endpoints and inspect delivery attempts.',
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
    key: 'alerts',
    title: 'Security Alerts',
    icon: ShieldAlert,
    view: SecurityAlerts as unknown as PageView,
    group: 'monitoring',
    description: 'Triage refresh-token replay, repeated sign-in failures, MFA removal and privilege changes.',
  },
  {
    key: 'branding',
    title: 'Branding',
    icon: Bell,
    view: Notifications as unknown as PageView,
    group: 'settings',
    description: 'Customize email and SMS delivery, brand templates and test messages.',
  },
  {
    key: 'settings',
    title: 'Tenant Settings',
    icon: SlidersHorizontal,
    view: Features as unknown as PageView,
    group: 'settings',
    description: 'Configure tenant capabilities, feature flags and access controls.',
  },
  {
    key: 'apps',
    title: 'My Apps',
    icon: AppWindow,
    view: MyApps as unknown as PageView,
    group: 'personal',
    description: 'Launch published single sign-on applications assigned to your role or account.',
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
              href={`/dashboard/${encodeURIComponent(t.slug)}/overview`}
            >
              {t.name}
              <span className="muted">{t.slug}</span>
            </a>
          ))}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const slug = String(new FormData(e.currentTarget).get('slug') ?? '').trim()
              if (slug) location.assign(`/dashboard/${encodeURIComponent(slug)}/overview`)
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
              href={`/dashboard/${encodeURIComponent(choice.slug)}/overview`}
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
            if (slug) location.assign(`/dashboard/${encodeURIComponent(slug)}/overview`)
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
function ScopeSwitcher({
  orgs,
  orgScope,
  activeOrgName,
  delegated = false,
  onSelectTenant,
  onSelectOrg,
  onManageOrganizations,
}: {
  orgs: { id: string; name: string; slug: string }[]
  orgScope: OrgScope | null
  activeOrgName: string
  delegated?: boolean
  onSelectTenant: () => void
  onSelectOrg: (orgId: string) => void
  onManageOrganizations: () => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: globalThis.MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const matchedOrg = orgScope ? findOrg(orgs, orgScope.orgId || orgScope.orgRef) : undefined
  const orgLabel =
    activeOrgName ||
    matchedOrg?.name ||
    orgScope?.orgSlug ||
    orgScope?.orgRef ||
    'Organization'

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={delegated ? 'Switch organization' : 'Switch between Tenant Admin and Organization Console'}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:bg-muted"
      >
        <Layers size={15} className="text-muted-foreground" />
        <span className="max-w-52 truncate">
          {orgScope || delegated ? `Organization Admin · ${orgLabel}` : 'Tenant Admin'}
        </span>
        <ChevronsUpDown size={14} className="text-muted-foreground" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full left-0 z-50 mt-2 w-72 rounded-xl border bg-card p-2 shadow-xl"
        >
          {!delegated && (
            <>
              <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Console scope</p>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  setOpen(false)
                  onSelectTenant()
                }}
              >
                <span className="font-medium">Tenant Admin</span>
                {!orgScope && <Check size={15} className="shrink-0 text-brand" />}
              </button>
              <div className="my-1.5 border-t" />
            </>
          )}
          <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Organizations</p>
          <div className="max-h-60 overflow-y-auto">
            {orgs.length === 0 ? (
              <p className="muted px-2 py-2">No organizations yet.</p>
            ) : (
              orgs.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    setOpen(false)
                    onSelectOrg(org.id)
                  }}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{org.name}</span>
                    <span className="muted block truncate font-mono">{org.slug}</span>
                  </span>
                  {(orgScope?.orgId === org.id || matchedOrg?.id === org.id) && (
                    <Check size={15} className="shrink-0 text-brand" />
                  )}
                </button>
              ))
            )}
          </div>
          {!delegated && (
            <>
              <div className="my-1.5 border-t" />
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium text-brand hover:bg-muted"
                onClick={() => {
                  setOpen(false)
                  onManageOrganizations()
                }}
              >
                <Building2 size={15} /> Manage organizations
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
function UserMenu({
  me,
  onAccount,
  onMyApps,
  onSignOut,
}: {
  me: Session
  onAccount: () => void
  onMyApps?: () => void
  onSignOut?: () => void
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
          onClick={() => {
            onSignOut?.()
            void signOutCurrent()
          }}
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
  const [step, setStep] = useState<'identifier' | 'sso' | 'password' | 'otp'>('identifier')
  const [ticket, setTicket] = useState('')
  const [methods, setMethods] = useState<string[]>([])
  const [mfaMode, setMfaMode] = useState<'totp' | 'email_otp'>('totp')
  const [emailOtpSent, setEmailOtpSent] = useState(false)
  const [enrollToken, setEnrollToken] = useState('')
  const [enrollData, setEnrollData] = useState<{ url: string; backupCodes: string[] }>()
  const [pendingCreds, setPendingCreds] = useState<{ email: string; password: string }>()
  const [email, setEmail] = useState('')
  const [ssoMatch, setSsoMatch] = useState<{
    name: string
    organizationName: string
    url: string
  }>()
  const [otpChallengeId, setOtpChallengeId] = useState('')
  const [notice, setNotice] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('verified') === '1') return 'Email verified. Sign in to continue.'
    if (params.get('password_set') === '1') return 'Password set. Sign in with your new password.'
    return ''
  })
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('verified') && !params.has('password_set')) return
    params.delete('verified')
    params.delete('password_set')
    const query = params.toString()
    const path = window.location.pathname === '/login' ? '/' : window.location.pathname
    window.history.replaceState(null, '', path + (query ? `?${query}` : '') + (window.location.hash || ''))
  }, [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const brokers = useLoad(() =>
    unwrap(api.GET('/auth/brokers')).catch(
      () => ({ brokers: [] }) as components['schemas']['AuthBrokers'],
    ),
  )

  function handleMfaOrSignedIn(result: unknown) {
    if (result && typeof result === 'object' && 'mfaTicket' in result) {
      const mfa = result as { mfaTicket: string; methods?: string[] }
      const list = mfa.methods ?? []
      setTicket(mfa.mfaTicket)
      setMethods(list)
      setMfaMode(list.includes('totp') || !list.includes('email_otp') ? 'totp' : 'email_otp')
      setMode('mfa')
      return
    }
    finishCookieSession(setError)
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
      const result = await unwrap(
        api.POST('/auth/passkeys/login/finish', {
          body: { ceremonyId: begin.ceremonyId, credential: serializeCredential(credential) },
        }),
      )
      handleMfaOrSignedIn(result)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with passkey'
      if ((err as { status?: number })?.status === 401 || /invalid or expired credentials/i.test(msg)) {
        setError('No passkey found for this account. Sign in with your password first, then add a passkey in Account & security.')
      } else {
        setError(msg)
      }
    } finally {
      setBusy(false)
    }
  }

  async function sendEmailOtp(isResend = false) {
    const clean = email.trim()
    if (!clean) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await unwrap(
        api.POST('/auth/passwordless/start', { body: { email: clean, method: 'otp' } }),
      )
      setOtpChallengeId(res.challengeId)
      setStep('otp')
      setNotice(
        isResend
          ? 'A new 6-digit sign-in code has been sent to your email.'
          : 'We sent a 6-digit sign-in code to your email.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send sign-in code')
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
        const code = String(form.get('code') ?? '').replace(/[\s-]+/g, '')
        if (mfaMode === 'email_otp') {
          await unwrap(
            api.POST('/auth/mfa/email-otp/verify', {
              body: { code },
            }),
          )
        } else {
          await unwrap(
            api.POST('/auth/mfa/verify', {
              body: { mfaTicket: ticket, code },
            }),
          )
        }
        finishCookieSession(setError)
        return
      }
      if (mode === 'enroll') {
        await unwrap(
          api.POST('/auth/mfa/confirm', {
            body: { code: String(form.get('code') ?? '').replace(/[\s-]+/g, '') },
            headers: { 'X-Klock-Enrollment-Token': enrollToken },
          }),
        )
        setEnrollToken('')
        setEnrollData(undefined)
        if (pendingCreds) {
          const retried = await unwrap(api.POST('/auth/signin', { body: pendingCreds }))
          handleMfaOrSignedIn(retried)
          return
        }
        setMode('signin')
        setStep('identifier')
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
        setStep('password')
        setNotice('Password reset. Sign in with your new password.')
        return
      }

      if (step === 'identifier') {
        const clean = String(form.get('email') ?? email).trim()
        setEmail(clean)
        try {
          const res = await unwrap(api.POST('/auth/discover', { body: { email: clean } }))
          if (res.matched && res.startUrl) {
            const displayName = res.name || res.provider || 'SSO'
            setSsoMatch({
              name: displayName,
              organizationName: res.organizationName || displayName,
              url: res.startUrl,
            })
            setStep('sso')
            return
          }
        } catch {
          // Fall back to password step if discovery fails.
        }
        setSsoMatch(undefined)
        setStep('password')
        return
      }

      if (step === 'otp') {
        const result = await unwrap(
          api.POST('/auth/passwordless/verify', {
            body: {
              challengeId: otpChallengeId,
              code: String(form.get('code') ?? '').replace(/[\s-]+/g, ''),
            },
          }),
        )
        handleMfaOrSignedIn(result)
        return
      }

      const creds = {
        email: email.trim() || String(form.get('email') ?? '').trim(),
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
      handleMfaOrSignedIn(result)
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

  const ssoHref = ssoMatch
    ? `${ssoMatch.url}${ssoMatch.url.includes('?') ? '&' : '?'}return_to=${encodeURIComponent(location.href)}`
    : ''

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
                  : step === 'sso' && ssoMatch
                    ? ssoMatch.organizationName
                    : step === 'otp'
                      ? 'Check your email'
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
                  : step === 'sso'
                    ? 'Managed by your organization'
                    : step === 'otp'
                      ? `Enter the 6-digit sign-in code sent to ${email}.`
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
      ) : step === 'identifier' ? (
        <Field label="Email address">
          <Input
            name="email"
            type="email"
            autoComplete="username webauthn"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </Field>
      ) : step === 'sso' && ssoMatch ? (
        <div className="stack rounded-xl border bg-muted/40 p-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-brand">
              <Building2 size={18} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{ssoMatch.organizationName}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
          </div>
          <Button type="button" className="h-10 w-full" asChild>
            <a href={ssoHref}>
              Continue with {ssoMatch.name} <ArrowRight />
            </a>
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <button
              type="button"
              className="link"
              onClick={() => {
                setStep('identifier')
                setSsoMatch(undefined)
                setError('')
                setNotice('')
              }}
            >
              Use a different email
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setStep('password')
                setError('')
                setNotice('')
              }}
            >
              Sign in with password instead
            </button>
          </div>
        </div>
      ) : step === 'otp' ? (
        <>
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <span className="truncate font-medium">{email}</span>
            <button
              type="button"
              className="link shrink-0"
              onClick={() => {
                setStep('identifier')
                setOtpChallengeId('')
                setError('')
                setNotice('')
              }}
            >
              Change
            </button>
          </div>
          <Field label="6-digit sign-in code">
            <Input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              autoFocus
            />
          </Field>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <span className="truncate font-medium">{email}</span>
            <button
              type="button"
              className="link shrink-0"
              onClick={() => {
                setStep('identifier')
                setError('')
                setNotice('')
              }}
            >
              Change
            </button>
          </div>
          <input type="hidden" name="email" value={email} />
          <Field label="Password">
            <Input name="password" type="password" autoComplete="current-password" required autoFocus />
          </Field>
          {config.botProvider && <Captcha key={attempt} config={config} />}
        </>
      )}
      {error && <Alert>{error}</Alert>}
      {(mode !== 'signin' || step !== 'sso') && (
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
                    : step === 'identifier'
                      ? 'Continue'
                      : step === 'otp'
                        ? 'Verify code'
                        : 'Sign in'}
          <ArrowRight />
        </Button>
      )}
      {mode === 'signin' && step === 'identifier' && (
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={signInPasskey}>
            <Fingerprint size={16} /> Sign in with a passkey
          </Button>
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
      {mode === 'signin' && step === 'password' && (
        <div className="stack gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={signInPasskey}>
            <Fingerprint size={16} /> Sign in with a passkey
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              className="link inline-flex items-center gap-1"
              disabled={busy}
              onClick={() => void sendEmailOtp(false)}
            >
              <Mail size={13} /> Email me a sign-in code
            </button>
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
          </div>
        </div>
      )}
      {mode === 'signin' && step === 'otp' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void sendEmailOtp(true)}
          >
            Resend code
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setStep('password')
              setError('')
              setNotice('')
            }}
          >
            Sign in with password instead
          </button>
        </div>
      )}
      {mode !== 'signin' && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setMode('signin')
            setStep('identifier')
            setTicket('')
            setEnrollToken('')
            setEnrollData(undefined)
            setOtpChallengeId('')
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
function RolePill({ admin, delegated = false }: { admin: boolean; delegated?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium',
        admin || delegated
          ? 'border-primary/25 bg-primary/10 text-brand'
          : 'border-border bg-muted text-muted-foreground',
      )}
      title={
        admin
          ? 'Tenant administrator'
          : delegated
            ? 'Delegated organization administrator'
            : 'Member account'
      }
    >
      {admin ? 'Admin' : delegated ? 'Org Admin' : 'Member'}
    </span>
  )
}

function resolveMemberSection(pathname: string): 'account' | 'apps' {
  const last = pathname.split('/').filter(Boolean).at(-1) || ''
  return last === 'apps' || last === 'my-apps' ? 'apps' : 'account'
}

type PaletteItem = {
  id: string
  label: string
  hint: string
  onSelect: () => void
}

function AppsGridIcon() {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
      <path d="M2 2h5v5H2zM9.5 2h5v5h-5zM17 2h5v5h-5zM2 9.5h5v5H2zM9.5 9.5h5v5h-5zM17 9.5h5v5h-5zM2 17h5v5H2zM9.5 17h5v5h-5zM17 17h5v5h-5z" />
    </svg>
  )
}

function HelpMenu({ onOpenPalette }: { onOpenPalette: () => void }) {
  const [open, setOpen] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: globalThis.MouseEvent) => {
      if (host.current && !host.current.contains(event.target as Node)) setOpen(false)
    }
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div ref={host} className="relative">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Help and resources"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Help and resources"
        onClick={() => setOpen((v) => !v)}
        className="text-sm font-semibold"
      >
        ?
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-50 mt-2 w-56 rounded-xl border bg-card p-1.5 shadow-xl"
        >
          <a
            role="menuitem"
            href="https://klock.id/docs"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-2.5 py-2 text-sm text-foreground hover:bg-muted"
          >
            <span>Klock.id Documentation</span>
            <ExternalLink size={13} className="text-muted-foreground" />
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onOpenPalette()
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-foreground hover:bg-muted"
          >
            <span>Keyboard Shortcuts</span>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
              ⌘K
            </kbd>
          </button>
        </div>
      )}
    </div>
  )
}

function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean
  onClose: () => void
  items: PaletteItem[]
}) {
  const [query, setQuery] = useState('')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()
  const matched = q
    ? items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q),
      )
    : items

  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelectedIdx(0)
    const id = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(id)
  }, [open])

  useEffect(() => {
    setSelectedIdx(0)
  }, [query])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-20"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg overflow-hidden rounded-xl border bg-card shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b px-3.5 py-2.5">
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              } else if (e.key === 'ArrowDown' && matched.length > 0) {
                e.preventDefault()
                setSelectedIdx((i) => (i + 1) % matched.length)
              } else if (e.key === 'ArrowUp' && matched.length > 0) {
                e.preventDefault()
                setSelectedIdx((i) => (i - 1 + matched.length) % matched.length)
              } else if (e.key === 'Enter' && matched[selectedIdx]) {
                e.preventDefault()
                matched[selectedIdx].onSelect()
                onClose()
              }
            }}
            placeholder="Jump to section, organization, or action…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
          >
            Esc
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {matched.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              No matching commands.
            </p>
          ) : (
            matched.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => {
                  item.onSelect()
                  onClose()
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm',
                  idx === selectedIdx ? 'bg-primary/10 text-brand' : 'text-foreground hover:bg-muted',
                )}
              >
                <span className="truncate font-medium">{item.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{item.hint}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

function MemberConsole({ me, onSessionChange }: { me: Session; onSessionChange: () => void }) {
  const [section, setSection] = useState<'account' | 'apps'>(() =>
    resolveMemberSection(location.pathname),
  )
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('klock.sidebar.collapsed') === 'true',
  )
  const [paletteOpen, setPaletteOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    const expectedPath = personalPath(section)
    if (location.pathname !== expectedPath) {
      history.replaceState(history.state, '', `${expectedPath}${location.search}`)
    }
  }, [section])
  useEffect(() => {
    document.title = `${section === 'apps' ? 'My Apps' : 'My account & security'} · Klock.id`
  }, [section])
  useEffect(() => {
    const onPop = () => {
      setSection(resolveMemberSection(location.pathname))
      setOpen(false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  function persistCollapsed(value: boolean) {
    setCollapsed(value)
    localStorage.setItem('klock.sidebar.collapsed', String(value))
  }
  function navigate(next: 'account' | 'apps' | 'my-apps') {
    const canonical: 'account' | 'apps' = next === 'my-apps' ? 'apps' : next
    if (canonical !== section) history.pushState(null, '', personalPath(canonical))
    setSection(canonical)
    setOpen(false)
  }
  const memberItems: Array<{ key: 'apps' | 'account'; title: string; icon: typeof AppWindow }> = [
    { key: 'apps', title: 'My Apps', icon: AppWindow },
    { key: 'account', title: 'My account & security', icon: ShieldCheck },
  ]
  return (
    <div id="member-view" className="min-h-dvh bg-background">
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
          href={personalPath(section)}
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
        {tenantSlug && tenantSlug !== 'default' && (
          <>
            <span className="hidden text-sm text-muted-foreground sm:inline">/</span>
            <span className="hidden max-w-48 truncate text-sm font-medium sm:inline">
              {tenantSlug}
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search or type a command"
            className="hidden h-9 items-center gap-2 rounded-lg border bg-background px-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground sm:inline-flex"
          >
            <Search size={13} />
            <span>Search or command</span>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px]">⌘K</kbd>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="My Apps"
            title="My Apps"
            onClick={() => navigate('apps')}
          >
            <AppsGridIcon />
          </Button>
          <HelpMenu onOpenPalette={() => setPaletteOpen(true)} />
          <RolePill admin={false} />
          <ModeButton />
          <UserMenu
            me={me}
            onMyApps={() => navigate('apps')}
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
        aria-label="Account navigation"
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
        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {memberItems.map((item) => {
            const Icon = item.icon
            const active = section === item.key
            return (
              <a
                key={item.key}
                href={personalPath(item.key)}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  navigate(item.key)
                }}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? item.title : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-normal transition-colors',
                  collapsed && 'lg:justify-center lg:px-2',
                  active
                    ? 'bg-primary/10 font-medium text-brand'
                    : 'text-foreground hover:bg-muted',
                )}
              >
                <Icon size={17} strokeWidth={1.8} />
                {!collapsed && <span className="truncate">{item.title}</span>}
              </a>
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
                section === 'account' && 'bg-primary/10',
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
        <main className="mx-auto w-full max-w-5xl px-4 py-7 md:px-8 md:py-9">
          <div className="mb-7">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Personal
            </p>
            <h1 className="mt-1">{section === 'apps' ? 'My Apps' : 'My account & security'}</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              {section === 'apps'
                ? 'Launch published single sign-on applications assigned to your account.'
                : 'Manage your profile, authentication factors, passkeys, linked identities, and active sessions.'}
            </p>
          </div>
          {section === 'apps' ? (
            <MyApps userId={me.id} />
          ) : (
            <Account me={me} onSessionChange={onSessionChange} />
          )}
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={memberItems.map((item) => ({
          id: `member-${item.key}`,
          label: item.title,
          hint: 'Personal',
          onSelect: () => navigate(item.key),
        }))}
      />
    </div>
  )
}

const LEGACY_PAGE_ALIASES: Record<string, string> = {
  clients: 'applications',
  'saml-apps': 'applications',
  brokers: 'identity-providers',
  sso: 'identity-providers',
  'sign-in-methods': 'settings',
  'security-alerts': 'alerts',
  notifications: 'branding',
  features: 'settings',
  'my-apps': 'apps',
  audit: 'audit-logs',
}

function resolvePageKey(raw: string) {
  const normalized = LEGACY_PAGE_ALIASES[raw] ?? raw
  return pages.some((item) => item.key === normalized) ? normalized : 'overview'
}

type OrgScope = {
  orgRef: string
  orgId?: string
  orgSlug?: string
  section: OrgSection
}

function findOrg<T extends { id: string; slug: string }>(list: T[], ref: string): T | undefined {
  if (!ref) return undefined
  const lower = ref.toLowerCase()
  return list.find((o) => o.id === ref || o.slug.toLowerCase() === lower)
}

function resolveOrgScope(pathname: string): { orgRef: string; section: OrgSection } | null {
  const prefixes = [
    `${consoleBase}/orgs/`,
    `${consoleBase}/organizations/`,
    ...(tenantBase ? [`${tenantBase}/orgs/`, `${tenantBase}/organizations/`] : []),
    '/orgs/',
    '/organizations/',
  ]
  const prefix = prefixes.find((p) => pathname.startsWith(p))
  if (!prefix) return null
  const rest = pathname.slice(prefix.length).split('/').filter(Boolean)
  const orgRef = rest[0] ? decodeURIComponent(rest[0]) : ''
  if (!orgRef) return null
  const rawSection = rest[1] === 'invites' ? 'invitations' : rest[1] || 'overview'
  const section = orgSections.some((item) => item.key === rawSection)
    ? (rawSection as OrgSection)
    : 'overview'
  return { orgRef, section }
}

function Console({
  config,
  me,
  choices,
  admin,
  onSessionChange,
}: {
  config: Config
  me: Session
  choices: Tenant[]
  admin: boolean
  onSessionChange: () => void
}) {
  const delegated = !admin
  const delegatedOrgs = me.adminOrganizations ?? []
  const [slug, setSlug] = useState(() =>
    resolvePageKey(location.pathname.split('/').filter(Boolean).at(-1) || 'overview'),
  )
  const [orgScope, setOrgScope] = useState<OrgScope | null>(() => {
    const resolved = resolveOrgScope(location.pathname)
    if (!delegated) {
      return resolved ? { orgRef: resolved.orgRef, section: resolved.section } : null
    }
    const rawLast = location.pathname.split('/').filter(Boolean).at(-1) || ''
    if (rawLast === 'account' || rawLast === 'apps' || rawLast === 'my-apps') return null
    if (resolved) {
      const match = findOrg(delegatedOrgs, resolved.orgRef)
      if (match) {
        return {
          orgRef: resolved.orgRef,
          orgId: match.id,
          orgSlug: match.slug,
          section: resolved.section,
        }
      }
    }
    return delegatedOrgs[0]
      ? {
          orgRef: delegatedOrgs[0].slug,
          orgId: delegatedOrgs[0].id,
          orgSlug: delegatedOrgs[0].slug,
          section: 'overview',
        }
      : null
  })
  const [multiTenancy, setMultiTenancy] = useState(true)
  const [scopeOrgs, setScopeOrgs] = useState<{ id: string; name: string; slug: string }[]>(() =>
    delegated ? delegatedOrgs : [],
  )
  const [scopeOrgsLoaded, setScopeOrgsLoaded] = useState(() => delegated)
  const [activeOrgName, setActiveOrgName] = useState('')
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('klock.sidebar.collapsed') === 'true',
  )
  const [paletteOpen, setPaletteOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.keys(groupDefs).map((key) => [key, true])),
  )
  const isAccount = !orgScope && slug === 'account'
  const page = pages.find((item) => item.key === slug) ?? pages[0]
  const Page = page.view
  const currentOrgSection = orgScope
    ? (orgSections.find((item) => item.key === orgScope.section) ?? orgSections[0])
    : null
  const resolvedOrg = orgScope
    ? (findOrg(scopeOrgs, orgScope.orgRef) ?? findOrg(delegatedOrgs, orgScope.orgRef))
    : undefined
  const resolvedOrgId = orgScope?.orgId || resolvedOrg?.id || ''
  const resolvedOrgSegment =
    orgScope?.orgSlug || resolvedOrg?.slug || orgScope?.orgId || orgScope?.orgRef || ''
  const resolvedOrgName =
    activeOrgName ||
    resolvedOrg?.name ||
    orgScope?.orgSlug ||
    orgScope?.orgRef ||
    ''
  const showTenantSwitcher = !delegated && (config.deploymentMode !== 'standalone' || choices.length > 1)
  const showScopeSwitcher = delegated ? delegatedOrgs.length > 0 : multiTenancy !== false || orgScope !== null
  const issuer =
    choices.find((choice) => choice.slug === tenantSlug)?.issuerUrl || location.origin + tenantBase

  useEffect(() => {
    if (!orgScope || orgScope.orgId) return
    const match = findOrg(scopeOrgs, orgScope.orgRef)
    if (!match) return
    setOrgScope((prev) =>
      prev && prev.orgRef === orgScope.orgRef && !prev.orgId
        ? { ...prev, orgId: match.id, orgSlug: match.slug }
        : prev,
    )
  }, [orgScope, scopeOrgs])

  useEffect(() => {
    if (orgScope) {
      const segment = orgScope.orgSlug || findOrg(scopeOrgs, orgScope.orgRef)?.slug || orgScope.orgRef
      const expectedPath = `${consoleBase}/orgs/${encodeURIComponent(segment)}/${orgScope.section}`
      if (location.pathname !== expectedPath) {
        history.replaceState(history.state, '', `${expectedPath}${location.search}`)
      }
      return
    }
    if (delegated) {
      if (page.key === 'apps' || page.key === 'account') {
        const expectedPath = personalPath(page.key)
        if (location.pathname !== expectedPath) {
          history.replaceState(history.state, '', `${expectedPath}${location.search}`)
        }
      }
      return
    }
    const expectedPath =
      page.key === 'apps' || page.key === 'account'
        ? personalPath(page.key)
        : `${consoleBase}/${page.key}`
    if (location.pathname !== expectedPath) {
      history.replaceState(history.state, '', `${expectedPath}${location.search}`)
    }
  }, [delegated, orgScope, scopeOrgs, page.key])

  useEffect(() => {
    if (delegated) {
      setScopeOrgs(me.adminOrganizations ?? [])
      setScopeOrgsLoaded(true)
      return
    }
    let active = true
    setScopeOrgs([])
    setScopeOrgsLoaded(false)
    setActiveOrgName('')
    Promise.all([
      unwrap(api.GET('/api/v1/admin/features')).catch(() => null),
      unwrap(api.GET('/api/v1/admin/organizations', { params: { query: { summary: true } } })).catch(
        () => [],
      ),
    ]).then(([featuresRes, orgs]) => {
      if (!active) return
      if (featuresRes) setMultiTenancy(featuresRes.features.multiTenancy !== false)
      setScopeOrgs(orgs)
      setScopeOrgsLoaded(true)
    })
    return () => {
      active = false
    }
  }, [delegated, tenantSlug, me.id, me.adminOrganizations])

  useEffect(() => {
    const onPop = () => {
      const nextOrgScope = resolveOrgScope(location.pathname)
      if (delegated) {
        const raw = location.pathname.split('/').filter(Boolean).at(-1) || ''
        if (!nextOrgScope && (raw === 'account' || raw === 'apps' || raw === 'my-apps')) {
          setOrgScope(null)
          setSlug(resolvePageKey(raw))
        } else if (nextOrgScope) {
          const match = findOrg(delegatedOrgs, nextOrgScope.orgRef)
          if (match) {
            setOrgScope({
              orgRef: nextOrgScope.orgRef,
              orgId: match.id,
              orgSlug: match.slug,
              section: nextOrgScope.section,
            })
          } else if (delegatedOrgs[0]) {
            setOrgScope({
              orgRef: delegatedOrgs[0].slug,
              orgId: delegatedOrgs[0].id,
              orgSlug: delegatedOrgs[0].slug,
              section: 'overview',
            })
          }
        } else if (delegatedOrgs[0]) {
          setOrgScope({
            orgRef: delegatedOrgs[0].slug,
            orgId: delegatedOrgs[0].id,
            orgSlug: delegatedOrgs[0].slug,
            section: 'overview',
          })
        }
        setOpen(false)
        return
      }
      if (nextOrgScope) {
        const match = findOrg(scopeOrgs, nextOrgScope.orgRef)
        setOrgScope({
          orgRef: nextOrgScope.orgRef,
          orgId: match?.id,
          orgSlug: match?.slug,
          section: nextOrgScope.section,
        })
      } else {
        setOrgScope(null)
        const raw = location.pathname.split('/').filter(Boolean).at(-1) || 'overview'
        setSlug(resolvePageKey(raw))
      }
      setOpen(false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [delegated, delegatedOrgs, scopeOrgs])

  useEffect(() => {
    if (orgScope && currentOrgSection) {
      document.title = `${currentOrgSection.title} · ${resolvedOrgName || 'Organization Console'} · Klock.id`
    } else {
      document.title = `${page.title} · Klock.id`
    }
    window.scrollTo(0, 0)
  }, [orgScope, currentOrgSection, resolvedOrgName, page])

  function persistCollapsed(value: boolean) {
    setCollapsed(value)
    localStorage.setItem('klock.sidebar.collapsed', String(value))
  }

  function navigate(key: string) {
    const normalized = resolvePageKey(key)
    if (delegated && normalized !== 'account' && normalized !== 'apps') {
      const fallbackOrgRef =
        orgScope?.orgSlug ||
        orgScope?.orgId ||
        orgScope?.orgRef ||
        delegatedOrgs[0]?.slug ||
        delegatedOrgs[0]?.id
      if (fallbackOrgRef) {
        openOrgConsole(fallbackOrgRef, 'overview')
      }
      return
    }
    const next = pages.find((item) => item.key === normalized) ?? pages[0]
    if (orgScope || next.key !== slug) {
      const nextPath =
        next.key === 'apps' || next.key === 'account'
          ? personalPath(next.key)
          : `${consoleBase}/${next.key}`
      history.pushState(null, '', nextPath)
    }
    setOrgScope(null)
    setActiveOrgName('')
    setSlug(next.key)
    setOpen(false)
    if (next.group !== 'top') {
      setOpenGroups((previous) => ({ ...previous, [next.group]: true }))
    }
  }

  function openOrgConsole(orgRef: string, section: OrgSection = 'overview') {
    const match = findOrg(scopeOrgs, orgRef) ?? findOrg(delegatedOrgs, orgRef)
    const urlSegment = match?.slug || orgRef
    const nextPath = `${consoleBase}/orgs/${encodeURIComponent(urlSegment)}/${section}`
    if (location.pathname !== nextPath) {
      history.pushState(null, '', nextPath)
    }
    const nextOrgId = match?.id
    if (nextOrgId ? orgScope?.orgId !== nextOrgId : orgScope?.orgRef !== orgRef) {
      setActiveOrgName(match?.name || '')
    }
    setOrgScope({
      orgRef,
      orgId: match?.id,
      orgSlug: match?.slug,
      section,
    })
    setOpen(false)
  }

  function toggleGroup(key: GroupKey) {
    if (collapsed) {
      persistCollapsed(false)
      setOpenGroups((previous) => ({ ...previous, [key]: true }))
      return
    }
    setOpenGroups((previous) => ({ ...previous, [key]: !previous[key] }))
  }

  const topItems = pages.filter((item) => item.group === 'top')
  const overviewItem = topItems.find((item) => item.key === 'overview')
  const orgsItem = topItems.find((item) => item.key === 'organizations')
  const renderTopItem = (topItem: (typeof pages)[number]) => {
    const TopIcon = topItem.icon
    const active = !orgScope && page.key === topItem.key
    return (
      <a
        key={topItem.key}
        href={`${consoleBase}/${topItem.key}`}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          navigate(topItem.key)
        }}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? topItem.title : undefined}
        className={cn(
          'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-normal transition-colors',
          collapsed && 'lg:justify-center lg:px-2',
          active ? 'bg-primary/10 font-medium text-brand' : 'text-foreground hover:bg-muted',
        )}
      >
        <TopIcon size={16} strokeWidth={1.8} className={cn('shrink-0', active ? 'text-brand' : 'opacity-85')} />
        {!collapsed && <span className="truncate">{topItem.title}</span>}
        {!collapsed && topItem.key === 'organizations' && scopeOrgs.length > 0 && (
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {scopeOrgs.length}
          </span>
        )}
      </a>
    )
  }
  const paletteItems: PaletteItem[] = [
    ...(delegated
      ? orgSections.map((sec) => ({
          id: `org-sec-${sec.key}`,
          label: sec.title,
          hint: 'Organization Console',
          onSelect: () => {
            const target = orgScope?.orgSlug || orgScope?.orgId || orgScope?.orgRef || delegatedOrgs[0]?.id
            if (target) openOrgConsole(target, sec.key)
          },
        }))
      : pages
          .filter((p) => p.group !== 'personal')
          .map((p) => ({
            id: `page-${p.key}`,
            label: p.title,
            hint: p.group === 'top' ? 'Tenant' : groupDefs[p.group].title,
            onSelect: () => navigate(p.key),
          }))),
    ...scopeOrgs.map((org) => ({
      id: `org-${org.id}`,
      label: org.name,
      hint: `Organization · ${org.slug}`,
      onSelect: () => openOrgConsole(org.slug || org.id, 'overview'),
    })),
    { id: 'personal-apps', label: 'My Apps', hint: 'Personal', onSelect: () => navigate('apps') },
    {
      id: 'personal-account',
      label: 'My account & security',
      hint: 'Personal',
      onSelect: () => navigate('account'),
    },
  ]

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
          href={
            delegated && delegatedOrgs[0]
              ? `${consoleBase}/orgs/${encodeURIComponent(orgScope?.orgSlug || orgScope?.orgId || orgScope?.orgRef || delegatedOrgs[0].slug || delegatedOrgs[0].id)}/overview`
              : `${consoleBase}/overview`
          }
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
        {(showTenantSwitcher || showScopeSwitcher) && (
          <>
            <span className="hidden h-6 w-px bg-border sm:block" />
            <div className="hidden min-w-0 items-center gap-2 sm:flex">
              {showTenantSwitcher && <WorkspaceMenu choices={choices} />}
              {showScopeSwitcher && (
                <ScopeSwitcher
                  orgs={scopeOrgs}
                  orgScope={orgScope}
                  activeOrgName={resolvedOrgName}
                  delegated={delegated}
                  onSelectTenant={() => navigate('overview')}
                  onSelectOrg={(orgId) => openOrgConsole(orgId, 'overview')}
                  onManageOrganizations={() => navigate('organizations')}
                />
              )}
            </div>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search or type a command"
            className="hidden h-9 items-center gap-2 rounded-lg border bg-background px-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground sm:inline-flex"
          >
            <Search size={13} />
            <span>Search or command</span>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px]">⌘K</kbd>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="My Apps"
            title="My Apps"
            onClick={() => navigate('apps')}
          >
            <AppsGridIcon />
          </Button>
          <HelpMenu onOpenPalette={() => setPaletteOpen(true)} />
          <RolePill admin={admin} delegated={delegated} />
          <ModeButton />
          <UserMenu
            me={me}
            onMyApps={() => navigate('apps')}
            onAccount={() => navigate('account')}
            onSignOut={() => {
              setOrgScope(null)
              setScopeOrgs([])
              setActiveOrgName('')
            }}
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
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-3.5">
          {orgScope || delegated ? (
            <>
              {!collapsed && (
                <p className="px-3 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Organization Console
                </p>
              )}
              <div className="flex flex-col gap-0.5">
                {orgSections.map((item) => {
                  const Icon = item.icon
                  const targetOrgSegment =
                    orgScope?.orgSlug ||
                    resolvedOrg?.slug ||
                    orgScope?.orgId ||
                    orgScope?.orgRef ||
                    delegatedOrgs[0]?.slug ||
                    delegatedOrgs[0]?.id ||
                    ''
                  const active = orgScope?.section === item.key
                  return (
                    <a
                      key={item.key}
                      href={`${consoleBase}/orgs/${encodeURIComponent(targetOrgSegment)}/${item.key}`}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                        event.preventDefault()
                        if (targetOrgSegment) openOrgConsole(targetOrgSegment, item.key)
                      }}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? item.title : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-normal transition-colors',
                        collapsed && 'lg:justify-center lg:px-2',
                        active
                          ? 'bg-primary/10 font-medium text-brand'
                          : 'text-foreground hover:bg-muted',
                      )}
                    >
                      <Icon size={16} strokeWidth={1.8} className={cn('shrink-0', active ? 'text-brand' : 'opacity-85')} />
                      {!collapsed && <span className="truncate">{item.title}</span>}
                    </a>
                  )
                })}
              </div>
              {(() => {
                const personalGroup = groupDefs.personal
                const PersonalIcon = personalGroup.icon
                const personalItems = pages.filter((item) => item.group === 'personal')
                const personalActive = !orgScope && personalItems.some((item) => item.key === page.key)
                const personalExpanded = Boolean(openGroups.personal)
                return (
                  <div className="mt-auto flex flex-col gap-0.5 border-t pt-2.5">
                    {collapsed ? (
                      <button
                        type="button"
                        title={personalGroup.title}
                        aria-label={personalGroup.title}
                        onClick={() => toggleGroup('personal')}
                        className={cn(
                          'flex w-full items-center justify-center rounded-lg px-2 py-2.5 text-sm transition-colors',
                          personalActive ? 'bg-primary/10 text-brand' : 'text-foreground/70 hover:bg-muted',
                        )}
                      >
                        <PersonalIcon size={18} strokeWidth={1.8} />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-expanded={personalExpanded}
                          onClick={() => toggleGroup('personal')}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-normal transition-colors',
                            personalActive && !personalExpanded
                              ? 'bg-primary/10 font-medium text-brand'
                              : 'text-foreground hover:bg-muted',
                          )}
                          title={`${personalGroup.title}: ${personalGroup.hint}`}
                        >
                          <PersonalIcon
                            size={16}
                            strokeWidth={1.8}
                            className={cn('shrink-0', personalActive ? 'text-brand' : 'opacity-85')}
                          />
                          <span className="grow truncate text-left">{personalGroup.title}</span>
                          <ChevronDown
                            size={12}
                            className={cn(
                              'ml-auto shrink-0 text-muted-foreground transition-transform',
                              !personalExpanded && '-rotate-90',
                            )}
                          />
                        </button>
                        {personalExpanded && (
                          <div className="flex flex-col gap-0.5">
                            {personalItems.map((item) => {
                              const active = !orgScope && page.key === item.key
                              const href =
                                item.key === 'apps' || item.key === 'account'
                                  ? personalPath(item.key)
                                  : `${consoleBase}/${item.key}`
                              return (
                                <a
                                  key={item.key}
                                  href={href}
                                  onClick={(event) => {
                                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                                    event.preventDefault()
                                    navigate(item.key)
                                  }}
                                  aria-current={active ? 'page' : undefined}
                                  className={cn(
                                    "relative ml-2.5 flex items-center rounded-lg py-1.5 pr-2.5 pl-7 text-[13px] font-normal transition-colors before:content-[''] before:absolute before:left-2.5",
                                    active
                                      ? 'bg-primary/10 font-medium text-brand before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-primary'
                                      : 'text-muted-foreground hover:bg-muted hover:text-foreground before:-top-px before:-bottom-px before:w-px before:bg-border',
                                  )}
                                >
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
              })()}
            </>
          ) : (
            <>
              {overviewItem && renderTopItem(overviewItem)}
              {(Object.keys(groupDefs) as GroupKey[])
                .filter((key) => key !== 'personal')
                .map((key) => {
                  const group = groupDefs[key]
                  const GroupIcon = group.icon
                  const items = pages.filter((item) => item.group === key)
                  const active = items.some((item) => item.key === page.key)
                  const expanded = Boolean(openGroups[key])
                  return (
                    <Fragment key={key}>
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
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-normal transition-colors',
                              active && !expanded
                                ? 'bg-primary/10 font-medium text-brand'
                                : 'text-foreground hover:bg-muted',
                            )}
                            title={`${group.title}: ${group.hint}`}
                          >
                            <GroupIcon
                              size={16}
                              strokeWidth={1.8}
                              className={cn('shrink-0', active ? 'text-brand' : 'opacity-85')}
                            />
                            <span className="grow truncate text-left">{group.title}</span>
                            <ChevronDown
                              size={12}
                              className={cn(
                                'ml-auto shrink-0 text-muted-foreground transition-transform',
                                !expanded && '-rotate-90',
                              )}
                            />
                          </button>
                          {expanded && (
                            <div className="flex flex-col gap-0.5">
                              {items.map((item) => {
                                const activeItem = page.key === item.key
                                return (
                                  <a
                                    key={item.key}
                                    href={`${consoleBase}/${item.key}`}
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
                                    aria-current={activeItem ? 'page' : undefined}
                                    className={cn(
                                      "relative ml-2.5 flex items-center rounded-lg py-1.5 pr-2.5 pl-7 text-[13px] font-normal transition-colors before:content-[''] before:absolute before:left-2.5",
                                      activeItem
                                        ? 'bg-primary/10 font-medium text-brand before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-primary'
                                        : 'text-muted-foreground hover:bg-muted hover:text-foreground before:-top-px before:-bottom-px before:w-px before:bg-border',
                                    )}
                                  >
                                    <span className="truncate">{item.title}</span>
                                  </a>
                                )
                              })}
                            </div>
                          )}
                        </>
                      )}
                      {key === 'applications' && orgsItem && renderTopItem(orgsItem)}
                    </Fragment>
                  )
                })}
              {(() => {
                const personalGroup = groupDefs.personal
                const PersonalIcon = personalGroup.icon
                const personalItems = pages.filter((item) => item.group === 'personal')
                const personalActive = personalItems.some((item) => item.key === page.key)
                const personalExpanded = Boolean(openGroups.personal)
                return (
                  <div className="mt-auto flex flex-col gap-0.5 border-t pt-2.5">
                    {collapsed ? (
                      <button
                        type="button"
                        title={personalGroup.title}
                        aria-label={personalGroup.title}
                        onClick={() => toggleGroup('personal')}
                        className={cn(
                          'flex w-full items-center justify-center rounded-lg px-2 py-2.5 text-sm transition-colors',
                          personalActive ? 'bg-primary/10 text-brand' : 'text-foreground/70 hover:bg-muted',
                        )}
                      >
                        <PersonalIcon size={18} strokeWidth={1.8} />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-expanded={personalExpanded}
                          onClick={() => toggleGroup('personal')}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-normal transition-colors',
                            personalActive && !personalExpanded
                              ? 'bg-primary/10 font-medium text-brand'
                              : 'text-foreground hover:bg-muted',
                          )}
                          title={`${personalGroup.title}: ${personalGroup.hint}`}
                        >
                          <PersonalIcon
                            size={16}
                            strokeWidth={1.8}
                            className={cn('shrink-0', personalActive ? 'text-brand' : 'opacity-85')}
                          />
                          <span className="grow truncate text-left">{personalGroup.title}</span>
                          <ChevronDown
                            size={12}
                            className={cn(
                              'ml-auto shrink-0 text-muted-foreground transition-transform',
                              !personalExpanded && '-rotate-90',
                            )}
                          />
                        </button>
                        {personalExpanded && (
                          <div className="flex flex-col gap-0.5">
                            {personalItems.map((item) => {
                              const active = page.key === item.key
                              const href =
                                item.key === 'apps' || item.key === 'account'
                                  ? personalPath(item.key)
                                  : `${consoleBase}/${item.key}`
                              return (
                                <a
                                  key={item.key}
                                  href={href}
                                  onClick={(event) => {
                                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                                    event.preventDefault()
                                    navigate(item.key)
                                  }}
                                  aria-current={active ? 'page' : undefined}
                                  className={cn(
                                    "relative ml-2.5 flex items-center rounded-lg py-1.5 pr-2.5 pl-7 text-[13px] font-normal transition-colors before:content-[''] before:absolute before:left-2.5",
                                    active
                                      ? 'bg-primary/10 font-medium text-brand before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-primary'
                                      : 'text-muted-foreground hover:bg-muted hover:text-foreground before:-top-px before:-bottom-px before:w-px before:bg-border',
                                  )}
                                >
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
              })()}
            </>
          )}
        </nav>
      </aside>
      <div className={cn('transition-[margin]', collapsed ? 'lg:ml-16' : 'lg:ml-64')}>
        <main className="mx-auto w-full max-w-7xl px-4 py-7 md:px-8 md:py-9">
          {orgScope && currentOrgSection ? (
            <>
              <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {admin
                      ? `Tenant Admin / ${resolvedOrgName} / Organization Console`
                      : `${resolvedOrgName} / Organization Console`}
                  </p>
                  <h1 className="mt-1">{currentOrgSection.title}</h1>
                  <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                    {currentOrgSection.description}
                  </p>
                </div>
                {admin && (
                  <Button variant="outline" size="sm" onClick={() => navigate('overview')}>
                    <ArrowLeft size={15} /> Tenant Admin
                  </Button>
                )}
              </div>
              {resolvedOrgId ? (
                <OrganizationConsole
                  key={resolvedOrgId}
                  orgId={resolvedOrgId}
                  section={orgScope.section}
                  issuer={issuer}
                  delegated={delegated}
                  onSectionChange={(sec) => openOrgConsole(resolvedOrgSegment || resolvedOrgId, sec)}
                  onOrgLoaded={(org) => {
                    setActiveOrgName(org.name || org.slug)
                    setOrgScope((prev) =>
                      prev && prev.orgId === org.id && prev.orgSlug !== org.slug
                        ? { ...prev, orgSlug: org.slug }
                        : prev,
                    )
                  }}
                  onBackToTenant={() => navigate('overview')}
                />
              ) : !scopeOrgsLoaded ? (
                <Loading />
              ) : (
                <Alert>Organization not found in this tenant.</Alert>
              )}
            </>
          ) : (
            <>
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
              ) : page.key === 'organizations' ? (
                <Organizations onOpenOrgConsole={openOrgConsole} />
              ) : page.key === 'users' ? (
                <Users navigate={navigate} onOpenOrgConsole={openOrgConsole} />
              ) : page.key === 'apps' ? (
                <MyApps userId={me.id} admin onOpenClients={() => navigate('applications')} />
              ) : (
                <Page navigate={navigate} issuer={issuer} />
              )}
            </>
          )}
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteItems}
      />
    </div>
  )
}
const ORG_SETUP_PATH_RE = /^(?:\/(?:dashboard|t)\/[a-zA-Z0-9_-]+)?\/org-setup\/?$/

function readOrgSetupToken(): string {
  const storageKey = `klock.orgSetupToken.${tenantSlug || 'default'}`
  const fromHash = window.location.hash.slice(1).trim()
  if (fromHash) {
    try {
      sessionStorage.setItem(storageKey, fromHash)
    } catch {
      // ignore storage errors in private contexts
    }
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    return fromHash
  }
  try {
    return sessionStorage.getItem(storageKey) ?? ''
  } catch {
    return ''
  }
}

function App() {
  const isOrgSetup = ORG_SETUP_PATH_RE.test(location.pathname)
  const [orgSetupToken] = useState(() => (isOrgSetup ? readOrgSetupToken() : ''))
  const [config, setConfig] = useState<Config>()
  const [state, setState] = useState<{
    me: Session
    choices: Tenant[]
    admin: boolean
    delegatedOrgAdmin: boolean
  }>()
  const [reloadTick, setReloadTick] = useState(0)
  const [error, setError] = useState('')
  const [guest, setGuest] = useState(false)
  const [chooseTenant, setChooseTenant] = useState(false)
  const [firstRun, setFirstRun] = useState(false)
  useEffect(() => {
    if (isOrgSetup) return
    async function boot() {
      const isPersonalRoot = location.pathname === '/apps' || location.pathname === '/account'
      if (!tenantSlug || tenantSlug === 'default') {
        const required = await setupRequired()
        if (required) {
          if (location.pathname === '/setup') setFirstRun(true)
          else location.replace('/setup')
          return
        }
        if (!tenantSlug && !isPersonalRoot && (required === false || location.pathname === '/setup')) {
          location.replace(required === false ? '/dashboard/default/overview' : '/')
          return
        }
      }
      const cfg = await unwrap(api.GET('/api/v1/system/config'))
      if (!tenantSlug && !isPersonalRoot) {
        location.replace(
          `/dashboard/${cfg.deploymentMode === 'standalone' ? 'default' : encodeURIComponent(cfg.defaultTenant)}/overview`,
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
      const delegatedOrgAdmin = !admin && (me.adminOrganizations?.length ?? 0) > 0
      const choices = admin ? await unwrap(api.GET('/api/v1/admin/tenants')) : []
      setState({ me, choices, admin, delegatedOrgAdmin })
    }
    boot().catch((err) => {
      const isPersonalRoot = location.pathname === '/apps' || location.pathname === '/account'
      if (err instanceof RequestError && err.status === 404 && !tenantSlug && !isPersonalRoot) {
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
  }, [isOrgSetup, reloadTick])
  const refreshSession = () => setReloadTick((n) => n + 1)
  if (isOrgSetup) {
    return <OrgSetupPortal token={orgSetupToken} />
  }
  if (config && state) {
    return state.admin || state.delegatedOrgAdmin ? (
      <Console
        config={config}
        me={state.me}
        choices={state.choices}
        admin={state.admin}
        onSessionChange={refreshSession}
      />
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
