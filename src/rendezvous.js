const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const domain = 'yawn.network/rendezvous/v1/'
const failed = 'Could not exchange pairing details. Check the connection and start again.'
const badCode = 'Enter the complete 26-character pairing code.'

// 26 base32 symbols carry 130 bits. The first two bits are always zero.
function generate() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let bits = '00'
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0')
  bytes.fill(0)
  return bits.match(/.{5}/g).map(group => alphabet[parseInt(group, 2)]).join('')
}

function normalize(code) {
  if (typeof code !== 'string' || code.length > 128 || /[^a-z0-9\s-]/i.test(code)) throw Error(badCode)
  const value = code.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  if (value.length !== 26 || !/^[0-7]/.test(value) ||
      [...value].some(char => !alphabet.includes(char))) throw Error(badCode)
  return value
}

async function derive(code, direction) {
  const raw = encoder.encode(code)
  let secret
  try {
    secret = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits','deriveKey'])
  } finally { raw.fill(0) }
  const params = purpose => ({
    name:'HKDF', hash:'SHA-256', salt:encoder.encode(domain),
    info:encoder.encode(domain + direction + '/' + purpose)
  })
  const locator = await crypto.subtle.deriveBits(params('locator'), secret, 256)
  const id = Array.from(new Uint8Array(locator), b => b.toString(16).padStart(2,'0')).join('')
  const key = await crypto.subtle.deriveKey(params('key'), secret,
    {name:'AES-GCM',length:256}, false, ['encrypt','decrypt'])
  const additionalData = encoder.encode(domain + direction + '/' + id)
  return { id, key, additionalData }
}

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}

function decode(box) {
  if (typeof box !== 'string' || box.length > 12000 || !/^[a-z0-9_-]{100,}$/i.test(box)) throw Error(failed)
  const bytes = Uint8Array.from(atob(box.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0))
  if (bytes.length < 100 || encode(bytes) !== box) throw Error(failed)
  return bytes
}

async function request(op, id, box, signal) {
  const timeout = AbortSignal.timeout(8000)
  const response = await fetch('/api/pair', {
    method:'POST', mode:'same-origin', credentials:'omit', cache:'no-store',
    redirect:'error', referrerPolicy:'same-origin',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({op,id,box}),
    signal:signal ? AbortSignal.any([signal,timeout]) : timeout
  })
  if (op === 'get' && response.status === 404) return null
  if (response.status !== 200) throw Error(failed)
  const result = await response.json()
  if (result?.ok !== true) throw Error(failed)
  return result
}

export class Rendezvous {
  #code
  #own
  #posted
  #controller = new AbortController()

  constructor(typedKey) {
    this.#own = typedKey === undefined ? 'offer' : 'answer'
    this.#code = typedKey === undefined ? generate() : normalize(typedKey)
  }

  get code() {
    return this.#code.replace(/^(.{5})(.{5})(.{5})(.{5})(.{6})$/, '$1-$2-$3-$4-$5')
  }

  #active() {
    if (this.#controller.signal.aborted) throw Error(failed)
  }

  async put(direction, text) {
    try {
      this.#active()
      if (direction !== this.#own || typeof text !== 'string' || !text || text.length > 9000) throw Error(failed)
      // Padding outside the JSON string preserves whitespace in the original.
      const raw = encoder.encode(JSON.stringify(text).padEnd(72,' '))
      if (raw.length + 28 > 9000) throw Error(failed)
      const { id, key, additionalData } = await derive(this.#code,direction)
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData}, key,raw)
      const bytes = new Uint8Array(12 + encrypted.byteLength)
      bytes.set(iv)
      bytes.set(new Uint8Array(encrypted),12)
      this.#active()
      await request('put',id,encode(bytes),this.#controller.signal)
      this.#posted = id
      if (this.#controller.signal.aborted) this.close()
      this.#active()
    } catch { throw Error(failed) }
  }

  async get(direction) {
    try {
      this.#active()
      if (direction !== (this.#own === 'offer' ? 'answer' : 'offer')) throw Error(failed)
      const { id, key, additionalData } = await derive(this.#code,direction)
      this.#active()
      const result = await request('get',id,undefined,this.#controller.signal)
      this.#active()
      if (result === null) return null
      const bytes = decode(result.box)
      const iv = bytes.subarray(0,12)
      const raw = await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData},key,bytes.subarray(12))
      this.#active()
      const text = JSON.parse(decoder.decode(raw))
      if (typeof text !== 'string' || !text) throw Error(failed)
      return text
    } catch { throw Error(failed) }
  }

  // Keep the reply available until the app verifies handoff or cancels.
  // Deletion is best effort. A failed request leaves the relay TTL in force.
  close() {
    this.#controller.abort()
    this.#code = ''
    const id = this.#posted
    this.#posted = undefined
    if (id) return request('delete',id).catch(() => {})
  }
}
