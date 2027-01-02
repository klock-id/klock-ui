import { useCallback, useEffect, useRef, useState } from 'react'
import { tenantBase } from '../api/client'
import { Button, Card } from '../components/ui'
import { csrfCookieName, readCookieValue } from '../lib/console'
import { fromBase64Url, toBase64Url } from '../lib/webauthn'

type VaultStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; authTenantId: string; userId: string; orgId?: string; keyset: unknown }
  | { kind: 'error'; title: string; detail: string; retryable: boolean }

function readCsrfCookie(slug: string): string {
  return readCookieValue(document.cookie, csrfCookieName(slug))
}

function isAllowedVaultPath(method: string, path: string): boolean {
  if (typeof path !== 'string' || !path.startsWith('/')) return false
  if (method === 'GET') {
    return (
      /^\/(keysets\/me|shares|vaults(\/[a-f0-9-]{36}\/(items(\?since_revision=\d+)?|grants))?)$/.test(path) ||
      /^\/users\/[a-f0-9-]{36}\/public-keys$/.test(path) ||
      /^\/service-accounts\?ownerScopeType=(cloud_account|org)&ownerScopeId=[a-f0-9-]{36}$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}\/attachments\/[a-f0-9-]{36}\/(download-url|blob|key)$/.test(path)
    )
  }
  if (method === 'POST') {
    return (
      path === '/keysets' ||
      path === '/keysets/unlock-methods' ||
      path === '/vaults' ||
      path === '/shares' ||
      path === '/service-accounts' ||
      /^\/vaults\/[a-f0-9-]{36}\/(grants|revoke-and-rotate|rotate|items\/batch(-delete)?)$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}\/attachments\/upload-url$/.test(path)
    )
  }
  if (method === 'PUT') {
    return (
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/meta$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}\/attachments\/[a-f0-9-]{36}\/(blob|key)$/.test(path)
    )
  }
  if (method === 'DELETE') {
    return (
      /^\/keysets\/unlock-methods\/[a-f0-9-]{36}$/.test(path) ||
      /^\/shares\/[a-f0-9-]{36}$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}\?expected_revision=\d+(&permanent=true)?$/.test(path) ||
      /^\/vaults\/[a-f0-9-]{36}\/items\/[a-f0-9-]{36}\/attachments\/[a-f0-9-]{36}$/.test(path) ||
      /^\/service-accounts\/[a-f0-9-]{36}$/.test(path)
    )
  }
  return false
}

function isDarkTheme(): boolean {
  return document.documentElement.classList.contains('dark')
}

async function handlePrfCreate(
  reply: MessagePort,
  userId: string,
  email: string,
  prfSaltB64: string,
) {
  if (
    typeof PublicKeyCredential !== 'function' ||
    !navigator.credentials ||
    typeof navigator.credentials.create !== 'function'
  ) {
    reply.postMessage({ supported: false, error: 'prf_unsupported' })
    return
  }
  let saltBytes: Uint8Array
  try {
    saltBytes = new Uint8Array(fromBase64Url(prfSaltB64))
    if (saltBytes.length < 16) throw new Error('bad salt')
  } catch {
    reply.postMessage({ supported: false, error: 'Invalid Passkey salt.' })
    return
  }
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32))
    const userBytes = new TextEncoder().encode(userId)
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Klock.id Vault', id: window.location.hostname },
        user: { id: userBytes, name: email || userId, displayName: email || 'Klock.id User' },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        timeout: 60000,
        extensions: { prf: { eval: { first: saltBytes } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null
    if (!cred) {
      reply.postMessage({ supported: true, error: 'Passkey request was cancelled.' })
      return
    }
    const ext = cred.getClientExtensionResults() as {
      prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } }
    }
    let prfFirst = ext.prf?.results?.first ?? null
    if (!prfFirst && ext.prf?.enabled === true && typeof navigator.credentials.get === 'function') {
      const followUp = (await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rpId: window.location.hostname,
          allowCredentials: [{ type: 'public-key', id: new Uint8Array(cred.rawId) }],
          userVerification: 'required',
          timeout: 60000,
          extensions: { prf: { eval: { first: saltBytes } } } as AuthenticationExtensionsClientInputs,
        },
      })) as PublicKeyCredential | null
      const followExt = followUp?.getClientExtensionResults() as
        | { prf?: { results?: { first?: ArrayBuffer } } }
        | undefined
      prfFirst = followExt?.prf?.results?.first ?? null
    }
    if (!prfFirst) {
      reply.postMessage({ supported: false, error: 'prf_unsupported' })
      return
    }
    reply.postMessage({
      supported: true,
      credentialId: toBase64Url(cred.rawId),
      prfOutputB64: toBase64Url(prfFirst),
    })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'NotSupportedError') {
      reply.postMessage({ supported: false, error: 'prf_unsupported' })
    } else if (name === 'NotAllowedError' || name === 'AbortError') {
      reply.postMessage({ supported: true, error: 'Passkey request was cancelled.' })
    } else {
      reply.postMessage({ supported: true, error: 'Could not create Passkey on this device.' })
    }
  }
}

async function handlePrfGet(
  reply: MessagePort,
  credentials: Array<{ credentialId: string; prfSaltB64: string }>,
) {
  if (
    typeof PublicKeyCredential !== 'function' ||
    !navigator.credentials ||
    typeof navigator.credentials.get !== 'function'
  ) {
    reply.postMessage({ error: 'Passkeys are not supported in this browser.' })
    return
  }
  if (!credentials.length) {
    reply.postMessage({ error: 'No Passkey is enrolled for this vault.' })
    return
  }
  try {
    const allowCredentials: PublicKeyCredentialDescriptor[] = []
    const evalByCredential: Record<string, { first: Uint8Array }> = {}
    for (const item of credentials) {
      if (!item?.credentialId || !item?.prfSaltB64) continue
      allowCredentials.push({
        type: 'public-key',
        id: new Uint8Array(fromBase64Url(item.credentialId)),
      })
      evalByCredential[item.credentialId] = {
        first: new Uint8Array(fromBase64Url(item.prfSaltB64)),
      }
    }
    if (!allowCredentials.length) {
      reply.postMessage({ error: 'No valid Passkey credentials available.' })
      return
    }
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rpId: window.location.hostname,
        allowCredentials,
        userVerification: 'required',
        timeout: 60000,
        extensions: { prf: { evalByCredential } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null
    if (!assertion) {
      reply.postMessage({ error: 'Passkey request was cancelled.' })
      return
    }
    const ext = assertion.getClientExtensionResults() as {
      prf?: { results?: { first?: ArrayBuffer } }
    }
    const prfFirst = ext.prf?.results?.first ?? null
    if (!prfFirst) {
      reply.postMessage({
        error:
          'This Passkey did not return an encryption key. Try another Passkey or use your Recovery Key.',
      })
      return
    }
    reply.postMessage({
      credentialId: toBase64Url(assertion.rawId),
      prfOutputB64: toBase64Url(prfFirst),
    })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'NotAllowedError' || name === 'AbortError') {
      reply.postMessage({ error: 'Passkey request was cancelled.' })
    } else {
      reply.postMessage({
        error: 'Could not unlock with Passkey. Try again or use your Recovery Key.',
      })
    }
  }
}

export function MyVault({
  userId,
  email,
  orgId,
  tenantSlug,
}: {
  userId: string
  email: string
  orgId?: string | null
  tenantSlug: string
}) {
  const [status, setStatus] = useState<VaultStatus>({ kind: 'loading' })
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const observerRef = useRef<MutationObserver | null>(null)
  const portRef = useRef<MessagePort | null>(null)
  const handedOffRef = useRef(false)
  const eventAbortRef = useRef<AbortController | null>(null)
  const eventTimerRef = useRef<number | null>(null)
  const eventActiveRef = useRef(false)
  const eventBackoffRef = useRef(2000)

  const stopVaultEvents = useCallback(() => {
    eventActiveRef.current = false
    if (eventTimerRef.current !== null) {
      window.clearTimeout(eventTimerRef.current)
      eventTimerRef.current = null
    }
    if (eventAbortRef.current) {
      eventAbortRef.current.abort()
      eventAbortRef.current = null
    }
  }, [])

  const startVaultEvents = useCallback(async () => {
    const frame = frameRef.current
    if (!frame || !frame.isConnected || !portRef.current) return
    eventActiveRef.current = true
    if (eventAbortRef.current) return
    if (eventTimerRef.current !== null) {
      window.clearTimeout(eventTimerRef.current)
      eventTimerRef.current = null
    }
    const controller = new AbortController()
    eventAbortRef.current = controller
    const scheduleReconnect = () => {
      if (!eventActiveRef.current || !frameRef.current?.isConnected || !portRef.current) return
      const delay = eventBackoffRef.current
      eventBackoffRef.current = Math.min(30000, eventBackoffRef.current * 2)
      eventTimerRef.current = window.setTimeout(() => {
        eventTimerRef.current = null
        void startVaultEvents()
      }, delay)
    }
    try {
      const resp = await fetch(`${tenantBase}/v1/vault/events`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      })
      if (resp.status === 404 || resp.status === 405) {
        stopVaultEvents()
        return
      }
      if (!resp.ok || !resp.body || typeof resp.body.getReader !== 'function') {
        if (eventAbortRef.current === controller) eventAbortRef.current = null
        scheduleReconnect()
        return
      }
      eventBackoffRef.current = 2000
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (eventActiveRef.current && !controller.signal.aborted && frameRef.current?.isConnected && portRef.current) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const blocks = buffer.split(/\r?\n\r?\n/)
        buffer = blocks.pop() ?? ''
        for (const block of blocks) {
          let evtName = ''
          let dataStr = ''
          for (const rawLine of block.split(/\r?\n/)) {
            if (!rawLine || rawLine.startsWith(':')) continue
            if (rawLine.startsWith('event:')) evtName = rawLine.slice(6).trim()
            else if (rawLine.startsWith('data:')) dataStr += rawLine.slice(5).trim()
          }
          if (evtName !== 'vault_changed' || !dataStr) continue
          try {
            const payload = JSON.parse(dataStr) as { vaultId?: unknown; revision?: unknown }
            if (typeof payload.vaultId === 'string' && payload.vaultId && portRef.current) {
              portRef.current.postMessage({
                type: 'vault_changed',
                vaultId: payload.vaultId,
                revision: typeof payload.revision === 'number' && Number.isFinite(payload.revision) ? payload.revision : 0,
              })
            }
          } catch {
            // Ignore malformed SSE payloads.
          }
        }
      }
      if (eventAbortRef.current === controller) eventAbortRef.current = null
      scheduleReconnect()
    } catch {
      if (eventAbortRef.current === controller) eventAbortRef.current = null
      if (!controller.signal.aborted) {
        scheduleReconnect()
      }
    }
  }, [stopVaultEvents])

  const load = useCallback(async () => {
    handedOffRef.current = false
    stopVaultEvents()
    portRef.current?.close()
    portRef.current = null
    setStatus({ kind: 'loading' })
    try {
      const sessResp = await fetch(`${tenantBase}/v1/vault/session`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      })
      if (sessResp.status === 503) {
        setStatus({
          kind: 'error',
          title: 'Vault sync is unavailable',
          detail:
            'Klock Vault is not configured for this server. Set KLOCK_VAULT_URL on klock-core to enable My Vault.',
          retryable: true,
        })
        return
      }
      if (sessResp.status === 401) {
        setStatus({
          kind: 'error',
          title: 'Session expired',
          detail: 'Sign in again to open your vault.',
          retryable: false,
        })
        return
      }
      if (!sessResp.ok) {
        setStatus({
          kind: 'error',
          title: 'Could not open My Vault',
          detail: 'Check your connection and try again.',
          retryable: true,
        })
        return
      }
      const sessData = (await sessResp.json()) as {
        authTenantId?: string
        userId?: string
        orgId?: string | null
      }
      if (!sessData.authTenantId || !sessData.userId || sessData.userId !== userId) {
        setStatus({
          kind: 'error',
          title: 'Session changed',
          detail: 'Sign in again to open your vault.',
          retryable: false,
        })
        return
      }

      const ksResp = await fetch(`${tenantBase}/v1/vault/keysets/me`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      })
      let keyset: unknown = null
      if (ksResp.ok) {
        keyset = await ksResp.json()
      } else if (ksResp.status === 403) {
        setStatus({
          kind: 'error',
          title: 'Vault access is unavailable',
          detail: 'Your account does not have access to My Vault.',
          retryable: true,
        })
        return
      } else if (ksResp.status === 503) {
        setStatus({
          kind: 'error',
          title: 'Vault sync is unavailable',
          detail:
            'Klock Vault is not configured for this server. Set KLOCK_VAULT_URL on klock-core to enable My Vault.',
          retryable: true,
        })
        return
      } else if (ksResp.status !== 404) {
        setStatus({
          kind: 'error',
          title: 'Could not open My Vault',
          detail: 'Check your connection and try again.',
          retryable: true,
        })
        return
      }
      setStatus({
        kind: 'ready',
        authTenantId: sessData.authTenantId,
        userId: sessData.userId,
        orgId: sessData.orgId || orgId || undefined,
        keyset,
      })
    } catch {
      setStatus({
        kind: 'error',
        title: 'Could not open My Vault',
        detail: 'Check your connection and try again.',
        retryable: true,
      })
    }
  }, [userId, orgId])

  useEffect(() => {
    void load()
    return () => {
      handedOffRef.current = false
      stopVaultEvents()
      portRef.current?.close()
      portRef.current = null
      observerRef.current?.disconnect()
      observerRef.current = null
    }
  }, [load, stopVaultEvents])

  const handleFrameLoad = useCallback(() => {
    const frame = frameRef.current
    if (!frame || !frame.contentWindow || status.kind !== 'ready' || handedOffRef.current) return
    handedOffRef.current = true
    stopVaultEvents()
    observerRef.current?.disconnect()
    portRef.current?.close()
    const channel = new MessageChannel()
    portRef.current = channel.port1
    const activeOrgId = status.orgId
    channel.port1.onmessage = async (event: MessageEvent) => {
      const data = event.data
      if (!data || !frame.isConnected) return
      if (data.type === 'height') {
        if (Number.isFinite(data.height)) {
          frame.height = String(Math.ceil(Number(data.height)))
        }
        return
      }
      if (data.type === 'events:subscribe') {
        void startVaultEvents()
        return
      }
      if (data.type === 'events:unsubscribe') {
        stopVaultEvents()
        return
      }
      const reply = event.ports[0]
      if (!reply) return
      if (data.type === 'webauthn:prf-create') {
        await handlePrfCreate(reply, status.userId, email, String(data.prfSaltB64 ?? ''))
        return
      }
      if (data.type === 'webauthn:prf-get') {
        const list = Array.isArray(data.credentials) ? data.credentials : []
        await handlePrfGet(reply, list)
        return
      }
      const method = String(data.method ?? '').toUpperCase()
      const path = String(data.path ?? '')
      if (method === 'GET' && path === '/account-members') {
        if (!activeOrgId) {
          reply.postMessage({ status: 200, data: { members: [] } })
          return
        }
        try {
          const resp = await fetch(
            `${tenantBase}/api/v1/orgs/${encodeURIComponent(activeOrgId)}`,
            { credentials: 'include', headers: { Accept: 'application/json' } },
          )
          if (!resp.ok) {
            reply.postMessage({ status: 200, data: { members: [] } })
            return
          }
          const payload = (await resp.json()) as {
            members?: Array<{ userId?: string; id?: string; email?: string; name?: string; roleName?: string; role?: string }>
          }
          const list = Array.isArray(payload.members) ? payload.members : []
          reply.postMessage({
            status: 200,
            data: {
              members: list.map((m) => ({
                userId: m.userId || m.id || '',
                email: m.email || '',
                name: m.name || '',
                role: m.roleName || m.role || '',
              })),
            },
          })
        } catch {
          reply.postMessage({ status: 200, data: { members: [] } })
        }
        return
      }
      if (!isAllowedVaultPath(method, path)) {
        reply.postMessage({ status: 403 })
        return
      }
      if (data.binary === true) {
        try {
          const headers: Record<string, string> = {}
          if (method !== 'GET' && method !== 'HEAD') {
            const csrf = readCsrfCookie(tenantSlug)
            if (csrf) headers['X-CSRF-Token'] = csrf
          }
          if (method === 'PUT') headers['Content-Type'] = 'application/octet-stream'
          const rawBytes = method === 'PUT' && data.body
            ? (data.body instanceof Uint8Array ? data.body : new Uint8Array(data.body))
            : undefined
          const resp = await fetch(`${tenantBase}/v1/vault${path}`, {
            method,
            credentials: 'include',
            headers,
            body: rawBytes as BodyInit | undefined,
          })
          if (!frame.isConnected) return
          if (method === 'GET' && resp.ok) {
            const buf = await resp.arrayBuffer()
            reply.postMessage({ status: resp.status, bytes: new Uint8Array(buf) })
          } else {
            reply.postMessage({ status: resp.status })
          }
        } catch {
          if (frame.isConnected) reply.postMessage({ status: 0 })
        }
        return
      }
      try {
        const headers: Record<string, string> = { Accept: 'application/json' }
        if (method !== 'GET' && method !== 'HEAD') {
          const csrf = readCsrfCookie(tenantSlug)
          if (csrf) headers['X-CSRF-Token'] = csrf
        }
        if (data.body !== undefined) {
          headers['Content-Type'] = 'application/json'
        }
        const resp = await fetch(`${tenantBase}/v1/vault${path}`, {
          method,
          credentials: 'include',
          headers,
          body: data.body !== undefined ? JSON.stringify(data.body) : undefined,
        })
        let respData: unknown = undefined
        const contentType = resp.headers.get('Content-Type') || ''
        if (contentType.includes('application/json')) {
          respData = await resp.json().catch(() => undefined)
        }
        const retryAfter = parseInt(resp.headers.get('Retry-After') || '0', 10) || 0
        if (frame.isConnected) {
          reply.postMessage({ status: resp.status, data: respData, retryAfter })
        }
      } catch {
        if (frame.isConnected) reply.postMessage({ status: 0 })
      }
    }
    let lastDark = isDarkTheme()
    frame.contentWindow.postMessage(
      {
        type: 'klock:vault-session',
        authTenantId: status.authTenantId,
        userId: status.userId,
        email,
        orgId: status.orgId,
        keyset: status.keyset,
        dark: lastDark,
        origin: window.location.origin,
      },
      '*',
      [channel.port2],
    )
    const observer = new MutationObserver(() => {
      if (!frame.isConnected) {
        observer.disconnect()
        return
      }
      const nextDark = isDarkTheme()
      if (nextDark !== lastDark) {
        lastDark = nextDark
        channel.port1.postMessage({ type: 'theme', dark: nextDark })
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    observerRef.current = observer
  }, [status, email, tenantSlug, startVaultEvents, stopVaultEvents])

  if (status.kind === 'loading') {
    return (
      <Card className="stack p-6">
        <h2 className="text-base font-semibold">Opening My Vault</h2>
        <p className="muted">Checking your encrypted profile…</p>
      </Card>
    )
  }

  if (status.kind === 'error') {
    return (
      <Card className="stack p-6">
        <h2 className="text-base font-semibold">{status.title}</h2>
        <p className="muted">{status.detail}</p>
        {status.retryable && (
          <div>
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
      </Card>
    )
  }

  return (
    <iframe
      ref={frameRef}
      id="vault-app-frame"
      className="w-full border-0 bg-transparent"
      sandbox="allow-scripts allow-forms allow-downloads"
      allow="camera *; clipboard-write *"
      src="/vault-app/"
      title="My Vault"
      onLoad={handleFrameLoad}
    />
  )
}
