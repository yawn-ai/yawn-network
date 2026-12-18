import {bytes,decode,digest,insist} from './project-zip.js'
import {limits,projectId,readProject} from './project.js'

const size=4608
const exact=(o,names)=>Object.keys(o).sort().join()===names.split(' ').sort().join()
const hex=/^[a-f0-9]{64}$/
const validKey=id=>typeof id==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
export function projectStream({send,changed,deliver,canReceive}){
  let closed=false,operation,timer,pace
  const state=(phase,meta={})=>{if(!closed)changed({phase,...meta})}
  function reset(message){
    clearTimeout(timer);clearTimeout(pace)
    if(operation?.data)operation.data.fill(0)
    operation=null
    state('idle',{message})
  }
  function cancel(message='Transfer cancelled. No changes to your open project.'){
    if(operation&&!closed)void send({kind:'cancel',id:operation.id})
    reset(message)
  }
  function touch(){
    clearTimeout(timer)
    timer=setTimeout(()=>cancel('Transfer expired. Start a new review.'),90000)
  }
  async function transmit(op,event){
    if(closed||operation!==op)return
    touch()
    try{if(await send({id:op.id,...event})===false)throw Error()}
    catch{if(operation===op)reset('The connection ended before confirmation.')}
  }
  async function offer(project){
    insist(!closed&&!operation,'Finish the current transfer first.')
    const op=operation={id:crypto.randomUUID(),side:'out',stage:'preparing',pos:0}
    state('preparing')
    try{
      const text=JSON.stringify(project)
      const checked=await readProject(text,project.project)
      const data=bytes(text),sha=await digest(data)
      if(operation!==op||closed){data.fill(0);return}
      Object.assign(op,{data,sha,stage:'pending'})
      state('pending',{sha})
      await transmit(op,{kind:'offer',project:checked.project,sha,count:checked.files.length,length:data.length})
    }catch{if(operation===op)reset('This project could not be prepared. Review the files first.')}
  }
  function approve(){
    const op=operation
    if(closed||op?.side!=='in'||op.stage!=='ask')return
    if(!canReceive(op.project)){cancel('Select the same project on both devices.');return}
    op.data=new Uint8Array(op.length)
    op.stage='receiving'
    state('receiving',{progress:0})
    void transmit(op,{kind:'accept'})
  }
  function chunk(op){
    if(operation!==op||closed)return
    const start=op.pos
    const part=op.data.subarray(start,start+size)
    op.stage='awaiting';op.pos+=part.length
    void transmit(op,{kind:'chunk',start,payload:btoa(String.fromCharCode(...part))})
  }
  async function receive(m){
    if(closed||!m||typeof m!=='object'||!validKey(m.id))return
    if(m.kind==='offer'){
      if(!exact(m,'kind id project sha count length')||typeof m.project!=='string'||
        !/^[a-z0-9][a-z0-9-]{0,63}$/.test(m.project)||projectId(m.project)!==m.project||
        typeof m.sha!=='string'||!hex.test(m.sha)||!Number.isInteger(m.count)||m.count<1||m.count>limits.files||
        !Number.isInteger(m.length)||m.length<=0||m.length>limits.wire)return
      if(operation||!canReceive(m.project)){
        void send({kind:'busy',id:m.id});return
      }
      operation={id:m.id,side:'in',stage:'ask',sha:m.sha,project:m.project,length:m.length,count:m.count,pos:0}
      touch()
      state('ask',{sha:m.sha,project:m.project,length:m.length,count:m.count})
      return
    }
    const op=operation
    if(!op||op.id!==m.id)return
    try{
      if((m.kind==='cancel'||m.kind==='busy')&&exact(m,'id kind')){
        reset(m.kind==='busy'?'The other device is busy or has a different project open.':'The transfer was cancelled.');return
      }
      if(op.side==='out'){
        if(op.stage==='pending'&&m.kind==='accept'&&exact(m,'id kind')){
          state('sending',{progress:0});chunk(op);return
        }
        if(op.stage==='awaiting'&&m.kind==='next'&&exact(m,'id kind pos')&&m.pos===op.pos&&op.pos<op.data.length){
          op.stage='pacing'
          state('sending',{progress:op.pos/op.data.length})
          // Stop-and-wait, below 25 packets per second even on a loopback.
          pace=setTimeout(()=>chunk(op),45)
          return
        }
        if(op.stage==='awaiting'&&m.kind==='checked'&&exact(m,'id kind sha')&&m.sha===op.sha&&op.pos===op.data.length){
          reset('Verified on the other device · '+op.sha.slice(0,12)+'. The recipient decides what to merge.')
          return
        }
        throw Error()
      }
      insist(op.stage==='receiving'&&m.kind==='chunk'&&exact(m,'id kind start payload')&&m.start===op.pos&&
        typeof m.payload==='string'&&m.payload.length<=size*4/3&&/^[A-Za-z0-9+/]+={0,2}$/.test(m.payload))
      const raw=atob(m.payload)
      insist(btoa(raw)===m.payload&&raw.length===Math.min(size,op.length-op.pos))
      for(let i=0;i<raw.length;i++)op.data[op.pos++]=raw.charCodeAt(i)
      touch()
      state('receiving',{progress:op.pos/op.length})
      if(op.pos<op.length){
        await transmit(op,{kind:'next',pos:op.pos});return
      }
      op.stage='checking'
      insist(await digest(op.data)===op.sha)
      const result=await readProject(decode(op.data),op.project)
      if(operation!==op||closed)return
      insist(result.files.length===op.count&&canReceive(op.project))
      await deliver(result,op.sha)
      if(operation!==op||closed)return
      await transmit(op,{kind:'checked',sha:op.sha})
      if(operation===op)reset('Verified · '+op.sha.slice(0,12)+'. Review the files before merging.')
    }catch{if(operation===op)cancel('Could not verify this transfer. Ask for a fresh copy.')}
  }
  return {offer,receive,approve,cancel,close(){closed=true;reset('')}}
}
