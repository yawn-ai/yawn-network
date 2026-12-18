// Read only small, local, unencrypted text files. No filesystem extraction,
// executable content, nested archives, or server-side decompression.
export const maxBytes=1024*1024
export const maxEntries=72
export const maxText=256*1024
export const bytes=s=>new TextEncoder().encode(s)
export const decode=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)
export const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  typeof value==='string'?bytes(value):value)),n=>n.toString(16).padStart(2,'0')).join('')
export function insist(ok,why='This file could not be verified.'){if(!ok)throw Error(why)}
export function fileName(s){
  insist(typeof s==='string'&&s.length<=180&&s===s.normalize('NFC')&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\\:%"<>|*?]/u.test(s)&&
    s.split('/').every(t=>t.trim()===t&&t.length>0&&!/^[.]|[.]$/.test(t)&&
      !/^(aux|con|prn|nul|com\d|lpt\d)(\.|$)/i.test(t)), 'Unsupported or unsafe filename.')
  return s
}
export const supported=s=>/\.(md|txt|json|yawn)$/i.test(s)
const riskyName=/(^|[_. /-])(secret(s)?|key(s)?|auth|credentials?|passwords?|token(s)?|sessions?|cookies?|wallet|private.key|backup|recovery.codes?|env|id_rsa)([_. /-]|$)/i
const riskyText=/(?:-----BEGIN .{0,30}PRIVATE KEY|(?:^|[\s"'])(?:sk[-_](?:live_|test_|proj-)?|gh[opusra]_|github_pat_|AKIA|xox[baprs]-|whsec_|eyJ[A-Za-z0-9_-]+\.eyJ)[A-Za-z0-9_.-]{12,}|(?:^|[\s"'])bearer\s+\S{12,}|(?:https?|postgres(?:ql)?):\/\/[^/\s:@]+:[^/\s@]+@|["']?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|client[_-]?secret|private[_-]?key|cookie|authorization)["']?\s*[:=]\s*["']?[^\s"',}]{6,}|a=ice-(?:pwd|ufrag):|["']sdp["']\s*:|[a-z]:\\{1,2}(?:users|windows)\\|\/(?:Users|home)\/[^/]+\/)/im
export function checkText(name,text){
  fileName(name)
  insist(supported(name)&&!riskyName.test(name),'Remove private files or unsupported formats.')
  insist(typeof text==='string'&&text.trim()&&text.isWellFormed()&&bytes(text).length<=maxText&&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text),
    'Choose readable UTF-8 text, up to 256 KiB per file.')
  insist(!riskyText.test(text),'Possible private credentials, home paths or connection details. Remove them and try again.')
  return text
}
const table=Uint32Array.from({length:256},(_,i)=>{
  let k=i
  for(let j=0;j<8;j++)k=k&1?0xedb88320^(k>>>1):k>>>1
  return k>>>0
})
function crc32(input){
  let n=-1
  for(const byte of input)n=table[(n^byte)&255]^(n>>>8)
  return (n^-1)>>>0
}
async function inflate(compressed,size){
  const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const out=new Uint8Array(size)
  let pos=0,success=false
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      insist(value.length<=size-pos)
      out.set(value,pos);pos+=value.length
    }
    insist(pos===size);success=true
    return out
  }finally{if(!success)await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function unzip(buffer){
  const a=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer)
  insist(a.length>=22&&a.length<=maxBytes*2,'Choose a ZIP up to 2 MiB.')
  const d=new DataView(a.buffer,a.byteOffset,a.length),u=i=>d.getUint16(i,true),v=i=>d.getUint32(i,true)
  let stop=a.length-22
  while(stop>=0&&stop>=a.length-65557&&(v(stop)!==0x06054b50||stop+22+u(stop+20)!==a.length))stop--
  insist(stop>=0&&stop>=a.length-65557&&!v(stop+4)&&u(stop+8)===u(stop+10))
  const count=u(stop+10),start=v(stop+16)
  insist(count>0&&count<=maxEntries&&start+v(stop+12)===stop,'Use a single ZIP with at most 72 entries.')
  const files=[],skipped=[],names=new Set(),parts=[]
  let i=start,total=0
  for(let k=0;k<count;k++){
    insist(i+46<=stop&&v(i)===0x02014b50&&u(i+34)===0)
    const flag=u(i+8),mode=u(i+10),crc=v(i+16),packed=v(i+20),size=v(i+24)
    const external=v(i+38),kind=(external>>>16)&0xf000,base=v(i+42),len=u(i+28)
    const next=i+46+len+u(i+30)+u(i+32)
    insist(next<=stop&&base+30<=start&&v(base)===0x04034b50&&
      (flag&~0x080e)===0&&u(base+6)===flag&&u(base+8)===mode&&[0,8].includes(mode)&&len===u(base+26),
      'Use ordinary, unencrypted ZIP entries.')
    const raw=decode(a.subarray(i+46,i+46+len))
    const folder=raw.endsWith('/'),name=fileName(folder?raw.slice(0,-1):raw)
    insist(!names.has(name.toLowerCase())&&[0,folder?0x4000:0x8000].includes(kind)&&
      decode(a.subarray(base+30,base+30+len))===raw&&!(external&0x400),
      'The ZIP contains duplicates, links or a mismatched local name.')
    names.add(name.toLowerCase())
    const from=base+30+len+u(base+28),end=from+packed
    insist(end<=start&&parts.every(([x,y])=>end<=x||base>=y))
    parts.push([base,end])
    if(!(flag&8))insist(v(base+14)===crc&&v(base+18)===packed&&v(base+22)===size)
    if(folder)insist(!size)
    else if(!supported(name)||riskyName.test(name))skipped.push(name)
    else{
      total+=size
      insist(total<=maxBytes&&size<=maxText&&size>0,'ZIP text is too large or empty.')
      const slice=a.subarray(from,end)
      const data=mode===8?await inflate(slice,size):slice
      insist(data.length===size&&crc32(data)===crc,'A ZIP checksum did not match.')
      files.push({name,text:checkText(name,decode(data))})
    }
    i=next
  }
  insist(i===stop&&files.length,'This ZIP has no supported text files.')
  return {files,skipped}
}
