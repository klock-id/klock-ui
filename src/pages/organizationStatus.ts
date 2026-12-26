import type { components } from '../api/schema'

type Broker = components['schemas']['Broker']
type ScimToken = components['schemas']['ScimToken']

export function ssoStatus(providers: Broker[]) {
  if (!providers.length) return 'Not configured'
  if (providers.some((provider) => provider.enabled)) return 'Configured'
  return providers.every((provider) => provider.enabled === false) ? 'Disabled' : 'Unavailable'
}

export function tokenStatus(token: ScimToken, now: number) {
  if (token.revokedAt) return 'Revoked'
  if (!token.expiresAt) return 'Active'
  const remaining = Date.parse(token.expiresAt) - now
  if (!Number.isFinite(remaining)) return 'Unavailable'
  if (remaining <= 0) return 'Expired'
  return remaining <= 30 * 86_400_000 ? 'Expiring soon' : 'Active'
}

export function scimStatus(tokens: ScimToken[], now: number) {
  if (!tokens.length) return 'Not configured'
  let expiring = false
  let expired = false
  let unknown = false
  for (const token of tokens) {
    const status = tokenStatus(token, now)
    if (status === 'Active') return 'Configured'
    if (status === 'Expiring soon') expiring = true
    if (status === 'Expired') expired = true
    if (status === 'Unavailable') unknown = true
  }
  if (expiring) return 'Expiring soon'
  if (unknown) return 'Unavailable'
  return expired ? 'Expired' : 'Revoked'
}

export function pendingInvites(org: components['schemas']['AdminOrganization'], now: number) {
  return org.invites.reduce((count, invite) => count + Number(Date.parse(invite.expiresAt) > now), 0)
}
