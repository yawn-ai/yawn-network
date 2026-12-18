// Two new, isolated browser profiles. Only synthetic files cross the link.
// Local: node scripts/project-check.cjs http://127.0.0.1:3219
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {readFile}=require('node:fs/promises')
const path=require('node:path')
const origin=process.argv[2]||'http://127.0.0.1:3219'
const local=origin==='http://127.0.0.1:3219'
if(!local&&origin!=='https://yawn.network')throw Error('Use local or production Yawn Network.')
const file=title=>({name:'idea.yawn',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  project:'nestheads',format:'yawn.handoff.v1',nodes:[{id:'experience',label:title},{id:'receipt',label:'A visitor tested the two choices.'}],
  edges:[{from:'receipt',to:'experience',relation:'informs'}]
}))})
const notes={name:'ideas.txt',mimeType:'text/plain',buffer:Buffer.from('One synthetic test. '.repeat(632)+'<img src=x onerror=alert(1)>')}
async function capture(p,id){
  const [d]=await Promise.all([p.waitForEvent('download'),p.locator(id).click()])
  const b=await readFile(await d.path())
  return {name:d.suggestedFilename(),mimeType:'text/plain',buffer:b}
}
async function check(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  const network=[],errors=[]
  async function fresh(width){
    const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,reducedMotion:'reduce'})
    p.on('pageerror',e=>errors.push(e.message.slice(0,80)))
    p.setDefaultTimeout(23000)
    await p.route('**/*',r=>{
      const req=r.request(),url=new URL(req.url())
      if(url.protocol==='blob:')return r.continue()
      if(url.origin!==origin||req.method()!=='GET'&&url.pathname!=='/api/pair'){
        network.push('non-project destination');return r.abort()
      }
      if(req.postData()?.includes('synthetic test')||url.href.includes('idea.yawn'))network.push('content leak')
      return r.continue()
    })
    await p.goto(origin+'/company#nestheads')
    await p.waitForSelector('#projects')
    assert.equal(await p.inputValue('#project-key'),'nestheads')
    return p
  }
  async function shot(p,n){
    assert.ok(await p.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)<=innerWidth+1))
    if(process.env.QA_DIR)await p.screenshot({path:path.join(process.env.QA_DIR,'project-'+n+'.jpg'),quality:84,fullPage:true})
  }
  try{
    const a=await fresh(1250),b=await fresh(390)
    await shot(a,'start');await shot(b,'phone')
    for(const [p,fs] of [[a,[file('Play or contribute'),notes]],[b,[file('Play')]]]){
      await p.setInputFiles('#add-project',fs)
      await p.waitForSelector('#merge:enabled')
      await p.click('#merge')
      await p.waitForSelector('#project-totals b')
      assert.equal(await p.isVisible('#offer-project'),false)
    }
    console.log('Both local reviews passed. No offer before pairing.')
    await a.click('a[href="/start"]')
    await b.click('a[href="/join"]')
    if(local){
      await b.setInputFiles('#file',await capture(a,'#export'))
      await a.setInputFiles('#file',await capture(b,'#export'))
    }else{
      await a.waitForSelector('#key')
      const key=await a.innerText('#key')
      if(key.replace(/\s/g,'').length!==26)throw Error('Pairing key unavailable')
      await b.fill('#keyin',key);await b.click('#enter button')
    }
    await Promise.all([a,b].map(p=>p.waitForSelector('#code',{timeout:35000})))
    const code=await a.innerText('#code')
    if(!code||code!==await b.innerText('#code'))throw Error('Different verification codes')
    await a.click('#yes')
    assert.equal(await b.isVisible('#room'),false)
    await b.click('#yes')
    for(const p of [a,b]){
      await p.getByText('Two-way link verified.',{exact:true}).waitFor()
      assert.equal(await p.isDisabled('#offer-project'),true)
    }
    const offer=async(source,other)=>{
      await source.check('#consent-send')
      await source.click('#offer-project')
      await other.waitForSelector('#allow-transfer')
      assert.ok(!(await other.isVisible('#project-review')))
    }
    await offer(a,b);await b.click('#decline-transfer')
    await a.waitForSelector('#consent-send:visible')
    assert.equal(await b.locator('#current-files .record').count(),1)
    await offer(a,b)
    await b.click('#allow-transfer');await b.waitForSelector('#conflict-box')
    assert.equal(await b.isDisabled('#merge'),true)
    await b.locator('#incoming-files summary').filter({hasText:'ideas.txt'}).click()
    assert.equal(await b.locator('#incoming-files img').count(),0)
    await b.locator('#incoming-files summary').filter({hasText:'ideas.txt'}).click()
    await shot(b,'compare')
    await b.check('#allow-both');await b.click('#merge')
    const raw=await capture(b,'#save-project'),result=JSON.parse(raw.buffer)
    assert.equal(result.files.length,3);assert.equal(result.nodes.length,4)
    assert.equal(result.edges.length,2);assert.equal(result.authority,'context-only')
    assert.equal(new Set(result.edges.map(e=>e.to)).size,2)
    const ledger=JSON.parse((await capture(b,'#save-ledger')).buffer)
    assert.equal(ledger.map,'nestheads');assert.equal(ledger.records.length,5)
    assert.ok(ledger.records.every(r=>r.recordType==='OBSERVATION'&&r.source.includes('SHA-256')))
    console.log('Decline, receive, conflict, preserve both, text-only rendering and Company ledger passed.')
    await offer(b,a);await a.click('#allow-transfer')
    await a.waitForSelector('#conflict-box')
    await a.check('#allow-both');await a.click('#merge')
    assert.equal((await capture(a,'#save-project')).buffer.equals(raw.buffer),true)
    await shot(a,'merged')
    await a.setInputFiles('#add-project',raw)
    await a.waitForSelector('#merge:enabled')
    assert.match(await a.innerText('#changes'),/Adds 0 files/)
    await a.click('#merge')
    await a.click('#room .cancel')
    await b.waitForSelector('#welcome')
    for(const p of [a,b]){
      assert.equal(await p.locator('#current-files .record').count(),0)
      assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0)
    }
    console.log('Return merge converged byte for byte. Reimport and disconnect passed.')
    if(local&&process.env.QA_PROJECT_ZIP){
      const p=await fresh(320)
      await p.fill('#project-key','termitrader')
      await p.setInputFiles('#add-project',process.env.QA_PROJECT_ZIP)
      await p.waitForSelector('#merge:enabled')
      assert.equal(await p.locator('#incoming-files .record').count(),7)
      await p.click('#merge')
      const archive=JSON.parse((await capture(p,'#save-project')).buffer)
      assert.equal(archive.files.length,7);assert.equal(archive.nodes.length,23);assert.equal(archive.edges.length,20)
      assert.ok(archive.files.every(f=>!f.name.endsWith('.mjs')))
      await shot(p,'zip')
      console.log('Local owner fixture reviewed offline. No pairing, upload or script execution.')
    }
    assert.deepEqual(errors,[]);assert.deepEqual(network,[])
  }finally{await browser.close()}
}
check().catch(error=>{console.error(error.message.slice(0,420),error.stack?.split('\n').filter(line=>line.includes('project-check')).slice(-2));process.exitCode=1})
