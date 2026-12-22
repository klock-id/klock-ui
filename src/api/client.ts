import { useEffect, useRef, useState } from 'react'
import { type Client } from 'openapi-fetch'
import type { paths } from './schema'
import { tenantClient } from './tenant'

const created = tenantClient(location)
export const api = created.api as unknown as Client<paths>
export const { tenantSlug, tenantBase, consoleBase, personalPath } = created

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = '',
    public enrollmentToken = '',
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
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : ''
    const enrollmentToken = result.response.headers.get('X-Klock-Enrollment-Token') ?? ''
    throw new RequestError(result.response.status, message, code, enrollmentToken)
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
