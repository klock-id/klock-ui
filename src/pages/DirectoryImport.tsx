import { useState } from 'react'
import { Download } from 'lucide-react'
import { api, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Badge, Button, Dialog, Field, Input, Select, Textarea } from '../components/ui'

type Item = components['schemas']['UserImportItem']
type Result = components['schemas']['UserImportResult']['results'][number]
type Entry = { line: number; item: Item }
type Outcome = { line: number; result: Result }
type CsvRecord = { line: number; cells: string[] }
type Source = { format: 'csv'; headers: string[]; records: CsvRecord[] } | { format: 'json'; entries: Entry[] }

const fields = {
  email: 'Email (required)',
  name: 'Full name',
  firstName: 'First name',
  lastName: 'Last name',
  external_id: 'External ID',
  email_verified: 'Email verified',
  roles: 'Tenant role names',
  public_metadata: 'Public metadata (JSON)',
  private_metadata: 'Private metadata (JSON)',
  password_hash: 'Password hash',
  password_algorithm: 'Password algorithm',
  totp_secret: 'TOTP secret',
} satisfies Record<keyof Item | 'name' | 'firstName' | 'lastName', string>

type FieldName = keyof typeof fields
type Mapping = Partial<Record<FieldName, number>>
const fieldNames = Object.keys(fields) as FieldName[]

function suggestMapping(headers: string[]) {
  const normalized = headers.map((header) => header.toLowerCase().replace(/[\s_-]/g, ''))
  const mapping: Mapping = {}
  for (const key of fieldNames) {
    const index = normalized.findIndex((header) =>
      header === key.toLowerCase().replaceAll('_', '') ||
      (key === 'email' && header === 'emailaddress') || (key === 'name' && header === 'fullname'),
    )
    if (index >= 0) mapping[key] = index
  }
  return mapping
}

// Keep physical line numbers for quoted multiline fields and error reports.
function parseCsv(text: string): Source {
  const records: CsvRecord[] = []
  let line = 1
  let start = 1
  let cells: string[] = []
  let value = ''
  let quoted = false
  let closed = false
  for (let i = 0; i <= text.length; i++) {
    const char = text[i]
    const newline = char === '\r' || char === '\n'
    if (char === '\r' && text[i + 1] === '\n') i++
    if (quoted) {
      if (char === undefined) throw new Error(`Line ${start}: missing closing quote.`)
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        if (newline) line++
        value += newline ? '\n' : char
      }
    } else if (char === ',' || newline || char === undefined) {
      if (char === ',' || cells.length || value.trim() || closed) {
        cells.push(value.trim())
        if (char !== ',') {
          records.push({ line: start, cells })
          if (records.length > 501) throw new Error('Import up to 500 users at a time.')
          cells = []
        }
      }
      value = ''
      closed = false
      if (newline) start = ++line
    } else if (char === '"' && !value && !closed) {
      quoted = true
    } else if (char === '"' || closed) {
      throw new Error(`Line ${line}: invalid CSV quoting. Double quotes inside a quoted field must be escaped as "".`)
    } else {
      value += char
    }
  }
  const headers = records.shift()?.cells
  if (!headers || !records.length) throw new Error('Include a header row and at least one CSV user.')
  if (headers.some((header) => !header)) throw new Error('Give every CSV column a header.')
  return { format: 'csv', headers, records }
}

function parseSource(raw: string): Source {
  const text = raw.replace(/^\uFEFF/, '')
  const first = text.trimStart()[0]
  if (first !== '[' && first !== '{') return parseCsv(text)
  function parse(json: string, label: string): unknown {
    try {
      return JSON.parse(json)
    } catch {
      throw new Error(`${label}: invalid JSON. Use an array or one object per line.`)
    }
  }
  const entries: Entry[] = []
  function add(value: unknown, line: number) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Row ${line}: expected a user object.`)
    entries.push({ line, item: value as Item })
    if (entries.length > 500) throw new Error('Import up to 500 users at a time.')
  }
  if (first === '[') {
    const items = parse(text, 'User array')
    if (!Array.isArray(items) || !items.length) throw new Error('Provide at least one user.')
    items.forEach((value, index) => add(value, index + 1))
  } else {
    text.split(/\r\n?|\n/).forEach((row, i) => {
      if (row.trim()) add(parse(row, `Line ${i + 1}`), i + 1)
    })
  }
  return { format: 'json', entries }
}

function mapRecord(cells: string[], mapping: Mapping): Item {
  const read = (key: FieldName) => cells[mapping[key] ?? -1] ?? ''
  const item: Item = { email: read('email') }
  const verified = read('email_verified').toLowerCase()
  if (verified) {
    if (!['true', 'false', '1', '0', 'yes', 'no'].includes(verified)) throw new Error('Email verified must be true or false, yes or no, or 1 or 0.')
    item.email_verified = ['true', '1', 'yes'].includes(verified)
  }
  for (const key of ['external_id', 'password_hash', 'totp_secret'] as const) {
    if (read(key)) item[key] = read(key)
  }
  const algorithm = read('password_algorithm').toLowerCase()
  if (algorithm) {
    if (algorithm !== 'argon2id' && algorithm !== 'scrypt' && algorithm !== 'bcrypt' && algorithm !== 'pbkdf2') {
      throw new Error('Password algorithm must be argon2id, bcrypt, scrypt or pbkdf2.')
    }
    item.password_algorithm = algorithm
  }
  if (read('roles')) item.roles = read('roles').split(/[;,]/).map((role) => role.trim()).filter(Boolean)
  for (const key of ['public_metadata', 'private_metadata'] as const) {
    if (!read(key)) continue
    let value
    try {
      value = JSON.parse(read(key))
    } catch {
      throw new Error(`${fields[key]} must be a JSON object.`)
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${fields[key]} must be a JSON object.`)
    item[key] = value
  }
  for (const key of ['name', 'firstName', 'lastName'] as const) {
    if (read(key)) Object.assign((item.public_metadata ??= {}), { [key]: read(key) })
  }
  return item
}

function downloadErrors(errors: Outcome[]) {
  function quote(value: string) {
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value
    return `"${safe.replaceAll('"', '""')}"`
  }
  const rows = errors.map(({ line, result }) => `${line},${quote(result.email)},${quote(result.message || 'Import failed')}`)
  const blob = new Blob(['Row,Email,Error\r\n', rows.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'user-import-errors.csv'
  link.click()
  URL.revokeObjectURL(link.href)
}

export function ImportUsersDialog({ close, reload }: { close: () => void; reload: () => void }) {
  const [payload, setPayload] = useState('')
  const [source, setSource] = useState<Source>()
  const [mapping, setMapping] = useState<Mapping>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [outcomes, setOutcomes] = useState<Outcome[]>()
  const [approved, setApproved] = useState<Entry[]>([])
  const [done, setDone] = useState(false)
  const errors = outcomes?.filter(({ result }) => result.status === 'error') ?? []
  const skipped = outcomes?.reduce((count, { result }) => count + Number(result.status === 'skipped_existing'), 0) ?? 0
  const mapped = Object.values(mapping)
  const duplicate = new Set(mapped).size !== mapped.length

  async function loadFile(file: File) {
    setBusy(true)
    setError('')
    setPayload('')
    try {
      setPayload(await file.text())
    } catch {
      setError('Unable to read the file. Choose a UTF-8 CSV, JSON or NDJSON file.')
    } finally {
      setBusy(false)
    }
  }

  function prepare() {
    setError('')
    try {
      const next = parseSource(payload)
      setSource(next)
      setMapping(next.format === 'csv' ? suggestMapping(next.headers) : {})
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot read users.')
    }
  }

  function invalidate() {
    setError('')
    setOutcomes(undefined)
    setApproved([])
  }

  async function submit(dryRun: boolean) {
    if (!source || (!dryRun && !approved.length)) return
    setError('')
    setBusy(true)
    try {
      const entries: Entry[] = !dryRun ? approved : source.format === 'json' ? source.entries : []
      if (dryRun && source.format === 'csv') {
        const failures: Outcome[] = []
        for (const { line, cells } of source.records) {
          try {
            if (cells.length !== source.headers.length) throw new Error(`Expected ${source.headers.length} columns, found ${cells.length}.`)
            entries.push({ line, item: mapRecord(cells, mapping) })
          } catch (err) {
            const email = cells.length === source.headers.length ? cells[mapping.email ?? -1] : ''
            failures.push({ line, result: { email, status: 'error', message: err instanceof Error ? err.message : 'Invalid row' } })
          }
        }
        if (failures.length) {
          setOutcomes(failures)
          setError('Correct these CSV rows before running the server check.')
          return
        }
      }
      const { results } = await unwrap(api.POST('/api/v1/admin/users/import', {
        params: { query: { dry_run: dryRun } },
        body: { users: entries.map(({ item }) => item) },
      }))
      const report = results.map((result, i) => ({ line: entries[i].line, result }))
      setOutcomes(report)
      if (dryRun) {
        if (results.every((result) => result.status !== 'error')) {
          // Do not submit skipped accounts even if they disappear between requests.
          setApproved(entries.filter((_, i) => results[i].status === 'created'))
        }
      } else {
        setDone(true)
        setApproved([])
        reload()
      }
    } catch (err) {
      invalidate()
      setError(err instanceof Error ? err.message : 'Import failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      className="w-[min(94vw,42rem)]"
      title="Bulk import users"
      description="Upload or paste up to 500 users. A dry run checks the batch before any accounts are created."
      onOpenChange={(open) => { if (!open && !busy) close() }}
    >
      <fieldset disabled={busy} className="stack min-w-0">
        {!source ? (
          <>
            <Field label="1. Choose a CSV, JSON or NDJSON file">
              <Input type="file" accept=".csv,.json,.ndjson,.jsonl,text/csv,application/json" onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void loadFile(file)
              }} />
            </Field>
            <Field label="Users payload" hint="Include CSV column headers, a JSON array, or one JSON object per line. Use password hashes only, never plaintext passwords.">
              <Textarea rows={6} className="font-mono text-xs" spellCheck={false} autoComplete="off" value={payload}
                placeholder="email,firstName,lastName,email_verified,roles"
                onChange={(e) => { setPayload(e.target.value); setError('') }} />
            </Field>
          </>
        ) : !outcomes ? (
          <>
            {source.format === 'csv' ? (
              <div className="grid gap-3">
                <h3 className="font-semibold">2. Map CSV columns · {source.records.length} rows</h3>
                <p className="muted">Choose each source column once. Unmapped columns are ignored. Names go into public metadata. Separate tenant roles with semicolons. Only mark trusted email addresses as verified.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {fieldNames.map((key) => (
                    <Field key={key} label={fields[key]}>
                      <Select value={mapping[key] ?? ''} onChange={(event) => {
                        const next = { ...mapping }
                        if (event.target.value) next[key] = Number(event.target.value)
                        else delete next[key]
                        setMapping(next)
                        setError('')
                      }}>
                        <option value="">{key === 'email' ? 'Choose a column' : 'Do not import'}</option>
                        {source.headers.map((header, index) => <option key={index} value={index}>{index + 1}. {header}</option>)}
                      </Select>
                    </Field>
                  ))}
                </div>
                {duplicate && <Alert>Each source column can only be mapped once.</Alert>}
              </div>
            ) : (
              <h3 className="font-semibold">2. Check {source.entries.length} JSON records</h3>
            )}
            <p className="muted">A dry run checks email addresses, credentials and tenant roles. Existing users are skipped.</p>
          </>
        ) : (
          <div className="grid min-w-0 gap-3">
            <h3 className="font-semibold" role="status">
              {done ? 'Import results' : '3. Dry run · No changes made'}
            </h3>
            <p>{outcomes.length - errors.length - skipped} {done ? 'created' : 'ready'} · {skipped} skipped · {errors.length} errors</p>
            {!!errors.length && (
              <div>
                {!done && <p className="muted mb-2">Fix all errors and run the check again before importing.</p>}
                <Button variant="outline" size="sm" onClick={() => downloadErrors(errors)}><Download /> Download errors (CSV)</Button>
              </div>
            )}
            <div className="max-h-64 overflow-auto rounded-lg border">
              <table className="text-xs [&_td]:px-2 [&_td]:py-2 [&_th]:px-2">
                <thead className="sticky top-0 bg-card"><tr><th>Row</th><th>Email</th><th>Result</th></tr></thead>
                <tbody>
                  {outcomes.map(({ line, result }) => (
                    <tr key={line}>
                      <td>{line}</td><td className="break-all">{result.email || '—'}</td>
                      <td className="[overflow-wrap:anywhere]">
                        <Badge variant={result.status === 'created' ? 'success' : result.status === 'error' ? 'destructive' : 'secondary'}>
                          {result.status === 'created' ? (done ? 'Created' : 'Ready') : result.status === 'error' ? 'Error' : 'Skipped existing'}
                        </Badge>
                        {result.message && <p className="muted">{result.message}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="actions">
          <Button variant="outline" onClick={close}>{done ? 'Done' : 'Close'}</Button>
          {!done && source && (
            <Button variant="outline" onClick={() => {
              if (!outcomes || source.format === 'json') setSource(undefined)
              invalidate()
            }}>{outcomes && source.format === 'csv' ? 'Edit mapping' : 'Edit source'}</Button>
          )}
          {!source ? (
            <Button disabled={!payload.trim() || busy} onClick={prepare}>{busy ? 'Reading…' : 'Continue'}</Button>
          ) : !outcomes ? (
            <Button disabled={busy || duplicate || (source.format === 'csv' && mapping.email === undefined)} onClick={() => submit(true)}>
              {busy ? 'Checking…' : 'Dry run'}
            </Button>
          ) : !done && (
            <Button disabled={busy || !approved.length} onClick={() => submit(false)}>
              {busy ? 'Importing…' : approved.length ? `Import ${approved.length} ${approved.length === 1 ? 'user' : 'users'}` : 'Import users'}
            </Button>
          )}
        </div>
      </fieldset>
    </Dialog>
  )
}
