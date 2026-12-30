import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSafeSsoHref,
  csrfCookieName,
  mergeNotificationTemplates,
  readCookieValue,
  resolveAdminRoleNames,
  safeDecodeSegment,
  safeGetStorage,
  safeSetStorage,
  themeCookieDomain,
  validateLoginCSS,
} from '../src/lib/console.ts'

test('csrfCookieName falls back to default on personal-root paths', () => {
  assert.equal(csrfCookieName(''), '__Host-klk_csrf_default')
  assert.equal(csrfCookieName('acme'), '__Host-klk_csrf_acme')
})

test('readCookieValue decodes cookies and ignores malformed percent-encoding', () => {
  assert.equal(
    readCookieValue('foo=bar; __Host-klk_csrf_default=abc%2B123', '__Host-klk_csrf_default'),
    'abc+123',
  )
  assert.equal(
    readCookieValue('__Host-klk_csrf_default=%E0%A4%A', '__Host-klk_csrf_default'),
    '',
  )
  assert.equal(readCookieValue('other=1', '__Host-klk_csrf_default'), '')
})

test('safeDecodeSegment never throws on malformed org path segments', () => {
  assert.equal(safeDecodeSegment('acme%20corp'), 'acme corp')
  assert.equal(safeDecodeSegment('%E0%A4%A'), '')
  assert.equal(safeDecodeSegment(''), '')
})

test('buildSafeSsoHref validates relative paths and adds tenant prefix when missing', () => {
  assert.equal(
    buildSafeSsoHref('/auth/broker/okta/start', '/t/acme', 'https://app.klock.id/dashboard/acme/overview'),
    '/t/acme/auth/broker/okta/start?return_to=https%3A%2F%2Fapp.klock.id%2Fdashboard%2Facme%2Foverview',
  )
  assert.equal(
    buildSafeSsoHref('/t/acme/saml/okta/login?foo=1', '/t/acme', 'https://app.klock.id/'),
    '/t/acme/saml/okta/login?foo=1&return_to=https%3A%2F%2Fapp.klock.id%2F',
  )
  assert.equal(buildSafeSsoHref('https://evil.example/start', '/t/acme', 'https://app.klock.id/'), '')
  assert.equal(buildSafeSsoHref('//evil.example/start', '/t/acme', 'https://app.klock.id/'), '')
  assert.equal(buildSafeSsoHref('/\\evil.example/start', '/t/acme', 'https://app.klock.id/'), '')
})

test('resolveAdminRoleNames finds roles by klock.admin permission rather than hardcoded admin name', () => {
  assert.deepEqual(
    resolveAdminRoleNames([
      { name: 'Member', permissions: ['profile.read'] },
      { name: 'Klock administrator', permissions: ['klock.admin'] },
      { name: 'Security admin', permissions: ['klock.admin', 'audit.read'] },
    ]),
    ['Klock administrator', 'Security admin'],
  )
  assert.deepEqual(
    resolveAdminRoleNames([{ name: 'Klock administrator', permissions: [] }]),
    ['Klock administrator'],
  )
  assert.deepEqual(resolveAdminRoleNames([{ name: 'Member', permissions: [] }]), [])
})

test('themeCookieDomain shares cookie only on production klock.id hosts and stays host-only on staging/dev', () => {
  assert.equal(themeCookieDomain('klock.id'), '; domain=.klock.id')
  assert.equal(themeCookieDomain('app.klock.id'), '; domain=.klock.id')
  assert.equal(themeCookieDomain('auth.klock.id'), '; domain=.klock.id')
  assert.equal(themeCookieDomain('stg.klock.id'), '')
  assert.equal(themeCookieDomain('app-stg.klock.id'), '')
  assert.equal(themeCookieDomain('auth-stg.klock.id'), '')
  assert.equal(themeCookieDomain('preview.stg.klock.id'), '')
  assert.equal(themeCookieDomain('localhost'), '')
  assert.equal(themeCookieDomain('auth.acme.com'), '')
})

test('safe storage helpers swallow blocked-storage errors', () => {
  const throwing = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('QuotaExceededError')
    },
  }
  assert.equal(safeGetStorage('theme', throwing), null)
  assert.doesNotThrow(() => safeSetStorage('theme', 'dark', throwing))
})

test('validateLoginCSS matches server-side blocked constructs', () => {
  assert.equal(validateLoginCSS('.card { color: #5039f6; }'), '')
  assert.match(validateLoginCSS('.card { background-image: image-set("https://evil.example/a.png" 1x); }'), /image-set\(/)
  assert.match(validateLoginCSS('.card { background-image: -webkit-image-set("https://evil.example/a.png" 1x); }'), /-webkit-image-set\(/)
  assert.match(validateLoginCSS('.card { content: "\\75rl(x)"; }'), /\\/)
  assert.match(validateLoginCSS('/* comment */ .card { color: red; }'), /\/\*/)
})

test('mergeNotificationTemplates preserves unexposed custom templates while applying edited values', () => {
  const merged = mergeNotificationTemplates(
    {
      verify_email: { subject: 'Old verify', body: 'Old body' },
      magic_link: { subject: 'Magic', body: 'Click {{.Link}}' },
      mfa_email_otp: { subject: 'MFA code', body: 'Code {{.Code}}' },
    },
    {
      verify_email: { subject: 'New verify', body: 'New body' },
      password_reset: { subject: '', body: '' },
    },
    ['verify_email', 'password_reset', 'passwordless_otp', 'org_invite'],
  )
  assert.deepEqual(merged, {
    verify_email: { subject: 'New verify', body: 'New body' },
    magic_link: { subject: 'Magic', body: 'Click {{.Link}}' },
    mfa_email_otp: { subject: 'MFA code', body: 'Code {{.Code}}' },
  })
})
