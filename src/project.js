import {bytes,checkText,decode,digest,insist,maxBytes,maxEntries,unzip} from './project-zip.js'

export const projectFormat='yawn.network.project/v1'
export const contextSchema='yawn.network.company-context/v1'
export const limits={files:48,nodes:320,edges:768,wire:1536*1024}
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)
const names={company:'yawn-company',yawn:'yawn-ai','the-yawn-company':'yawn-company',
  'nest-heads':'nestheads','terminatrader':'termitrader',bmsb:'buy-me-some-bits',buymesomebits:'buy-me-some-bits'}
export function projectId(value){
  insist(typeof value==='string','Name the project first.')
  const key=value.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  insist(/^[a-z0-9][a-z0-9-]{0,63}$/.test(key),'Use a short project name, such as nestheads.')
  return Object.hasOwn(names,key)?names[key]:key
}
const validId=s=>typeof s==='string'&&/^[\w][\w.:/-]{0,149}$/.test(s)
const comparator=(a,b)=>a===b?0:a<b?-1:1
const short=(s,max=180)=>typeof s==='string'?s.trim().replace(/\s+/g,' ').slice(0,max):''
const json=text=>JSON.parse(text.replace(/^\ufeff/,''))
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':plain(v)?
  '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v)
function safeTree(value,depth=0,seen={n:0}){
  insist(depth<=26&&++seen.n<35000,'Project data is too deeply nested or complex.')
  if(!value||typeof value!=='object'){
    if(typeof value==='number')insist(Number.isFinite(value))
    return
  }
  for(const [k,x] of Object.entries(value)){
    insist(!['__proto__','constructor'].includes(k)&&k.length<=1024)
    safeTree(x,depth+1,seen)
  }
}
function assertScope(data,project){
  const hints=[data.project,data.scope?.project,data.map]
  if(data.type==='decision-graph'&&/^termina?trader\b/i.test(data.id)||/^yawn\.termitrader\./i.test(data.schema))hints.push('termitrader')
  if(data.format==='yawn.recovery.v1')hints.push('yawn-ai')
  const scoped=hints.filter(s=>typeof s==='string'&&s.trim()).map(projectId)
  insist(scoped.every(key=>key===project),'This file names a different project. Select the matching company before merging.')
  insist(!data.sdp&&!data.runtime&&!data.members&&!data.accounts&&!data.billing&&!data.sessions&&!data.knowledge&&
    !data.workOrders&&!data.workspace&&!data.modelKeys&&!/company[.-](backup|export|pair)/i.test(data.schema??data.format??''),
    'Use a scoped project file. Full workspace and pairing exports stay out of Projects.')
}
function parse(name,text,project){
  checkText(name,text)
  if(!/\.(yawn|json)$/i.test(name))return {}
  let data
  try{data=json(text)}catch{throw Error('A graph or JSON file is unreadable.')}
  insist(plain(data),'Use one JSON project object per file.')
  safeTree(data);assertScope(data,project)
  return data
}

function readMap(file,project){
  const data=parse(file.name,file.text,project)
  insist(data.format!==projectFormat,'Nested project packages are unsupported.')
  const graph=data.type==='decision-graph'?data.contract?.graph:data
  const nodes=graph?.nodes??data.records??data.requirements??[]
  let edges=graph?.edges??[]
  insist(Array.isArray(nodes)&&nodes.length<=limits.nodes&&Array.isArray(edges)&&edges.length<=limits.edges,'Use a smaller project graph.')
  const map=new Map()
  for(const item of nodes){
    const node=Array.isArray(item)?{id:item[0],label:item[1]}:item
    insist(plain(node)&&validId(node.id)&&!map.has(node.id),'A node ID is missing, repeated or unsupported.')
    map.set(node.id,node)
  }
  if(graph!==data&&graph?.nodes){
    edges=nodes.flatMap(n=>Array.isArray(n.args)?n.args.filter(input=>map.has(input)).map(from=>({from,relation:'informs',to:n.id})):[])
  }
  if(!map.size){
    const key='document:'+file.name.toLowerCase()
    map.set(key,{id:key,label:short(data.title)||file.name,kind:'document',digest:file.sha256})
  }
  // A new edge from another file cannot silently refer to an unrelated copy
  // of a node. Its endpoints must both be present in the same source.
  edges=edges.map(edge=>{
    const e=Array.isArray(edge)?{from:edge[0],to:edge[1],relation:edge[2]||'informs'}:edge
    insist(plain(e)&&map.has(e.from)&&map.has(e.to)&&typeof e.relation==='string'&&e.relation.length<=100&&e.relation.trim(),
      'A graph link is incomplete. Include both ends in the original file.')
    return {from:e.from,to:e.to,relation:e.relation}
  })
  const scope=data.scope?.visibility==='private'?data.scope?.company:null
  if(scope!==null)insist(typeof scope==='string'&&validId(scope)&&scope===data.handoff?.scope&&
    data.handoff?.authority==='context-only'&&data.handoff?.schema==='yawn.lacuna/v1'&&
    data.mutationAuthorized===false&&data.paymentAuthorized===false&&data.externalEffectsAuthorized===false,
    'Use a reviewed, context-only company handoff.')
  return {map,edges,scope,revision:short(String(data.revision??data.version??data.date??''),64)}
}
export async function makeProject(key,inputs){
  const project=projectId(key)
  insist(Array.isArray(inputs)&&inputs.length>0&&inputs.length<=limits.files*2,'Select a smaller set of files.')
  const unique=new Map()
  let total=0
  for(const input of inputs){
    insist(plain(input))
    const {name,text}=input
    checkText(name,text)
    const sha256=await digest(text)
    insist(input.sha256===undefined||input.sha256===sha256,'A source fingerprint changed.')
    if(unique.has(sha256))continue
    total+=bytes(text).length
    insist(total<=maxBytes&&unique.size<limits.files,'Choose up to 48 text files and 1 MiB of content.')
    unique.set(sha256,{name,sha256,text})
  }
  const files=[...unique.values()].sort((a,b)=>comparator(a.sha256,b.sha256))
  const scopes=new Set(),index=new Map(),paths=new Map(),nodes=[],links=new Map(),collisions=new Map()
  for(const file of files){
    const {map,edges,scope,revision}=readMap(file,project)
    if(scope)scopes.add(scope)
    insist(scopes.size<=1,'These belong to different company maps. Keep the workspaces separate.')
    const refs=new Map(),path=file.name.toLowerCase()
    if(paths.has(path))collisions.set('file:'+path,file.name)
    paths.set(path,file.sha256)
    for(const [id,o] of map){
      const sha=await digest(stable(o))
      const ref=await digest(stable([id,sha]))
      refs.set(id,ref)
      if(index.has(ref)){index.get(ref).sources.push(file.sha256);continue}
      if(nodes.some(n=>n.id===id))collisions.set('node:'+id,id)
      const title=short(o.title)||short(o.name)||short(o.label)||short(o.op)||id
      const n={id,ref,title,kind:short(o.kind||o.recordType,64)||'item',
        revision:short(String(o.revision??revision),64),sources:[file.sha256]}
      nodes.push(n);index.set(ref,n)
      insist(nodes.length<=limits.nodes,'This project has too many nodes.')
    }
    for(const e of edges){
      const edge={from:refs.get(e.from),relation:e.relation,to:refs.get(e.to)}
      const ref=stable(edge)
      if(!links.has(ref))links.set(ref,{...edge,sources:[]})
      if(!links.get(ref).sources.includes(file.sha256))links.get(ref).sources.push(file.sha256)
      insist(links.size<=limits.edges,'This project has too many links.')
    }
  }
  const result={format:projectFormat,project,visibility:'review-only',companyScope:[...scopes][0]??null,
    authority:'context-only',paymentAuthorized:false,mutationAuthorized:false,externalEffectsAuthorized:false,
    nodes,edges:[...links.values()],conflicts:[...collisions.values()],files}
  insist(bytes(JSON.stringify(result)).length<=limits.wire,'The combined graph is too large. Use a smaller selection.')
  return result
}
export async function readProject(text,project){
  insist(typeof text==='string'&&bytes(text).length<=limits.wire)
  const value=json(text)
  insist(value?.format===projectFormat&&value.project===projectId(project),'This transfer is for another project.')
  const model=await makeProject(project,value.files)
  // Recompute, never trust claimed nodes, conflict flags, privileges or checksums.
  insist(JSON.stringify(model)===JSON.stringify(value),'The exported project index did not match its sources.')
  return model
}
export async function readFiles(key,items){
  const project=projectId(key),files=[],skipped=[]
  insist(items.length&&items.length<=limits.files,'Choose up to 48 files.')
  let total=0
  for(const file of items){
    total+=file.size
    insist(total<=2*maxBytes,'Select up to 2 MiB at once.')
    const raw=new Uint8Array(await file.arrayBuffer())
    insist(raw.length===file.size)
    if(/\.zip$/i.test(file.name)){
      const result=await unzip(raw)
      files.push(...result.files);skipped.push(...result.skipped)
    }else{
      const text=decode(raw)
      if(/\.(json|yawn)$/i.test(file.name)&&json(text)?.format===projectFormat){
        const imported=await readProject(text,project);files.push(...imported.files)
      }else files.push({name:file.name,text})
    }
    insist(files.length<=maxEntries,'Too many files for a single review.')
  }
  return {project:await makeProject(project,files),skipped}
}
export async function mergeProject(current,incoming){
  insist(!current||current.project===incoming.project,'Keep different projects separate.')
  const before=current?.files??[]
  const result=await makeProject(incoming.project,[...before,...incoming.files])
  const known=new Set(before.map(f=>f.sha256)),added=incoming.files.filter(f=>!known.has(f.sha256)).length
  return {result,added,duplicates:incoming.files.length-added,newNodes:result.nodes.length-(current?.nodes?.length??0),
    newEdges:result.edges.length-(current?.edges?.length??0)}
}

// The company importer's ledger is a reading copy. Every record lands as
// unassessed context. The .yawn file preserves complete text and graph links.
export async function companyLedger(p){
  const project=await readProject(JSON.stringify(p),p.project)
  const records=[]
  for(const file of project.files){
    const {map,edges}=readMap(file,project.project)
    const title=file.name.split('/').at(-1).slice(0,160)
    const links=project.nodes.filter(n=>n.sources.includes(file.sha256)).map(n=>n.id)
    const parts=[]
    for(let pos=0;pos<file.text.length;){
      let end=Math.min(file.text.length,pos+6200)
      if(end<file.text.length&&/[\ud800-\udbff]/.test(file.text[end-1]))end--
      parts.push(file.text.slice(pos,end));pos=end
    }
    for(const [i,statement] of parts.entries()){
      records.push({id:'network-'+file.sha256+'-'+(i+1),recordType:'OBSERVATION',
        title:title+(parts.length>1?' · '+(i+1)+' of '+parts.length:''),statement,
        source:'Yawn Network / '+project.project+' / '+file.name+' / SHA-256 '+file.sha256,
        notes:'Unassessed context. No permission transferred. '+map.size+' items and '+edges.length+' links. '+
          'Keep competing versions for review. '+links.join(', ').slice(0,2700)})
    }
  }
  return {schema:contextSchema,map:project.project,companyScope:project.companyScope,
    authority:'context-only',sourceSha256:await digest(JSON.stringify(project)),records}
}
