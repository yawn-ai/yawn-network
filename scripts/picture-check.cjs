// SPDX-License-Identifier: MIT
// Two clean Chromium profiles, a phone-size browser, disposable synthetic
// images and the browser's private test directory. No personal files, saved
// pairing codes or real folder permissions. The loopback test supplies only
// an in-memory rendezvous. The deployed test exercises the real setup API.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {createHash}=require('node:crypto')
const path=require('node:path')
const origin=process.argv[2]||'http://127.0.0.1:3219'
const local=origin==='http://127.0.0.1:3219'
if(!local&&origin!=='https://yawn.network')throw Error('Use a reviewed release.')
const sha=b=>createHash('sha256').update(b).digest('hex')
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  const temp=[];const server=new Map(),errors=[],rejected=[]
  const shot=async(p,label)=>{
    const valid=await p.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)<=innerWidth+1)
    assert.ok(valid,'Avoid horizontal overflow')
    if(process.env.QA_DIR)await p.screenshot({path:path.join(process.env.QA_DIR,'pictures-'+label+'.png'),fullPage:true})
  }
  let approved=false
  async function fresh(receiver){
    const width=receiver?1280:375
    const p=await browser.newPage({viewport:{width,height:receiver?820:812},isMobile:!receiver,hasTouch:!receiver,reducedMotion:'reduce'})
    temp.push(p)
    p.on('pageerror',ev=>{errors.push(1);console.log('pageerror',ev.name,ev.message?.slice(0,57))});p.setDefaultTimeout(15500)
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.origin!==origin||url.search||url.hash||!['/transfer','/transfer.css','/transfer.js','/icon.svg','/api/pair'].includes(url.pathname)){
        rejected.push('unexpected origin or route');return route.abort()
      }
      if(url.pathname!=='/api/pair'){
        if(req.method()!=='GET'){rejected.push('unexpected write');return route.abort()}
        return route.continue()
      }
      const msg=req.postDataJSON()
      if(approved||req.method()!=='POST'||!['get','put','delete'].includes(msg.op)||!/^[a-f0-9]{64}$/.test(msg.id)||
        Object.keys(msg).some(k=>!['op','id','box'].includes(k))||msg.box&&(!/^[\w-]{100,12000}$/.test(msg.box)||msg.box.includes('fixture-name'))){
        rejected.push('unexpected pairing request');return route.abort()
      }
      if(!local)return route.continue()
      if(msg.op==='put')server.set(msg.id,msg.box)
      if(msg.op==='delete')server.delete(msg.id)
      if(msg.op==='get'&&!server.has(msg.id))return route.fulfill({status:404,body:''})
      return route.fulfill({status:200,json:msg.op==='get'?{ok:true,box:server.get(msg.id)}:{ok:true}})
    })
    if(receiver)await p.addInitScript(()=>{
      let tests=0
      window.showDirectoryPicker=async opts=>{
        if(opts.mode!=='readwrite')throw Error()
        tests++
        const root=await navigator.storage.getDirectory()
        return root.getDirectoryHandle(tests===1?'wrong folder':'Yawn Inbox',{create:true})
      }
    })
    await p.goto(origin+'/transfer')
    await p.waitForSelector('#welcome')
    return p
  }
  try{
    const a=await fresh(true),b=await fresh(false)
    await shot(a,'desktop');await shot(b,'phone')
    await b.click('#sender')
    await b.fill('#input','not a key');await b.click('#enter button')
    await b.locator('#status.error').waitFor()
    await a.click('#receiver')
    await a.waitForSelector('#key')
    const code=await a.innerText('#key')
    if(code.replace(/\s/g,'').length!==26)throw Error('key')
    await b.fill('#input',code);await b.click('#enter button')
    await Promise.all([a,b].map(p=>p.waitForSelector('#compare',{timeout:17500})))
    const words=await a.innerText('#compare')
    if(!words||words!==await b.innerText('#compare'))throw Error('code')
    await a.bringToFront();await a.click('#approve',{timeout:4500})
    assert.equal(await b.isVisible('#pick'),false)
    await b.bringToFront();await b.click('#approve',{timeout:4500});await b.waitForSelector('#pick')
    await a.waitForFunction(()=>document.querySelector('#title').textContent==='Waiting for pictures')
    for(const p of [a,b]){
      assert.equal(await p.innerText('#key'),'')
      assert.equal(await p.inputValue('#input'),'')
    }
    approved=true
    await shot(b,'paired')
    const files=await b.evaluate(async()=>{
      const c=document.createElement('canvas');c.width=412;c.height=212
      const ctx=c.getContext('2d')
      const img=ctx.createImageData(c.width,c.height)
      for(let i=0;i<img.data.length;i+=4){
        img.data[i]=i%251;img.data[i+1]=i%129;img.data[i+2]=i%37;img.data[i+3]=255
      }
      ctx.putImageData(img,0,0)
      return ['image/png','image/jpeg','image/webp'].map(type=>c.toDataURL(type,.8).split(',')[1])
    })
    const payload=files.map((data,i)=>({buffer:Buffer.from(data,'base64'),name:'fixture-name-'+i+['.png','.jpg','.webp'][i],mimeType:['image/png','image/jpeg','image/webp'][i]}))
    assert.ok(payload[0].buffer.length>45000)
    await b.setInputFiles('#selection',{name:'unexpected.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic')})
    await b.locator('#status.error').waitFor()
    assert.equal(await a.isVisible('#allow'),false)
    for(let batch=0;batch<2;batch++){
      if(batch)await b.click('#again')
      await b.setInputFiles('#selection',payload)
      await b.click('#offer')
      await a.waitForSelector('#allow:enabled')
      assert.equal(await b.isVisible('#done'),false)
      if(!batch){
        await a.click('#allow');await a.locator('#status.error').waitFor()
        assert.equal(await a.isVisible('#progress'),false)
        await shot(a,'permission')
      }
      await a.click('#allow')
      await Promise.all([a,b].map(p=>p.waitForSelector('#done',{timeout:60000})))
      for(const p of [a,b])assert.equal(await p.innerText('#title'),'3 pictures verified')
      const stored=await a.evaluate(async()=>{
        const inbox=await (await navigator.storage.getDirectory()).getDirectoryHandle('Yawn Inbox')
        const result=[]
        for await(const [,batch] of inbox.entries()){
          for await(const [name,file] of batch.entries()){
            if(!/^\d{4}-[a-f0-9]{16}\.(jpg|png|webp)$/.test(name))throw Error()
            const hash=await crypto.subtle.digest('SHA-256',await (await file.getFile()).arrayBuffer())
            result.push([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join(''))
          }
        }
        return result.sort()
      })
      assert.deepEqual(stored,Array.from({length:batch+1},()=>payload.map(x=>sha(x.buffer))).flat().sort())
    }
    await shot(a,'saved');await shot(b,'sent')
    await a.click('#finish');await b.waitForSelector('#welcome')
    assert.deepEqual(rejected,[]);assert.deepEqual(errors,[])
    if(local)assert.equal(server.size,0)
    console.log('PASS. Both approvals, wrong-folder retry, two batches, six verified PNG/JPEG/WebP copies, disconnect and no application HTTP requests after pairing.')
  }catch (err){
    for(const p of temp){
      const stage=await p.locator('#title').textContent().catch(()=>'')
      const state=await p.locator('#status').textContent().catch(()=>'')
      console.log('check',stage?.slice(0,48),state?.slice(0,108))
    }
    console.log('unmatched',rejected,'errors',errors.length);console.log(String(err.message).split('\n').filter(l=>/stable|intercept|invisible|disabled|waiting for locator|click action|actionable|timeout|visible/.test(l)).slice(-7).map(t=>t.slice(0,107)))
    throw err
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e.name+' at '+String(e.stack).split('\n').find(line=>line.includes('picture-check.cjs:')));process.exitCode=1})
