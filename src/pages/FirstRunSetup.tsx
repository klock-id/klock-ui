import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Client } from 'openapi-fetch'
import { RequestError, unwrap } from '../api/client'
import type { paths } from '../api/schema'
import { tenantClient } from '../api/tenant'
import { Alert, Button, Field, Input } from '../components/ui'

const setup = tenantClient({ origin: location.origin, pathname: '/t/default/' }).api as unknown as Client<paths>
const signIn = '/dashboard/default/overview'

export async function setupRequired() {
  try {
    return (await unwrap(setup.GET('/api/v1/setup', { cache: 'no-store' }))).required
  } catch (err) {
    if (err instanceof RequestError && err.status === 404) return null
    throw err
  }
}

export function FirstRunSetup() {
  const [finished, setFinished] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [finished])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const text = (name: string) => String(fields.get(name) ?? '')
    setBusy(true)
    setError('')
    try {
      await unwrap(setup.POST('/api/v1/setup/complete', {
        body: {
          setupCode: text('setupCode').trim(),
          email: text('email').trim(),
          password: text('password'),
        },
      }))
      setFinished(true)
    } catch (err) {
      if (err instanceof RequestError && err.code === 'setup_complete') {
        location.replace(signIn)
        return
      }
      if (err instanceof RequestError && err.code === 'forbidden') {
        setError('The setup code is invalid or expired. Generate a new one and try again.')
      } else {
        setError(err instanceof Error ? err.message : 'Setup request failed')
      }
    } finally {
      setBusy(false)
    }
  }

  if (finished) {
    return <>
      <h1 ref={heading} tabIndex={-1}>Setup complete</h1>
      <p className="muted">Your administrator account is ready. Sign in with the email and password you just set.</p>
      <Button onClick={() => location.replace(signIn)}>Continue to sign in</Button>
    </>
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h1 ref={heading} tabIndex={-1}>Set up your Klock.id instance</h1>
      <div className="stack">
        <p className="muted">Run the following command on your server to create a setup code. The code expires after 30 minutes.</p>
        <div className="grid min-w-0 gap-2">
          <span className="muted">Docker Compose</span>
          <code className="wrap-anywhere rounded-md bg-muted px-3 py-2 text-sm">docker compose --profile full exec klockd klockd setup-code</code>
          <span className="muted">Standalone binary</span>
          <code className="rounded-md bg-muted px-3 py-2 text-sm">klockd setup-code</code>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      <Field label="Setup code">
        <Input type="password" name="setupCode" required autoComplete="off" />
      </Field>
      <Field label="Administrator email">
        <Input type="email" name="email" required maxLength={254} autoComplete="email" />
      </Field>
      <Field label="Administrator password">
        <Input type="password" name="password" required minLength={8} maxLength={1024} autoComplete="new-password" />
      </Field>
      <Button disabled={busy}>{busy ? 'Please wait…' : 'Create administrator'}</Button>
    </form>
  )
}
