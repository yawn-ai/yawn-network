import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

test('public page previews describe a device role without a private pairing invitation',()=>{
 const routes=JSON.parse(readFileSync('vercel.json')).rewrites
 const art=new Set()
 for(const id of ['index','start','join','dave','company']){
  const page=readFileSync('public/'+id+'.html','utf8')
  const head=page.split('</head>')[0]
  const path=id==='index'?'/':'/'+id
  if(id!=='index')assert.ok(routes.some(r=>r.source===path && r.destination===path+'.html'))
  const address='https://yawn.network'+path
  assert.ok(head.includes('rel="canonical" href="'+address+'"'))
  assert.ok(head.includes('property="og:url" content="'+address+'"'))
  const image='https://yawn.network/share-'+id+'.jpg'
  for(const attr of ['property="og:image"','name="twitter:image"']){
   assert.ok(head.includes(attr+' content="'+image+'"'))
  }
  assert.doesNotMatch(head,/(?:href|src|content)="https:\/\/yawn\.network\/[^"]*[?#]/)
  assert.match(head,/name="twitter:card" content="summary_large_image"/)
  const data=readFileSync('public/share-'+id+'.jpg')
  assert.ok(data.length>10000)
  art.add(createHash('sha256').update(data).digest('hex'))
 }
 assert.equal(art.size,5)
})
