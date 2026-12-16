// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../src/level.js'

const flowers = [[61,148],[132,102],[204,146],[278,92],[339,132]]

test('both lights are necessary at every flower, in either arrival order', () => {
  const a = createFlight(true), b = createFlight(false)
  let now = 100
  for (const [index,flower] of flowers.entries()) {
    const [first,second] = index%2 ? [a,b] : [b,a]
    first.move(...flower)
    const m = first.sample(now)
    assert(second.receive(m))
    assert.equal(first.progress, index)
    assert.equal(second.progress, index)
    assert(!second.receive(m))
    first.move(...flowers[(index+1)%5])
    assert.equal(first.progress, index)
    second.move(...flower)
    assert(first.receive(second.sample(now)))
    assert.equal(first.progress, index+1)
    assert.equal(second.progress, index+1)
    now+=140
    assert(second.receive(first.sample(now)))
    now+=140
  }
})

test('lost sparks and lost acknowledgments converge after a retry', () => {
  const a = createFlight(true), b = createFlight(false)
  a.move(...flowers[0])
  a.sample(0) // lost
  a.move(...flowers[3])
  b.move(...flowers[0])
  assert(b.receive(a.sample(1000)))
  assert.equal(b.progress,1)
  b.sample(1100) // lost
  assert(a.receive(b.sample(4000)))
  assert.equal(a.progress,1)
  assert(b.receive(a.sample(4100)))
  assert.equal(b.peer.x,flowers[3][0])
})

test('wire positions stay bounded, minimal and below ten packets in any second', () => {
  const a = createFlight(true)
  const times = []
  for (let now=0;now<5000;now+=3) {
    a.move(now%2?-1e6:1e6,now%2?1e6:-1e6)
    const m = a.sample(now)
    if (!m) continue
    assert.deepEqual(Object.keys(m).sort(), ['ack','k','lit','n','x','y'])
    assert(m.x>=10 && m.x<=374 && m.y>=23 && m.y<=200)
    times.push(now)
    assert(times.filter(t => now-t<1000).length<=10)
  }
  assert(times.length>=38)
})

test('untrusted events cannot skip flowers, credit us, rewind, or carry extra data', () => {
  const a = createFlight(true)
  const valid = {k:'fly',n:1,x:61,y:148,lit:1,ack:0}
  const initial = {...a.peer}
  let accessed = false
  for (const bad of [null, false, 'fly', 7, [], { ...valid, note:'bad' }, Object.create(valid),
    {...valid, get x(){accessed=true;return 61}},
    ...[{k:'misc'},{x:9},{x:375},{y:201},{x:40},{y:-1},{ack:1},{lit:2},{lit:3},{lit:63},
      {x:NaN},{x:'61'},{x:61.5},{n:0},{n:Infinity},{n:2**31}].map(x=>({...valid,...x}))]) {
    assert.equal(a.receive(bad),false)
    assert.deepEqual(a.peer,initial)
  }
  assert.equal(accessed,false)
  assert(a.receive(valid))
  assert(!a.receive({...valid, n:2, lit:0}))
  assert(!a.receive({...valid, n:0}))
  assert.equal(a.progress,0)
})
