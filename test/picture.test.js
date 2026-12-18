// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {pictureInfo,pictureFolder,digest,limits} from '../src/picture.js'
import {checkFiles,pictureStream} from '../src/picture-wire.js'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAusB9Y9Zrg0AAAAASUVORK5CYII=','base64')
const pngFile=(b=png)=>new File([b],'not-sent.png',{type:'image/png'})
const id='3ea34046-b222-40b3-b09b-92ad27a7a234'
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const ready=async f=>{
  const start=Date.now()
  while(!f()){if(Date.now()-start>3000)throw Error('state timeout');await wait(3)}
}
function testPair({change=x=>x,save,bounds=3000}={}){
  const incoming=[],outgoing=[],failures=[],events=[],copies=[]
  let left,right
  const move=to=>async packet=>{
    events.push(structuredClone(packet))
    const msg=change(structuredClone(packet))
    if(msg)queueMicrotask(()=>to().receive(msg))
  }
  const disconnect=n=>{failures.push(n);left.close();right.close()}
  left=pictureStream({receiver:false,send:move(()=>right),display:x=>outgoing.push(x),disconnect,timeout:bounds})
  right=pictureStream({receiver:true,send:move(()=>left),display:x=>incoming.push(x),disconnect,timeout:bounds})
  return {incoming,outgoing,failures,events,copies,left,right,
    close(){left.close();right.close()},
    async approve(){await ready(()=>incoming.at(-1)?.stage==='review');await right.approve(save||((bytes,sha,index,active)=>{
      assert.ok(active());copies.push({data:Buffer.from(bytes),sha,index})
    }))}
  }
}

test('inspect raster metadata without trusting the file extension',()=>{
  assert.deepEqual(pictureInfo(png),{width:1,height:1,ext:'png',mime:'image/png',size:png.length})
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
  assert.equal(pictureInfo(gif).ext,'gif')
  assert.throws(()=>pictureInfo(Buffer.from('not an image <svg></svg>')))
  const invalid=Buffer.from(png)
  invalid.writeUInt32BE(120000,16)
  assert.throws(()=>pictureInfo(invalid))
  assert.throws(()=>pictureInfo(png.subarray(0,-4)))
})
test('bounded selection rejects unknown and oversized formats before offering',()=>{
  for(const bad of [[],[new File(['a'],'a.svg',{type:'image/svg+xml'})],Array(limits.files+1).fill(pngFile()),
      [{type:'image/png',size:limits.file+1}],[{type:'image/png',size:0}],Array(17).fill({type:'image/png',size:limits.file})])
    assert.throws(()=>checkFiles(bad))
})
test('a second approval is required, then the saved bytes are acknowledged before the next one',async t=>{
  const p=testPair();t.after(p.close)
  const long=Buffer.concat([png.subarray(0,-12),Buffer.alloc(256000,77),png.subarray(-12)])
  for(let batch=0;batch<2;batch++){
    await p.left.offer([pngFile(),pngFile(long)])
    await ready(()=>p.incoming.at(-1)?.stage==='review')
    assert.equal(p.copies.length,2*batch)
    assert.equal(p.events.at(-1).kind,'pictures-v1')
    assert.equal(p.events.filter(m=>m.kind==='picture').length,2*batch)
    await p.approve()
    await ready(()=>p.outgoing.at(-1)?.stage==='complete')
    assert.equal(p.incoming.at(-1).stage,'complete')
    assert.equal(p.copies.length,(batch+1)*2)
    assert.deepEqual(p.copies.at(-1).data,long)
    assert.equal(p.copies.at(-1).sha,await digest(long))
    assert.deepEqual(p.copies.at(-2).data,png)
    assert.equal(p.incoming.at(-1).bytes,png.length+long.length)
  }
  assert.ok(!JSON.stringify(p.events).includes('not-sent'))
  assert.equal(p.failures.length,0)
})
test('reject invalid offers, unknown fields and data without approval',async t=>{
  for(const msg of [
    {kind:'pictures-v1',count:1,total:5,path:'never'},
    {kind:'pictures-v1',count:1,total:limits.file+1},
    {kind:'pictures-v1',count:0,total:1},
    {kind:'pictures-v1',count:limits.files+1,total:9999},
    {kind:'picture',n:0,size:10,sha:'a'.repeat(64)},
    {kind:'block',offset:0,n:0,text:'Zg=='}
  ]){
    const p=testPair();t.after(p.close)
    await p.right.receive({...msg,id})
    assert.equal(p.failures.length,1)
    assert.equal(p.copies.length,0)
  }
})
test('refuse conflicting bytes, extra keys, wrong order and channel mixups',async t=>{
  for(const change of [
    m=>m.kind==='block'?{...m,text:'AA'+m.text.slice(2)}:m,
    m=>m.kind==='block'?{...m,offset:34}:m,
    m=>m.kind==='block'?{...m,id:crypto.randomUUID()}:m,
    m=>m.kind==='picture'?{...m,sha:'1'.repeat(64)}:m,
    m=>m.kind==='picture'?{...m,size:m.size+1}:m,
    m=>m.kind==='picture'?{...m,file:'not-permitted'}:m,
    m=>m.kind==='ready'?{...m,n:5}:m,
  ]){
    const p=testPair({change});t.after(p.close)
    await p.left.offer([pngFile()]);await p.approve();await ready(()=>p.failures.length)
    assert.equal(p.copies.length,0);assert.ok(!p.events.some(e=>e.kind==='stored'))
  }
})
test('a failed save or receipt cannot result in an unwarranted success',async t=>{
  for(const mode of ['failed','receipt','missing']){
    const p=testPair({bounds:mode==='missing'?150:3000,save:()=>{if(mode==='failed')throw Error()},
      change:m=>m.kind==='stored'?(mode==='missing'?null:{...m,sha:'f'.repeat(64)}):m})
    t.after(p.close)
    await p.left.offer([pngFile()]);await p.approve()
    await ready(()=>p.failures.length)
    assert.ok(!p.outgoing.some(e=>e.stage==='complete'))
  }
})
test('closing an open operation releases it without sending the next file',async()=>{
  let release
  const p=testPair({save:()=>new Promise(r=>release=r)})
  await p.left.offer([pngFile(),pngFile()]);await p.approve()
  await ready(()=>release)
  p.close();release();await wait(10)
  assert.equal(p.events.filter(x=>x.kind==='picture').length,1)
  assert.ok(!p.events.some(e=>e.kind==='stored'))
})
test('folder receiver checks the destination, refuses collisions, re-reads and hashes the saved file',async()=>{
  const notFound=new DOMException('absent','NotFoundError')
  let occupied=false,after,commits=0,corrupt=false
  const handle={
    async getFile(){return new File([after||''],'x')},
    async createWritable(){return {async write(v){after=Buffer.from(v)},async close(){commits++;if(corrupt)after[0]=0},async abort(){}}}
  }
  const folder={async getFileHandle(name,flags){
    assert.match(name,/^\d{4}-[0-9a-f]{16}\.png$/)
    if(!occupied&&!flags)throw notFound
    return handle
  }}
  const root={name:'Yawn Inbox',kind:'directory',async getDirectoryHandle(name,opts){
    assert.match(name,/^batch-[a-f0-9-]{36}$/)
    if(!opts)throw notFound
    return folder
  }}
  await assert.rejects(pictureFolder({...root,name:'Downloads'}))
  const save=await pictureFolder(root),sha=await digest(png)
  await assert.rejects(save(png,sha,0,()=>false))
  await save(png,sha,0,()=>true);assert.deepEqual(after,png)
  occupied=true;await assert.rejects(save(png,sha,0,()=>true));assert.equal(commits,1)
  occupied=false;after=null;corrupt=true;await assert.rejects(save(png,sha,1,()=>true))
})
