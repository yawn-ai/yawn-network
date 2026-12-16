// Local format adapter. The host is responsible for peer verification and consent.
import {description} from './link.js'
const bytes = value => new TextEncoder().encode(value).length;
const pairSchema = 'yawn.network.link.v1';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const scenes = new Set(['start', 'ftue', 'forest', 'bridge', 'office', 'skydive', 'overworld', 'frontal']);
const deny = () => { throw new Error('Choose a supported Company pairing file or a read-only Nestheads scene note.'); };
function requireTrue(ok) { if (!ok) deny(); }

function exact(obj, names) {
  requireTrue(obj && Object.getPrototypeOf(obj) === Object.prototype &&
    Reflect.ownKeys(obj).length === names.length && names.every(name => {
      const d = Object.getOwnPropertyDescriptor(obj, name);
      return d?.enumerable && Object.hasOwn(d, 'value');
    }));
}

// Keep the original SDP bytes. The separate Company code comparison covers them.
function pairing(data) {
  exact(data, ['schema', 'type', 'session', 'sdp']);
  const {schema, type, session, sdp} = data;
  requireTrue(schema === pairSchema && ['offer', 'answer'].includes(type) &&
    typeof session === 'string' && uuid.test(session) && typeof sdp === 'string');
  try { description(sdp, type) } catch { deny() }
  const lines = sdp.replace(/\r?\n$/, '').split(/\r?\n/);
  requireTrue(lines[0] === 'v=0' && lines.length <= 128);
  const fields = new Set();
  let candidates = 0;
  const attributes = [
    /^v=0$/, /^o=- \d{1,20} \d+ IN IP[46] [a-fA-F0-9.:]+$/, /^s=-$/, /^t=0 0$/,
    /^a=group:BUNDLE \d+$/, /^a=extmap-allow-mixed$/, /^a=msid-semantic: ?WMS ?$/,
    /^m=application \d{1,5} UDP\/DTLS\/SCTP webrtc-datachannel$/,
    /^c=IN IP[46] [a-fA-F0-9.:]+$/, /^a=mid:\d+$/, /^a=end-of-candidates$/,
    /^a=ice-ufrag:[A-Za-z0-9+/]{4,256}$/, /^a=ice-pwd:[A-Za-z0-9+/]{22,256}$/,
    /^a=ice-options:trickle(?: renomination)?$/, /^a=setup:(?:actpass|active|passive)$/,
    /^a=fingerprint:sha-256 (?:[\da-fA-F]{2}:){31}[\da-fA-F]{2}$/,
    /^a=sctp-port:\d{1,5}$/, /^a=max-message-size:\d{1,12}$/
  ];
  for (const line of lines) {
    if (line.startsWith('a=candidate:')) {
      requireTrue(/^a=candidate:[a-z0-9+/]{1,32} 1 (?:tcp|udp) \d{1,10} (?:[\da-f.:]{2,45}|[a-z0-9-]{1,63}\.local) \d{1,5} typ host(?: tcptype (?:active|passive|so))?(?: (?:generation|network-id|network-cost) \d{1,10}| ufrag [a-z0-9+/]{4,256})*$/i.test(line));
      candidates++;
      continue;
    }
    const field = line.split(/[ :]/, 1)[0];
    requireTrue(!fields.has(field) && attributes.some(pattern => pattern.test(line)));
    fields.add(field);
  }
  requireTrue(candidates && ['m=application','a=fingerprint','a=ice-pwd','a=ice-ufrag','a=sctp-port','a=setup'].every(f => fields.has(f)));
  requireTrue(type === 'offer' ? lines.includes('a=setup:actpass') :
    lines.includes('a=setup:active') || lines.includes('a=setup:passive'));
  const kind = type === 'offer' ? 'invitation' : 'reply';
  return {title: 'Company ' + kind, filename: 'yawn-' + kind + '.txt',
    preview: 'Private, temporary pairing details for Company. Only send to the intended device. Compare the separate Company codes.',
    text: JSON.stringify({schema, type, session, sdp})};
}

function prose(line, max = 500) {
  requireTrue(typeof line === 'string' && line.trim() === line && line.length > 0 && line.length <= max);
  // Plain, single-line prose. Reject markup, paths, addresses and obvious secrets.
  requireTrue(!/[\p{C}\p{Zl}\p{Zp}<>\\@{}\[\]\x60=#|]/u.test(line) &&
    !/(?:\S\/|\/\S|(?:https?|data|file|blob|javascript):|\b(?:authorization|bearer|password|passwd|secret|token|credentials?|api[ _-]?key|session|checkpoint|base64|cookie|voice|audio|sdp)\b|[a-z0-9_+.-]{40,}|(?:\d+\.){3}\d+|\b(?:gh[pousr]_|github_pat_|sk-)[\w-]+)/i.test(line));
  return line;
}

function review(data) {
  exact(data, ['map', 'records']);
  requireTrue(data.map === 'Nestheads' && Array.isArray(data.records) && data.records.length === 1);
  const r = data.records[0];
  exact(r, ['id','title','source','statement','recordType','category','condition','currentReading','desired','criterion']);
  const scene = typeof r.source === 'string' && /^Nestheads pilot \/ ([a-z]+) \/ target \/ 0\.1\.0$/.exec(r.source)?.[1];
  requireTrue(scenes.has(scene) && typeof r.id === 'string' && r.id.startsWith('nh-') && uuid.test(r.id.slice(3)) &&
    r.category === 'customer' && r.recordType === 'CORRECTION' && r.title === r.condition &&
    prose(r.title, 140).includes(' · ') && prose(r.currentReading) && prose(r.desired) && prose(r.criterion));
  requireTrue(r.statement === 'Player suggestion for review. Current state — ' + r.currentReading + ' Desired state — ' + r.desired);
  return {title:'Nestheads scene review', filename:'nestheads-' + scene + '-review.json',
    preview:[r.title, r.currentReading, r.desired, r.criterion].join('\n'), text:JSON.stringify(data)};
}

function sceneNote(input) {
  let source = input.replace(/\r\n/g, '\n');
  // A saved target can carry a local checkpoint and play history. They stay here.
  const cut = source.indexOf('\n## Local checkpoint\n');
  if (cut !== -1) source = source.slice(0, cut);
  const blocks = source.trimEnd().split('\n\n');
  const header = blocks.shift().split('\n');
  const game = header[3] === 'displayTitle: Nest Heads';
  const level = header[1] === 'type: level';
  const key = /^coordinate: nestheads\/([a-z-]+)$/.exec(header[2])?.[1];
  requireTrue(scenes.has(key) || (!game && key === 'nestville-west'));
  const expect = value => requireTrue(blocks.shift() === value);
  const take = (prefix, limit) => {
    const item = blocks.shift();
    requireTrue(item?.startsWith(prefix));
    return prose(item.slice(prefix.length), limit);
  };
  const same = expected => requireTrue(header.join('\n') === expected.join('\n'));
  const end = ['mutationAuthorized: false','externalEffectsAuthorized: false','---'];
  let title;
  if (game) {
    const name = prose(header[4]?.slice(11), 70);
    same(['---',level ? 'type: level' : 'type: objective',header[2],header[3],'levelName: ' + name,
      level ? 'source: browser-prototype' : 'source: local-feedback-draft', ...end]);
    title = name;
    expect(level ? '# Nest Heads / ' + name : '# ' + name + ' feedback');
    if (level) take('## Level Brief\n');
    else take('## Target\nSelected: ', 80);
    const match = /^## Current -> Desired\nCurrent: (.+)\nDesired: (.+)$/.exec(blocks.shift());
    requireTrue(match && prose(match[1]) && prose(match[2]));
    if (level) {
      const [heading, ...targets] = (blocks.shift() || '').split('\n');
      requireTrue(heading === '## Targets' && targets.length >= 1 && targets.length <= 12 &&
        targets.every(item => item.startsWith('- ') && prose(item.slice(2), 80)));
    }
    take('## Move\n');
    take('## Proof\n');
    const [heading, boundary, ...tail] = (blocks.shift() || '').split('\n');
    requireTrue(heading === '## Boundary' && prose(boundary) && (level ? tail.length === 0 :
      tail.length === 1 && tail[0] === 'This local draft grants no permission to send feedback or change the game.'));
    if (cut !== -1) requireTrue(!level);
  } else {
    requireTrue(cut === -1);
    const date = /^date: (\d{4}-\d{2}-\d{2})$/.exec(header[4])?.[1];
    requireTrue(date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date));
    same(['---','type: objective',header[2],'source: nestheads-dev-log','date: ' + date,...end]);
    title = take('# ', 100);
    take('');
    for (const label of ['Current','Desired','Move','Proof','Next playtest']) take('## ' + label + '\n');
    expect('https://nestheads.com/autonomous-game-development/' + date);
  }
  requireTrue(blocks.length === 0);
  const text = source.trimEnd() + '\n';
  return {title:'Nestheads · ' + title, filename:'nestheads-' + key + '.yawn', preview:text, text};
}

function parse(text) {
  requireTrue(typeof text === 'string' && bytes(text) <= 32768);
  let parsed;
  if (text.startsWith('---')) parsed = sceneNote(text);
  else {
    let data;
    try { data = JSON.parse(text); } catch { deny(); }
    // Both exporters use JSON.stringify. Refuse ambiguous duplicate properties.
    requireTrue(text.trim().replace(/\r\n/g, '\n') === JSON.stringify(data) ||
      text.trim().replace(/\r\n/g, '\n') === JSON.stringify(data, null, 2));
    parsed = data?.schema === pairSchema ? pairing(data) : review(data);
  }
  requireTrue(bytes(JSON.stringify({text: parsed.text})) <= 8000);
  return parsed;
}

export function prepareFile(text) {
  const {title, preview, text: safe} = parse(text);
  return {title, preview, payload: {text: safe}};
}

export function readTransfer(payload) {
  exact(payload, ['text']);
  const checked = parse(payload.text);
  requireTrue(checked.text === payload.text);
  return checked;
}
