import assert from 'node:assert/strict'
import test from 'node:test'
import { auditQuery, auditRoute, rate } from '../src/lib/monitoring.ts'

test('a direct event URL restores the filtered page and does not constrain its results or export', () => {
  const route = auditRoute(
    '?event=outside-current-page&cursor=third&actor_id=user-id&application_id=a%2Bb&organization_id=org&provider=okta&from=2026-02-10T08%3A00%3A42.123%2B02%3A00',
    ['second', 'third'],
  )
  assert.equal(route.event, 'outside-current-page')
  assert.deepEqual(route.cursors, ['second', 'third'])
  const filters = {
    actor_id: 'user-id', application_id: 'a+b', organization_id: 'org', provider: 'okta',
    from: '2026-02-10T06:00:42.123Z',
  }
  assert.deepEqual(auditQuery(route.filters, route.cursors.at(-1)), { ...filters, cursor: 'third' })
  assert.deepEqual(auditQuery(route.filters, route.cursors.at(-2)), { ...filters, cursor: 'second' })
  assert.deepEqual(auditQuery(route.filters), filters)
})

test('a copied audit URL ignores unrelated cursor history and malformed dates', () => {
  const route = auditRoute('?cursor=shared&search=webhook&to=not-a-date', ['old', 'stale'])
  assert.deepEqual(route.cursors, ['shared'])
  assert.deepEqual(auditQuery(route.filters, route.cursors.at(-1)), { cursor: 'shared', search: 'webhook' })
  assert.deepEqual(auditRoute('?action=auth.denied', ['stale']).cursors, [])
})

test('analytics distinguishes all failures from no attempts or unavailable measurements', () => {
  assert.equal(rate(0, 5), '0.0%')
  assert.equal(rate(0, 0), '—')
  assert.equal(rate(0, undefined), 'Unavailable')
  assert.equal(rate(undefined, 5), 'Unavailable')
})
