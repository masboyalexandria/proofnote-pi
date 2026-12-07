'use strict';
// Smoke test: boots the dev server on a test port and exercises the core
// flows end to end (health, public verify of seeded receipts, preview
// agreement lifecycle: create -> preview-pay -> counterparty confirm ->
// public verify with integrity check).
const { spawn } = require('node:child_process');
const assert = require('node:assert');

const PORT = 3399;
const BASE = 'http://localhost:' + PORT;

async function req(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}

(async () => {
  const server = spawn('node', ['dev-server.js'], {
    cwd: require('node:path').join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'pipe',
  });
  try {
    await waitUp();

    const health = await req('/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.ok, true);
    console.log('PASS health');

    const demo = await req('/api/verify/PN-DEMO0001');
    assert.strictEqual(demo.status, 200);
    assert.strictEqual(demo.json.found, true);
    assert.strictEqual(demo.json.integrity, 'VALID');
    assert.strictEqual(demo.json.receipt.status, 'CONFIRMED');
    console.log('PASS public verify seeded receipt (integrity VALID)');

    const missing = await req('/api/verify/PN-NOPE');
    assert.strictEqual(missing.status, 404);
    console.log('PASS verify unknown id -> 404');

    const created = await req('/api/agreements', {
      method: 'POST',
      body: JSON.stringify({
        previewUser: 'alice_pi',
        title: 'Tutoring session',
        counterparty: 'bob_pi',
        amountPi: 3.5,
        terms: 'One hour math tutoring, paid in advance.',
      }),
    });
    assert.strictEqual(created.status, 201);
    const id = created.json.agreement.id;
    assert.strictEqual(created.json.agreement.status, 'OPEN');
    console.log('PASS create agreement', id);

    const earlyConfirm = await req('/api/agreements/' + id + '/confirm', {
      method: 'POST',
      body: JSON.stringify({ previewUser: 'bob_pi' }),
    });
    assert.strictEqual(earlyConfirm.status, 409);
    console.log('PASS confirm before payment rejected (409)');

    const paid = await req('/api/preview-pay', {
      method: 'POST',
      body: JSON.stringify({ agreementId: id, previewUser: 'alice_pi' }),
    });
    assert.strictEqual(paid.status, 200);
    assert.strictEqual(paid.json.agreement.status, 'PAID');
    console.log('PASS preview pay -> PAID');

    const wrongConfirm = await req('/api/agreements/' + id + '/confirm', {
      method: 'POST',
      body: JSON.stringify({ previewUser: 'alice_pi' }),
    });
    assert.strictEqual(wrongConfirm.status, 403);
    console.log('PASS creator cannot confirm own receipt (403)');

    const confirmed = await req('/api/agreements/' + id + '/confirm', {
      method: 'POST',
      body: JSON.stringify({ previewUser: 'bob_pi' }),
    });
    assert.strictEqual(confirmed.status, 200);
    assert.strictEqual(confirmed.json.agreement.status, 'CONFIRMED');
    console.log('PASS counterparty confirm -> CONFIRMED');

    const verify = await req('/api/verify/' + id);
    assert.strictEqual(verify.status, 200);
    assert.strictEqual(verify.json.integrity, 'VALID');
    assert.ok(verify.json.receipt.hash);
    assert.ok(verify.json.receipt.prevHash);
    console.log('PASS verify lifecycle receipt (hash chain present, integrity VALID)');

    const approveNoKey = await req('/api/payments-approve', {
      method: 'POST',
      body: JSON.stringify({ paymentId: 'x', agreementId: id }),
    });
    assert.ok([409, 503].includes(approveNoKey.status));
    console.log('PASS real approval path guarded (status ' + approveNoKey.status + ')');

    console.log('\nALL SMOKE TESTS PASSED');
  } finally {
    server.kill();
  }
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
