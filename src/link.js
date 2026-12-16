import { random, pack, unpack, commitment, makeOfferKey, answerKey, openAnswer, session } from './crypto.js'

const TTL = 600_000
const MAX_PAIR = 32768
const MAX_BODY = 8192
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const CONFIRM = 1, APPROVE = 2, DATA = 3
const INVALID = 'Pairing failed. Use a fresh invitation on the same trusted network.'
const FAILED = 'The connection or its verification failed. Start a new pairing.'
const EXPIRED = 'The pairing expired. Start again with a fresh invitation.'
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
function requireValid(test) {
  if (!test) throw Error(INVALID)
}

function localAddress(host) {
  if (/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.local$/i.test(host)) return true
  if (/^(?:fc|fd|fe[89ab])[a-f\d:]+$/i.test(host)) {
    try {
      const ip = new URL('http://[' + host + ']/').hostname
      return /^\[(?:f[cd][a-f\d]{2}|fe[89ab][a-f\d]):/.test(ip)
    } catch { return false }
  }
  const parts = host.split('.')
  if (parts.length !== 4 || parts.some(x => !/^(0|[1-9]\d{0,2})$/.test(x) || +x > 255)) return false
  const [a,b] = parts.map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254)
}

function candidate(line) {
  const fields = line.split(' ')
  const [foundation, component, transport, priority, host, port, typ, kind] = fields
  if (!/^a=candidate:[a-z0-9+/]{1,32}$/i.test(foundation) || component !== '1' ||
      !/^(udp|tcp)$/i.test(transport) || !/^\d{1,10}$/.test(priority) || +priority > 0xffffffff ||
      !/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535 ||
      typ !== 'typ' || kind !== 'host' || !localAddress(host)) return false
  for (let i = 8; i < fields.length; i += 2) {
    if (!/^(generation|network-id|network-cost|ufrag|tcptype)$/.test(fields[i]) ||
        !fields[i+1] || !/^[a-zA-Z0-9+/]{1,256}$/.test(fields[i+1])) return false
  }
  return true
}

// Strict, data-only SDP profile. Only the browser's own SDP may be filtered.
// A received packet must already match this profile byte for byte.
export function description(sdp, type, local = false) {
  requireValid(typeof sdp === 'string' && sdp.length < 29_000 && sdp.endsWith('\r\n'))
  const lines = sdp.slice(0, -2).split('\r\n').filter(line =>
    !(local && line.startsWith('a=candidate:') && !candidate(line)))
  requireValid(lines[0] === 'v=0' && lines.length <= 90)
  const once = pattern => requireValid(lines.filter(line => pattern.test(line)).length === 1)
  once(/^o=\S+ \d+ \d+ IN (?:IP4 (?:0\.0\.0\.0|127\.0\.0\.1)|IP6 ::(?:1)?)$/)
  once(/^s=-$/)
  once(/^t=0 0$/)
  once(/^c=IN IP[46] \S+$/)
  once(/^m=application [1-9]\d{0,4} UDP\/DTLS\/SCTP webrtc-datachannel$/)
  once(/^a=fingerprint:sha-256 (?:[\da-f]{2}:){31}[\da-f]{2}$/i)
  once(/^a=ice-ufrag:[a-zA-Z0-9+/]{4,256}$/)
  once(/^a=ice-pwd:[a-zA-Z0-9+/]{22,256}$/)
  once(type === 'offer' ? /^a=setup:actpass$/ : /^a=setup:(active|passive)$/)
  once(/^a=sctp-port:[1-9]\d{0,4}$/)
  requireValid(lines.some(candidate))
  const seen = new Set()
  for (const line of lines) {
    requireValid(/^[ -~]{3,1024}$/.test(line))
    if (line.startsWith('a=candidate:')) { requireValid(candidate(line)); continue }
    if (line.startsWith('c=')) {
      const address = /^c=IN IP[46] (\S+)$/.exec(line)?.[1]
      requireValid(address && (address === '0.0.0.0' || address === '::' || localAddress(address)))
    }
    const key = line.startsWith('a=') ? line.split(':')[0] : line.slice(0,2)
    requireValid(!seen.has(key) && /^(?:[vostcm]=|a=(?:group|extmap-allow-mixed|msid-semantic|ice-ufrag|ice-pwd|ice-options|fingerprint|setup|mid|sctp-port|max-message-size|end-of-candidates|sendrecv|sctpmap))$/.test(key))
    seen.add(key)
  }
  return lines.join('\r\n') + '\r\n'
}

export function readPair(text, type, offer) {
  requireValid(type === 'offer' || (type === 'answer' && offer))
  requireValid(typeof text === 'string' && text.length <= MAX_PAIR && encoder.encode(text).length <= MAX_PAIR)
  const packet = JSON.parse(text.trim())
  requireValid(record(packet) && packet.v === 1 && packet.type === type &&
    Object.keys(packet).join() === 'v,type,id,expires,key,commitment,sdp' &&
    JSON.stringify(packet) === text.trim())
  const {id, expires, key, commitment, sdp} = packet
  const now = Date.now()
  requireValid(Number.isSafeInteger(expires) && expires > now && expires <= now + TTL)
  if (offer) requireValid(offer.id === id && offer.expires === expires)
  unpack(id, 16)
  unpack(key, type === 'offer' ? 1216 : 1120)
  unpack(commitment, 32)
  description(sdp, type)
  return packet
}

async function gather(pc, type) {
  await pc.setLocalDescription(await (type === 'offer' ? pc.createOffer() : pc.createAnswer()))
  if (pc.iceGatheringState !== 'complete') {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(INVALID)), 10000)
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer)
          pc.onicegatheringstatechange = null
          resolve()
        }
      }
    })
  }
  return description(pc.localDescription.sdp, type, true)
}

export class Link {
  #callbacks
  #pc
  #channel
  #offer
  #secret
  #reveal
  #cipher
  #timer
  #state = 'new'
  #out = Promise.resolve()
  #incoming = Promise.resolve()
  #pending = 0
  #approving = false
  #approved = false
  #peerApproved = false

  constructor(callbacks = {}) {
    this.#callbacks = callbacks
  }

  async invite() {
    try {
      this.#start(pack(random(16)), Date.now() + TTL)
      const { secretKey, publicKey } = makeOfferKey()
      this.#secret = secretKey
      const sdp = await gather(this.#pc, 'offer')
      const text = await this.#packet('offer', publicKey, sdp)
      this.#offer = readPair(text, 'offer')
      this.#state = 'invited'
      return text
    } catch { this.#end(INVALID); throw Error(INVALID) }
  }

  async reply(text) {
    try {
      const offer = readPair(text, 'offer')
      this.#start(offer.id, offer.expires)
      this.#offer = offer
      await this.#pc.setRemoteDescription({type:'offer', sdp:offer.sdp})
      const sdp = await gather(this.#pc, 'answer')
      this.#active()
      const { sharedSecret, cipherText } = answerKey(offer.key)
      try {
        const reply = await this.#packet('answer', cipherText, sdp)
        const answer = readPair(reply, 'answer', offer)
        const cipher = await session(false, offer, answer, sharedSecret, this.#reveal)
        this.#active()
        this.#cipher = cipher
        this.#state = 'connecting'
        return reply
      } finally { sharedSecret.fill(0) }
    } catch { this.#end(INVALID); throw Error(INVALID) }
  }

  async accept(text) {
    try {
      requireValid(this.#state === 'invited')
      this.#state = 'accepting'
      const answer = readPair(text, 'answer', this.#offer)
      const secret = openAnswer(answer.key, this.#secret)
      this.#secret = undefined
      const cipher = await session(true, this.#offer, answer, secret, this.#reveal)
      this.#active()
      this.#cipher = cipher
      this.#state = 'connecting'
      await this.#pc.setRemoteDescription({type:'answer', sdp:answer.sdp})
      this.#active()
    } catch { this.#end(INVALID); throw Error(INVALID) }
  }

  async #packet(type, key, sdp) {
    const {id, expires} = this.#offer
    const hash = await commitment(this.#reveal)
    this.#active()
    return JSON.stringify({v:1, type, id, expires, key, commitment:hash, sdp})
  }

  #active() {
    requireValid(this.#state !== 'closed')
    if (this.#state !== 'ready' && this.#offer.expires <= Date.now()) {
      this.#end(EXPIRED)
      throw Error(EXPIRED)
    }
  }

  #start(id, expires) {
    requireValid(this.#state === 'new' && globalThis.crypto?.subtle)
    this.#state = 'starting'
    this.#offer = {id, expires}
    this.#timer = setTimeout(() => this.#end(EXPIRED), expires - Date.now())
    this.#reveal = random(32)
    const pc = this.#pc = new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 })
    const fail = () => this.#end(FAILED)
    pc.onconnectionstatechange = () => {
      if (['failed','disconnected','closed'].includes(pc.connectionState)) fail()
    }
    pc.ondatachannel = event => { event.channel.close(); fail() }
    const channel = this.#channel = pc.createDataChannel('yawn.network/v1', {
      negotiated:true, id:0, ordered:true
    })
    channel.binaryType = 'arraybuffer'
    channel.onerror = channel.onclose = fail
    channel.onopen = () => {
      if (this.#state !== 'connecting') return fail()
      this.#state = 'confirming'
      this.#sendFrame(CONFIRM, this.#reveal).catch(fail)
    }
    channel.onmessage = ({data}) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength < 17 ||
          data.byteLength > MAX_BODY + 17 || ++this.#pending > 64) return fail()
      // A queued message cannot gain consent while it waits for decryption.
      const approved = this.#approved
      this.#incoming = this.#incoming.then(() => this.#receive(data, approved)).catch(fail)
        .finally(() => { this.#pending-- })
    }
  }

  #sendFrame(type, body = new Uint8Array()) {
    const bytes = new Uint8Array(1 + body.byteLength)
    bytes[0] = type
    bytes.set(body, 1)
    const write = this.#out.then(async () => {
      this.#active()
      const frame = await this.#cipher.encrypt(bytes)
      this.#active()
      requireValid(this.#channel.readyState === 'open' && this.#channel.bufferedAmount < 262144)
      this.#channel.send(frame)
    })
    this.#out = write.catch(() => this.#end(FAILED))
    return write
  }

  async #receive(data, approved) {
    this.#active()
    const bytes = new Uint8Array(await this.#cipher.decrypt(data))
    this.#active()
    const type = bytes[0], body = bytes.subarray(1)
    if (type === CONFIRM) {
      requireValid(this.#state === 'confirming')
      const code = await this.#cipher.check(body)
      this.#active()
      this.#reveal.fill(0)
      this.#state = 'checking'
      this.#callbacks.onCheck?.(code)
    } else if (type === APPROVE) {
      requireValid(this.#state === 'checking' && !this.#peerApproved && body.length === 0)
      this.#peerApproved = true
      this.#maybeReady()
    } else {
      requireValid(type === DATA && approved && this.#state === 'ready')
      const value = JSON.parse(decoder.decode(body))
      requireValid(record(value))
      this.#callbacks.onMessage?.(value)
    }
  }

  approve() {
    if (this.#state !== 'checking' || this.#approving) return
    this.#approving = true
    this.#sendFrame(APPROVE).then(() => {
      this.#approved = true
      this.#maybeReady()
    }).catch(() => this.#end(FAILED))
  }

  #maybeReady() {
    this.#active()
    if (this.#state !== 'checking' || !this.#approved || !this.#peerApproved) return
    this.#state = 'ready'
    clearTimeout(this.#timer)
    this.#callbacks.onReady?.()
  }

  async send(value) {
    if (this.#state !== 'ready') throw Error('Verify the connection on both devices first.')
    let body
    try {
      const text = JSON.stringify(value)
      requireValid(record(value) && text.length <= MAX_BODY && record(JSON.parse(text)))
      body = encoder.encode(text)
      requireValid(body.length <= MAX_BODY)
    } catch { throw Error('Send a JSON object up to 8192 bytes.') }
    try { await this.#sendFrame(DATA, body) }
    catch { throw Error(FAILED) }
  }

  close() { this.#end('Connection closed.') }

  #end(reason) {
    if (this.#state === 'closed') return
    this.#state = 'closed'
    clearTimeout(this.#timer)
    this.#secret?.fill(0)
    this.#reveal?.fill(0)
    this.#secret = this.#reveal = this.#cipher = this.#offer = undefined
    this.#channel?.close()
    this.#pc?.close()
    this.#channel = this.#pc = undefined
    this.#callbacks.onEnd?.(reason)
  }
}
