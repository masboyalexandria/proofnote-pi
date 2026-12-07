'use strict';
const { getAgreement, saveAgreement, ensureSeeded, publicView, sendJson, readBody, piApi } = require('./_lib');

// POST /api/payments-complete  { paymentId, txid, agreementId }
// Server-Side Completion (phase 3). Marks the receipt PAID only after the Pi
// Platform API confirms completion for the exact payment + txid.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  await ensureSeeded();
  const { paymentId, txid, agreementId } = await readBody(req);
  if (!paymentId || !txid || !agreementId) {
    return sendJson(res, 400, { error: 'paymentId_txid_agreementId_required' });
  }
  const a = await getAgreement(agreementId);
  if (!a) return sendJson(res, 404, { error: 'agreement_not_found' });

  try {
    const completed = await piApi('/payments/' + encodeURIComponent(paymentId) + '/complete', {
      method: 'POST',
      apiKey: true,
      body: { txid },
    });
    a.paymentId = paymentId;
    a.txid = txid;
    a.status = 'PAID';
    await saveAgreement(a);
    return sendJson(res, 200, { completed: true, payment: completed, agreement: publicView(a) });
  } catch (e) {
    const status = e.code === 'PI_KEY_MISSING' ? 503 : 502;
    return sendJson(res, status, { error: 'completion_failed', detail: e.message });
  }
};
