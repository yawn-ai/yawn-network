import {projectId,readFiles,makeProject,mergeProject,companyLedger} from './project.js'
import {projectStream} from './project-wire.js'
import {bytes,insist} from './project-zip.js'

const el=id=>document.getElementById(id)
const show=(id,on=true)=>{el(id).hidden=!on}
const say=(id,text)=>{el(id).textContent=text}
const make=(tag,text='')=>{const e=document.createElement(tag);e.textContent=text;return e}
const size=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KiB'
const words=(n,s)=>n+' '+s+(n===1?'':'s')
const publicIds=['nestheads','termitrader','yawn-ai','yawn-media','yawn-network','yawn-company','company','longevity','buy-me-some-bits']
const errors=new Set(['SyntaxError','RangeError','TypeError','DOMException'])
const explanation=e=>errors.has(e.name)?'The selection could not be read. Choose original, unencrypted UTF-8 files.':e.message
export function projectDesk({download,notice}){
  let current=null,pending=null,ready=null,wire=null,phase='idle',seq=0,sending=false,busy=false
  const pane=el('projects'),input=el('project-key'),consent=el('consent-send')
  const anchor=location.hash.slice(1)
  if(publicIds.includes(anchor))input.value=projectId(anchor)
  const status=text=>say('project-status',text)
  function refresh(){
    const locked=phase!=='idle'||busy||sending
    input.disabled=!!(current||pending||locked)
    el('choose-project').disabled=!!pending||locked
    el('offer-project').disabled=!(current&&wire&&consent.checked&&!pending&&!locked)
    el('merge').disabled=!ready||(!el('conflict-box').hidden&&!el('allow-both').checked)||locked
    el('clear-project').disabled=locked
    show('clear-project',!!current||!!pending)
    show('project-send',!!current&&!!wire&&!pending&&phase==='idle')
    show('project-review',!!pending)
    show('project-current',!!current)
  }
  function row(f,select=false){
    const node=make('div'),details=make('details'),name=make('summary',f.name)
    node.className='record'
    if(select){
      const label=make('label'),box=make('input')
      box.type='checkbox';box.checked=true;box.value=f.sha256
      box.setAttribute('aria-label','Include '+f.name)
      box.onchange=compare
      label.append(box);node.append(label)
    }
    name.append(make('small',size(bytes(f.text).length)+' · '+f.sha256.slice(0,12)))
    const code=make('pre')
    details.ontoggle=()=>{code.textContent=details.open?'SHA-256 '+f.sha256+'\n\n'+f.text:''}
    details.append(name,code);node.append(details)
    return node
  }
  function render(){
    const count=el('project-totals'),files=el('current-files'),list=el('map-overview')
    for(const n of [count,files,list])n.replaceChildren()
    consent.checked=false
    if(current){
      for(const [value,title] of [[current.files.length,'Files'],[current.nodes.length,'Nodes'],[current.edges.length,'Links']]){
        const stat=make('span')
        stat.append(make('b',String(value)),document.createTextNode(title));count.append(stat)
      }
      for(const f of current.files)files.append(row(f))
      const graph=make('details')
      graph.append(make('summary',current.conflicts.length?'Map · competing versions kept':'Trace the map'))
      const index=new Map(current.nodes.map(n=>[n.ref,n.title]))
      for(const n of current.nodes){
        const line=make('p')
        line.append(make('strong',n.title),document.createTextNode(' · '+(n.revision||n.kind)+' · '+n.sources.map(h=>h.slice(0,9)).join(', ')))
        for(const edge of current.edges.filter(e=>e.from===n.ref)){
          line.append(make('br'),document.createTextNode('↳ '+edge.relation+' → '+index.get(edge.to)))
        }
        graph.append(line)
      }
      list.append(graph)
    }
    refresh()
  }
  async function compare(){
    const id=++seq
    ready=null;el('allow-both').checked=false
    show('conflict-box',false);refresh()
    const selected=new Set([...el('incoming-files').querySelectorAll('input:checked')].map(n=>n.value))
    if(!selected.size){say('changes','Choose at least one source.');return}
    try{
      const draft=await makeProject(input.value,pending.files.filter(f=>selected.has(f.sha256)))
      const result=await mergeProject(current,draft)
      if(id!==seq)return
      const {added,duplicates,newNodes,newEdges}=result
      say('changes','Adds '+words(added,'file')+', '+words(newNodes,'node')+' and '+words(newEdges,'link')+
        '. '+(duplicates===1?'1 exact copy':duplicates+' exact copies')+' skipped. Expand a file to read it.')
      const conflicts=result.result.conflicts
      show('conflict-box',conflicts.length>0&&added>0)
      say('conflict-list',conflicts.slice(0,8).join(' · ')+(conflicts.length>8?' and '+(conflicts.length-8)+' more':''))
      say('merge',!added?'Keep existing copy':current?'Merge selected files':'Keep selected files')
      ready=result
    }catch(e){if(id===seq)say('changes',explanation(e))}finally{if(id===seq)refresh()}
  }
  function review(p,skipped=[],peer=false){
    status('')
    if(!input.value.trim())input.value=p.project
    insist(projectId(input.value)===p.project,'Select the same project on both devices.')
    pending=p;consent.checked=false
    el('incoming-files').replaceChildren(...p.files.map(f=>row(f,true)))
    say('skip-list',skipped.length?'Left out · '+skipped.join(' · '):'')
    say('project-before',peer?'From the other device':'Review your files')
    void compare()
    if(!pane.hidden)el('project-before').focus()
  }
  function discard(){
    seq++;pending=null;ready=null;busy=false
    el('incoming-files').replaceChildren()
    el('add-project').value=''
    for(const id of ['skip-list','conflict-list','changes'])say(id,'')
    el('allow-both').checked=false
    status('');refresh()
  }
  function clear(){
    discard();current=null;input.value='';render()
    say('wire-status','');show('transfer',false)
  }
  el('clear-project').onclick=clear
  el('reject').onclick=()=>{discard();status('Selection discarded.')}
  el('allow-both').onchange=refresh
  el('choose-project').onclick=()=>{
    try{input.value=projectId(input.value);el('add-project').click()}
    catch(e){status(explanation(e));input.focus()}
  }
  el('add-project').onchange=async()=>{
    const id=++seq,items=[...el('add-project').files]
    el('add-project').value=''
    if(!items.length||busy||pending||phase!=='idle')return
    busy=true;refresh();status('Checking files on this device…')
    try{
      const result=await readFiles(input.value,items)
      if(seq!==id)return
      busy=false;status('');review(result.project,result.skipped)
    }catch(e){if(seq===id){busy=false;status(explanation(e));refresh()}}
  }
  el('merge').onclick=()=>{
    if(!ready||el('merge').disabled)return
    current=ready.result
    const added=ready.added
    discard();render()
    status(added?words(added,'file')+' added to this tab. Save a copy before leaving.':'Already included. Your project is unchanged.')
  }
  el('save-project').onclick=()=>{if(current)download(current.project+'.yawn',JSON.stringify(current))}
  el('save-ledger').onclick=async()=>{
    const snapshot=current
    try{
      const ledger=await companyLedger(snapshot)
      if(current===snapshot)download(snapshot.project+'-company-review.json',JSON.stringify(ledger,null,2))
    }catch{if(snapshot===current)status('Could not prepare a Company copy. Check the original files.')}
  }
  consent.onchange=refresh
  el('offer-project').onclick=async()=>{
    if(!wire||!current||!consent.checked||pending||phase!=='idle'||sending)return
    const w=wire
    consent.checked=false;sending=true;status('');refresh()
    try{await w.offer(current)}catch{if(wire===w)status('Finish the previous review.')}
    finally{if(wire===w){sending=false;refresh()}}
  }
  el('allow-transfer').onclick=()=>wire?.approve()
  el('decline-transfer').onclick=()=>wire?.cancel()
  function changed(event){
    phase=event.phase
    const asking=phase==='ask',flow=['sending','receiving'].includes(phase)
    show('transfer',!!event.message||phase!=='idle')
    show('allow-transfer',asking)
    show('decline-transfer',phase!=='idle')
    say('decline-transfer',asking?'Decline':'Cancel transfer')
    show('wire-progress',flow)
    el('wire-progress').value=Math.round((event.progress??0)*100)
    const message=event.message??(asking?'Offer for '+event.project+' · '+words(event.count,'file')+' · '+
      size(event.length)+' · '+event.sha.slice(0,12)+'. Nothing has been added.':
        phase==='preparing'?'Preparing your offer…':phase==='pending'?'Waiting for the other person to approve · '+event.sha.slice(0,12):
        phase==='sending'?'Sending to the verified browser…':'Verifying the incoming copy…')
    say('wire-status',message)
    if(asking||event.message)notice(asking?'New file offer. Open Projects to review.':event.message)
    refresh()
  }
  refresh()
  return {
    offline(){el('welcome').after(pane);pane.hidden=false},
    setup(){pane.hidden=true},
    room(){el('notice').before(pane);say('local-label','Two devices · Private review')},
    connect(send){
      if(wire)return
      wire=projectStream({send,changed,
        canReceive:key=>{
          if(pending||busy||sending)return false
          try{return !input.value.trim()||projectId(input.value)===key}catch{return false}
        },
        deliver(p){review(p,[],true)}
      })
      refresh()
    },
    receive(event){if(wire)void wire.receive(event)},
    clear(){wire?.close();wire=null;phase='idle';sending=false;clear();pane.hidden=true;say('local-label','On this device')},
    hasDraft(){return !!current||!!pending}
  }
}
