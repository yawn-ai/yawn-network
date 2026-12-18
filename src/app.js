import {projectDesk} from './project-desk.js'
import {showFlow} from './flow.js'
import {Link} from './link.js'
import {Rendezvous} from './rendezvous.js'
import {mountLevel} from './level.js'
import {prepareFile, readTransfer} from './bridge.js'

const $ = id => document.getElementById(id)
const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const say = (id,text) => { $(id).textContent = text }
const show = (id,visible=true) => { $(id).hidden = !visible }
const pages=['welcome','setup','room']
let active
const diagram=showFlow($('signal'),$('motion'))
const dave=location.pathname==='/dave'
const projectsPage=['/company','/company.html'].includes(location.pathname)
const desk=projectDesk({download,notice:message=>{if($('projects').hidden)say('notice',message)}})
if(dave){
  document.title='Connect with Dave · Yawn Network'
  say('remote','Dave')
}

function page(name) {
  for(const id of pages) show(id,id===name)
  say('problem','')
  show('flow',name!=='room')
  $('flow').classList.toggle('small',name==='setup')
  diagram.set(name)
  say('route',name==='setup'?'Encrypted setup':'Direct connection')
}
function step(title,guide,status='') {
  say('title',title)
  say('guide',guide)
  say('status',status)
  for(const id of ['enter','verify','keyout','files']) show(id,false)
  $('title').focus({preventScroll:true})
}
function end(reason='Disconnected. Start a new connection when you’re ready.') {
  const s=active
  active=null
  desk.clear()
  if(s){
    clearInterval(s.tick)
    clearTimeout(s.wait)
    s.game?.destroy()
    s.box?.close()
    s.peer.close()
  }
  $('thread').replaceChildren()
  for(const id of ['key','code','notice','filehint','preview-body','received-body','timer','preview-title','received-title','status'])say(id,'')
  for(const id of ['preview','received','keyout','verify'])show(id,false)
  for(const id of ['file','select','keyin','note','company'])$(id).value=''
  say('copyHint','')
  say('roundtrip','')
  $('handover').open=false
  $('export').onclick=null
  $('yes').disabled=false
  $('enter').querySelector('button').disabled=false
  if(!projectsPage&&location.pathname!=='/')history.replaceState(null,'','/')
  if(!projectsPage)document.title='Yawn Network · Pair two devices'
  say('remote','Peer')
  page('welcome')
  if(projectsPage)desk.offline()
  say('problem',reason)
}
function download(name,text) {
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.download=name
  a.href=url
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),15000)
}
function countdown(s,ms) {
  const until=Date.now()+ms
  const tick=()=>{
    if(active!==s)return
    const left=Math.ceil((until-Date.now())/1000)
    if(left<=0){end('The invitation expired. Start a fresh connection.');return}
    say('timer','Expires in '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'))
  }
  clearInterval(s.tick)
  s.tick=setInterval(tick,1000)
  tick()
}
function session(host) {
  const s={host,ready:false,mine:false,theirs:false,unread:0}
  active=s
  s.peer=new Link({
    onEnd(reason){if(active===s)end(reason)},
    onCheck(code) {
      if(active!==s)return
      s.checked=true
      s.box?.close()
      s.box=null
      s.output=null
      clearTimeout(s.wait)
      $('export').onclick=null
      say('key','')
      $('keyin').value=''
      diagram.set('check')
      say('route','Compare both screens')
      say('stage','Confirm · 2 of 2')
      step('Do the codes match?', 'Compare all four groups on both screens in person. If anything differs, disconnect and start over.')
      say('code',code)
      show('verify')
    },
    onReady(){
      if(active!==s)return
      clearInterval(s.tick)
      s.ready=true
      say('timer','')
      say('code','')
      page('room')
      desk.room()
      view(projectsPage?'projects':'notes')
      renderGame(s)
      $('connected').focus()
      s.challenge=crypto.randomUUID()
      say('roundtrip','Testing both directions…')
      void send(s,{type:'ping',value:s.challenge})
    },
    onMessage(value){if(active===s&&s.ready)receive(s,value)}
  })
  desk.setup()
  page('setup')
  say('stage','Pair · 1 of 2')
  return s
}
const retry='Setup couldn’t finish. Check that both tabs are online and on the same trusted network, then start again.'
function waitDirect(s){
  if(active!==s||s.checked)return
  step('Finding the other device…','Keep both tabs open on the same network. Guest Wi-Fi may isolate devices.')
  s.wait=setTimeout(()=>{if(active===s&&!s.checked)end(retry)},35000)
}
async function start(manual=false) {
  const s=session(true)
  try {
    step('Preparing your invitation…','Keep this tab open.')
    const offer=await s.peer.invite()
    if(active!==s)return
    if(manual){fileStep(s,offer);return}
    s.box=new Rendezvous()
    await s.box.put('offer',offer)
    if(active!==s)return
    countdown(s,300000)
    step('Open '+location.host+'/join','On the other device, type the key below. Spaces and dashes are optional.','Waiting for the other device…')
    say('key',s.box.code.replaceAll('-',' '))
    show('keyout')
    let failures=0
    while(active===s&&!s.checked){
      await new Promise(resolve=>setTimeout(resolve,1800))
      if(active!==s||s.checked)return
      let reply
      try{reply=await s.box.get('answer');failures=0}catch{
        if(++failures>=3)throw Error()
        continue
      }
      if(reply){
        waitDirect(s)
        await s.peer.accept(reply)
        return
      }
    }
  } catch { if(active===s) end(retry) }
}
function join(manual=false) {
  const s=session(false)
  if(manual){fileStep(s);return}
  if(dave)step('Connect with Dave','Enter the private key Dave gave you in person. This address alone cannot confirm his identity. Check the four groups on Dave’s screen before approving.')
  else step('Enter the pairing key','On the first device, open '+location.host+'/start. Type the key you see there.')
  show('enter')
  $('keyin').focus()
}
$('enter').onsubmit=async event=>{
  event.preventDefault()
  const s=active
  if(!s||s.host||s.busy)return
  try{s.box=new Rendezvous($('keyin').value)}catch{
    say('status','Check the 26 characters on the first screen. You can leave out spaces and dashes.')
    return
  }
  s.busy=true
  const button=$('enter').querySelector('button')
  button.disabled=true
  say('status','Looking up the encrypted invitation…')
  try {
    const offer=await s.box.get('offer')
    if(active!==s)return
    if(!offer){
      s.box.close()
      s.box=null
      say('status','No invitation found. Check the key or start again on the first screen.')
      s.busy=button.disabled=false
      return
    }
    $('keyin').value=''
    countdown(s,300000)
    step('Joining…','Preparing a private reply.')
    const reply=await s.peer.reply(offer)
    if(active!==s)return
    await s.box.put('answer',reply)
    waitDirect(s)
  }catch{if(active===s)end(retry)}
}

function fileStep(s,output) {
  countdown(s,600000)
  step(s.host?'Save an invitation':output?'Return the reply':'Open an invitation',
    s.host?'Take this file privately to the other browser. Open the reply here.':output?'Take this reply back to the first device. Keep this tab open.':'Choose a new Yawn Network invitation from your other device.')
  show('files')
  const kind=s.host?'invitation':'reply'
  show('export',!!output)
  if(output){
    say('export','Save '+kind)
    $('export').onclick=()=>download('network-'+kind+'.txt',output)
  }
  say('filelabel',s.host?'Open reply file':'Open invitation file')
  show('filelabel',s.host||!output)
  show('file',s.host||!output)
}
$('file').onchange=async()=>{
  const s=active, file=$('file').files[0]
  if(!file||!s||s.busy)return
  $('file').value=''
  s.busy=true
  try {
    if(file.size>32768)throw Error()
    const text=await file.text()
    if(active!==s)return
    if(s.host){waitDirect(s);await s.peer.accept(text)}
    else{
      const reply=await s.peer.reply(text)
      if(active===s)fileStep(s,reply)
    }
  }catch{if(active===s)end('Use a new network invitation and its matching reply.')}
}

function view(name){
  for(const button of document.querySelectorAll('[data-view]')){
    const selected=name===button.dataset.view
    button.setAttribute('aria-pressed',String(selected))
    show(button.dataset.view,selected)
  }
  say('notice','')
}
async function send(s,msg){
  if(!s?.ready||active!==s)return false
  try{await s.peer.send(msg);return active===s}
  catch{if(active===s)end('Delivery failed. Start a new connection.');return false}
}
function append(text,mine=false){
  const p=document.createElement('p'),who=document.createElement('b')
  if(mine)p.className='mine'
  who.textContent=mine?'You':'Other device'
  p.append(who,document.createTextNode(text))
  $('thread').append(p)
  if($('thread').childElementCount>32)$('thread').firstChild.remove()
  $('thread').scrollTop=$('thread').scrollHeight
}
$('message').onsubmit=async e=>{
  e.preventDefault()
  const text=$('note').value.trim()
  if(!text||text.length>900)return
  $('note').value=''
  if(await send(active,{type:'note',text}))append(text,true)
}
function preview(s,p){
  s.preview=p.payload
  say('preview-title',p.title)
  say('preview-body',p.preview)
  show('preview')
}
$('review').onclick=()=>{
  const s=active
  if(!s?.ready)return
  $('select').value=''
  s.preview=null
  show('preview',false)
  say('filehint','')
  try{
    const p=prepareFile($('company').value.trim())
    if(!p.title.startsWith('Company '))throw Error()
    preview(s,p)
    $('company').value=''
  }catch{say('filehint','Paste a fresh invitation or reply from your local Company app.')}
}
$('copyCompany').onclick=async()=>{
  const current=active?.received
  if(!current?.title.startsWith('Company '))return
  try{
    await navigator.clipboard.writeText(current.text)
    if(active?.received===current)say('copyHint','Paste into Company on this device, then clear your clipboard. Compare the separate Company codes.')
  }catch{say('copyHint','Clipboard unavailable. You can use Save received file instead.')}
}
$('select').onchange=async()=>{
  const s=active,file=$('select').files[0]
  if(!s?.ready)return
  s.preview=null
  show('preview',false)
  say('filehint','')
  if(!file)return
  try{
    if(file.size>32768)throw Error()
    const text=await file.text()
    if(active!==s||file!==$('select').files[0])return
    preview(s,prepareFile(text))
  }catch{if(active===s)say('filehint','Choose a supported Nestheads scene or a Company pairing file.')}
}
$('sendfile').onclick=async()=>{
  const s=active
  if(!s?.preview)return
  const file=s.preview
  s.preview=null
  show('preview',false)
  $('select').value=''
  if(await send(s,{type:'file',file}))say('filehint','Sent to the paired device.')
}
$('save').onclick=()=>{
  const received=active?.received
  if(received)download(received.filename,received.text)
}
function receive(s,m){
  if(!s.bucket||performance.now()-s.bucket.time>1000)s.bucket={time:performance.now(),count:0}
  if(++s.bucket.count>45){end('The other device sent too many events.');return}
  if(Object.keys(m).length!==2)return
  if(m.type==='ping'&&typeof m.value==='string'&&/^[a-f0-9-]{36}$/.test(m.value)&&!s.replied){
    s.replied=true
    void send(s,{type:'pong',value:m.value})
  }else if(m.type==='pong'&&s.challenge&&m.value===s.challenge){
    s.challenge=null
    say('roundtrip','Two-way link verified.')
    desk.connect(event=>send(s,{type:'project',event}))
  }else if(m.type==='project'&&s.replied&&!s.challenge){
    desk.receive(m.event)
  }else if(m.type==='note'&&typeof m.text==='string'&&m.text.length<=900){
    append(m.text)
    if($('notes').hidden)say('notice','New note from the other device.')
  }else if(m.type==='file'){
    try{
      s.received=readTransfer(m.file)
      say('received-title','Received · '+s.received.title)
      say('received-body',s.received.preview)
      show('copyCompany',s.received.title.startsWith('Company '))
      say('copyHint','')
      show('received')
      say('notice','New file preview in Scene & Company.')
    }catch{say('notice','Unsupported file refused.')}
  }else if(m.type==='play'&&typeof m.join==='boolean'){
    s.theirs=m.join
    renderGame(s)
    say('notice',m.join?'The other player joined Lantern Trail.':'The other player left Lantern Trail.')
  }else if(m.type==='move')s.game?.receive(m.event)
}
function renderGame(s){
  if(!s.mine||!s.theirs){
    s.game?.destroy()
    s.game=null
  }else if(!s.game){
    s.game=mountLevel($('level'),{host:s.host,send:event=>{void send(s,{type:'move',event})}})
  }
  $('play').querySelector('h2').hidden=!!s.game
  say('game',s.mine?'Leave trail':'Join the trail')
  say('playguide',s.game?'Light each flower together.':s.mine?'Waiting for the other player to join.':'Two fireflies, five flowers. Both players need to join. Only movement and flower progress travel between you.')
}
$('game').onclick=()=>{
  const s=active
  if(!s?.ready)return
  s.mine=!s.mine
  void send(s,{type:'play',join:s.mine})
  renderGame(s)
}
for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>view(button.dataset.view)
for(const button of document.querySelectorAll('.cancel'))button.onclick=()=>end()
$('yes').onclick=()=>{
  if(!active?.checked)return
  $('yes').disabled=true
  say('status','Waiting for approval on the other device…')
  active.peer.approve()
}
$('help').onclick=()=>document.querySelector('dialog').showModal()
$('done').onclick=()=>document.querySelector('dialog').close()
function offline(){
  show('manual',false)
  const [first,second]=document.querySelectorAll('.choices a')
  first.firstElementChild.textContent='Create invitation'
  second.firstElementChild.textContent='Open invitation'
  sayOffline()
  first.onclick=e=>{e.preventDefault();void start(true)}
  second.onclick=e=>{e.preventDefault();join(true)}
}
function sayOffline(){
  document.querySelector('#welcome .hint').textContent='Offline mode · Exchange two files privately. Reload to reset.'
}
$('faq').onclick=()=>$('questions').showModal()
$('closefaq').onclick=()=>$('questions').close()
$('manual').onclick=offline
window.addEventListener('pagehide',()=>{if(active)end('');else desk.clear()})
if(projectsPage){
  document.body.classList.add('local-project')
  desk.offline()
  const [first,second]=document.querySelectorAll('.choices a')
  first.onclick=e=>{e.preventDefault();void start()}
  second.onclick=e=>{e.preventDefault();join()}
}
if(local)offline()
else if(location.pathname==='/start')void start()
else if(location.pathname==='/join'||dave)join()
