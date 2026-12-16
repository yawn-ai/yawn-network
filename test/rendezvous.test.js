import test from 'node:test'
import assert from 'node:assert/strict'
import { Rendezvous } from '../src/rendezvous.js'

function relay(t) {
  const calls = [], stored = new Map()
  t.mock.method(globalThis,'fetch', async (path,options) => {
    assert.equal(path,'/api/pair')
    assert.equal(options.method,'POST')
    assert.equal(options.mode,'same-origin')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'same-origin')
    assert.equal(options.redirect,'error')
    assert.equal(options.cache,'no-store')
    assert.ok(options.signal instanceof AbortSignal)
    const message = JSON.parse(options.body)
    const {op,id,box} = message
    assert.match(id,/^[0-9a-f]{64}$/)
    assert.deepEqual(Object.keys(message), op === 'put' ? ['op','id','box'] : ['op','id'])
    calls.push(message)
    if (op === 'put') {
      assert.match(box,/^[a-zA-Z0-9_-]{100,12000}$/)
      stored.set(id,box)
    } else if (op === 'get') {
      return stored.has(id) ? Response.json({ok:true,box:stored.get(id)}) : new Response(null,{status:404})
    } else {
      assert.equal(op,'delete')
      stored.delete(id)
    }
    return Response.json({ok:true})
  })
  return {calls,stored}
}

test('codes carry 128 random bits and accept human transcription variants', () => {
  const codes = new Set()
  for (let i=0;i<128;i++) {
    const host = new Rendezvous()
    assert.match(host.code,/^[0-7][0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/)
    assert.equal(new Rendezvous(host.code.toLowerCase().replaceAll('-',' ')).code,host.code)
    codes.add(host.code)
  }
  assert.equal(codes.size,128)
  const sample = new Rendezvous('oiLlO-1oI0L-00000 11111 000000')
  assert.equal(sample.code,'01110-10101-00000-11111-000000')
  for (const invalid of [null, {}, '', '0'.repeat(25), '8'.repeat(26), '7'.repeat(27), '0'.repeat(25)+'U']) {
    assert.throws(()=>new Rendezvous(invalid))
  }
})

test('private text round trips, missing returns null, locators differ, only own post is removed', async t => {
  const {calls,stored} = relay(t)
  const host = new Rendezvous()
  const code = host.code
  const guest = new Rendezvous(code.toLowerCase().replaceAll('-',' '))
  const other = new Rendezvous(new Rendezvous().code)
  assert.equal(await guest.get('offer'),null)
  const text = '  🥱 private setup \n' + 's'.repeat(2400)
  await host.put('offer',text)
  assert.equal(await other.get('offer'),null)
  assert.equal(await guest.get('offer'),text)
  assert.equal(await host.get('answer'),null)
  await guest.put('answer','ok')
  assert.equal(await host.get('answer'),'ok')
  const posts = calls.filter(call=>call.op==='put')
  assert.notEqual(posts[0].id,posts[1].id)
  const wire = JSON.stringify(calls)
  for (const secret of [code,code.replaceAll('-',''),'private setup']) assert.ok(!wire.includes(secret))
  assert.equal(stored.size,2)
  await host.close()
  assert.equal(host.code,'')
  assert.equal(stored.size,1)
  assert.ok(stored.has(posts[1].id))
  await assert.rejects(host.get('answer'))
  await assert.rejects(host.put('offer',text))
  await host.close()
  await guest.close()
  assert.equal(stored.size,0)
  assert.equal(calls.filter(call=>call.op==='delete').length,2)
})

test('fresh IVs, direction binding, corrupted ciphertext and malformed responses', async t => {
  const {calls,stored} = relay(t)
  const host = new Rendezvous(), guest = new Rendezvous(host.code)
  await host.put('offer','same text')
  await host.put('offer','same text')
  assert.equal(calls[0].id,calls[1].id)
  assert.notEqual(calls[0].box.slice(0,16),calls[1].box.slice(0,16))
  await guest.put('answer','same text')
  const {id,box} = calls[1]
  for (const value of [calls[2].box,box.slice(0,20)+(box[20]==='A'?'B':'A')+box.slice(21),
    box+'=', 'short', 'A'.repeat(12001), null]) {
    stored.set(id,value)
    await assert.rejects(guest.get('offer'),/Could not exchange/)
  }
  const before = calls.length
  await assert.rejects(host.put('answer','wrong'))
  await assert.rejects(host.put('offer','😀'.repeat(2300)))
  await assert.rejects(host.get('offer'))
  await assert.rejects(guest.get('other'))
  assert.equal(calls.length,before)
})

test('close aborts a pending poll and hides untrusted errors', async t => {
  const started = Promise.withResolvers()
  t.mock.method(globalThis,'fetch',(_,options) => new Promise((resolve,reject) => {
    options.signal.addEventListener('abort',()=>reject(Error('sensitive setup')))
    started.resolve()
  }))
  const host = new Rendezvous()
  const poll = host.get('answer')
  await started.promise
  host.close()
  await assert.rejects(poll,e=>!e.message.includes('sensitive') && /Could not exchange/.test(e.message))
})
