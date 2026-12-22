import { consoleBase } from '../api/client'
import type { components } from '../api/schema'

type AuditEntry = components['schemas']['AuditEntry']

export type RemediationAction =
  | {
      type: 'add_redirect_uri'
      label: string
      clientId: string
      redirectUri: string
    }
  | {
      type: 'unlock_user'
      label: string
      userId: string
    }
  | {
      type: 'navigate'
      label: string
      path: string
    }

export interface AuditDiagnosis {
  title: string
  summary: string
  severity: 'high' | 'medium' | 'info'
  actions: RemediationAction[]
}

function metaString(metadata: AuditEntry['metadata'], ...keys: string[]): string {
  if (!metadata || typeof metadata !== 'object') return ''
  const record = metadata as Record<string, unknown>
  for (const key of keys) {
    const val = record[key]
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return ''
}

function resolveUserId(entry: AuditEntry): string {
  if (entry.targetType === 'user' && entry.targetId) return entry.targetId
  if (entry.actorType === 'user' && entry.actorId) return entry.actorId
  return ''
}

export function diagnoseAuditEntry(entry: AuditEntry): AuditDiagnosis | null {
  const action = (entry.action || '').toLowerCase()
  const reason = (entry.failureReason || '').toLowerCase()
  const outcome = (entry.outcome || '').toLowerCase()
  const isFailure = outcome !== 'success' && outcome !== 'ok'

  const redirectUri = metaString(entry.metadata, 'redirect_uri', 'redirectUri')
  const clientId = entry.clientId || metaString(entry.metadata, 'client_id', 'clientId')

  if (
    action === 'oauth2.authorize.denied' ||
    (isFailure &&
      (reason.includes('redirect_uri') ||
        reason.includes('redirect uri') ||
        reason.includes('unregistered redirect')))
  ) {
    const actions: RemediationAction[] = []
    if (clientId && redirectUri) {
      actions.push({
        type: 'add_redirect_uri',
        label: '+ Add Redirect URI',
        clientId,
        redirectUri,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Applications',
      path: `${consoleBase}/applications`,
    })
    return {
      title: 'Unregistered OAuth2 Redirect URI',
      summary: redirectUri
        ? `The authorization request was denied because "${redirectUri}" is not in the allowed redirect URIs for ${clientId || 'this application'}.`
        : 'The authorization request was denied because the requested redirect URI is not registered on the application.',
      severity: 'medium',
      actions,
    }
  }

  if (
    action === 'security.lockout_triggered' ||
    action.includes('lockout') ||
    reason.includes('account_locked') ||
    reason.includes('locked')
  ) {
    const userId = resolveUserId(entry)
    const actions: RemediationAction[] = []
    if (userId) {
      actions.push({
        type: 'unlock_user',
        label: 'Unlock User',
        userId,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Security & Policies',
      path: `${consoleBase}/security`,
    })
    return {
      title: 'Account Lockout Triggered',
      summary:
        'Brute-force protection temporarily locked this account after repeated failed sign-in attempts. You can unlock the user immediately or adjust lockout thresholds.',
      severity: 'high',
      actions,
    }
  }

  if (action === 'session.theft_detected' || action.includes('session.replay')) {
    const userId = resolveUserId(entry)
    const actions: RemediationAction[] = []
    if (userId) {
      actions.push({
        type: 'navigate',
        label: 'Inspect User Auth & Security',
        path: `${consoleBase}/users?user=${encodeURIComponent(userId)}&tab=security`,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Security Alerts',
      path: `${consoleBase}/alerts`,
    })
    return {
      title: 'Refresh Token Replay Detected',
      summary:
        'A previously rotated refresh token was reused, indicating potential token theft. All sessions in the token family were automatically revoked.',
      severity: 'high',
      actions,
    }
  }

  if (isFailure && (action.includes('mfa') || reason.includes('mfa') || reason.includes('totp'))) {
    const userId = resolveUserId(entry)
    const actions: RemediationAction[] = []
    if (userId) {
      actions.push({
        type: 'navigate',
        label: 'Inspect User Auth & Security',
        path: `${consoleBase}/users?user=${encodeURIComponent(userId)}&tab=security`,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Security & Policies',
      path: `${consoleBase}/security`,
    })
    return {
      title: 'MFA Verification Failure',
      summary:
        'Multi-factor authentication failed for this sign-in attempt. If the user lost their authenticator device, inspect their Auth & Security tab to reset MFA.',
      severity: 'medium',
      actions,
    }
  }

  if (
    isFailure &&
    (action.includes('saml') || action.includes('broker') || action.includes('sso') || Boolean(entry.provider))
  ) {
    const actions: RemediationAction[] = []
    if (entry.organizationId) {
      actions.push({
        type: 'navigate',
        label: 'Open Org SSO',
        path: `${consoleBase}/orgs/${encodeURIComponent(entry.organizationId)}/sso`,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Identity Providers',
      path: `${consoleBase}/identity-providers`,
    })
    return {
      title: 'Federated SSO / Broker Failure',
      summary: entry.provider
        ? `Federated authentication via "${entry.provider}" failed. Verify the provider metadata, ACS/callback URL, and signing certificate.`
        : 'Federated SSO authentication failed. Verify the identity provider configuration and callback URLs.',
      severity: 'medium',
      actions,
    }
  }

  if (isFailure && action.includes('scim')) {
    const actions: RemediationAction[] = []
    if (entry.organizationId) {
      actions.push({
        type: 'navigate',
        label: 'Open Org SCIM',
        path: `${consoleBase}/orgs/${encodeURIComponent(entry.organizationId)}/scim`,
      })
    }
    actions.push({
      type: 'navigate',
      label: 'Open Directory Sync (SCIM)',
      path: `${consoleBase}/scim`,
    })
    return {
      title: 'SCIM Directory Sync Failure',
      summary:
        'An inbound SCIM 2.0 provisioning request failed. Check the bearer token status, payload schema, and group-to-role mappings.',
      severity: 'medium',
      actions,
    }
  }

  return null
}
