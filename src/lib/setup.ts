import type { components } from '../api/schema'

type Client = components['schemas']['AdminClient']

export function interactiveClient(client: Pick<Client, 'enabled' | 'grantTypes' | 'redirectUris'>) {
  return client.enabled !== false && client.grantTypes.includes('authorization_code') && client.redirectUris.length > 0
}

export function hasDomainRouting(broker: components['schemas']['Broker']) {
  return broker.enabled !== false && (broker.protocol === 'oidc' || broker.protocol === 'saml') && !!broker.emailDomains?.length
}

// This previews the hosted flow only. The application must initiate its own
// transaction (and retain its own state and verifier) to exchange a code.
export async function previewUrl(issuer: string, client: Client, redirect: string) {
  if (!interactiveClient(client) || !client.redirectUris.includes(redirect)) throw new Error('Select a registered redirect URI.')
  const url = new URL(`${issuer.replace(/\/+$/, '')}/oauth2/authorize`)
  const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  url.search = new URLSearchParams({
    response_type: 'code', client_id: client.clientId, redirect_uri: redirect, prompt: 'login',
    scope: client.scopes.includes('openid') ? 'openid' : client.scopes.filter((s) => s !== 'offline_access').join(' '),
    state: crypto.randomUUID(), code_challenge_method: 'S256', code_challenge: encode(new Uint8Array(digest)),
  }).toString()
  return url.href
}
