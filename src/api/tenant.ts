import { createKlockClient } from '@klock-id/js'

export function tenantClient(page: Pick<Location, 'origin' | 'pathname'>) {
  const tenantSlug = page.pathname.match(/^\/(?:dashboard|t)\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1] ?? ''
  const isPersonalRoot =
    page.pathname === '/apps' || page.pathname === '/vault' || page.pathname === '/account'
  const effectiveSlug = tenantSlug || (isPersonalRoot ? 'default' : '')
  const tenantBase = effectiveSlug ? `/t/${effectiveSlug}` : ''
  const consoleBase = `/dashboard/${effectiveSlug || 'default'}`
  const personalPath = (section: 'apps' | 'vault' | 'account'): string =>
    !tenantSlug || tenantSlug === 'default' ? `/${section}` : `${consoleBase}/${section}`
  const api = createKlockClient({
    baseUrl: page.origin + tenantBase,
    tenant: effectiveSlug,
    sdkAdapter: 'klock-ui/0.1.0',
  })
  return { api, tenantSlug, tenantBase, consoleBase, personalPath }
}
