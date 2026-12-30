import { useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import { api, unwrap, useLoad } from '../api/client'
import type { components } from '../api/schema'
import { mergeNotificationTemplates } from '../lib/console'
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Loading,
  Select,
  Textarea,
} from '../components/ui'

type Settings = components['schemas']['NotificationSettings']
type SettingsInput = components['schemas']['NotificationSettingsInput']

const templatePurposes = [
  { key: 'verify_email', label: 'Email verification' },
  { key: 'password_reset', label: 'Password reset' },
  { key: 'passwordless_otp', label: 'Passwordless OTP' },
  { key: 'org_invite', label: 'Organization invite' },
]

export function Notifications() {
  const settings = useLoad(() => unwrap(api.GET('/api/v1/admin/notifications')))
  return (
    <div className="stack">
      {settings.error && (
        <Alert>
          {settings.error}{' '}
          <button className="link" onClick={settings.reload}>
            Retry
          </button>
        </Alert>
      )}
      {settings.loading && <Loading />}
      {settings.data && <NotificationEditor initial={settings.data} onSaved={settings.reload} />}
    </div>
  )
}

function NotificationEditor({ initial, onSaved }: { initial: Settings; onSaved: () => void }) {
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [testStatus, setTestStatus] = useState('')
  const [testError, setTestError] = useState('')
  const [testing, setTesting] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const edited: SettingsInput['templates'] = {}
    for (const purpose of templatePurposes) {
      const subject = String(fields.get(`template-${purpose.key}-subject`) ?? '').trim()
      const body = String(fields.get(`template-${purpose.key}-body`) ?? '')
      if (subject || body) edited[purpose.key] = { subject, body }
    }
    const templates = mergeNotificationTemplates(
      initial.templates,
      edited,
      templatePurposes.map((purpose) => purpose.key),
    )
    const provider = String(fields.get('smsProvider') ?? 'none') as SettingsInput['smsProvider']
    const body: SettingsInput = {
      fromAddress: String(fields.get('fromAddress') ?? '').trim(),
      fromName: String(fields.get('fromName') ?? '').trim(),
      smtpHost: String(fields.get('smtpHost') ?? '').trim(),
      smtpPort: Number(fields.get('smtpPort') ?? 0),
      smtpUsername: String(fields.get('smtpUsername') ?? '').trim(),
      smtpTlsMode: String(fields.get('smtpTlsMode') ?? 'starttls') as SettingsInput['smtpTlsMode'],
      templates,
      smsProvider: provider,
      smsFromNumber: provider === 'twilio' ? String(fields.get('smsFromNumber') ?? '').trim() : '',
      smsTwilioAccountSid:
        provider === 'twilio' ? String(fields.get('smsTwilioAccountSid') ?? '').trim() : '',
      smsWebhookUrl: provider === 'webhook' ? String(fields.get('smsWebhookUrl') ?? '').trim() : '',
    }
    const smtpPassword = String(fields.get('smtpPassword') ?? '').trim()
    const twilioToken = String(fields.get('smsTwilioAuthToken') ?? '').trim()
    const webhookSecret = String(fields.get('smsWebhookSecret') ?? '').trim()
    if (smtpPassword) body.smtpPassword = smtpPassword
    if (provider === 'twilio' && twilioToken) body.smsTwilioAuthToken = twilioToken
    if (provider === 'webhook' && webhookSecret) body.smsWebhookSecret = webhookSecret
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await unwrap(api.PUT('/api/v1/admin/notifications', { body }))
      for (const name of ['smtpPassword', 'smsTwilioAuthToken', 'smsWebhookSecret']) {
        const field = form.elements.namedItem(name)
        if (field instanceof HTMLInputElement) field.value = ''
      }
      setSaved(true)
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function sendTest(kind: 'email' | 'sms', event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const to = String(new FormData(event.currentTarget).get('to') ?? '').trim()
    setTesting(true)
    setTestError('')
    setTestStatus('')
    try {
      if (kind === 'email') {
        await unwrap(api.POST('/api/v1/admin/notifications/test-email', { body: { to } }))
      } else {
        await unwrap(api.POST('/api/v1/admin/notifications/test-sms', { body: { to } }))
      }
      setTestStatus(`Test ${kind} sent to ${to}.`)
    } catch (err) {
      setTestError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="stack">
      <form className="stack" onSubmit={(event) => void save(event)}>
      <Card className="stack p-5">
        <h2 className="font-semibold">Custom SMTP &amp; email templates</h2>
        <p className="muted">
          Secrets are write-only and encrypted at rest. Leave secret fields blank to keep the
          existing value.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="From address">
            <Input name="fromAddress" type="email" defaultValue={initial.fromAddress} />
          </Field>
          <Field label="From name">
            <Input name="fromName" defaultValue={initial.fromName} />
          </Field>
          <Field label="SMTP host">
            <Input name="smtpHost" defaultValue={initial.smtpHost} spellCheck={false} />
          </Field>
          <Field label="SMTP port">
            <Input name="smtpPort" type="number" min={0} max={65535} defaultValue={initial.smtpPort} />
          </Field>
          <Field label="SMTP username">
            <Input name="smtpUsername" defaultValue={initial.smtpUsername} autoComplete="off" />
          </Field>
          <Field
            label="SMTP password"
            hint={initial.smtpPasswordConfigured ? 'A password is configured.' : undefined}
          >
            <Input name="smtpPassword" type="password" autoComplete="new-password" />
          </Field>
          <Field label="SMTP TLS mode">
            <Select name="smtpTlsMode" defaultValue={initial.smtpTlsMode}>
              <option value="starttls">STARTTLS</option>
              <option value="tls">Implicit TLS</option>
              <option value="none">None</option>
            </Select>
          </Field>
        </div>
        <h3 className="font-medium">Templates</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {templatePurposes.map((purpose) => (
            <div key={purpose.key} className="stack gap-2">
              <Field label={`${purpose.label} subject`}>
                <Input
                  name={`template-${purpose.key}-subject`}
                  defaultValue={initial.templates[purpose.key]?.subject ?? ''}
                />
              </Field>
              <Field label={`${purpose.label} body`} hint="Supports {{.Tenant}}, {{.Code}}, {{.Link}}, {{.Email}}.">
                <Textarea
                  name={`template-${purpose.key}-body`}
                  rows={3}
                  defaultValue={initial.templates[purpose.key]?.body ?? ''}
                />
              </Field>
            </div>
          ))}
        </div>
      </Card>

      <Card className="stack p-5">
        <h2 className="font-semibold">BYO SMS provider</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Provider">
            <Select name="smsProvider" defaultValue={initial.smsProvider}>
              <option value="none">Disabled</option>
              <option value="twilio">Twilio</option>
              <option value="webhook">Webhook</option>
            </Select>
          </Field>
          <Field label="From number">
            <Input name="smsFromNumber" placeholder="+15550001111" defaultValue={initial.smsFromNumber} />
          </Field>
          <Field label="Twilio Account SID">
            <Input name="smsTwilioAccountSid" defaultValue={initial.smsTwilioAccountSid} />
          </Field>
          <Field
            label="Twilio Auth Token"
            hint={initial.smsTwilioAuthTokenConfigured ? 'A token is configured.' : undefined}
          >
            <Input name="smsTwilioAuthToken" type="password" autoComplete="new-password" />
          </Field>
          <Field label="SMS webhook URL">
            <Input
              name="smsWebhookUrl"
              type="url"
              placeholder="https://api.example.com/sms"
              defaultValue={initial.smsWebhookUrl}
            />
          </Field>
          <Field
            label="SMS webhook secret"
            hint={initial.smsWebhookSecretConfigured ? 'A secret is configured.' : undefined}
          >
            <Input name="smsWebhookSecret" type="password" autoComplete="new-password" />
          </Field>
        </div>
      </Card>

      {error && <Alert>{error}</Alert>}
      {saved && <p className="text-sm text-emerald-700 dark:text-emerald-400">Settings saved.</p>}
      <div className="actions">
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save notification settings'}
        </Button>
      </div>
      </form>

      <Card className="stack p-5">
        <h2 className="font-semibold">Send test messages</h2>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void sendTest('email', event)}>
          <Field label="Test email recipient">
            <Input name="to" type="email" required placeholder="you@example.com" />
          </Field>
          <Button type="submit" variant="outline" disabled={testing}>
            <Send size={15} /> Send test email
          </Button>
        </form>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void sendTest('sms', event)}>
          <Field label="Test SMS number">
            <Input name="to" required placeholder="+15551234567" />
          </Field>
          <Button type="submit" variant="outline" disabled={testing}>
            <Send size={15} /> Send test SMS
          </Button>
        </form>
        {testError && <Alert>{testError}</Alert>}
        {testStatus && <p className="text-sm text-emerald-700 dark:text-emerald-400">{testStatus}</p>}
      </Card>
    </div>
  )
}
