import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { components } from '../api/schema'
import { interactiveClient, previewUrl } from '../lib/setup'
import { Alert, Button, Dialog, Field, Select } from './ui'

type Client = components['schemas']['AdminClient']

export function HostedSignIn({ issuer, client }: { issuer: string; client: Client }) {
  const [open, setOpen] = useState(false)
  const [redirect, setRedirect] = useState(client.redirectUris[0])
  const [href, setHref] = useState('')
  const [error, setError] = useState(false)
  const selected = client.redirectUris.includes(redirect) ? redirect : client.redirectUris[0]
  useEffect(() => {
    if (!open || !selected) return
    let current = true
    setHref('')
    setError(false)
    previewUrl(issuer, client, selected).then(
      (url) => { if (current) setHref(url) },
      () => { if (current) setError(true) },
    )
    return () => { current = false }
  }, [issuer, client, selected, open])
  if (!interactiveClient(client)) return null
  return <>
    <Button variant="outline" size="sm" type="button" onClick={() => setOpen(true)}>Test sign-in</Button>
    <Dialog open={open} onOpenChange={setOpen} title={`Preview sign-in · ${client.name}`}>
      <div className="stack">
        <Field label="Registered redirect URI">
          <Select value={selected} onChange={(e) => { setHref(''); setRedirect(e.target.value) }}>
            {client.redirectUris.map((uri) => <option key={uri}>{uri}</option>)}
          </Select>
        </Field>
        <p className="text-sm">This opens a real sign-in page. Signing in changes your browser session and returns to the selected URI. To test the full token exchange, start sign-in from your app instead.</p>
        {error ? <Alert>Unable to prepare PKCE. Use HTTPS or localhost.</Alert> : href && (
          <Button asChild><a href={href} target="_blank" rel="noopener noreferrer" onClick={() => { setOpen(false); setHref('') }}>Open hosted sign-in <ExternalLink /></a></Button>
        )}
      </div>
    </Dialog>
  </>
}
