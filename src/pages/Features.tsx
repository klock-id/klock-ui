import { useState, type FormEvent } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { api, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Button, Card, Loading } from '../components/ui'

type Features = components['schemas']['TenantFeatures']['features']

const featureLabels: Record<string, { label: string; description: string }> = {
  multiTenancy: {
    label: 'Multi-tenancy',
    description: 'Allow organizations and multi-tenant isolation.',
  },
  enterpriseSSO: {
    label: 'Enterprise SSO',
    description: 'Enable SAML and OIDC identity brokering.',
  },
  accountLinking: {
    label: 'Account linking',
    description: 'Allow linking secondary identities to existing accounts.',
  },
  mfa: {
    label: 'Multi-factor authentication',
    description: 'Allow TOTP, Email OTP, and passkey second factors.',
  },
  m2m: {
    label: 'Machine-to-machine OAuth',
    description: 'Allow client_credentials grants and API keys.',
  },
  attackProtection: {
    label: 'Attack protection',
    description: 'Enforce brute-force lockouts and credential rate limits.',
  },
}

export function Features() {
  const { data, error, loading, reload } = useLoad(() =>
    unwrap(api.GET('/api/v1/admin/features')),
  )
  return (
    <div className="stack">
      {error && (
        <Alert>
          {error}{' '}
          <button className="link" onClick={reload}>
            Retry
          </button>
        </Alert>
      )}
      {loading && <Loading />}
      {data && <FeaturesEditor initial={data.features} />}
    </div>
  )
}

function FeaturesEditor({ initial }: { initial: Features }) {
  const [values, setValues] = useState<Features>(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(api.PUT('/api/v1/admin/features', { body: { features: values } }))
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save feature flags.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)}>
      <fieldset className="stack min-w-0" disabled={saving}>
        <Card className="stack p-5">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <SlidersHorizontal size={18} /> Tenant capabilities
            </h2>
            <p className="muted mt-1">
              Enable or disable product surfaces for this tenant. Sign-in methods and security
              policy remain available on their dedicated pages.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {Object.entries(values).map(([key, enabled]) => {
              const meta = featureLabels[key] ?? { label: key, description: '' }
              return (
                <label
                  key={key}
                  className="flex items-start gap-3 rounded-lg border bg-card p-3 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(enabled)}
                    onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>
                    {meta.label}
                    {meta.description && <span className="muted block">{meta.description}</span>}
                  </span>
                </label>
              )
            })}
          </div>
        </Card>
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          {saved && (
            <span role="status" className="muted">
              Feature flags saved.
            </span>
          )}
          <Button type="submit">{saving ? 'Saving…' : 'Save features'}</Button>
        </div>
      </fieldset>
    </form>
  )
}
