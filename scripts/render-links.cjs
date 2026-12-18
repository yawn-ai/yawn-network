// Authoring tool. Only checked-in, public copy is used. The site needs no runtime service for its previews.
// From this checkout with Playwright and Chrome available, run node scripts/render-links.cjs.
const {readFileSync:read,writeFileSync:write}=require('node:fs')
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const e=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const file=(f,type)=>'data:'+type+';base64,'+read('public/'+f).toString('base64')
const image=f=>file(f,f.endsWith('svg')?'image/svg+xml':f.endsWith('png')?'image/png':'image/webp')
const source=read('public/index.html','utf8').replaceAll('\r','')
const region=/<!-- public link -->[\s\S]*?<!-- end public link -->/
assert(region.test(source))
async function build(){
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const seen=new Set()
 try{
  const canvas=await browser.newPage({viewport:{width:1200,height:630}})
  await canvas.route('**/*',r=>r.abort())
  for(const info of pages){
   const {id,title,desc,headline,caption}=info
   assert.match(id,/^[a-z0-9-]+$/)
   const url=origin+'/'+(id==='index'?'':id)
   const dest='share-'+id+'.jpg', art=origin+'/'+dest
   const name=title+' · '+product,alt=headline.replaceAll('|',' ')+' · '+caption
   const block=`<!-- public link -->
<title>${e(name)}</title>
<meta name="description" content="${e(desc)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="${info.private?'noindex,nofollow':'index,follow,max-image-preview:large'}">
<meta property="og:site_name" content="${product}">
<meta property="og:type" content="${info.article?'article':'website'}">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${e(name)}">
<meta property="og:description" content="${e(desc)}">
<meta property="og:image" content="${art}">
<meta property="og:image:secure_url" content="${art}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${e(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${e(name)}">
<meta name="twitter:description" content="${e(desc)}">
<meta name="twitter:image" content="${art}">
<meta name="twitter:image:alt" content="${e(alt)}">
<!-- end public link -->`
   const template=id==='company'?source
     .replace('Human to <span>human.</span>','Bring the work <span>together.</span>')
     .replace('Pair two browsers on the same network. Share notes and play together, directly.','Review a project here, or pair two computers to compare your changes.')
     .replace('  <a class="projects-link" href="/company">Review project files →</a>','')
     .replace('Encrypted setup lasts up to five minutes. No server relays your play.','Use the same trusted network for pairing. You can review files without connecting.'):source
   const doc=template.replace(region,()=>block)
   assert.equal(doc.match(/<title>/g)?.length,1)
   assert.equal(doc.match(/<meta name="description"/g)?.length,1)
   write('public/'+id+'.html',doc.trimEnd()+'\n')
   const graphic=visual(info)
   const lines=headline.split('|').map(t=>'<span>'+e(t)+'</span>').join('')
   await canvas.setContent(`<!DOCTYPE html><html lang="en"><head><style>
     *{box-sizing:border-box;margin:0}
     body{background:#07101d;color:white;font-family:"Segoe UI",Arial,sans-serif;overflow:hidden}
     .word{position:absolute;top:57px;left:68px;display:flex;align-items:center;gap:16px;font-size:44px;line-height:1;letter-spacing:-1.9px;font-weight:850}
     .word img{width:57px;height:57px;object-fit:contain}
     .word b{color:var(--accent);font-weight:inherit}
     h1{position:absolute;top:305px;transform:translateY(-46%);left:66px;width:620px;font-size:98px;line-height:1.055;letter-spacing:-.044em;font-weight:880}
     h1 span{display:block;white-space:nowrap}
     h1 span:last-child:not(:first-child){color:var(--accent)}
     p{position:absolute;left:69px;bottom:66px;font-size:34px;color:#fff;letter-spacing:-.4px;font-weight:550;white-space:nowrap}
     ${graphic.css}
   </style></head><body>${graphic.art}<div class="word"><img alt="" src="${graphic.logo}"><div>yawn<b>.${suffix}</b></div></div>
   <h1>${lines}</h1><p>${e(caption)}</p></body></html>`)
   await canvas.evaluate(async()=>{
    await document.fonts.ready
    await Promise.all([...document.images].map(i=>i.decode()))
    const h=document.querySelector('h1'),p=document.querySelector('p')
    let size=parseFloat(getComputedStyle(h).fontSize)
    while(size>55&&(h.scrollWidth>h.clientWidth+1||h.offsetHeight>314))h.style.fontSize=(--size)+'px'
    const bounds=h.getBoundingClientRect()
    if(h.scrollWidth>h.clientWidth+1||bounds.top<129||bounds.bottom>498||p.scrollWidth>805)throw Error('Review text fit')
   })
   const bytes=await canvas.screenshot({type:'jpeg',quality:90})
   const digest=createHash('sha256').update(bytes).digest('hex')
   assert(!seen.has(digest)&&bytes.length<650000)
   seen.add(digest)
   write('public/'+dest,bytes)
  }
  console.log(product+' · '+seen.size+' distinct 1200 × 630 cards')
 }finally{await browser.close()}
}
const suffix='network',origin='https://yawn.network',product='Yawn Network'
const pages=[
 {id:'index',title:'Pair two devices',desc:source.match(/name="network-summary" content="([^"]+)"/)[1],headline:'Human to|human.',caption:'Connect two browsers. Play together.'},
 {id:'start',title:'Start a connection',desc:'Begin on one device, then enter the temporary pairing key on the other. Keep the key between the two participants.',headline:'Start a|connection',caption:'Use the first device.',private:true},
 {id:'join',title:'Join with a key',desc:'Bring the key from your other device, then check that the verification details match on both screens.',headline:'Join with|a key',caption:'Use the second device.',private:true},
 {id:'company',title:'Review project files',desc:'Compare .yawn graphs and supporting documents on your device. Keep both versions of a change and offer a reviewed copy to another computer.',headline:'Bring the work|together.',caption:'Review and merge project files.'},
 {id:'dave',title:'Connect with Dave',desc:'Open a pairing screen for an invitation from Dave. Verify the person and the matching details separately before continuing.',headline:'Connect|with Dave',caption:'An invitation to pair two devices.',private:true}
]
function visual(info){
 const css=`
 :root{--accent:#56f1d3}
 html,body{width:1200px;height:630px}html{background:#040612}
 body{background-color:#040612;background-image:radial-gradient(ellipse 540px 485px at 79% 53%,#103755 2%,#091024 68%,#040612 100%)}
 .trace{position:absolute;inset:0}
 h1{width:528px;color:#fafaff;font-weight:800}
 .word{font-weight:740}
 p{color:#d5e7fc;font-size:32px}
 `
 const stream=Array.from({length:34},(_,i)=>{
  const t=i/33,k=(t-.5)*580
  return `<path d="M570 ${308+k}C681 ${285+k} 670 310 737 310 S827 ${303-k*.57} 899 ${303-k*.57}S996 310 1060 310Q1111 310 1230 ${308+k*1.33}" stroke="${t>.6?'#48cfff':t>.36?'#9e92ff':'#43f8d9'}" opacity="${.19+.5*(1-Math.abs(.5-t)*2)}" fill="none" stroke-width="1.8"/>`
 }).join('')
 function device(x,on,color){
  return `<g transform="translate(${x} 310)"><circle r="96" fill="${color}" opacity="${on?.15:.05}"/><circle r="76" fill="#071222" stroke="${color}" stroke-width="4"/>
   <rect x="-40" y="-29" width="80" height="51" rx="6" fill="${on?color:'#12223c'}" stroke="${color}" stroke-width="3"/>
   <path d="M-23 -4Q0 -26 23 -4Q0 18 -23 -4ZM0 25V35M-23 35H23" stroke="${on?'#0c2432':color}" fill="none" stroke-width="4"/>
   <path d="M0 25V35M-23 35H23" stroke="${color}" stroke-linecap="round" stroke-width="4"/><circle cy="-4" r="7" fill="${on?'#0c2432':color}"/></g>`
 }
 const art=`<svg class="trace" viewBox="0 0 1200 630" width="1200" height="630">${stream}${device(722,info.id!=='join','#55f3db')}${device(1064,info.id!=='start',info.id==='dave'?'#ffe07e':'#71d1ff')}</svg>`
 return {logo:image('icon.svg'),css,art}
}
build().catch(err=>{console.error(err.message);process.exitCode=1})
