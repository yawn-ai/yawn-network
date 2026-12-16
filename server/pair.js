import {createHmac, randomBytes} from 'node:crypto';
import {isIP} from 'node:net';

const lifetime = 300;
const maxBytes = 12_288;
const tooLarge = Symbol('oversize request');

function validBox(box) {
  return typeof box === 'string' && /^[A-Za-z0-9_-]{100,12000}$/.test(box) &&
    Buffer.from(box, 'base64url').toString('base64url') === box;
}

function validRequest(value) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const keys = Object.keys(value);
  if (!keys.includes('op') || !keys.includes('id') || typeof value.id !== 'string' ||
      !/^[0-9a-f]{64}$/.test(value.id)) return false;
  if (value.op === 'put') return keys.length === 3 && keys.includes('box') && validBox(value.box);
  return keys.length === 2 && (value.op === 'get' || value.op === 'delete');
}

function sameOrigin(headers) {
  const {host, origin} = headers;
  return typeof host === 'string' && host.length <= 253 &&
    /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/.test(host) &&
    origin === 'https://' + host && headers['x-forwarded-proto'] === 'https' &&
    (!headers['sec-fetch-site'] || headers['sec-fetch-site'] === 'same-origin');
}

// Use a bounded stream when available. Node adapters may already have parsed the body.
async function readBody(req) {
  const size = req.headers['content-length'];
  if (size !== undefined && (!/^\d+$/.test(size) || Number(size) > maxBytes)) throw tooLarge;
  let raw;
  if (!req.readableEnded && typeof req[Symbol.asyncIterator] === 'function') {
    let count = 0;
    const chunks = [];
    const stream = req.iterator?.({destroyOnReturn:false}) ?? req;
    for await (const chunk of stream) {
      count += Buffer.byteLength(chunk);
      if (count > maxBytes) throw tooLarge;
      chunks.push(Buffer.from(chunk));
    }
    if (count) raw = Buffer.concat(chunks).toString('utf8');
  }
  if (raw === undefined) {
    const body = req.body;
    raw = Buffer.isBuffer(body) ? body.toString('utf8') :
      typeof body === 'string' ? body : JSON.stringify(body);
  }
  if (typeof raw !== 'string') return null;
  if (Buffer.byteLength(raw) > maxBytes) throw tooLarge;
  const value = JSON.parse(raw);
  // The three fields use plain ASCII. Also refuse duplicate keys on raw requests.
  if (!validRequest(value) || raw.replace(/[ \t\r\n]/g, '') !== JSON.stringify(value)) return null;
  return value;
}

// Short-lived buckets are local to a warm instance. This is a load guard only.
function limiter() {
  const key = randomBytes(32);
  const counters = new Map();
  let until = 0;
  return (req, now) => {
    if (now >= until) {
      counters.clear();
      until = now + 60_000;
    }
    const ip = req.headers['x-vercel-forwarded-for'] ?? req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress;
    const client = createHmac('sha256', key).update(typeof ip === 'string' && isIP(ip) ? ip : 'unknown').digest('hex');
    if (!counters.has(client)) {
      if (counters.size >= 2048) return null;
      counters.set(client, {requests:0, get:0, put:0, delete:0});
    }
    const bucket = counters.get(client);
    return ++bucket.requests <= 210 ? bucket : null;
  };
}

export function createPairHandler({cache, now = Date.now}) {
  const limit = limiter();
  const writing = new Set();
  return async function pair(req, res) {
    const headers = req.headers;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    function send(status, box) {
      res.statusCode = status;
      res.end(JSON.stringify(box === undefined ? {ok:status === 200} : {ok:true, box}));
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(405);
    }
    if (!sameOrigin(headers)) return send(403);
    if (req.url?.includes('?')) return send(400);
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type']) ||
        headers['content-encoding']) return send(415);
    const bucket = limit(req, now());
    if (!bucket) return send(429);
    let body;
    try { body = await readBody(req); }
    catch (error) {
      if (error === tooLarge) req.resume?.();
      return send(error === tooLarge ? 413 : 400);
    }
    if (!body) return send(400);
    const {op, id, box} = body;
    if (++bucket[op] > (op === 'get' ? 150 : 20)) return send(429);

    // No distributed compare-and-set. Keys must be unpredictable and clients
    // must authenticate every envelope even if two writers race.
    if (writing.has(id)) return send(409);
    if (op === 'put') {
      if (writing.size >= 256) return send(503);
      writing.add(id);
    }
    try {
      const store = typeof cache === 'function' ? cache() : cache;
      if (op === 'delete') {
        await store.delete(id);
        return send(200);
      }
      const previous = await store.get(id);
      const time = now();
      if (previous != null) {
        if (!Number.isSafeInteger(previous.expires) || previous.expires > time + lifetime * 1000 ||
            !validBox(previous.box)) return send(503);
        if (previous.expires > time) return op === 'put' ? send(409) : send(200, previous.box);
        if (op === 'get') {
          await store.delete(id);
          return send(404);
        }
      }
      if (op === 'get') return send(404);
      await store.set(id, {box, expires:time + lifetime * 1000}, {ttl:lifetime, name:''});
      return send(200);
    } catch {
      return send(503);
    } finally {
      if (op === 'put') writing.delete(id);
    }
  };
}
