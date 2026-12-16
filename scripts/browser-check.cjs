// Run after deployment with Playwright on NODE_PATH and an installed Chrome.
// Two isolated contexts. All payloads synthetic. No key or code is logged.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const url = process.argv[2] || 'https://yawn.network'
async function test() {
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const failures=[], requests=[]
 const make=async w=>{
   const p=await browser.newPage({viewport:{width:w,height:870}})
   p.setDefaultTimeout(18000)
   p.on('pageerror',()=>failures.push('Runtime error'))
   p.on('response',r=>{
    if(new URL(r.url()).origin!==url)failures.push('External request')
    if(r.url().endsWith('/api/pair'))requests.push(r.status())
    else if(r.status()>=400)failures.push('Page resource '+r.status())
   })
   return p
 }
 const snapshot=async(p,name)=>{
   if(process.env.QA_DIR)await p.screenshot({path:require('node:path').join(process.env.QA_DIR,name+'.png')})
 }
 const a=await make(1280), b=await make(390)
 try{
   for(const p of [a,b]){
     await p.goto(url)
     await p.waitForSelector('#welcome .choices a')
     await snapshot(p,p===a?'wide':'phone')
     assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
   }
   await a.click('#help')
   await a.click('#done')
   await a.click('#faq')
   await a.click('#closefaq')
   if(process.env.CHECK_DAVE)await b.goto(url+'/dave')
   else await b.locator('a[href="/join"]').click()
   await a.locator('a[href="/start"]').click()
   await a.waitForSelector('#key',{timeout:22000})
   const k=await a.locator('#key').innerText()
   if(k.replace(/\s/g,'').length!==26)throw Error('Invalid display key')
   await b.locator('#keyin').fill(k.toLowerCase())
   await b.locator('#enter button').click()
   await Promise.all([a,b].map(p=>p.waitForSelector('#code',{timeout:26000})))
   const c=await a.locator('#code').innerText()
   if(!c||c!==await b.locator('#code').innerText())throw Error('Verification check failed')
   await a.click('#yes')
   assert.ok(!(await a.isVisible('#room'))&&!(await b.isVisible('#room')))
   await b.click('#yes')
   for(const p of [a,b]){
     await p.waitForSelector('#room')
     await p.getByText('Two-way link verified.',{exact:true}).waitFor()
     if(await p.locator('#code').textContent()||await p.locator('#key').textContent())throw Error('Stale key')
   }
   console.log('Hosted invitation, verification and mutual approval passed.')
   for(const [sender,receiver,text] of [[a,b,'The trail begins'],[b,a,'<b>Check reply</b>']]){
     await sender.fill('#note',text)
     await sender.click('#message button')
     await receiver.locator('#thread p').filter({hasText:text}).waitFor()
     assert.equal(await receiver.locator('#thread p b b').count(),0)
   }
   for(const p of [a,b])await p.locator('[data-view="share"]').click()
   if(process.env.SAMPLE){
     await a.locator('#select').setInputFiles(process.env.SAMPLE)
     await a.click('#sendfile')
     await b.waitForSelector('#received')
     if(!(await b.locator('#received-body').innerText()).length)throw Error('Missing preview')
     console.log('Scene preview received.')
   }
   await Promise.all([a,b].map(async p=>{
     await p.locator('[data-view="play"]').click()
     await p.click('#game')
   }))
   for(const p of [a,b])await p.waitForSelector('#level canvas')
   await snapshot(a,'trail')
   const n=requests.length
   for(let i=1;i<=5;i++) {
     await Promise.all([a,b].map(p=>p.getByRole('button',{name:'Fly to flower '+i}).click()))
   }
   for(const p of [a,b]) {
      await p.getByRole('button',{name:'Trail complete'}).waitFor()
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
   }
   assert.equal(n,requests.length)
   await a.locator('#room .cancel').click()
   for(const p of [a,b]){
     await p.waitForSelector('#welcome')
     assert.equal(await p.locator('#thread p').count(),0)
     assert.equal(await p.locator('#level canvas').count(),0)
   }
   assert.deepEqual(failures,[])
   console.log('Two-way notes, five flower co-op, no setup traffic in play, layout and disconnection passed.',requests)
 }catch(e){
   console.error('Test failed.',e.name,e.message.split('\n').slice(0,1).join(' ').slice(0,95),'HTTP statuses',requests,'issues',failures)
   for(const p of [a,b])console.error((await p.locator('#problem, #status').allTextContents()).map(t=>t.slice(0,130)))
   process.exitCode=1
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e.name);process.exitCode=1})
