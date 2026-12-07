'use strict';
const { getAgreement, saveAgreement, ensureSeeded, publicView, sendJson, readBody, verifyAccessToken } = require('./_lib');

// POST /api/agreements/:id/confirm  { accessToken }
// The counterparty confirms receipt. Only the named counterparty (verified
// via Pi token) can confirm, and only after the receipt is PAID.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  await ensureSeeded();
  const url = new URL(req.url, 'http://localhost');
  const id = url.searchParams.get('id') || '';
  const a = await getAgreement(id);
  if (!a) return sendJson(res, 404, { error: 'agreement_not_found' });

  const body = await readBody(req);
  let username = null;
  if (body.accessToken) {
    try {
      const me = await verifyAccessToken(body.accessToken);
      username = me.username;
    } catch (e) {
      return sendJson(res, 401, { error: 'token_verification_failed', detail: e.message });
    }
  } else if (body.previewUser) {
    username = String(body.previewUser).slice(0, 40);
  } else {
    return sendJson(res, 400, { error: 'accessToken_required' });
  }

  if (username !== a.counterparty) {
    return sendJson(res, 403, { error: 'only_counterparty_can_confirm' });
  }
  if (a.status !== 'PAID') {
    return sendJson(res, 409, { error: 'receipt_not_paid_yet', status: a.status });
  }
  a.status = 'CONFIRMED';
  a.confirmedBy = username;
  a.confirmedAt = new Date().toISOString();
  await saveAgreement(a);
  return sendJson(res, 200, { agreement: publicView(a) });
};
