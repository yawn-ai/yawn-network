import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js'

const utf8 = new TextEncoder()
const namespace = 'yawn.network/link/v1/'
const digest = bytes => crypto.subtle.digest('SHA-256', bytes)
export const random = length => crypto.getRandomValues(new Uint8Array(length))
export const pack = bytes => btoa(String.fromCharCode(...bytes))
export const commitment = async reveal => pack(new Uint8Array(await digest(reveal)))

export function unpack(value, size) {
  if (typeof value !== 'string' || value.length !== 4 * Math.ceil(size / 3)) throw Error('Invalid length')
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0))
  if (bytes.length !== size || pack(bytes) !== value) throw Error('Invalid encoding')
  return bytes
}

export function makeOfferKey() {
  const { secretKey, publicKey } = xwing.keygen()
  return { secretKey, publicKey: pack(publicKey) }
}

export function answerKey(publicKey) {
  const { sharedSecret, cipherText } = xwing.encapsulate(unpack(publicKey, 1216))
  return { sharedSecret, cipherText: pack(cipherText) }
}

export function openAnswer(cipherText, secretKey) {
  try {
    return xwing.decapsulate(unpack(cipherText, 1120), secretKey)
  } finally {
    secretKey.fill(0)
  }
}

// Each direction has an independent key. SCTP supplies reliable ordered
// delivery, so both ends can reconstruct the exact nonce without a wire field.
function direction(key, operation, transcript) {
  let sequence = 0
  return bytes => {
    if (sequence >= 2 ** 24) throw Error('Record limit reached')
    const iv = new Uint8Array(12)
    new DataView(iv.buffer).setUint32(8, sequence++)
    return crypto.subtle[operation]({
      name: 'AES-GCM', iv, additionalData: transcript, tagLength: 128
    }, key, bytes)
  }
}

export async function session(initiator, offer, answer, sharedSecret, reveal) {
  let material
  try {
    material = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveBits', 'deriveKey'])
  } finally {
    sharedSecret.fill(0)
  }
  const transcript = await digest(utf8.encode(JSON.stringify([namespace, offer, answer])))
  const hkdf = purpose => ({
    name: 'HKDF', hash: 'SHA-256', salt: transcript, info: utf8.encode(namespace + purpose)
  })
  const aes = (name, use) => crypto.subtle.deriveKey(
    hkdf(name), material, { name: 'AES-GCM', length: 256 }, false, [use]
  )
  const [sendKey, receiveKey] = await Promise.all([
    aes(initiator ? 'offer-to-answer' : 'answer-to-offer', 'encrypt'),
    aes(initiator ? 'answer-to-offer' : 'offer-to-answer', 'decrypt')
  ])
  const peerCommitment = initiator ? answer.commitment : offer.commitment
  return {
    encrypt: direction(sendKey, 'encrypt', transcript),
    decrypt: direction(receiveKey, 'decrypt', transcript),
    // Both sides commit before learning the other's random comparison input.
    async check(peerReveal) {
      if (peerReveal.length !== 32 || await commitment(peerReveal) !== peerCommitment) {
        throw Error('Pairing confirmation failed')
      }
      const parts = initiator ? [reveal, peerReveal] : [peerReveal, reveal]
      const key = hkdf('compare/' + parts.map(pack).join('/'))
      const bits = new Uint8Array(await crypto.subtle.deriveBits(key, material, 64))
      const hex = Array.from(bits, byte => byte.toString(16).padStart(2, '0')).join('')
      return hex.toUpperCase().match(/.{4}/g).join(' ')
    }
  }
}
