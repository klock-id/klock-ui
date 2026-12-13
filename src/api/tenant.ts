import { createKlockClient } from '@klock-id/js'

export function tenantClient(page: Pick<Location, 'origin' | 'pathname'>) {
  const tenantSlug = page.pathname.match(/^\/t\/([a-zA-Z0-9_-]+)\//)?.[1] ?? ''
  const tenantBase = tenantSlug ? `/t/${tenantSlug}` : ''
  const api = createKlockClient({
    baseUrl: page.origin + tenantBase,
    tenant: tenantSlug,
    sdkAdapter: 'klock-ui/0.1.0',
  })
  return { api, tenantSlug, tenantBase }
}
