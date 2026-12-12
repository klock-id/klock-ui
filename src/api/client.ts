import { createKlockClient } from '@klock/js'
import type { Client } from 'openapi-fetch'
import { useEffect, useRef, useState } from 'react'
import type { paths } from './schema'

const slug = location.pathname.match(/^\/t\/([a-zA-Z0-9_-]+)\//)?.[1]
export const tenantSlug = slug ?? ''
export const tenantBase = slug ? `/t/${slug}` : ''
export const api: Client<paths> = createKlockClient({ baseUrl: tenantBase || '/', tenant: tenantSlug })

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function unwrap<T extends { response: Response; data?: unknown; error?: unknown }>(
  pending: Promise<T>,
): Promise<NonNullable<T['data']>> {
  const result = await pending
  if (!result.response.ok) {
    const err = result.error
    const message =
      err && typeof err === 'object' && 'message' in err
        ? String(err.message)
        : `Request failed (${result.response.status})`
    throw new RequestError(result.response.status, message)
  }
  return result.data as NonNullable<T['data']>
}

// Explicit reloads avoid coupling requests to inline callback identity. Keep
// the previous view on refresh, and discard results from a superseded load.
export function useLoad<T>(load: () => Promise<T>) {
  const loader = useRef(load)
  loader.current = load
  const [generation, setGeneration] = useState(0)
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    loader
      .current()
      .then(
        (value) => {
          if (current) setData(value)
        },
        (reason) => {
          if (current) setError(reason instanceof Error ? reason.message : 'Request failed')
        },
      )
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [generation])
  return { data, error, loading, reload: () => setGeneration((n) => n + 1) }
}
