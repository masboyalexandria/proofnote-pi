'use strict';
const crypto = require('node:crypto');

const PI_API_BASE = 'https://api.minepi.com/v2';
const GENESIS = 'GENESIS';

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

// Canonical agreement content: field order fixed so hashes are reproducible.
function canonicalAgreement(a) {
  return JSON.stringify({
    v: 1,
    id: a.id,
    title: a.title,
    creator: a.creator,
    counterparty: a.counterparty,
    amountPi: a.amountPi,
    terms: a.terms,
    createdAt: a.createdAt,
  });
}

function agreementHash(a, prevHash) {
  return sha256Hex(canonicalAgreement(a) + '|' + prevHash);
}

function shortId() {
  return 'PN-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

function publicView(a) {
  return {
    id: a.id,
    title: a.title,
    creator: a.creator,
    counterparty: a.counterparty,
    amountPi: a.amountPi,
    terms: a.terms,
    createdAt: a.createdAt,
    status: a.status,
    paymentId: a.paymentId || null,
    txid: a.txid || null,
    hash: a.hash,
    prevHash: a.prevHash,
    confirmedBy: a.confirmedBy || null,
    confirmedAt: a.confirmedAt || null,
  };
}

function verifyIntegrity(a) {
  return agreementHash(a, a.prevHash) === a.hash;
}

// ---------------- Persistent store ----------------
// Production: Vercel Blob. Each agreement version is written to a unique
// pathname agreements/<id>/<seq>-<rand>.json so reads never hit a stale CDN
// copy; the latest version per id wins. Local dev (no BLOB_READ_WRITE_TOKEN)
// falls back to an in-memory map with the same async interface.
const PREFIX = 'agreements/';
const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
let blobSdk = null;
if (useBlob) {
  try { blobSdk = require('@vercel/blob'); } catch { blobSdk = null; }
}
const memory = new Map();

async function blobListAll() {
  const out = [];
  let cursor;
  do {
    const r = await blobSdk.list({ prefix: PREFIX, limit: 1000, cursor });
    out.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

async function blobFetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

function latestById(blobs) {
  const byId = new Map();
  for (const b of blobs) {
    const m = b.pathname.match(/^agreements\/([^/]+)\/(\d+)-/);
    if (!m) continue;
    const id = m[1];
    const seq = Number(m[2]);
    const cur = byId.get(id);
    if (!cur || seq > cur.seq) byId.set(id, { seq, url: b.url });
  }
  return byId;
}

async function listAgreements() {
  if (!useBlob || !blobSdk) return [...memory.values()];
  const byId = latestById(await blobListAll());
  const records = [];
  for (const { url } of byId.values()) {
    const rec = await blobFetchJson(url);
    if (rec) records.push(rec);
  }
  records.sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
  return records;
}

async function getAgreement(id) {
  if (!useBlob || !blobSdk) return memory.get(id) || null;
  const byId = latestById(await blobListAll());
  const hit = byId.get(id);
  if (!hit) return null;
  return blobFetchJson(hit.url);
}

async function saveAgreement(a) {
  a.seq = (a.seq || 0) + 1;
  if (!useBlob || !blobSdk) {
    memory.set(a.id, a);
    return a;
  }
  const rand = crypto.randomBytes(3).toString('hex');
  await blobSdk.put(PREFIX + a.id + '/' + a.seq + '-' + rand + '.json', JSON.stringify(a), {
    access: 'public',
    addRandomSuffix: false,
    contentType: 'application/json',
  });
  return a;
}

async function lastChainHash() {
  const all = await listAgreements();
  if (!all.length) return GENESIS;
  return all[all.length - 1].hash;
}

const DEMOS = [
  {
    id: 'PN-DEMO0001',
    title: 'Logo design payment',
    creator: 'demo_seller',
    counterparty: 'demo_buyer',
    amountPi: 12.5,
    terms: 'Logo delivered as PNG + source file. Payment on delivery.',
    createdAt: '2026-12-01T09:00:00.000Z',
    status: 'CONFIRMED',
    paymentId: 'demo-payment-0001',
    txid: 'demo-tx-0001',
    confirmedBy: 'demo_buyer',
    confirmedAt: '2026-12-01T09:05:00.000Z',
  },
  {
    id: 'PN-DEMO0002',
    title: 'Phone repair deposit',
    creator: 'demo_buyer',
    counterparty: 'demo_repairshop',
    amountPi: 4,
    terms: 'Deposit for screen replacement. Balance after pickup.',
    createdAt: '2026-12-03T14:30:00.000Z',
    status: 'PAID',
    paymentId: 'demo-payment-0002',
    txid: 'demo-tx-0002',
    confirmedBy: null,
    confirmedAt: null,
  },
];

let seeded = false;
async function ensureSeeded() {
  if (seeded) return;
  seeded = true;
  const existing = await getAgreement('PN-DEMO0001');
  if (existing) return;
  let prev = GENESIS;
  for (const d of DEMOS) {
    const rec = { ...d, prevHash: prev, seq: 0 };
    rec.hash = agreementHash(rec, prev);
    prev = rec.hash;
    await saveAgreement(rec);
  }
}

// ---------------- Pi Platform API ----------------
async function piApi(path, { method = 'GET', apiKey = false, accessToken = null, body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    const key = process.env.PI_API_KEY;
    if (!key) {
      const err = new Error('PI_API_KEY is not configured on the server yet.');
      err.code = 'PI_KEY_MISSING';
      throw err;
    }
    headers.Authorization = 'Key ' + key;
  } else if (accessToken) {
    headers.Authorization = 'Bearer ' + accessToken;
  }
  const res = await fetch(PI_API_BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* keep null */ }
  if (!res.ok) {
    const err = new Error('Pi Platform API error ' + res.status + ': ' + text.slice(0, 300));
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

async function verifyAccessToken(accessToken) {
  return piApi('/me', { accessToken });
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

module.exports = {
  GENESIS,
  agreementHash,
  canonicalAgreement,
  shortId,
  publicView,
  verifyIntegrity,
  listAgreements,
  getAgreement,
  saveAgreement,
  lastChainHash,
  ensureSeeded,
  piApi,
  verifyAccessToken,
  sendJson,
  readBody,
  persistent: useBlob && Boolean(blobSdk),
};
