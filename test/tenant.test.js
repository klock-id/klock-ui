import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { tenantClient } from '../src/api/tenant.ts'
import { serializeCredential, toCreationOptions, toRequestOptions } from '../src/lib/webauthn.ts'

test('console discovers the root tenant and keeps tenant requests on the selected issuer', async (t) => {
  const requests = []
  const server = createServer((req, res) => {
    requests.push([req.url, req.headers['x-klock-sdk']])
    res.writeHead(204).end()
  })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  await tenantClient(new URL('/', origin)).api.GET('/api/v1/system/config')
  await tenantClient(new URL('/t/team-a/users', origin)).api.GET('/auth/session/me')
  assert.deepEqual(requests.map(([path]) => path), ['/api/v1/system/config', '/t/team-a/auth/session/me'])
  for (const [, sdk] of requests) assert.match(sdk, /^klock-js\/\d+\.\d+\.\d+; klock-ui\/\d+\.\d+\.\d+$/)
})

test('webauthn helpers convert base64url challenges and credentials without external runtime', () => {
  const created = toCreationOptions({
    publicKey: {
      rp: { name: 'klock', id: 'localhost' },
      challenge: 'AQIDBA',
      user: { id: 'BQYHCA', name: 'ada@example.com', displayName: 'ada@example.com' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: [{ type: 'public-key', id: 'CQoLDA' }],
    },
  })
  assert.deepEqual(Array.from(new Uint8Array(created.challenge)), [1, 2, 3, 4])
  assert.deepEqual(Array.from(new Uint8Array(created.user.id)), [5, 6, 7, 8])
  assert.deepEqual(Array.from(new Uint8Array(created.excludeCredentials[0].id)), [9, 10, 11, 12])

  const reqOpts = toRequestOptions({
    publicKey: {
      challenge: 'AQID',
      allowCredentials: [{ type: 'public-key', id: 'BAUG' }],
    },
  })
  assert.deepEqual(Array.from(new Uint8Array(reqOpts.challenge)), [1, 2, 3])
  assert.deepEqual(Array.from(new Uint8Array(reqOpts.allowCredentials[0].id)), [4, 5, 6])

  const serialized = serializeCredential({
    id: 'cred-1',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: new Uint8Array([4, 5]).buffer,
      authenticatorData: new Uint8Array([6, 7]).buffer,
      signature: new Uint8Array([8, 9]).buffer,
      userHandle: new Uint8Array([10]).buffer,
    },
    getClientExtensionResults: () => ({}),
  })
  assert.equal(serialized.rawId, 'AQID')
  assert.deepEqual(serialized.response, {
    clientDataJSON: 'BAU',
    authenticatorData: 'Bgc',
    signature: 'CAk',
    userHandle: 'Cg',
  })
})
