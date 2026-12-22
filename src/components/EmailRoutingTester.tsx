import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Info,
  Route,
  ShieldCheck,
} from 'lucide-react'
import { api, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Card, Field, Input, cn } from './ui'

type SsoRoutingTestResponse = components['schemas']['SsoRoutingTestResponse']
type SsoRoutingStep = components['schemas']['SsoRoutingStep']

const PIPELINE_STAGES = [
  'Domain',
  'Organization',
  'Identity Provider',
  'Authentication & MFA',
] as const

function mfaBadgeMeta(result: SsoRoutingTestResponse): {
  label: string
  variant: 'default' | 'success' | 'secondary'
} {
  if (result.mfaRequiredForRoute) {
    const policyNote =
      result.mfaPolicy === 'required_all'
        ? 'required for all'
        : result.mfaPolicy === 'required_non_sso'
          ? 'required for non-SSO'
          : result.mfaPolicy
    return { label: `MFA required (${policyNote})`, variant: 'default' }
  }
  if (result.mfaPolicy === 'required_non_sso' && result.route === 'enterprise_sso') {
    return { label: 'MFA bypassed (Enterprise SSO)', variant: 'secondary' }
  }
  return { label: 'MFA optional', variant: 'secondary' }
}

function buildPipelineSteps(result: SsoRoutingTestResponse): SsoRoutingStep[] {
  const byStage = new Map(result.steps.map((step) => [step.stage, step]))
  const ordered: SsoRoutingStep[] = PIPELINE_STAGES.map((stage) => {
    const existing = byStage.get(stage)
    if (existing) return existing
    if (stage === 'Organization') {
      return {
        stage,
        status: 'skipped',
        detail: 'No organization-scoped SSO route applies for this email domain.',
      }
    }
    if (stage === 'Identity Provider') {
      return {
        stage,
        status: 'skipped',
        detail: 'No enterprise OIDC or SAML identity provider matched; using local sign-in.',
      }
    }
    return {
      stage,
      status: 'skipped',
      detail: 'Not evaluated for this route.',
    }
  })
  const canonical = new Set<string>(PIPELINE_STAGES)
  for (const extra of result.steps) {
    if (!canonical.has(extra.stage)) ordered.push(extra)
  }
  return ordered
}

function stepAppearance(status: string) {
  switch (status) {
    case 'matched':
      return {
        icon: CheckCircle2,
        iconClass: 'text-emerald-600 dark:text-emerald-400',
        badgeVariant: 'success' as const,
        badgeLabel: 'Matched',
        borderClass: 'border-emerald-500/30 bg-emerald-500/5',
      }
    case 'warning':
      return {
        icon: AlertTriangle,
        iconClass: 'text-amber-600 dark:text-amber-400',
        badgeVariant: 'secondary' as const,
        badgeLabel: 'Warning',
        borderClass: 'border-amber-500/35 bg-amber-500/5',
      }
    case 'info':
      return {
        icon: Info,
        iconClass: 'text-brand',
        badgeVariant: 'default' as const,
        badgeLabel: 'Policy',
        borderClass: 'border-primary/25 bg-primary/5',
      }
    case 'unmatched':
      return {
        icon: Circle,
        iconClass: 'text-muted-foreground',
        badgeVariant: 'secondary' as const,
        badgeLabel: 'Unmatched',
        borderClass: 'bg-muted/30',
      }
    default:
      return {
        icon: Circle,
        iconClass: 'text-muted-foreground',
        badgeVariant: 'secondary' as const,
        badgeLabel: 'Skipped',
        borderClass: 'bg-muted/20',
      }
  }
}

export function EmailRoutingTester({
  defaultDomain,
  title = 'Test email routing',
  description = 'Enter a work or personal email address to simulate domain discovery, organization binding, enterprise SSO routing, and MFA enforcement.',
}: {
  defaultDomain?: string
  title?: string
  description?: string
}) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<SsoRoutingTestResponse>()

  const placeholder = defaultDomain ? `alice@${defaultDomain}` : 'alice@acmecorp.com'

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = email.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await unwrap(
        api.POST('/api/v1/admin/sso/test-routing', {
          body: { email: trimmed },
        }),
      )
      setResult(response)
    } catch (cause) {
      setResult(undefined)
      setError(cause instanceof Error ? cause.message : 'Could not simulate email routing.')
    } finally {
      setBusy(false)
    }
  }

  const isEnterpriseSso = result?.route === 'enterprise_sso'
  const mfaBadge = result ? mfaBadgeMeta(result) : undefined
  const pipelineSteps = result ? buildPipelineSteps(result) : []

  return (
    <Card className="stack p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Route size={17} /> {title}
        </h2>
        <p className="muted mt-1">{description}</p>
      </div>

      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void onSubmit(e)}>
        <div className="min-w-60 flex-1">
          <Field label="Email address">
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
            />
          </Field>
        </div>
        <Button type="submit" disabled={busy || !email.trim()}>
          {busy ? 'Testing…' : 'Test routing'}
        </Button>
      </form>

      {error && <Alert>{error}</Alert>}

      {result && mfaBadge && (
        <div className="stack gap-4 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isEnterpriseSso ? 'success' : 'secondary'}>
                {isEnterpriseSso ? 'Enterprise SSO' : 'Local Auth'}
              </Badge>
              <Badge variant={mfaBadge.variant}>
                <ShieldCheck size={12} /> {mfaBadge.label}
              </Badge>
              <Badge variant={result.userExists ? 'success' : 'secondary'}>
                {result.userExists ? 'Existing user' : 'New / JIT user'}
              </Badge>
            </div>
            <div className="muted text-xs">
              <code>{result.email}</code> · domain <code>{result.domain}</code>
            </div>
          </div>

          {(result.matchedBroker || result.matchedOrganization) && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {result.matchedOrganization && (
                <span className="rounded-md border bg-card px-2.5 py-1">
                  <span className="muted">Organization:</span>{' '}
                  <strong className="font-medium">{result.matchedOrganization.name}</strong>{' '}
                  <code className="muted">({result.matchedOrganization.slug})</code>
                </span>
              )}
              {result.matchedBroker && (
                <span className="rounded-md border bg-card px-2.5 py-1">
                  <span className="muted">Provider:</span>{' '}
                  <strong className="font-medium">{result.matchedBroker.name}</strong>{' '}
                  <code className="muted">
                    {result.matchedBroker.protocol.toUpperCase()} · {result.matchedBroker.slug}
                  </code>
                </span>
              )}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {pipelineSteps.map((step, index) => {
              const style = stepAppearance(step.status)
              const Icon = style.icon
              return (
                <div
                  key={`${step.stage}-${index}`}
                  className={cn(
                    'relative flex min-w-0 flex-col gap-2 rounded-lg border p-3',
                    style.borderClass,
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                      <Icon size={14} className={cn('shrink-0', style.iconClass)} />
                      <span className="truncate">
                        {index + 1}. {step.stage}
                      </span>
                    </span>
                    <Badge
                      variant={style.badgeVariant}
                      className={cn(
                        step.status === 'warning' &&
                          'bg-amber-500/15 text-amber-800 dark:text-amber-300',
                      )}
                    >
                      {style.badgeLabel}
                    </Badge>
                  </div>
                  <p className="muted text-xs leading-5">{step.detail}</p>
                  {index < pipelineSteps.length - 1 && (
                    <ArrowRight
                      size={13}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -right-2.5 hidden -translate-y-1/2 text-muted-foreground/70 xl:block"
                    />
                  )}
                </div>
              )
            })}
          </div>

          {result.availableMethods.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-3 text-xs">
              <span className="muted mr-1">Available methods:</span>
              {result.availableMethods.map((method) => (
                <Badge key={method} variant="secondary">
                  {method}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
