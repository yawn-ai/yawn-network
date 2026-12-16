import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createPairHandler} from '../server/pair.js';
import production from '../api/pair.js';

const id = 'b'.repeat(64);
const box = Buffer.alloc(75, 242).toString('base64url');
const put = {op:'put', id, box};
const get = {op:'get', id};
const remove = {op:'delete', id};
const headers = {host:'pair.example', origin:'https://pair.example',
  'x-forwarded-proto':'https', 'x-vercel-forwarded-for':'192.0.2.3',
  'sec-fetch-site':'same-origin', 'content-type':'application/json'};

async function call(handler, body, opts = {}) {
  const response = {};
  let result;
  const req = Object.assign(opts.chunks ? Readable.from(opts.chunks) : {body},
    {method:opts.method ?? 'POST', url:opts.url ?? '/api/pair', headers:{...headers, ...opts.headers}});
  await handler(req, {
    setHeader(key, value) { response[key.toLowerCase()] = value; },
    end(text) { result = {code:this.statusCode, json:JSON.parse(text)}; }
  });
  assert.match(response['cache-control'], /no-store/);
  assert.equal(response['cdn-cache-control'],'no-store');
  assert.equal(response['access-control-allow-origin'],undefined);
  assert.equal(response['cross-origin-resource-policy'],'same-origin');
  assert.equal(result.json.ok,result.code===200);
  if (result.code !== 200) assert.deepEqual(result.json,{ok:false});
  return result;
}

test('production entry is POST only; untrusted requests never reach storage', async () => {
  for (const method of ['GET','HEAD','OPTIONS','DELETE','PUT'])
    assert.equal((await call(production, get, {method})).code,405);
  const fn = createPairHandler({cache:()=>assert.fail('cache accessed')});
  for(const h of [
    {origin:undefined}, {origin:'null'}, {origin:'http://pair.example'},
    {origin:'https://pair.example.evil.test'}, {origin:'https://other.example'},
    {'x-forwarded-proto':'http'}, {'x-forwarded-proto':undefined},
    {host:'pair.example/path',origin:'https://pair.example/path'}, {'sec-fetch-site':'cross-site'}
  ]) assert.equal((await call(fn,get,{headers:h})).code,403);
  for(const h of [{'content-type':'text/plain'}, {'content-type':undefined}, {'content-encoding':'gzip'}])
    assert.equal((await call(fn,get,{headers:h})).code,415);
  assert.equal((await call(fn,get,{url:'/api/pair?id=unused'})).code,400);
});

test('bounded raw and parsed requests enforce strict operation fields', async () => {
  const fn = createPairHandler({cache:new Map()});
  for(const body of [null, [], '', '{', JSON.stringify([get]), '{"op":"put",'+JSON.stringify(get).slice(1),
    {op:'get',id:'A'.repeat(64)}, {...get,id:id.slice(1)}, {...get,id:44}, {...put,extra:'x'},
    {...get,op:'read'}, {...remove,box}, {...get,box:null}, {op:'put',id}, {...put,box:'a'.repeat(99)},
    {...put,box:'a'.repeat(12001)}, {...put,box:box+'='}, {...put,box:box+'?'}, {...put,box:'!'.repeat(100)},
    {...put,box:box.slice(0,-1)+'+'}, {...put,box:box+'A'}]) {
    assert.equal((await call(fn,body)).code,400);
  }
  assert.equal((await call(fn,get,{headers:{'content-length':'12289'}})).code,413);
  assert.equal((await call(fn,'🦉'.repeat(3073))).code,413);
  assert.equal((await call(fn,null,{chunks:['x'.repeat(12280),'x'.repeat(10)]})).code,413);
  const full = JSON.stringify({...put,box:'A'.repeat(12000)});
  assert.equal((await call(fn,null,{chunks:[full.slice(0,30),Buffer.from(full.slice(30))],
    headers:{'content-type':'application/json; charset=UTF-8'}})).code,200);
  assert.equal((await call(fn,Buffer.from(JSON.stringify(get)))).json.box.length,12000);
});

test('five-minute application cutoff also holds when the underlying cache ignores TTL', async () => {
  let time=1000;
  const map = new Map();
  let options;
  const fn = createPairHandler({cache:()=>({
    get:k=>map.get(k), delete:k=>map.delete(k),
    set(k,v,o){options=o;map.set(k,v);}
  }), now:()=>time});
  assert.equal((await call(fn,get)).code,404);
  assert.deepEqual((await call(fn,put)).json,{ok:true});
  assert.deepEqual(options,{ttl:300,name:''});
  assert.deepEqual(map.get(id),{box,expires:301000});
  assert.equal((await call(fn,{...put,box:'Z'.repeat(100)})).code,409);
  time=300999;
  assert.deepEqual((await call(fn,get)).json,{ok:true,box});
  time++;
  assert.equal((await call(fn,get)).code,404);
  assert.equal(map.size,0);
  assert.equal((await call(fn,put)).code,200);
  time+=300000;
  assert.equal((await call(fn,put)).code,200);
  assert.equal(map.get(id).expires,time+300000);
  assert.equal((await call(fn,remove)).code,200);
  assert.equal((await call(fn,remove)).code,200);
  assert.equal((await call(fn,get)).code,404);
});

test('overlapping writers in the same handler cannot overwrite a live entry', async () => {
  const fn = createPairHandler({cache:new Map()});
  const results=await Promise.all([call(fn,put),call(fn,put)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409]);
});

test('failed stores and invalid cached values do not reveal content or hold a lock', async () => {
  let fail=true;
  const fn=createPairHandler({cache:{
    get(){}, set(){if(fail) throw Error('private detail');},
    delete(){throw Error('private detail');}
  }});
  assert.equal((await call(fn,put)).code,503);
  fail=false;
  assert.equal((await call(fn,put)).code,200);
  assert.equal((await call(fn,remove)).code,503);
  for(const bad of [{box}, {box,expires:400000}, {box:'arbitrary',expires:2000}]) {
    const read = createPairHandler({cache:new Map([[id,bad]]),now:()=>1000});
    assert.equal((await call(read,get)).code,503);
  }
});

test('read, write and cleanup budgets expire; alternate addresses have separate budgets', async () => {
  let time=1000;
  const fn=createPairHandler({cache:new Map(),now:()=>time});
  for(let i=0;i<150;i++) assert.equal((await call(fn,get)).code,404);
  assert.equal((await call(fn,get)).code,429);
  assert.equal((await call(fn,get,{headers:{'x-forwarded-for':'192.0.2.5'}})).code,429);
  assert.equal((await call(fn,get,{headers:{'x-vercel-forwarded-for':'192.0.2.5'}})).code,404);
  for(let i=0;i<20;i++){
    assert.equal((await call(fn,put)).code,200);
    assert.equal((await call(fn,remove)).code,200);
  }
  assert.equal((await call(fn,put)).code,429);
  assert.equal((await call(fn,remove)).code,429);
  time+=60000;
  assert.equal((await call(fn,put)).code,200);
  assert.equal((await call(fn,get)).code,200);
});
