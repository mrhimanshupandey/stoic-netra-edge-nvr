/**
 * Stoic Netra — operator-blind E2EE crypto, WebCrypto port (T-3.3.4).
 *
 * Faithful JS mirror of the Python `sne_crypto.py` bundle format so any SNE1
 * `.enc` written by the box decrypts in the browser with the client's RSA
 * private key — no server involvement, footage never leaves the device.
 *
 * Bundle layout (matches Python exactly):
 *   magic       4    "SNE1"
 *   key_id      4    first 4 bytes of SHA-256(client public DER)
 *   wrapped_len 2    big-endian length of wrapped DEK (<=512 for 4096-bit OAEP)
 *   wrapped_dek      RSA-OAEP(SHA-256) ciphertext of the 32-byte DEK
 *   nonce       12
 *   tag         16
 *   ciphertext       AES-256-GCM of the clip bytes
 *
 * Scheme: per-clip AES-GCM under a fresh 32-byte DEK; DEK RSA-OAEP-wrapped under
 * the client's PUBLIC key. Only the client, holding the PRIVATE key, decrypts.
 */

export const MAGIC = new TextEncoder().encode('SNE1')
export const AES_KEY_LEN = 32
export const NONCE_LEN = 12
export const TAG_LEN = 16

function bytesToB64(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)))
  }
  return btoa(s)
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u
}

/** PEM (PKCS8 private or SPKI public) -> raw DER bytes. */
export function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '')
  return b64ToBytes(body)
}

/** Import a client RSA private key (PKCS8 PEM) as a WebCrypto non-extractable key. */
export async function importPrivateKeyPem(pem: string): Promise<CryptoKey> {
  const der = pemToDer(pem)
  // PKCS8 PEM -> raw key
  const keyBuffer = der.buffer as ArrayBuffer
  return crypto.subtle.importKey(
    'pkcs8',
    keyBuffer,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false, // non-extractable in the page
    ['decrypt'],
  )
}

/**
 * Decrypt an SNE1 bundle to the original clip bytes.
 * @returns {Promise<{bytes: Uint8Array, keyId: Uint8Array}>}
 */
export async function decryptBundleToClip(
  bundle: Uint8Array,
  privateKeyPem: string,
): Promise<{ bytes: Uint8Array; keyId: Uint8Array }> {
  const dec = new TextDecoder('latin1')
  if (dec.decode(bundle.subarray(0, 4)) !== 'SNE1') {
    throw new Error('not a Stoic SNE1 bundle (bad magic)')
  }

  // --- extract fields with explicit copies so .buffer is THAT field only ---
  // (bundle.subarray shares the backing buffer; .buffer would return the whole
  //  bundle, breaking both RSA-OAEP unwrap and AES-GCM. slice() makes a copy.)
  const keyId = bundle.slice(4, 8)
  const wrappedLen = (bundle[8] << 8) | bundle[9]
  if (wrappedLen > 512) throw new Error('wrapped DEK too large')
  let pos = 10
  const wrapped = bundle.slice(pos, pos + wrappedLen)
  pos += wrappedLen
  const nonce = bundle.slice(pos, pos + NONCE_LEN)
  pos += NONCE_LEN
  const tag = bundle.slice(pos, pos + TAG_LEN)
  const ct = bundle.slice(pos + TAG_LEN)

  if (wrapped.length !== wrappedLen || nonce.length !== NONCE_LEN || tag.length !== TAG_LEN) {
    throw new Error('bundle too short')
  }

  const priv = await importPrivateKeyPem(privateKeyPem)

  // RSA-OAEP(SHA-256) unwrap the 32-byte DEK
  const dek = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    priv,
    wrapped.buffer as ArrayBuffer,
  )
  if (dek.byteLength !== AES_KEY_LEN) {
    throw new Error('unwrapped DEK has wrong length')
  }

  // AES-256-GCM decrypt. WebCrypto expects the tag appended to the ciphertext.
  const gcmKey = await crypto.subtle.importKey(
    'raw',
    dek,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  )
  // nonce is 12 bytes => use as iv; WebCrypto requires 12-byte iv
  const iv = new Uint8Array(NONCE_LEN)
  iv.set(nonce)
  const dataBuf = new Uint8Array(tag.length + ct.length)
  dataBuf.set(tag, 0)
  dataBuf.set(ct, tag.length)
  const data = new Uint8Array(dataBuf.length)
  data.set(dataBuf)
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      gcmKey,
      data.buffer as ArrayBuffer,
    )
    return { bytes: new Uint8Array(plain), keyId }
  } catch {
    throw new Error('decryption failed — wrong private key or corrupted data')
  }
}

/** Convert decrypted bytes to a playable object URL (mp4). */
export function bytesToObjectUrl(bytes: Uint8Array, mime = 'video/mp4'): string {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime })
  return URL.createObjectURL(blob)
}

/** SHA-256 fingerprint (hex) of a PEM private key (for recovery-sheet display). */
export async function keyFingerprint(privateKeyPem: string): Promise<string> {
  const der = pemToDer(privateKeyPem)
  const hash = await crypto.subtle.digest('SHA-256', der.buffer as ArrayBuffer)
  const h = new Uint8Array(hash)
  return Array.from(h.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** Generate a fresh client RSA keypair and return both PEMs. */
export async function generateKeypair(): Promise<{ privatePem: string; publicPem: string }> {
  const kp = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, // extractable so we can export to PEM for the recovery sheet
    ['encrypt', 'decrypt'],
  )
  const privRaw = await crypto.subtle.exportKey('pkcs8', kp.privateKey)
  const pubRaw = await crypto.subtle.exportKey('spki', kp.publicKey)
  return { privatePem: derToPem(privRaw, 'PRIVATE KEY'), publicPem: derToPem(pubRaw, 'PUBLIC KEY') }
}

function derToPem(der: ArrayBuffer, label: string): string {
  const b64 = bytesToB64(der)
  const lines = b64.match(/.{1,64}/g) || []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`
}