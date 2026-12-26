import assert from 'node:assert/strict'
import test from 'node:test'
import { hasDomainRouting, interactiveClient, previewUrl } from '../src/lib/setup.ts'

const issuer = 'https://auth.example.test/t/acme/'
const client = {
  clientId: 'web app + test', grantTypes: ['authorization_code'], scopes: ['openid', 'offline_access'],
  redirectUris: ['https://app.example.test/callback?next=%2Fprofile', 'https://app.example.test/login'],
}

test('a social provider or disabled broker cannot complete enterprise domain routing', () => {
  const routed = { protocol: 'oidc', emailDomains: ['example.test'] }
  assert.ok(hasDomainRouting(routed))
  assert.equal(hasDomainRouting({ ...routed, enabled: false }), false)
  assert.equal(hasDomainRouting({ ...routed, emailDomains: [] }), false)
  assert.equal(hasDomainRouting({ protocol: 'google' }), false)
})

test('hosted sign-in targets the tenant authorization endpoint with the selected redirect and S256', async () => {
  const url = new URL(await previewUrl(issuer, client, client.redirectUris[0]))
  assert.equal(url.origin + url.pathname, issuer + 'oauth2/authorize')
  const q = url.searchParams
  assert.equal(q.get('client_id'), client.clientId)
  assert.equal(q.get('redirect_uri'), client.redirectUris[0])
  assert.equal(q.get('prompt'), 'login')
  assert.equal(q.get('scope'), 'openid')
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.match(q.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/)
  assert.ok(!q.has('code_verifier'))
  assert.ok(!q.has('client_secret'))
  await assert.rejects(previewUrl(issuer, client, 'https://app.example.test/callback'), /registered redirect/)
})

test('disabled, service-only and redirectless clients cannot start a sign-in preview', () => {
  for (const change of [{ enabled: false }, { grantTypes: ['client_credentials'] }, { redirectUris: [] }]) {
    assert.equal(interactiveClient({ ...client, ...change }), false)
  }
})
