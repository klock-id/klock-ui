import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { tenantClient } from '../src/api/tenant.ts'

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
