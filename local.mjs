// Optional, local-only launcher. Accept no input from peers or network interfaces.
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {extname} from 'node:path'
const read=path=>readFileSync(new URL(path,import.meta.url))
const headers=Object.fromEntries(JSON.parse(read('vercel.json')).headers[0].headers.map(({key,value})=>[key,value]))
const pages=['index','start','join','dave','company']
const assets=['network.css','level.css','icon.svg','app.js','transfer.js','transfer.html','transfer.css','licenses.txt',...pages.flatMap(p=>[p+'.html','share-'+p+'.jpg'])]
const files=new Map(assets.map(f=>['/'+f,read('dist/'+f)]))
const types={'.jpg':'image/jpeg','.svg':'image/svg+xml','.js':'text/javascript','.css':'text/css','.html':'text/html','.txt':'text/plain'}
const host='127.0.0.1', port=3219
http.createServer((req,res)=>{
  const path=req.url==='/'?'/index.html':['/start','/dave','/join','/company','/transfer'].includes(req.url)?req.url+'.html':req.url
  if(req.headers.host!==host+':'+port||!['GET','HEAD'].includes(req.method)||!files.has(path)){
    res.writeHead(404,headers).end()
    return
  }
  res.writeHead(200,{...headers,'Content-Type':types[extname(path)]+(path.endsWith('.jpg')?'':'; charset=utf-8')})
  res.end(req.method==='HEAD'?undefined:files.get(path))
}).listen(port,host,()=>console.log('Open http://'+host+':'+port+'/ in a browser on this device. Keep this window open.'))
