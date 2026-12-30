export function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function fromBase64Url(value: string): ArrayBuffer {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

type DescriptorJSON = { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }

function unwrapPublicKey(raw: Record<string, unknown>): Record<string, unknown> {
  if ('publicKey' in raw && raw.publicKey && typeof raw.publicKey === 'object') {
    return raw.publicKey as Record<string, unknown>
  }
  return raw
}

export function toCreationOptions(raw: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const pk = unwrapPublicKey(raw)
  if (typeof PublicKeyCredential !== 'undefined' && 'parseCreationOptionsFromJSON' in PublicKeyCredential) {
    const parser = PublicKeyCredential.parseCreationOptionsFromJSON
    if (typeof parser === 'function') {
      return parser.call(PublicKeyCredential, pk as unknown as PublicKeyCredentialCreationOptionsJSON)
    }
  }
  const user = pk.user as Record<string, unknown>
  const exclude = Array.isArray(pk.excludeCredentials) ? (pk.excludeCredentials as DescriptorJSON[]) : []
  return {
    ...(pk as unknown as PublicKeyCredentialCreationOptions),
    challenge: fromBase64Url(String(pk.challenge)),
    user: {
      ...(user as unknown as PublicKeyCredentialUserEntity),
      id: fromBase64Url(String(user.id)),
    },
    excludeCredentials: exclude.map((item) => ({ ...item, id: fromBase64Url(item.id) })),
  }
}

export function toRequestOptions(raw: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  const pk = unwrapPublicKey(raw)
  if (typeof PublicKeyCredential !== 'undefined' && 'parseRequestOptionsFromJSON' in PublicKeyCredential) {
    const parser = PublicKeyCredential.parseRequestOptionsFromJSON
    if (typeof parser === 'function') {
      return parser.call(PublicKeyCredential, pk as unknown as PublicKeyCredentialRequestOptionsJSON)
    }
  }
  const allow = Array.isArray(pk.allowCredentials) ? (pk.allowCredentials as DescriptorJSON[]) : []
  return {
    ...(pk as unknown as PublicKeyCredentialRequestOptions),
    challenge: fromBase64Url(String(pk.challenge)),
    allowCredentials: allow.map((item) => ({ ...item, id: fromBase64Url(item.id) })),
  }
}

export function serializeCredential(credential: Credential): Record<string, unknown> {
  if ('toJSON' in credential && typeof credential.toJSON === 'function') {
    return credential.toJSON() as Record<string, unknown>
  }
  const pk = credential as PublicKeyCredential
  const response = pk.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse
  const payload: Record<string, unknown> = {
    clientDataJSON: toBase64Url(response.clientDataJSON),
  }
  if ('attestationObject' in response && response.attestationObject) {
    payload.attestationObject = toBase64Url(response.attestationObject)
  }
  if ('authenticatorData' in response && response.authenticatorData) {
    payload.authenticatorData = toBase64Url(response.authenticatorData)
  }
  if ('signature' in response && response.signature) {
    payload.signature = toBase64Url(response.signature)
  }
  if ('userHandle' in response && response.userHandle) {
    payload.userHandle = toBase64Url(response.userHandle)
  }
  return {
    id: pk.id,
    rawId: toBase64Url(pk.rawId),
    type: pk.type,
    authenticatorAttachment: pk.authenticatorAttachment ?? undefined,
    response: payload,
    clientExtensionResults: pk.getClientExtensionResults(),
  }
}
