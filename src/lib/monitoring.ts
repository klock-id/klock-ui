import type { operations } from '../api/schema'

type AuditQuery = NonNullable<operations['listAuditLogs']['parameters']['query']>

export function auditRoute(search: string, cursors: string[] = []) {
  const params = new URLSearchParams(search)
  const cursor = params.get('cursor')
  const filters = {
    search: params.get('search') ?? '',
    action: params.get('action') ?? '',
    outcome: params.get('outcome') ?? '',
    actorId: params.get('actor_id') ?? '',
    from: localDateTime(params.get('from')),
    to: localDateTime(params.get('to')),
    organizationId: params.get('organization_id') ?? '',
    applicationId: params.get('application_id') ?? '',
    provider: params.get('provider') ?? '',
  }
  return {
    filters,
    cursors: !cursor ? [] : cursors.at(-1) === cursor ? cursors : [cursor],
    event: params.get('event') ?? '',
  }
}

export type AuditFilters = {
  search: string
  action: string
  outcome: string
  actorId: string
  from: string
  to: string
  organizationId: string
  applicationId: string
  provider: string
}

export function auditQuery(filters: AuditFilters, cursor?: string) {
  const query: Omit<AuditQuery, 'event' | 'limit'> = {}
  if (cursor) query.cursor = cursor
  if (filters.search.trim()) query.search = filters.search.trim()
  if (filters.action.trim()) query.action = filters.action.trim()
  if (filters.outcome) query.outcome = filters.outcome
  if (filters.actorId.trim()) query.actor_id = filters.actorId.trim()
  if (filters.from) query.from = new Date(filters.from).toISOString()
  if (filters.to) query.to = new Date(filters.to).toISOString()
  if (filters.organizationId) query.organization_id = filters.organizationId
  if (filters.applicationId) query.application_id = filters.applicationId
  if (filters.provider.trim()) query.provider = filters.provider.trim()
  return query
}

export function localDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, -1)
}

export function rate(value: number | undefined, attempts: number | undefined) {
  if (attempts === 0) return '—'
  if (value == null || attempts == null) return 'Unavailable'
  return `${value.toFixed(1)}%`
}
