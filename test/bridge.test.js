import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareFile, readTransfer} from '../src/bridge.js';

const id = '00000000-0000-4000-8000-000000000001';
function pairing(type = 'offer') {
  return {
    schema:'yawn.network.link.v1', type, session:id,
    sdp:[
      'v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0',
      'a=extmap-allow-mixed','a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
      'a=candidate:1111 1 udp 210001 192.168.1.10 51464 typ host generation 0 network-id 1',
      'a=candidate:2222 1 udp 210002 example.local 51465 typ host generation 0',
      'a=ice-ufrag:abcd','a=ice-pwd:' + 'z'.repeat(24),'a=ice-options:trickle',
      'a=fingerprint:sha-256 ' + Array(32).fill('00').join(':'),
      'a=setup:' + (type === 'answer' ? 'active' : 'actpass'),
      'a=mid:0','a=sctp-port:5000','a=max-message-size:262144',''
    ].join('\r\n')
  };
}

const journal = [
  '---','type: objective','coordinate: nestheads/bridge','source: nestheads-dev-log','date: 2026-01-15',
  'mutationAuthorized: false','externalEffectsAuthorized: false','---','','# A turn in the path','',
  'A test scene.','','## Current','The path ends.','','## Desired','A bridge crosses the gap.','',
  '## Move','Cross the bridge.','','## Proof','The other bank is reachable.','',
  '## Next playtest','Is the bridge easy to find?','','https://nestheads.com/autonomous-game-development/2026-01-15',''
].join('\n');
function game(level) {
  return [
    '---',level?'type: level':'type: objective','coordinate: nestheads/bridge','displayTitle: Nest Heads',
    'levelName: Test bridge',level?'source: browser-prototype':'source: local-feedback-draft',
    'mutationAuthorized: false','externalEffectsAuthorized: false','---','',
    level?'# Nest Heads / Test bridge':'# Test bridge feedback','',
    ...(level ? ['## Level Brief','A short walk.'] : ['## Target','Selected: Lantern']),
    '','## Current -> Desired','Current: A dim path.','Desired: A visible path.','',
    ...(level ? ['## Targets','- Lantern','- Bridge',''] : []),
    '## Move','Turn on the lantern.','','## Proof','I can see the door.','','## Boundary','Demo only.',
    ...(level ? [] : ['This local draft grants no permission to send feedback or change the game.']),''
  ].join('\n');
}
const record = {
  id:'nh-' + id, title:'Test bridge · Lantern', source:'Nestheads pilot / bridge / target / 0.1.0',
  statement:'Player suggestion for review. Current state — Dim Desired state — Bright',
  recordType:'CORRECTION',category:'customer',condition:'Test bridge · Lantern',
  currentReading:'Dim',desired:'Bright',criterion:'Repeat the walk.'
};
const toReview = records => JSON.stringify({map:'Nestheads',records},null,2);

test('transfers both temporary Company descriptions without displaying their contents', () => {
  for (const type of ['offer','answer']) {
    const text = JSON.stringify(pairing(type));
    const prepared = prepareFile(text);
    const result = readTransfer(JSON.parse(JSON.stringify(prepared.payload)));
    assert.equal(result.text === text,true);
    assert.equal(result.filename, type === 'offer' ? 'yawn-invitation.txt' : 'yawn-reply.txt');
    assert.doesNotMatch(result.title + result.preview + prepared.preview,/192\.|ice-|fingerprint|candidate|00000000/);
  }
});

test('refuses unknown keys, non-host routes, media, invalid pairing and malformed input', () => {
  const p = pairing();
  for (const value of [{...p,session:'wrong'},{...p,type:'rollback'},{...p,extra:true},{...p,schema:'other'},
    ...['a=x:unknown','m=audio 9','a=mid:2','m=application 9 UDP/DTLS/SCTP webrtc-datachannel']
      .map(line => ({...p,sdp:p.sdp + line})),
    ...[['typ host','typ relay'],['typ host','typ srflx'],['sha-256','sha-1'],['candidate:1111','unknown:1111']]
      .map(([a,b]) => ({...p,sdp:p.sdp.replace(a,b)}))]) {
    assert.throws(() => prepareFile(JSON.stringify(value)));
  }
  for(const raw of ['','anything','[]','null','{"schema":"sensitive"','{"checkpoint":true}',null,
    '{"schema":"other",'+JSON.stringify(p).slice(1)]) assert.throws(() => prepareFile(raw));
});

test('game, journal and one matching scene correction survive both boundaries', () => {
  for (const text of [game(true),game(false),journal]) {
    const result = readTransfer(prepareFile(text.replaceAll('\n','\r\n')).payload);
    assert.equal(result.filename,'nestheads-bridge.yawn');
    assert.equal(result.text,text);
  }
  const prepared=prepareFile(toReview([record]));
  assert.deepEqual(JSON.parse(readTransfer(prepared.payload).text),{map:'Nestheads',records:[record]});
  assert.equal(readTransfer(prepared.payload).filename,'nestheads-bridge-review.json');
});

test('extracts just the review and rejects checkpoints on the wire', () => {
  const full=game(false)+'\n## Local checkpoint\n{"position":13}\n\n## Local scene fork\nAdditional metadata';
  const prepared=prepareFile(full);
  assert.equal(readTransfer(prepared.payload).text,game(false));
  assert.doesNotMatch(JSON.stringify(prepared),/checkpoint|position|metadata/);
  assert.throws(()=>readTransfer({text:full}));
  assert.throws(()=>prepareFile('## Local checkpoint\n{"position":13}'));
  assert.throws(()=>prepareFile(game(true)+'\n## Local checkpoint\n{}'));
});

test('declines unauthorized sections, secrets, paths, voice, links and unrelated ledgers', () => {
  for(const text of [
    journal.replace('Authorized: false','Authorized: true'),journal.replace('2026-01-15','2026-02-31'),
    journal.replace('nestheads/bridge','other/bridge'),journal.replace('nestheads.com','example.org'),
    journal+'\n## Proof\nMore',game(true).replace('## Targets','## Other'),
    ...['file:///temp/data','C:\\Game\\x','/private/folder','a@example.org','data:audio/wav','https://example.org',
      'token: secret','<script>','voice recording','password: fake','../x','\u202ex'].map(s=>journal.replace('The path ends.',s)),
    toReview([record,record]),toReview([{...record,checkpoint:{}}]),toReview([{...record,statement:'Unrelated'}])
  ]) assert.throws(()=>prepareFile(text));
});

test('receiver rejects opaque envelopes and enforces UTF-8 bytes, including escaping', () => {
  for(const payload of [null, [],{text:journal,filename:'x'}, {text:journal,voice:'x'},
    Object.create({text:journal}),Object.defineProperty({},'text',{get:()=>journal,enumerable:true}),
    {text:'x'.repeat(32769)}]) assert.throws(()=>readTransfer(payload));
  const prefix=pairing();
  const candidate='a=candidate:22222222222 1 udp 210001 192.168.1.2 5555 typ host generation 0 network-id 1 network-cost 10 ufrag abcd\r\n';
  let p;
  for(let i=1;i<80;i++){
    const text=JSON.stringify({...prefix,sdp:prefix.sdp+candidate.repeat(i)});
    if(Buffer.byteLength(JSON.stringify({text}))>8000) {
      assert.throws(()=>prepareFile(text));
      assert.throws(()=>readTransfer({text}));
      break;
    }
    p=prepareFile(text).payload;
  }
  assert.ok(Buffer.byteLength(JSON.stringify(p))>7800);
  assert.equal(readTransfer(p).text===p.text,true);
  const big=journal.replaceAll(/^(A test scene\.|The path ends\.|A bridge crosses the gap\.|Cross the bridge\.|The other bank is reachable\.|Is the bridge easy to find\?)$/gm,'木'.repeat(500));
  assert.throws(()=>prepareFile(big));
});
