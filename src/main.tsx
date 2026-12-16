import { createRoot } from 'react-dom/client'
import { useEffect, useState, type FormEvent } from 'react'
import {
  AppWindow,
  ArrowRight,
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
import { api, RequestError, tenantSlug, tenantBase, unwrap } from './api/client'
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
      <svg width="30" height="23" viewBox="0 0 132 100" className="shrink-0 text-brand" aria-hidden="true">
        <defs>
          <mask id="klk-keyhole-cutout">
            <rect width="132" height="100" fill="white" />
            <circle cx="46" cy="41" r="10.5" fill="black" />
            <polygon points="40,47 52,47 57,69 35,69" fill="black" />
            <rect x="46" y="44" width="44" height="12" fill="black" />
            <rect x="55" y="54" width="24" height="12" fill="black" />
          </mask>
        </defs>
        <circle cx="46" cy="50" r="40" fill="currentColor" mask="url(#klk-keyhole-cutout)" />
        <circle cx="48" cy="50" r="5.5" fill="currentColor" />
        <rect x="48" y="46.75" width="52" height="6.5" rx="1" fill="currentColor" />
        <rect x="57" y="52.5" width="7" height="9" fill="currentColor" />
        <rect x="68" y="52.5" width="7" height="9" fill="currentColor" />
        <circle cx="111" cy="50" r="12.5" stroke="currentColor" strokeWidth="6.5" fill="none" />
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
function Login({ config }: { config: Config }) {
  const [ticket, setTicket] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const form = new FormData(e.currentTarget)
    try {
      const result = ticket
        ? await unwrap(
            api.POST('/auth/mfa/verify', {
              body: { mfaTicket: ticket, code: String(form.get('code')).trim() },
            }),
          )
        : await unwrap(
            api.POST('/auth/signin', {
              body: { email: String(form.get('email')), password: String(form.get('password')) },
              headers: {
                'X-Captcha-Token': String(
                  form.get('cf-turnstile-response') || form.get('g-recaptcha-response') || '',
                ),
              },
            }),
          )
      if ('mfaTicket' in result) setTicket(result.mfaTicket)
      else if (document.cookie.split(/;\s*/).some((c) => c.startsWith(`__Host-klk_csrf_${tenantSlug}=`)))
        location.reload()
      else setError('A secure session cookie could not be saved. Open the console over HTTPS.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in')
      setAttempt((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div>
        <h1>{ticket ? 'Verify your identity' : 'Sign in'}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {ticket
            ? 'Enter your authenticator or recovery code.'
            : 'Use your administrator account to open the console.'}
        </p>
      </div>
      {ticket ? (
        <Field label="Verification code">
          <Input name="code" autoComplete="one-time-code" required autoFocus />
        </Field>
      ) : (
        <>
          <Field label="Email address">
            <Input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Password">
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>
          {config.botProvider && <Captcha key={attempt} config={config} />}
        </>
      )}
      {error && <Alert>{error}</Alert>}
      <Button disabled={busy} className="h-10">
        {busy ? 'Please wait…' : ticket ? 'Verify' : 'Sign in'}
        <ArrowRight />
      </Button>
      {ticket && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setTicket('')
            setError('')
          }}
        >
          Back to sign in
        </Button>
      )}
    </form>
  )
}
function Console({ config, me, choices }: { config: Config; me: Session; choices: Tenant[] }) {
  const [slug, setSlug] = useState(() => location.pathname.split('/').at(-1))
  const [open, setOpen] = useState(false)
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
    document.title = `${page.title} · Klock.id`
    window.scrollTo(0, 0)
  }, [page])
  const cloud = config.deploymentMode === 'cloud'
  const plane = cloud && config.cloudControlPlaneUrl?.replace(/\/$/, '')
  return (
    <div className="min-h-dvh">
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
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-brand">
            {me.email.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0 grow">
            <p className="truncate text-sm font-medium" title={me.email}>
              {me.email}
            </p>
            <p className="text-xs text-muted-foreground">Administrator</p>
          </div>
          <a
            aria-label="Sign out"
            title="Sign out"
            className="rounded-lg p-2 hover:bg-muted"
            href={`${tenantBase}/oauth2/logout`}
          >
            <LogOut size={16} />
          </a>
        </div>
      </aside>
      <main className="lg:ml-62">
        <header className="flex h-16 items-center gap-2 border-b px-4 md:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </Button>
          <span className="text-sm text-muted-foreground">{page.group}</span>
          <ChevronDown size={14} className="-rotate-90 text-muted-foreground" />
          <span className="grow text-sm font-medium">{page.title}</span>
          <ModeButton />
        </header>
        <div className="mx-auto max-w-7xl px-4 py-7 md:px-8 md:py-9">
          <div className="mb-7">
            <h1>{page.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{page.description}</p>
          </div>
          <Page />
        </div>
      </main>
    </div>
  )
}
function App() {
  const [config, setConfig] = useState<Config>()
  const [state, setState] = useState<{ me: Session; choices: Tenant[] }>()
  const [error, setError] = useState('')
  const [guest, setGuest] = useState(false)
  const [chooseTenant, setChooseTenant] = useState(false)
  useEffect(() => {
    async function boot() {
      const cfg = await unwrap(api.GET('/api/v1/system/config'))
      if (!tenantSlug) {
        location.replace(
          `/t/${cfg.deploymentMode === 'standalone' ? 'default' : encodeURIComponent(cfg.defaultTenant)}/users`,
        )
        return
      }
      setConfig(cfg)
      const me = await unwrap(api.GET('/auth/session/me'))
      const choices = await unwrap(api.GET('/api/v1/admin/tenants'))
      setState({ me, choices })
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
            ? 'Your account does not have administrator access to this tenant.'
            : err.message,
        )
    })
  }, [])
  if (config && state) return <Console config={config} {...state} />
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
                <a className="link text-center" href={`${tenantBase}/oauth2/logout`}>
                  Sign out
                </a>
              )}
            </>
          ) : config && guest ? (
            <Login config={config} />
          ) : (
            <Loading />
          )}
        </Card>
        {guest && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <LockKeyhole size={13} /> Administrator access only
          </p>
        )}
      </div>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
