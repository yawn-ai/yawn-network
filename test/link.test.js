import test from 'node:test'
import assert from 'node:assert/strict'
import { Link, readPair } from '../src/link.js'
import {
  makeOfferKey, answerKey, openAnswer, session, random, pack, commitment
} from '../src/crypto.js'

const host = '192.168.2.11'
const sdp = [
  'v=0', 'o=- 104 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
  'a=candidate:123 1 udp 2113937151 ' + host + ' 54488 typ host generation 0 network-cost 999',
  'a=ice-ufrag:ABcd', 'a=ice-pwd:1234567890abcdef1234567890abcdef',
  'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
  'a=setup:actpass', 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''
].join('\r\n')

function packet() {
  return {
    v:1, type:'offer', id:pack(random(16)), expires:Date.now()+590000,
    key:pack(random(1216)), commitment:pack(random(32)), sdp
  }
}

test('strict pairing packet permits local addresses and rejects other SDP before constructing WebRTC', () => {
  const source = packet()
  const read = changes => readPair(JSON.stringify({...source,...changes}), 'offer')
  for (const address of ['10.9.0.2','172.16.8.3','192.168.0.9','a4f1-558b.local','fd34::ab','fe80::1']) {
    assert.doesNotThrow(() => read({sdp:sdp.replace(host,address)}))
  }
  for (const address of ['example.org','x.local.example.org','x.y.local','127.0.0.1','203.0.113.1',
    '192.168.000.1','10.2.3.300','172.32.0.1','::1','::ffff:10.9.0.2','2001:db8::a','fc12::c::1']) {
    assert.throws(() => read({sdp:sdp.replace(host,address)}))
  }
  for (const bad of [
    sdp.replace('typ host','typ relay'), sdp.replace('typ host','typ srflx'),
    sdp.replace('typ host','typ host raddr 203.0.113.2'), sdp.replace('0.0.0.0','203.0.113.2'),
    sdp.replace('a=candidate','a=Candidate'), sdp.replace('sha-256','sha-1'),
    sdp.replace('actpass','passive'), sdp.replace('127.0.0.1','example.org'),
    sdp.replace('m=application','m=audio'), sdp + 'm=video 123 RTP/AVP 0\r\n',
    sdp + 'a=remote-candidates:1 203.0.113.9 80\r\n', sdp + 'a=ice-pwd:abcd\r\n',
    sdp.replace(/\r\n/g,'\n'), sdp.replace(host,host + '\0')
  ]) assert.throws(() => read({sdp:bad}))
  for (const bad of [
    {id:'other'}, {key:'bad'}, {expires:0}, {expires:Date.now()+620000},
    {v:2}, {type:'answer'}, {extra:{}}, {commitment:pack(random(30))}
  ]) assert.throws(() => read(bad))
  const text = JSON.stringify(source)
  assert.throws(() => readPair(text.replace('{','{"v":1,'),'offer'))
  assert.throws(() => readPair(' '.repeat(32768) + text, 'offer'))
  assert.throws(() => readPair('\u3000'.repeat(11000) + text, 'offer'))
})

test('X-Wing agreement, key separation, transcript binding, confirmation and replay protection', async () => {
  const {secretKey,publicKey} = makeOfferKey()
  const {sharedSecret,cipherText} = answerKey(publicKey)
  const other = openAnswer(cipherText,secretKey)
  assert.deepEqual(sharedSecret,other)
  assert.ok(secretKey.every(byte => !byte))
  const first=random(32), second=random(32)
  const offer={...packet(),key:publicKey,commitment:await commitment(first)}
  const answer={...offer,type:'answer',key:cipherText,commitment:await commitment(second)}
  const altered = await session(false, {...offer,sdp:sdp.replace(host,'10.0.0.2')}, answer, other.slice(), second)
  const a=await session(true,offer,answer,sharedSecret,first)
  const b=await session(false,offer,answer,other,second)
  assert.ok(sharedSecret.every(byte => !byte) && other.every(byte => !byte))
  assert.equal(await a.check(second), await b.check(first))
  assert.notEqual(await a.check(second), await altered.check(first))
  await assert.rejects(a.check(random(32)))
  const payload = Uint8Array.of(1,2,3)
  const frame = await a.encrypt(payload)
  assert.notDeepEqual(frame,await b.encrypt(payload))
  assert.notDeepEqual(frame,await a.encrypt(payload))
  await assert.rejects(altered.decrypt(frame))
  await assert.rejects(a.decrypt(frame))
  assert.deepEqual(new Uint8Array(await b.decrypt(frame)),payload)
  await assert.rejects(b.decrypt(frame))
})

// A deterministic ordered pipe substitutes only WebRTC. The keys, packet
// checks, record encryption and all state transitions are the real Link.
function pair(t) {
  const connections = []
  const errors = [], received = [], codes = [], ready = []
  const previous = globalThis.RTCPeerConnection
  globalThis.RTCPeerConnection = class {
    iceGatheringState = 'complete'
    frames = []
    constructor(options) {
      assert.deepEqual(options.iceServers,[])
      this.number = connections.length
      connections.push(this)
    }
    createDataChannel(label,options) {
      assert.deepEqual(options,{negotiated:true,id:0,ordered:true})
      return this.channel = {
        readyState:'open',bufferedAmount:0,close() { this.readyState='closed' },
        send:data=>{
          const peer = connections[1-this.number].channel
          this.frames.push(data)
          queueMicrotask(()=>peer.onmessage({data}))
        }
      }
    }
    createOffer() { return {type:'offer',sdp} }
    createAnswer() { return {type:'answer',sdp:sdp.replace('actpass','active')} }
    setLocalDescription(value) { this.localDescription = value }
    setRemoteDescription({type}) {
      if (type==='answer') for (const {channel} of connections) channel.onopen()
    }
    close() { this.closed = true }
  }
  const links = [0,1].map(index=>new Link({
    onCheck:code=>codes[index]=code,
    onReady:()=>ready.push(index),
    onMessage:data=>received.push([index,data]),
    onEnd:message=>errors.push([index,message])
  }))
  t.after(()=>{
    links.forEach(link=>link.close())
    if (previous) globalThis.RTCPeerConnection=previous
    else delete globalThis.RTCPeerConnection
  })
  const [a,b] = links
  const connect = async () => {
    const invite = await a.invite()
    const reply = await b.reply(invite)
    await a.accept(reply)
    await until(()=>codes[0] && codes[1])
    assert.match(codes[0], /^(?:[A-F0-9]{4} ){3}[A-F0-9]{4}$/)
    assert.equal(codes[0],codes[1])
  }
  return {a,b,connect,connections,errors,received,codes,ready}
}

async function until(done) {
  for (let count=0;count<200 && !done();count++) {
    await new Promise(resolve=>setTimeout(resolve,4))
  }
  assert.ok(done())
}

test('both approvals gate data, directional writes stay ordered and the UTF-8 limit is exact', async t => {
  const {a,b,connect,connections,received,ready,errors}=pair(t)
  a.approve()
  await connect()
  await assert.rejects(a.send({private:true}))
  a.approve()
  a.approve()
  await until(()=>connections[0].frames.length===2)
  assert.deepEqual(ready,[])
  await assert.rejects(b.send({private:true}))
  assert.equal(connections[1].frames.length,1)
  b.approve()
  await until(()=>ready.length===2)
  for (const bad of [undefined, null, [], {toJSON:()=>42}, {x:'🤔'.repeat(2047)}]) {
    await assert.rejects(a.send(bad))
  }
  const exact = {x:'🤔'.repeat(2046)}
  assert.equal(Buffer.byteLength(JSON.stringify(exact)),8192)
  await Promise.all([a.send({x:'testing'}),a.send({x:2}),a.send(exact)])
  await until(()=>received.length===3)
  assert.deepEqual(received,[[1,{x:'testing'}],[1,{x:2}],[1,exact]])
  assert.ok(!Buffer.from(connections[0].frames[2]).includes('testing'))
  await b.send({ok:true})
  await until(()=>received.length===4)
  assert.deepEqual(received[3],[0,{ok:true}])
  assert.equal(errors.length,0)
  connections[1].channel.onmessage({data:connections[0].frames.at(-1)})
  await until(()=>errors.length===1)
  assert.equal(received.length,4)
  assert.ok(connections[1].closed)
  b.close()
  assert.equal(errors.length,1)
  await assert.rejects(b.send({}))
})

test('mismatched session ID ends pairing without opening the channel', async t => {
  const {a,b,connections,errors}=pair(t)
  const answer=JSON.parse(await b.reply(await a.invite()))
  answer.id=pack(random(16))
  await assert.rejects(a.accept(JSON.stringify(answer)))
  assert.equal(errors.length,1)
  assert.ok(connections[0].closed)
  assert.equal(connections[0].frames.length,0)
})

test('altered SDP prevents confirmation on both peers', async t => {
  const {a,b,codes,errors}=pair(t)
  const answer=JSON.parse(await b.reply(await a.invite()))
  answer.sdp=answer.sdp.replace(host,'10.1.1.1')
  await a.accept(JSON.stringify(answer))
  await until(()=>errors.length===2)
  assert.deepEqual(codes,[])
})

test('a waiting invitation expires and cannot resume', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
  const {a,b,errors,connections}=pair(t)
  const text=await a.invite()
  t.mock.timers.tick(600000)
  assert.equal(errors.length,1)
  assert.ok(connections[0].closed)
  await assert.rejects(b.reply(text))
  assert.equal(connections.length,1)
})

test('unexpected cleartext ends the link without echoing private input', async t => {
  const {connect,connections,errors,received}=pair(t)
  await connect()
  connections[0].channel.onmessage({data:'sensitive'})
  assert.equal(errors.length,1)
  assert.ok(!errors[0][1].includes('sensitive'))
  assert.deepEqual(received,[])
})

test('even a peer holding valid keys cannot queue application data before local approval', async t => {
  const {a,connections,errors,received,codes}=pair(t)
  const offer = readPair(await a.invite(), 'offer')
  const reveal = random(32)
  const {sharedSecret,cipherText} = answerKey(offer.key)
  const answer = {
    ...offer,type:'answer',key:cipherText,commitment:await commitment(reveal),
    sdp:sdp.replace('actpass','active')
  }
  const peer = await session(false,offer,answer,sharedSecret,reveal)
  connections.push({channel:{onopen(){},onmessage(){}}})
  await a.accept(JSON.stringify(answer))
  const channel = connections[0].channel
  channel.onmessage({data:await peer.encrypt(Uint8Array.of(1,...reveal))})
  await until(()=>codes[0])
  const approval = await peer.encrypt(Uint8Array.of(2))
  const early = await peer.encrypt(Uint8Array.of(3,123,125))
  channel.onmessage({data:approval})
  channel.onmessage({data:early})
  a.approve()
  await until(()=>errors.length)
  assert.deepEqual(received,[])
  assert.equal(connections[0].closed,true)
})
