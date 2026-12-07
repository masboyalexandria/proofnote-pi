'use strict';
const { listAgreements, getAgreement, saveAgreement, lastChainHash, ensureSeeded, agreementHash, shortId, publicView, sendJson, readBody, verifyAccessToken } = require('./_lib');

// GET  /api/agreements?username=...   list agreements involving a username
// POST /api/agreements  { accessToken, title, counterparty, amountPi, terms }
//   Creates an agreement. Creator identity comes from the verified Pi token,
//   never from a client-supplied username. In preview mode (no token), the
//   client sends previewUser and the record is marked preview-only.
module.exports = async (req, res) => {
  await ensureSeeded();
  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://localhost');
    const username = url.searchParams.get('username') || '';
    const all = await listAgreements();
    const mine = username
      ? all.filter(a => a.creator === username || a.counterparty === username)
      : all;
    return sendJson(res, 200, { agreements: mine.map(publicView) });
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    let creator = null;
    let preview = false;
    if (body.accessToken) {
      try {
        const me = await verifyAccessToken(body.accessToken);
        creator = me.username;
      } catch (e) {
        return sendJson(res, 401, { error: 'token_verification_failed', detail: e.message });
      }
    } else if (body.previewUser) {
      creator = String(body.previewUser).slice(0, 40);
      preview = true;
    } else {
      return sendJson(res, 400, { error: 'accessToken_required' });
    }

    const title = String(body.title || '').trim().slice(0, 120);
    const counterparty = String(body.counterparty || '').trim().slice(0, 40);
    const terms = String(body.terms || '').trim().slice(0, 500);
    const amountPi = Number(body.amountPi);
    if (!title || !counterparty || !terms) {
      return sendJson(res, 400, { error: 'title_counterparty_terms_required' });
    }
    if (!Number.isFinite(amountPi) || amountPi <= 0 || amountPi > 100000) {
      return sendJson(res, 400, { error: 'amountPi_invalid' });
    }
    if (counterparty === creator) {
      return sendJson(res, 400, { error: 'counterparty_must_differ' });
    }

    const a = {
      id: shortId(),
      title,
      creator,
      counterparty,
      amountPi,
      terms,
      createdAt: new Date().toISOString(),
      status: 'OPEN',
      paymentId: null,
      txid: null,
      confirmedBy: null,
      confirmedAt: null,
      preview,
      seq: 0,
    };
    a.prevHash = await lastChainHash();
    a.hash = agreementHash(a, a.prevHash);
    await saveAgreement(a);
    return sendJson(res, 201, { agreement: publicView(a) });
  }

  return sendJson(res, 405, { error: 'method_not_allowed' });
};
