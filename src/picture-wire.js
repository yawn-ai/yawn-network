// SPDX-License-Identifier: MIT
import {digest,limits,pictureInfo} from './picture.js'

// Dedicated application messages carried by the existing approved Link.
// One file is in memory at a time. Eight short frames fit below Link's queue.
// The next file cannot start until the previous save has been read back.
const chunk=5376, windowSize=8
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const hashPattern=/^[0-9a-f]{64}$/
const positive=(v,max)=>Number.isSafeInteger(v)&&v>0&&v<=max
function must(ok){if(!ok)throw Error('The picture transfer could not be verified.')}
function exact(msg,names) {
  const fields=('id kind '+names).trim().split(' ')
  must(fields.length===Object.keys(msg).length && fields.every(k=>Object.hasOwn(msg,k)))
}
const encode=b=>btoa(String.fromCharCode(...b))
function decode(text,length){
  must(typeof text==='string' && text.length===Math.ceil(length/3)*4)
  const b=Uint8Array.from(atob(text),s=>s.charCodeAt(0))
  must(b.length===length&&encode(b)===text)
  return b
}
export function checkFiles(list){
  const files=Array.from(list||[])
  must(positive(files.length,limits.files))
  let total=0
  for(const file of files){
    must(file && positive(file.size,limits.file) && (file.type===''||/^image\/(?:png|jpeg|webp|gif)$/.test(file.type)))
    total+=file.size
  }
  must(positive(total,limits.bytes))
  return {files,total}
}

export function pictureStream({receiver,send,display,disconnect,timeout=120000}){
  let ended=false, op, timer, backlog=0, chain=Promise.resolve()
  const active=o=>!ended && o!=null && op===o
  const update=(o,stage)=>{
    if(!active(o))return
    o.stage=stage
    display({stage,count:o.count,total:o.total,saved:o.index,bytes:o.done+(o.pos||0)})
  }
  function close(){
    ended=true
    clearTimeout(timer)
    op?.buffer?.fill(0)
    op=null
  }
  function fail(){
    if(ended)return
    const count=op?.index||0
    close()
    disconnect(count)
  }
  function touch(){clearTimeout(timer);timer=setTimeout(fail,timeout)}
  async function post(o,kind,data={}){
    must(active(o))
    touch()
    await send({kind,id:o.id,...data})
  }
  function finish(o){
    must(active(o) && o.done===o.total && o.index===o.count)
    clearTimeout(timer)
    update(o,'complete')
    op=null
  }
  async function offer(list){
    must(!ended && !receiver && !op)
    const {files,total}=checkFiles(list)
    const o=op={id:crypto.randomUUID(),index:0,done:0,total,count:files.length,files}
    update(o,'pending')
    try { await post(o,'pictures-v1',{total,count:o.count}) }
    catch {fail()}
  }
  async function approve(store){
    must(!ended&&receiver&&op?.stage==='review'&&typeof store==='function')
    const o=op
    o.store=store
    update(o,'waiting')
    try { await post(o,'accept') } catch {fail()}
  }
  async function next(o){
    must(active(o)&&o.index<o.count)
    const file=o.files[o.index]
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(!active(o)){bytes.fill(0);return}
    o.buffer=bytes
    const info=pictureInfo(bytes)
    must(info.size===file.size&&(!file.type||file.type===info.mime))
    o.sha=await digest(bytes)
    o.pos=0
    update(o,'sending')
    await post(o,'picture',{n:o.index,size:bytes.length,sha:o.sha})
  }
  async function outgoing(o,msg){
    if(msg.kind==='accept'){
      exact(msg,'')
      must(o.stage==='pending')
      await next(o)
    }else if(msg.kind==='ready'){
      exact(msg,'n offset')
      must(o.stage==='sending'&&msg.n===o.index&&msg.offset===o.pos&&o.pos<o.buffer.length)
      for(let i=0;i<windowSize&&o.pos<o.buffer.length;i++){
        const offset=o.pos, part=o.buffer.subarray(offset,offset+chunk)
        o.pos+=part.length
        await post(o,'block',{n:o.index,offset,text:encode(part)})
      }
      update(o,o.pos===o.buffer.length?'confirming':'sending')
    }else if(msg.kind==='stored'){
      exact(msg,'n sha')
      must(o.stage==='confirming'&&msg.n===o.index&&msg.sha===o.sha)
      o.index++;o.done+=o.buffer.length;o.pos=0
      o.buffer.fill(0);o.buffer=null
      if(o.index===o.count)finish(o)
      else await next(o)
    }else throw Error()
  }
  async function incoming(o,msg){
    if(msg.kind==='picture'){
      exact(msg,'n size sha')
      const remaining=o.count-o.index-1
      must(o.stage==='waiting'&&msg.n===o.index&&remaining>=0&&positive(msg.size,limits.file)&&
        o.done+msg.size+remaining<=o.total&&o.total-o.done-msg.size<=remaining*limits.file&&
        typeof msg.sha==='string'&&hashPattern.test(msg.sha))
      o.buffer=new Uint8Array(msg.size)
      o.sha=msg.sha;o.pos=0;o.frames=0
      update(o,'receiving')
      await post(o,'ready',{n:o.index,offset:0})
    }else if(msg.kind==='block'){
      exact(msg,'n offset text')
      must(o.stage==='receiving'&&msg.n===o.index&&msg.offset===o.pos)
      const n=Math.min(chunk,o.buffer.length-o.pos)
      must(n>0)
      const b=decode(msg.text,n)
      o.buffer.set(b,o.pos);b.fill(0);o.pos+=n;o.frames++
      if(o.pos===o.buffer.length){
        update(o,'saving')
        must(await digest(o.buffer)===o.sha && active(o))
        pictureInfo(o.buffer)
        const index=o.index
        await o.store(o.buffer,o.sha,index,()=>active(o))
        must(active(o))
        o.index++;o.done+=o.pos;o.pos=0
        o.buffer.fill(0);o.buffer=null
        update(o,'waiting')
        await post(o,'stored',{n:index,sha:o.sha})
        if(o.index===o.count)finish(o)
      }else if(o.frames===windowSize){
        o.frames=0;update(o,'receiving')
        await post(o,'ready',{n:o.index,offset:o.pos})
      }
    }else throw Error()
  }
  function receive(msg){
    if(ended)return
    if(!msg || typeof msg!=='object'||Array.isArray(msg)||typeof msg.id!=='string'||!idPattern.test(msg.id)||++backlog>16)return fail()
    // An application message that arrived before a save grant must never wait
    // in a queue until a human supplies that grant.
    if(receiver&&(!op||op.stage==='review')&&msg.kind!=='pictures-v1')return fail()
    chain=chain.then(async()=>{
      if(ended)return
      touch()
      if(receiver&&msg.kind==='pictures-v1'){
        exact(msg,'total count')
        must(!op&&positive(msg.count,limits.files)&&positive(msg.total,limits.bytes)&&msg.count<=msg.total&&msg.total<=msg.count*limits.file)
        op={id:msg.id,total:msg.total,count:msg.count,index:0,done:0}
        update(op,'review')
      }else{
        must(op&&op.id===msg.id)
        if(receiver)await incoming(op,msg)
        else await outgoing(op,msg)
      }
    }).catch(fail).finally(()=>{backlog--})
    return chain
  }
  return {receive,approve,offer,close}
}
