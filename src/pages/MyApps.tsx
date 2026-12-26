import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AppWindow,
  ChevronDown,
  Clock,
  ExternalLink,
  Grid2X2,
  List,
  MoreHorizontal,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react'
import { api, tenantSlug, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Empty, Input, cn } from '../components/ui'

type MyApp = components['schemas']['MyApp']
type FilterKey = 'all' | 'favorites' | 'recent'
type ViewMode = 'grid' | 'list'
type AppEntry = MyApp & { href: string; host: string; search: string }

const toneClasses = [
  'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
]

function launchHref(raw: string) {
  if (!/^https?:\/\/[^/?#]/i.test(raw) || /[\s\x00-\x1f\x7f\\*#]/.test(raw)) return ''
  try {
    const url = new URL(raw)
    if (url.username || url.password) return ''
    const local =
      url.hostname === 'localhost' ||
      url.hostname === '[::1]' ||
      /^127(?:\.\d+){3}$/.test(url.hostname)
    return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.href : ''
  } catch {
    return ''
  }
}

function launchHost(href: string) {
  try {
    return new URL(href).host
  } catch {
    return ''
  }
}

function appProtocol(app: MyApp): 'SAML 2.0' | 'OIDC' {
  const proto = (app as { protocol?: string }).protocol?.toLowerCase()
  if (proto === 'saml' || proto === 'saml2' || proto === 'saml 2.0') return 'SAML 2.0'
  try {
    if (new URL(app.launchUrl).pathname.includes('/saml/')) return 'SAML 2.0'
  } catch {
    if (app.launchUrl.includes('/saml/')) return 'SAML 2.0'
  }
  return 'OIDC'
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase()
  return (parts[0]?.slice(0, 2) || 'A').toUpperCase()
}

function toneFor(id: string, name: string) {
  let hash = 0
  for (const ch of id || name || '') hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) >>> 0
  return toneClasses[hash % toneClasses.length]
}

function safeMyAppLogo(raw: string | undefined) {
  const logo = String(raw ?? '').trim()
  if (!logo) return ''
  if (/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(logo)) return logo
  if (logo.length > 2048 || /[\s\\*#]/.test(logo)) return ''
  try {
    const parsed = new URL(logo)
    const isHttps = parsed.protocol === 'https:'
    const isLoopback = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    return (isHttps || isLoopback) && parsed.hostname && !parsed.username && !parsed.password && !parsed.hash ? parsed.href : ''
  } catch {
    return ''
  }
}

function ApplicationIcon({ app, large }: { app: MyApp; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const [needsLight, setNeedsLight] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const safeUrl = safeMyAppLogo(app.logo)
  const validLogo = Boolean(safeUrl)

  function analyzeContrast() {
    const img = imgRef.current
    if (!img || !img.naturalWidth) return
    try {
      const w = Math.max(1, Math.min(32, img.naturalWidth))
      const h = Math.max(1, Math.min(32, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, w, h).data
      let transparent = 0
      let opaque = 0
      let lum = 0
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3]
        if (a < 24) transparent++
        else if (a >= 128) {
          lum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255
          opaque++
        }
      }
      setNeedsLight(transparent / (w * h) >= 0.15 && (opaque ? lum / opaque : 1) < 0.42)
    } catch {
      setNeedsLight(false)
    }
  }

  useEffect(() => {
    setFailed(false)
    setNeedsLight(false)
  }, [app.logo])

  const showLogo = validLogo && !failed
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden font-semibold',
        large ? 'rounded-2xl text-lg' : 'rounded-xl text-sm',
        showLogo
          ? large
            ? 'h-12 w-16 bg-transparent'
            : 'size-11 border bg-card p-1'
          : large
            ? 'size-14'
            : 'size-11',
        !showLogo && toneFor(app.id, app.name),
        needsLight && 'dark:bg-slate-100/90',
        needsLight && large && 'dark:h-[60px] dark:w-[76px] dark:px-2.5 dark:py-1.5',
      )}
      aria-hidden="true"
    >
      {showLogo ? (
        <img
          ref={imgRef}
          src={safeUrl}
          alt=""
          className="size-full object-contain"
          onLoad={analyzeContrast}
          onError={() => setFailed(true)}
        />
      ) : (
        initials(app.name)
      )}
    </span>
  )
}

function SectionToggle({
  title,
  count,
  collapsed,
  onToggle,
}: {
  title: string
  count: number
  collapsed: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className="flex items-center gap-2 rounded-lg px-1 py-2 text-left text-sm font-semibold text-muted-foreground hover:text-foreground"
    >
      <span className="flex size-5 items-center justify-center rounded-full border bg-card">
        <ChevronDown size={12} className={cn('transition-transform', collapsed && '-rotate-90')} />
      </span>
      <span>{title}</span>
      <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
        {count}
      </span>
    </button>
  )
}

function LoadingGrid() {
  return (
    <div
      role="status"
      aria-label="Loading your apps…"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
    >
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="flex min-h-40 animate-pulse flex-col items-center justify-center gap-3 rounded-xl border bg-card p-4"
        >
          <span className="size-14 rounded-2xl bg-muted" />
          <span className="h-3.5 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  )
}

export function MyApps({
  userId,
  admin,
  onOpenClients,
}: {
  userId?: string
  admin?: boolean
  onOpenClients?: () => void
}) {
  const apps = useLoad(() => unwrap(api.GET('/api/v1/my-apps')))
  const scope = userId ? `klock.my-apps:${tenantSlug || 'default'}:${userId}:` : ''

  function readList(key: string): string[] {
    if (!scope) return []
    try {
      const raw = JSON.parse(localStorage.getItem(scope + key) || '[]')
      return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === 'string') : []
    } catch {
      return []
    }
  }

  function writeList(key: string, values: Iterable<string>) {
    if (!scope) return
    try {
      localStorage.setItem(scope + key, JSON.stringify([...values]))
    } catch {
      // Storage is optional; keep in-memory state if blocked.
    }
  }

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (!scope) return 'grid'
    try {
      return localStorage.getItem(scope + 'view') === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set(readList('favorites')))
  const [recent, setRecent] = useState<string[]>(() => readList('recent'))
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(readList('collapsed')))
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && openMenu) {
        setOpenMenu(null)
        return
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [openMenu])

  useEffect(() => {
    if (!openMenu) return
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (target?.closest('[data-app-menu]')) return
      setOpenMenu(null)
    }
    document.addEventListener('click', onDocumentClick)
    return () => document.removeEventListener('click', onDocumentClick)
  }, [openMenu])

  const appMap = useMemo(() => {
    const map = new Map<string, AppEntry>()
    for (const app of apps.data ?? []) {
      const href = launchHref(app.launchUrl)
      if (!href) continue
      const host = launchHost(href)
      map.set(app.id, {
        ...app,
        href,
        host,
        search: `${app.name} ${app.description || ''} ${host}`.toLowerCase(),
      })
    }
    return map
  }, [apps.data])

  const visibleFavorites = useMemo(
    () => [...favorites].filter((id) => appMap.has(id)),
    [favorites, appMap],
  )
  const recentApps = useMemo(
    () => [...recent].reverse().map((id) => appMap.get(id)).filter(Boolean) as AppEntry[],
    [recent, appMap],
  )

  function remember(id: string) {
    setRecent((current) => {
      const next = [...current.filter((item) => item !== id), id].slice(-12)
      writeList('recent', next)
      return next
    })
  }

  function toggleFavorite(id: string) {
    setFavorites((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      writeList('favorites', next)
      return next
    })
  }

  function toggleSection(key: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      writeList('collapsed', next)
      return next
    })
  }

  function setView(mode: ViewMode) {
    setViewMode(mode)
    if (scope) {
      try {
        localStorage.setItem(scope + 'view', mode)
      } catch {
        // Optional preference.
      }
    }
  }

  const cleanQuery = query.trim().toLowerCase()
  const matched = useMemo(() => {
    const source = filter === 'recent' ? recentApps : [...appMap.values()]
    return source.filter((app) => {
      if (filter === 'favorites' && !favorites.has(app.id)) return false
      if (cleanQuery && !app.search.includes(cleanQuery)) return false
      return true
    })
  }, [appMap, recentApps, filter, favorites, cleanQuery])

  const counts = {
    all: appMap.size,
    favorites: visibleFavorites.length,
    recent: recentApps.length,
  }

  function AppTile({ app, list, sectionKey }: { app: AppEntry; list: boolean; sectionKey: string }) {
    const favorite = favorites.has(app.id)
    const protocol = appProtocol(app)
    const menuKey = `${sectionKey}:${app.id}`
    const menuOpen = openMenu === menuKey

    function openInNewTab() {
      remember(app.id)
      setOpenMenu(null)
    }

    return (
      <li
        className={cn(
          'group relative flex rounded-xl border bg-card text-center transition-all hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5',
          list
            ? 'items-center justify-between gap-4 px-4 py-3 text-left'
            : 'min-h-40 flex-col items-center justify-center gap-2.5 px-3.5 py-5',
          menuOpen && 'z-30',
        )}
      >
        {!list && (
          <button
            type="button"
            aria-label={favorite ? `Remove ${app.name} from favorites` : `Pin ${app.name} to favorites`}
            aria-pressed={favorite}
            title={favorite ? 'Remove from favorites' : 'Pin to favorites'}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              toggleFavorite(app.id)
            }}
            className={cn(
              'absolute top-1.5 left-1.5 z-20 flex size-7 items-center justify-center rounded-md transition-opacity hover:bg-muted focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring',
              favorite
                ? 'text-amber-500 opacity-100'
                : 'text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
            )}
          >
            <Star size={14} className={favorite ? 'fill-amber-400 text-amber-500' : ''} />
          </button>
        )}

        <Button
          type="button"
          size="icon"
          variant="ghost"
          data-app-menu
          aria-label={`Actions for ${app.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Actions"
          className="absolute top-1.5 right-1.5 z-20 size-7"
          onClick={(event) => {
            event.stopPropagation()
            setOpenMenu(menuOpen ? null : menuKey)
          }}
        >
          <MoreHorizontal size={16} />
        </Button>

        {menuOpen && (
          <div
            data-app-menu
            role="menu"
            aria-label={`${app.name} options`}
            className="absolute top-9 right-2 z-30 flex w-56 flex-col gap-0.5 rounded-xl border bg-card p-1.5 text-left shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium hover:bg-primary/10 hover:text-brand"
              onClick={() => {
                toggleFavorite(app.id)
                setOpenMenu(null)
              }}
            >
              <Star size={14} className={favorite ? 'fill-amber-400 text-amber-500' : ''} />
              {favorite ? 'Remove from favorites' : 'Pin to favorites'}
            </button>
            <a
              role="menuitem"
              href={app.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-primary/10 hover:text-brand"
              onClick={openInNewTab}
            >
              <ExternalLink size={14} /> Open in new tab
            </a>
            <div className="mt-1 flex flex-col gap-1.5 border-t px-2 pt-2 pb-1">
              {app.host && <span className="truncate font-mono text-[11px] text-muted-foreground">{app.host}</span>}
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                <ShieldCheck size={12} className="text-emerald-600 dark:text-emerald-400" /> {protocol}
              </span>
              {app.description && (
                <p className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">{app.description}</p>
              )}
            </div>
          </div>
        )}

        <div
          className={cn(
            'flex min-w-0',
            list ? 'flex-1 items-center gap-3' : 'w-full flex-col items-center gap-2.5',
          )}
        >
          <ApplicationIcon app={app} large={!list} />
          <div className={cn('min-w-0', list ? 'flex flex-col gap-0.5' : 'w-full')}>
            <a
              href={app.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => remember(app.id)}
              className={cn(
                'inline-flex max-w-full items-center justify-center font-semibold hover:text-brand after:absolute after:inset-0 after:z-0',
                list ? 'justify-start text-sm' : 'text-[13px] leading-snug',
              )}
            >
              <span className="line-clamp-2 break-words">{app.name}</span>
            </a>
            {list && app.host && (
              <span className="truncate font-mono text-xs text-muted-foreground">{app.host}</span>
            )}
          </div>
        </div>

        {list && app.description && (
          <p className="line-clamp-1 min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {app.description}
          </p>
        )}

        {list && (
          <div className="relative z-20 flex shrink-0 items-center gap-2">
            <Badge variant="secondary" className="hidden gap-1 sm:inline-flex">
              <ShieldCheck size={12} /> {protocol}
            </Badge>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={favorite ? `Remove ${app.name} from favorites` : `Favorite ${app.name}`}
              aria-pressed={favorite}
              title={favorite ? 'Remove from favorites' : 'Pin to favorites'}
              onClick={() => toggleFavorite(app.id)}
            >
              <Star size={15} className={favorite ? 'fill-amber-400 text-amber-500' : ''} />
            </Button>
            <a
              href={app.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => remember(app.id)}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:bg-primary/10 hover:text-brand"
            >
              Open <ExternalLink size={13} />
            </a>
          </div>
        )}
      </li>
    )
  }

  function renderTiles(items: AppEntry[], list: boolean, sectionKey: string) {
    return (
      <ul
        className={cn(
          'grid list-none gap-3 p-0',
          list ? 'grid-cols-1 gap-2' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
        )}
      >
        {items.map((app) => (
          <AppTile key={app.id} app={app} list={list} sectionKey={sectionKey} />
        ))}
      </ul>
    )
  }

  const listView = viewMode === 'list'

  return (
    <div className="stack">
      <div className="toolbar">
        <div>
          <h2 className="font-semibold">Published applications</h2>
          <p className="muted">
            Launch single sign-on applications assigned to your role or account.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={apps.reload}>
          <RefreshCw size={15} /> Refresh
        </Button>
      </div>

      {apps.error ? (
        <Card>
          <div className="stack items-center p-6 text-center">
            <Alert>{apps.error}</Alert>
            <Button variant="outline" size="sm" onClick={apps.reload}>
              <RefreshCw size={15} /> Retry
            </Button>
          </div>
        </Card>
      ) : apps.loading ? (
        <LoadingGrid />
      ) : !appMap.size ? (
        <Card>
          <Empty
            title="No applications assigned yet"
            description={
              admin
                ? 'Applications published for your role or account will appear here.'
                : 'Applications assigned to your account will appear here. Contact your workspace administrator if you expect to see an app.'
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                {admin && onOpenClients && (
                  <Button variant="outline" onClick={onOpenClients}>
                    <AppWindow size={16} /> Open app integrations
                  </Button>
                )}
                <Button variant="outline" onClick={apps.reload}>
                  <RefreshCw size={15} /> Refresh
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="flex w-fit flex-wrap items-center gap-1 rounded-xl border bg-card p-1"
              role="group"
              aria-label="Filter applications"
            >
              {(
                [
                  ['all', 'All apps', AppWindow],
                  ['favorites', 'Favorites', Star],
                  ['recent', 'Recently used', Clock],
                ] as const
              ).map(([key, label, Icon]) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={filter === key ? 'default' : 'ghost'}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  <Icon size={14} /> {label}
                  <span className="ml-1 rounded-full bg-black/10 px-1.5 text-[11px] font-semibold tabular-nums dark:bg-white/15">
                    {counts[key]}
                  </span>
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:w-64">
                <Search
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && matched.length > 0) {
                      event.preventDefault()
                      const top = matched[0]
                      remember(top.id)
                      window.open(top.href, '_blank', 'noopener,noreferrer')
                    } else if (event.key === 'Escape' && query) {
                      event.preventDefault()
                      setQuery('')
                    } else if (event.key === 'Escape') {
                      event.currentTarget.blur()
                    }
                  }}
                  placeholder="Search apps…"
                  aria-label="Search apps"
                  className="pl-9 pr-9"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
                  >
                    <X size={14} />
                  </button>
                ) : (
                  <kbd className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground sm:inline">
                    /
                  </kbd>
                )}
              </div>
              <div className="flex items-center rounded-lg border bg-card p-0.5" role="group" aria-label="Layout view">
                <Button
                  type="button"
                  size="icon"
                  variant={viewMode === 'grid' ? 'default' : 'ghost'}
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  title="Grid view"
                  onClick={() => setView('grid')}
                >
                  <Grid2X2 size={15} />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant={viewMode === 'list' ? 'default' : 'ghost'}
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  title="List view"
                  onClick={() => setView('list')}
                >
                  <List size={15} />
                </Button>
              </div>
            </div>
          </div>

          {matched.length > 0 && (
            <p role="status" className="muted">
              Showing {matched.length} {matched.length === 1 ? 'application' : 'applications'}
            </p>
          )}

          {!matched.length ? (
            <Card>
              <Empty
                title={cleanQuery ? 'No matching apps' : filter === 'favorites' ? 'No favorites yet' : 'No recently used apps'}
                description={
                  cleanQuery
                    ? 'Try another name, description or host.'
                    : filter === 'favorites'
                      ? 'Open an application menu or select the star in list view to pin an app here.'
                      : 'Applications you open on this device will appear here.'
                }
                action={
                  cleanQuery || filter !== 'all' ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQuery('')
                        setFilter('all')
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : filter === 'all' && !cleanQuery ? (
            <div className="flex flex-col gap-5">
              {recentApps.length > 0 && (
                <section className="flex flex-col gap-3">
                  <SectionToggle
                    title="Recently used"
                    count={recentApps.slice(0, 6).length}
                    collapsed={collapsed.has('recent')}
                    onToggle={() => toggleSection('recent')}
                  />
                  {!collapsed.has('recent') && renderTiles(recentApps.slice(0, 6), listView, 'recent')}
                </section>
              )}
              {visibleFavorites.length > 0 && (
                <section className="flex flex-col gap-3">
                  <SectionToggle
                    title="Favorites"
                    count={visibleFavorites.length}
                    collapsed={collapsed.has('favorites')}
                    onToggle={() => toggleSection('favorites')}
                  />
                  {!collapsed.has('favorites') &&
                    renderTiles(matched.filter((app) => favorites.has(app.id)), listView, 'favorites')}
                </section>
              )}
              <section className="flex flex-col gap-3">
                <SectionToggle
                  title="All apps"
                  count={matched.length}
                  collapsed={collapsed.has('all')}
                  onToggle={() => toggleSection('all')}
                />
                {!collapsed.has('all') && renderTiles(matched, listView, 'all')}
              </section>
            </div>
          ) : (
            renderTiles(matched, listView, 'results')
          )}
        </>
      )}
    </div>
  )
}
