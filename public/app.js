'use strict';

const state = {
  mode: 'browser', // 'pi' | 'preview' | 'browser'
  user: null,      // { uid, username }
  accessToken: null,
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const previewRequested = params.get('preview') === '1';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.detail || json.error || ('HTTP ' + res.status));
  return json;
}

function statusBadge(status) {
  const cls = status === 'CONFIRMED' ? 'ok' : status === 'PAID' ? 'warn' : '';
  return '<span class="badge ' + cls + '">' + esc(status) + '</span>';
}

function receiptHtml(r, integrity) {
  const explorer = r.txid && !String(r.txid).startsWith('demo-') && !String(r.txid).startsWith('preview-')
    ? '<dt>Transaction</dt><dd class="mono">' + esc(r.txid) + '</dd>'
    : (r.txid ? '<dt>Transaction</dt><dd class="mono">' + esc(r.txid) + ' (demo)</dd>' : '');
  return '<div class="receipt">'
    + '<div>' + statusBadge(r.status) + ' '
    + (integrity ? '<span class="badge ' + (integrity === 'VALID' ? 'ok' : 'warn') + '">Integrity: ' + esc(integrity) + '</span>' : '')
    + '</div><dl>'
    + '<dt>Receipt ID</dt><dd class="mono">' + esc(r.id) + '</dd>'
    + '<dt>Title</dt><dd>' + esc(r.title) + '</dd>'
    + '<dt>From</dt><dd>' + esc(r.creator) + '</dd>'
    + '<dt>To</dt><dd>' + esc(r.counterparty) + '</dd>'
    + '<dt>Amount</dt><dd>' + esc(r.amountPi) + ' Pi</dd>'
    + '<dt>Terms</dt><dd>' + esc(r.terms) + '</dd>'
    + '<dt>Created</dt><dd>' + esc(r.createdAt) + '</dd>'
    + explorer
    + (r.confirmedBy ? '<dt>Confirmed by</dt><dd>' + esc(r.confirmedBy) + ' at ' + esc(r.confirmedAt) + '</dd>' : '')
    + '<dt>Hash</dt><dd class="mono">' + esc(r.hash) + '</dd>'
    + '</dl></div>';
}

// ---------- Pi SDK ----------
function initPi() {
  if (typeof Pi === 'undefined') return false;
  try {
    Pi.init({ version: '2.0', sandbox: true });
    return true;
  } catch {
    return false;
  }
}

async function onIncompletePaymentFound(payment) {
  // Per SDK reference: resolve the incomplete payment before starting a new
  // one. If it already has a txid, complete it server-side; otherwise cancel.
  try {
    if (payment.transaction && payment.transaction.txid) {
      await api('/api/payments-complete', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: payment.identifier,
          txid: payment.transaction.txid,
          agreementId: payment.metadata && payment.metadata.agreementId,
        }),
      });
    } else {
      await api('/api/payments-cancel', {
        method: 'POST',
        body: JSON.stringify({ paymentId: payment.identifier }),
      });
    }
  } catch (e) {
    console.warn('incomplete payment handling failed', e);
  }
}

async function signInWithPi() {
  const auth = await Pi.authenticate(['username', 'payments'], onIncompletePaymentFound);
  const verified = await api('/api/auth-verify', {
    method: 'POST',
    body: JSON.stringify({ accessToken: auth.accessToken }),
  });
  state.mode = 'pi';
  state.accessToken = auth.accessToken;
  state.user = verified.user;
  renderSession();
  await loadMine();
}

function payWithPi(agreement) {
  return new Promise((resolve, reject) => {
    Pi.createPayment(
      {
        amount: agreement.amountPi,
        memo: 'ProofNote: ' + agreement.title,
        metadata: { agreementId: agreement.id },
      },
      {
        onReadyForServerApproval: async (paymentId) => {
          try {
            await api('/api/payments-approve', {
              method: 'POST',
              body: JSON.stringify({ paymentId, agreementId: agreement.id }),
            });
          } catch (e) { reject(e); }
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          try {
            const done = await api('/api/payments-complete', {
              method: 'POST',
              body: JSON.stringify({ paymentId, txid, agreementId: agreement.id }),
            });
            resolve(done.agreement);
          } catch (e) { reject(e); }
        },
        onCancel: () => reject(new Error('Payment cancelled.')),
        onError: (err) => reject(err instanceof Error ? err : new Error('Payment failed.')),
      }
    );
  });
}

// ---------- Preview mode ----------
function signInPreview() {
  state.mode = 'preview';
  state.user = { uid: 'preview', username: 'preview_pioneer' };
  renderSession();
  loadMine();
}

async function payPreview(agreement) {
  const done = await api('/api/preview-pay', {
    method: 'POST',
    body: JSON.stringify({ agreementId: agreement.id, previewUser: state.user.username }),
  });
  return done.agreement;
}

// ---------- UI ----------
function renderSession() {
  const box = $('sessionBox');
  if (state.user) {
    box.innerHTML = 'Signed in as <strong>' + esc(state.user.username) + '</strong>'
      + (state.mode === 'preview' ? ' (preview)' : '');
    $('signInBtn').classList.add('hidden');
    $('tryPreviewBtn').classList.add('hidden');
    $('createCard').classList.remove('hidden');
    $('mineCard').classList.remove('hidden');
  } else {
    box.textContent = 'Not signed in';
  }
}

async function loadMine() {
  if (!state.user) return;
  const data = await api('/api/agreements?username=' + encodeURIComponent(state.user.username));
  const list = $('mineList');
  if (!data.agreements.length) {
    list.innerHTML = '<p class="muted">No agreements yet. Create your first one above.</p>';
    return;
  }
  list.innerHTML = data.agreements.map((a) => {
    let actions = '';
    if (a.status === 'OPEN' && a.creator === state.user.username) {
      actions += '<button class="btn primary" data-pay="' + esc(a.id) + '">Pay ' + esc(a.amountPi) + ' Pi</button>';
    }
    if (a.status === 'PAID' && a.counterparty === state.user.username) {
      actions += '<button class="btn primary" data-confirm="' + esc(a.id) + '">Confirm receipt</button>';
    }
    return receiptHtml(a) + (actions ? '<div style="margin-top:8px">' + actions + '</div>' : '');
  }).join('');
  list.querySelectorAll('[data-pay]').forEach((btn) => btn.addEventListener('click', () => handlePay(btn.dataset.pay)));
  list.querySelectorAll('[data-confirm]').forEach((btn) => btn.addEventListener('click', () => handleConfirm(btn.dataset.confirm)));
}

async function handlePay(id) {
  try {
    const { agreement } = await api('/api/agreements/' + encodeURIComponent(id));
    const paid = state.mode === 'pi' ? await payWithPi(agreement) : await payPreview(agreement);
    $('createResult').innerHTML = '<p>Paid. Your receipt:</p>' + receiptHtml(paid);
    await loadMine();
  } catch (e) {
    $('createResult').innerHTML = '<p class="error">' + esc(e.message) + '</p>';
  }
}

async function handleConfirm(id) {
  try {
    const body = state.mode === 'pi'
      ? { accessToken: state.accessToken }
      : { previewUser: state.user.username };
    await api('/api/agreements/' + encodeURIComponent(id) + '/confirm', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    await loadMine();
  } catch (e) {
    $('createResult').innerHTML = '<p class="error">' + esc(e.message) + '</p>';
  }
}

// ---------- Wire up ----------
document.addEventListener('DOMContentLoaded', async () => {
  const piReady = initPi();
  let health = null;
  try { health = await api('/api/health'); } catch { /* offline */ }

  if (previewRequested) {
    $('previewBanner').classList.remove('hidden');
    $('tryPreviewBtn').classList.remove('hidden');
    $('signInBtn').classList.add('hidden');
  } else if (!piReady || (health && !health.piApiKeyConfigured)) {
    // Outside Pi Browser, or server key not configured yet: read-only PiNet
    // experience + preview offer. Real sign-in activates in Pi Browser once
    // the app is registered and PI_API_KEY is set.
    $('browserBanner').classList.remove('hidden');
    $('tryPreviewBtn').classList.remove('hidden');
    if (!piReady) $('signInBtn').classList.add('hidden');
  }

  $('signInBtn').addEventListener('click', async () => {
    try { await signInWithPi(); }
    catch (e) { $('sessionBox').innerHTML = '<span class="error">' + esc(e.message) + '</span>'; }
  });
  $('tryPreviewBtn').addEventListener('click', signInPreview);

  $('verifyForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = $('verifyInput').value.trim();
    const box = $('verifyResult');
    box.innerHTML = '<p class="muted">Checking…</p>';
    try {
      const data = await api('/api/verify/' + encodeURIComponent(id));
      box.innerHTML = receiptHtml(data.receipt, data.integrity);
    } catch (e) {
      box.innerHTML = '<p class="error">Receipt not found. Check the ID and try again.</p>';
    }
  });

  $('createForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const payload = {
      title: fd.get('title'),
      counterparty: fd.get('counterparty'),
      amountPi: Number(fd.get('amountPi')),
      terms: fd.get('terms'),
    };
    if (state.mode === 'pi') payload.accessToken = state.accessToken;
    else payload.previewUser = state.user.username;
    try {
      const { agreement } = await api('/api/agreements', { method: 'POST', body: JSON.stringify(payload) });
      $('createResult').innerHTML = '<p>Agreement created. Pay to issue the receipt:</p>' + receiptHtml(agreement)
        + '<div style="margin-top:8px"><button class="btn primary" id="payNowBtn">Pay ' + esc(agreement.amountPi) + ' Pi</button></div>';
      $('payNowBtn').addEventListener('click', () => handlePay(agreement.id));
      ev.target.reset();
      await loadMine();
    } catch (e) {
      $('createResult').innerHTML = '<p class="error">' + esc(e.message) + '</p>';
    }
  });

  renderSession();
});
