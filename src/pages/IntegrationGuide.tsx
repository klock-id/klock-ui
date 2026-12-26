import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { api, consoleBase, unwrap, useLoad } from '../api/client'
import { Alert, Button, Card, Field, Loading, Select } from '../components/ui'
import { HostedSignIn } from '../components/HostedSignIn'
import { interactiveClient } from '../lib/setup'

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setStatus('Copied')
      window.setTimeout(() => setStatus(''), 1500)
    } catch {
      setStatus('Select and copy manually')
    }
  }
  return <Button variant="outline" size="sm" onClick={copy} aria-live="polite">
    {status === 'Copied' ? <Check /> : <Copy />}{status || label}
  </Button>
}

const stacks = {
  go: ['Go', 'main.go', 'go get github.com/klock-id/klock-go'],
  react: ['React', 'App.tsx', 'pnpm add @klock-id/js @klock-id/react'],
  python: ['Python', 'app.py', 'python -m pip install klock-id'],
  native: ['React Native', 'App.tsx', 'npx expo install @klock-id/react-native expo-secure-store expo-web-browser'],
} as const

export function IntegrationGuide({ issuer, navigate }: { issuer: string; navigate: (key: string) => void }) {
  const clients = useLoad(() => unwrap(api.GET('/api/v1/admin/clients')))
  const [selected, setSelected] = useState('')
  const [stack, setStack] = useState<keyof typeof stacks>('go')
  const available = clients.data?.filter(interactiveClient)
  const app = available?.find((client) => client.id === selected) ?? available?.[0]
  const base = issuer.replace(/\/+$/, '')
  const discovery = `${base}/.well-known/openid-configuration`
  const encoded = JSON.stringify(base)
  const snippet = {
    go: `package main

import (
    "log"
    "net/http"
    "github.com/klock-id/klock-go"
)

func main() {
    auth := klock.RequireAuth(${JSON.stringify(base + '/.well-known/jwks.json')})
    http.Handle("/private", auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        w.Write([]byte("authenticated"))
    })))
    log.Fatal(http.ListenAndServe(":3000", nil))
}`,
    react: `import { createKlockClient } from '@klock-id/js'
import { KlockProvider, useAuth } from '@klock-id/react'

const client = createKlockClient({ baseUrl: ${encoded} })

export function App() {
  return <KlockProvider client={client}><Profile /></KlockProvider>
}

function Profile() {
  const { isAuthenticated, user } = useAuth()
  return <p>{isAuthenticated ? user?.email : 'Sign in required'}</p>
}`,
    python: `import os
from klock import KlockClient

with KlockClient(${encoded}, access_token=os.environ['KLOCK_ACCESS_TOKEN']) as client:
    session = client.get_session()
    print(session.permissions)`,
    native: `import { ExpoSecureStoreAdapter, KlockProvider, SecureTokenStorage } from '@klock-id/react-native'

const config = {
  baseUrl: ${encoded},
  clientId: ${app && !app.confidential ? JSON.stringify(app.clientId) : 'process.env.EXPO_PUBLIC_KLOCK_CLIENT_ID!'},
  redirectUri: ${app && !app.confidential ? JSON.stringify(app.redirectUris[0]) : 'process.env.EXPO_PUBLIC_KLOCK_REDIRECT_URI!'},
  scopes: ${JSON.stringify(app && !app.confidential ? app.scopes : ['openid', 'profile'])},
  storage: new SecureTokenStorage(new ExpoSecureStoreAdapter()),
}

export function App() {
  return <KlockProvider config={config}>{/* your app */}</KlockProvider>
}`,
  }[stack]
  return <div className="stack">
    <Card className="stack p-5">
      <div className="toolbar">
        <h2>Connect to this tenant</h2>
        <a href={discovery} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">OIDC discovery JSON <ExternalLink size={14} /></a>
      </div>
      <div className="flex flex-wrap items-center gap-2"><code className="break-all">{base}</code><CopyButton value={base} label="Copy issuer" /></div>
      {clients.loading ? <Loading /> : clients.error ? <Alert>{clients.error} <button className="link" onClick={clients.reload}>Retry</button></Alert> :
        app ? <div className="stack border-t pt-4">
          <Field label="Authorization code application">
            <Select value={app.id} onChange={(e) => setSelected(e.target.value)}>
              {available?.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.clientId}</option>)}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <HostedSignIn key={app.id} client={app} issuer={base} />
            <CopyButton key={app.clientId} value={app.clientId} label="Copy client ID" />
            <a className="link" href={`${consoleBase}/audit-logs?application_id=${encodeURIComponent(app.clientId)}`}>Inspect app activity</a>
          </div>
        </div> : <p className="text-sm">Register an enabled authorization code client with a redirect URI to try hosted sign-in.</p>}
      <div><Button variant="outline" onClick={() => navigate('applications')}>Manage app integrations</Button></div>
    </Card>
    <Card className="stack p-5">
      <div className="toolbar"><h2>Connect your stack</h2><CopyButton key={stack} value={snippet} label="Copy snippet" /></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="SDK examples">
        {(Object.keys(stacks) as (keyof typeof stacks)[]).map((key) => <Button key={key} size="sm" variant={stack === key ? 'default' : 'outline'} aria-pressed={stack === key} onClick={() => setStack(key)}>{stacks[key][0]}</Button>)}
      </div>
      <code className="wrap-anywhere text-xs">{stacks[stack][2]}</code>
      {stack === 'native' && <p className="muted">Use a public client with a registered mobile callback. Never embed a client secret in your app.</p>}
      <div className="min-w-0 overflow-hidden rounded-lg border">
        <p className="bg-muted px-4 py-2 font-mono text-xs">{stacks[stack][1]}</p>
        <pre className="overflow-auto p-4 text-xs leading-5"><code>{snippet}</code></pre>
      </div>
    </Card>
  </div>
}
