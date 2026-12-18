import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync,crc32} from 'node:zlib'
import {bytes,unzip} from '../src/project-zip.js'
import {makeProject,mergeProject,readFiles,readProject,companyLedger,projectId} from '../src/project.js'
import {projectStream} from '../src/project-wire.js'

const leaf=(s='Play',project='demo')=>({name:'plan.yawn',text:JSON.stringify({
  format:'yawn.handoff.v1',project,nodes:[{id:'plan',label:s},{id:'source',label:'Review this'}],
  edges:[{from:'source',relation:'informs',to:'plan'}],mutationAuthorized:false
})})
const base=()=>makeProject('demo',[leaf()])
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function zip(entries){
  let count=0,offset=0
  const chunks=[],records=[]
  for(const [name,body,bad=false] of entries){
    const raw=Buffer.from(body),data=deflateRawSync(raw),label=Buffer.from(name),crc=bad?23:crc32(raw)
    const local=Buffer.alloc(30),central=Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8)
    local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18)
    local.writeUInt32LE(raw.length,22);local.writeUInt16LE(label.length,26)
    central.writeUInt32LE(0x02014b50);local.copy(central,6,4,30);central.writeUInt32LE(offset,42)
    chunks.push(local,label,data);records.push(central,label);count++
    offset+=local.length+label.length+data.length
  }
  const tail=Buffer.alloc(22),directory=Buffer.concat(records)
  tail.writeUInt32LE(0x06054b50);tail.writeUInt16LE(count,8);tail.writeUInt16LE(count,10)
  tail.writeUInt32LE(directory.length,12);tail.writeUInt32LE(offset,16)
  return Buffer.concat([...chunks,directory,tail])
}
test('reimporting byte-identical files is idempotent, including under a new name',async()=>{
  const a=await base(),file=new File([JSON.stringify(a)],'review.yawn')
  const b=await readFiles('demo',[file])
  const m=await mergeProject(b.project,await makeProject('demo',[{...leaf(),name:'copy.json'}]))
  assert.deepEqual(m.result,a);assert.equal(m.added,0);assert.equal(m.duplicates,1)
})
test('changes keep separate versions, edges and all provenance in either direction',async()=>{
  const a=await base(),b=await makeProject('demo',[leaf('Play or contribute')])
  const left=await mergeProject(a,b),right=await mergeProject(b,a)
  assert.deepEqual(left.result,right.result)
  assert.equal(left.newNodes,1);assert.equal(left.newEdges,1)
  const g=left.result
  assert.deepEqual(g.conflicts,['plan.yawn','plan'])
  assert.equal(g.nodes.find(n=>n.id==='source').sources.length,2)
  assert.notEqual(g.edges[0].to,g.edges[1].to)
  assert.equal((await companyLedger(g)).records.length,2)
  assert.equal(g.mutationAuthorized,false)
})
test('recomputes all indexes and ignores no trust flags',async()=>{
  for(const change of [p=>p.nodes.pop(),p=>p.files[0].text+=' ',p=>p.paymentAuthorized=true,p=>p.edges[0].relation='proves']){
    const p=await base();change(p)
    await assert.rejects(readProject(JSON.stringify(p),'demo'))
  }
  assert.equal(projectId('Yawn AI'),'yawn-ai')
  await assert.rejects(makeProject('different',[leaf()]))
  await assert.rejects(readProject(JSON.stringify(await base()),'second'))
  await assert.rejects(makeProject('demo',[{name:'plan.json',text:'{"nodes":[{"id":"a"}],"edges":[["a","b"]]}'}]))
  await assert.rejects(makeProject('demo',[{name:'plan.yawn',text:'{"nodes":[{"id":"a"},{"id":"a"}]}'}]))
})
test('private company snapshots with identical titles keep their own roots',async()=>{
  const sample=id=>({name:'private-note.yawn',text:JSON.stringify({scope:{company:id,project:'demo',visibility:'private'},
    handoff:{scope:id,authority:'context-only',schema:'yawn.lacuna/v1'},paymentAuthorized:false,mutationAuthorized:false,externalEffectsAuthorized:false})})
  assert.equal((await makeProject('demo',[sample('one')])).companyScope,'one')
  await assert.rejects(makeProject('demo',[sample('one'),sample('two')]))
})
test('bounded local ZIP with CRC, no script, storage path or truncated entry',async()=>{
  const archive=zip([['desk/plan.yawn',leaf().text],['note.md','A screen change'],['launch.js','never evaluated']])
  const r=await readFiles('demo',[new File([archive],'handoff.zip')])
  assert.equal(r.project.files.length,2)
  assert.deepEqual(r.skipped,['launch.js'])
  assert.ok(!JSON.stringify(r).includes('never evaluated'))
  for(const a of [archive.subarray(0,-1),zip([['bad.txt','No',true]]),zip([['../outside.md','No']]),
    zip([['a.JSON','{}'],['A.json','{}']]),zip([['big.txt','a'.repeat(267000)]])])await assert.rejects(unzip(a))
})
test('plain text only. Credentials, session data and non-text input stay out',async()=>{
  for(const [name,text] of [['x.txt','x\x00y'],['x.txt','api_key='+'q'.repeat(19)],['token.json','{"a":2}'],
    ['pair.json','{"sdp":"connection"}'],['dump.json','{"accounts":[]}'],['memo.txt','\u202efake.txt'],['shell.cmd','any']])
    await assert.rejects(makeProject('demo',[{name,text}]))
})
test('long UTF-8 notes survive ledger chunks and byte checks',async()=>{
  const text='⭐🚲'.repeat(8500),p=await makeProject('demo',[{name:'activity.txt',text}])
  const ledger=await companyLedger(p)
  assert.ok(ledger.records.every(r=>r.statement.length<=6200&&r.statement.isWellFormed()&&r.recordType==='OBSERVATION'))
  assert.equal(ledger.records.map(r=>r.statement).join(''),text)
  assert.equal(ledger.map,'demo')
})
function pair(hook=()=>{},canReceive=()=>true){
  let left,right
  const sent=[],states=[],copies=[]
  const relay=(m,to)=>{hook(m);sent.push(m);assert.ok(bytes(JSON.stringify({type:'project',event:m})).length<=8192)
    queueMicrotask(()=>{void to.receive(m)});return true}
  const props={changed:s=>states.push(s),deliver:p=>copies.push(p),canReceive}
  left=projectStream({...props,send:m=>relay(m,right)})
  right=projectStream({...props,send:m=>relay(m,left)})
  return {left,right,sent,states,copies,close(){left.close();right.close()}}
}
test('two reviews, metadata only until acceptance, paced transcription and a verified receipt',async t=>{
  const p=pair();t.after(p.close)
  const m=await makeProject('demo',[leaf(),{name:'evidence.md',text:'choice '.repeat(1900)}])
  await p.left.offer(m)
  assert.equal(p.sent.length,1);assert.doesNotMatch(JSON.stringify(p.sent),/\.md|plan|choice/)
  assert.equal(p.states.at(-1).phase,'ask')
  p.right.approve()
  for(let tries=0;tries<125&&!p.copies.length;tries++)await delay(20)
  assert.deepEqual(p.copies,[m]);assert.ok(p.sent.some(m=>m.kind==='checked'))
  assert.ok(p.sent.filter(m=>m.kind==='chunk').length>2)
})
test('decline, changed bytes, busy and abandoned sessions deliver no project',async t=>{
  for(const kind of ['declined','changed','closed','busy']){
    const p=pair(m=>{if(kind==='changed'&&m.kind==='chunk')m.payload='Q'+m.payload.slice(1)},()=>kind!=='busy')
    t.after(p.close)
    await p.left.offer(await base())
    if(kind==='declined')p.right.cancel()
    if(kind==='closed')p.left.close()
    p.right.approve();await delay(25)
    assert.equal(p.copies.length,0)
    assert.equal(p.sent.some(m=>m.kind==='checked'),false)
    if(kind!=='changed')assert.equal(p.sent.some(m=>m.kind==='chunk'),false)
    p.close()
  }
})
test('an unsolicited data packet cannot prompt or import',async t=>{
  const p=pair();t.after(p.close)
  await p.right.receive({kind:'chunk',id:crypto.randomUUID(),start:0,payload:'e30='})
  await p.right.receive({kind:'offer',id:crypto.randomUUID(),sha:'a'.repeat(64),project:'demo',length:1e7,count:1})
  assert.deepEqual(p.copies,[]);assert.deepEqual(p.states,[])
})
