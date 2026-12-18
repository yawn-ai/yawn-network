// SPDX-License-Identifier: MIT
import {Link} from './link.js'
import {Rendezvous} from './rendezvous.js'
import {pictureFolder} from './picture.js'
import {pictureStream,checkFiles} from './picture-wire.js'

const $=id=>document.getElementById(id)
const say=(id,text)=>{$(id).textContent=text}
const home=$('title').textContent, help=$('guide').textContent
const pieces=['welcome','invite','enter','check','pick','batch','progress','done']
const size=n=>n===0?'0 KiB':n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.max(1,Math.ceil(n/1024))+' KiB'
const number=n=>n.toLocaleString()+' picture'+(n===1?'':'s')
const retry='Could not connect. Use the same trusted network and keep both tabs open. Try a fresh key.'
let session=null
function notice(message='',error=false){
  $('status').classList.toggle('error',error)
  say('status',message)
}
function page(show,title,guide,label){
  for(const id of pieces)$(id).hidden=id!==show
  $('art').hidden=!['welcome','done'].includes(show)
  $('disconnect').hidden=show==='welcome'
  say('title',title);say('guide',guide);say('label',label);notice()
  $('title').focus({preventScroll:true})
}
function clearSecrets(){
  for(const id of ['timer','compare','key'])say(id,'')
  $('input').value=''
}
function close(message='',error=false){
  const old=session
  session=null
  clearInterval(old?.timer)
  old?.box?.close()
  old?.stream?.close()
  old?.link?.close()
  clearSecrets()
  $('selection').value=''
  $('approve').disabled=false
  $('allow').disabled=false
  $('enter').querySelector('button').disabled=false
  $('bar').value=0
  say('batchInfo','');say('meter','')
  page('welcome',home,help,'Device to device')
  notice(message,error)
}
function prompt(s){
  if(session!==s||!s.ready)return
  $('selection').value=''
  $('browse').disabled=false
  $('offer').hidden=true
  $('allow').disabled=false
  s.busy=false
  if(s.receiver){
    page('wait','Waiting for pictures','Choose pictures on the other device. You’ll approve the batch and choose where to save it here.','Connected')
  }else{
    page('pick','Choose pictures','On iPhone, choose Browse or Choose Files, then On My iPhone. Start with two or three ordinary pictures.','Connected')
  }
}
function display(s,v){
  if(session!==s)return
  const {stage,count,saved,bytes,total}=v
  if(stage==='pending'){
    s.busy=true
    page('wait','Waiting for approval','The computer needs to accept '+number(count)+' ('+size(total)+'). Keep this tab open.','Offer sent')
  }else if(stage==='review'){
    s.busy=true
    $('allow').disabled=false
    say('batchInfo',number(count)+' · '+size(total))
    page('batch','Save these pictures?','Choose a dedicated local folder called Yawn Inbox outside cloud storage. Only accept files from the device you just verified.','Ready to receive')
  }else if(stage==='complete'){
    $('selection').value=''
    s.busy=false
    $('again').hidden=s.receiver
    page('done',number(count)+' verified',s.receiver?
      'The copies are in a new batch folder inside Yawn Inbox. Your originals are unchanged. You can receive another batch while this tab stays open.':
      'The computer saved and checked each copy. Keep your originals until you confirm the pictures in their destination.','Transfer complete')
    s.last=count
  }else{
    if($('progress').hidden)page('progress',s.receiver?'Saving pictures':'Sending pictures','Leave both screens awake and on this page. Each copy is checked after saving.','Connected')
    $('bar').value=Math.floor(100*bytes/total)
    say('meter',saved+' of '+count+' verified · '+size(bytes||0)+' of '+size(total))
  }
}
function begin(receiver){
  const s=session={receiver,ready:false,checking:false,busy:false}
  s.link=new Link({
    onEnd(){
      if(session!==s)return
      if(s.last&&!s.busy)close(number(s.last)+' verified in the last batch. Disconnected.')
      else close(s.busy?'Connection ended. Check the folder for completed copies before trying again.':retry,true)
    },
    onCheck(code){
      if(session!==s)return
      s.checking=true;clearSecrets()
      s.box?.close();s.box=null
      say('compare',code)
      page('check','Compare both screens','Read every group on the other device. Approve on both screens only if all four groups match.','Confirm connection')
    },
    onReady(){
      if(session!==s)return
      clearSecrets();clearInterval(s.timer)
      s.ready=true
      s.stream=pictureStream({receiver,send:msg=>s.link.send(msg),display:v=>display(s,v),
        disconnect:count=>{
          if(session===s)close('Transfer stopped. '+number(count)+' verified in this batch. Check the folder and use supported images only.',true)
        }})
      prompt(s)
    },
    onMessage(v){if(session===s&&s.ready)s.stream.receive(v)}
  })
  const until=Date.now()+300000
  s.timer=setInterval(()=>{
    if(session!==s)return
    const time=Math.ceil((until-Date.now())/1000)
    if(time<=0){close('The key expired. Start a fresh connection.',true);return}
    if(!s.checking)say('timer','Key expires in '+Math.floor(time/60)+':'+String(time%60).padStart(2,'0'))
  },1000)
  return s
}
async function poll(s,kind){
  let failed=0
  while(session===s&&!s.checking){
    try{
      const result=await s.box.get(kind)
      if(result)return result
      failed=0
    }catch{if(++failed>=3)throw Error()}
    await new Promise(resolve=>setTimeout(resolve,1500))
  }
}
$('receiver').onclick=async()=>{
  if(session)return
  if(!window.showDirectoryPicker||!window.isSecureContext){
    notice('Receive on a computer using current Chrome or Edge with local folder access.',true)
    return
  }
  const s=begin(true)
  page('wait','Preparing a key','Keep this tab open.','Connect')
  try{
    const offer=await s.link.invite()
    if(session!==s)return
    s.box=new Rendezvous()
    await s.box.put('offer',offer)
    if(session!==s)return
    say('key',s.box.code.replaceAll('-',' '))
    page('invite','Connect your phone','Open the address below in Safari. Choose Send from phone and type this temporary key there. Keep the key private.','Connect')
    const reply=await poll(s,'answer')
    if(session===s&&reply){
      clearSecrets()
      page('wait','Joining devices','Waiting for a direct connection.','Connect')
      await s.link.accept(reply)
    }
  }catch{if(session===s)close(retry,true)}
}
$('sender').onclick=()=>{
  if(session)return
  page('enter','Connect to your computer','Choose Receive on computer in the other browser. Type its temporary key here. Spaces and dashes are optional.','Connect')
  $('input').focus()
}
$('enter').onsubmit=async e=>{
  e.preventDefault()
  if(session)return
  let box
  try {box=new Rendezvous($('input').value)} catch{notice('Enter all 26 characters from the other screen.',true);return}
  clearSecrets()
  const s=begin(false)
  s.box=box
  page('wait','Joining devices','Keep both tabs open. If you entered a different key, disconnect and try again.','Connect')
  try{
    const offer=await poll(s,'offer')
    if(!offer||session!==s)return
    const reply=await s.link.reply(offer)
    if(session===s)await s.box.put('answer',reply)
  }catch{if(session===s)close(retry,true)}
}
$('approve').onclick=()=>{
  if(!session?.checking||session.ready)return
  $('approve').disabled=true
  notice('Waiting for approval on the other screen.')
  session.link.approve()
}
$('mismatch').onclick=()=>close('Connection cancelled. No files transferred.')
$('disconnect').onclick=()=>close('Disconnected. Completed copies stay in their folder.')
$('finish').onclick=()=>close('Finished. Your copies stay on the computer.')
$('again').onclick=()=>{if(session?.ready&&!session.busy&&!session.receiver)prompt(session)}
$('browse').onclick=()=>{if(session?.ready&&!session.busy&&!session.receiver)$('selection').click()}
$('selection').onchange=()=>{
  $('offer').hidden=true
  if(!$('selection').files.length){notice();return}
  try{
    const {files,total}=checkFiles($('selection').files)
    say('offer','Offer '+number(files.length))
    $('offer').hidden=false
    notice(number(files.length)+' selected · '+size(total))
  }catch{
    $('selection').value=''
    notice('Choose a smaller batch of original JPEG, PNG, WebP or GIF files.',true)
  }
}
$('offer').onclick=async()=>{
  const s=session
  if(!s?.ready||s.busy||s.receiver)return
  try{await s.stream.offer($('selection').files)}
  catch{if(session===s)notice('Check the selection and try again.',true)}
}
$('allow').onclick=async()=>{
  const s=session
  if(!s?.ready||!s.busy||!s.receiver||$('allow').disabled)return
  $('allow').disabled=true
  try{
    const folder=await window.showDirectoryPicker({mode:'readwrite',id:'yawn-picture-inbox'})
    if(session!==s)return
    const store=await pictureFolder(folder)
    if(session===s)await s.stream.approve(store)
  }catch{
    if(session!==s)return
    $('allow').disabled=false
    notice('Choose a writable local folder named Yawn Inbox. No pictures have been requested.',true)
  }
}
window.addEventListener('pagehide',()=>close())
