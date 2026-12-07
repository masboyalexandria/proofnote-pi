'use strict';
const { getAgreement, saveAgreement, ensureSeeded, publicView, sendJson, readBody, piApi } = require('./_lib');

// POST /api/payments-approve  { paymentId, agreementId }
// Server-Side Approval (phase 2 of the Pi U2A flow). We only approve when the
// payment matches an OPEN agreement: same amount, metadata.agreementId match.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  await ensureSeeded();
  const { paymentId, agreementId } = await readBody(req);
  if (!paymentId || !agreementId) return sendJson(res, 400, { error: 'paymentId_and_agreementId_required' });
  const a = await getAgreement(agreementId);
  if (!a) return sendJson(res, 404, { error: 'agreement_not_found' });
  if (a.status !== 'OPEN') return sendJson(res, 409, { error: 'agreement_not_open', status: a.status });

  try {
    const payment = await piApi('/payments/' + encodeURIComponent(paymentId), { apiKey: true });
    const metaId = payment && payment.metadata && payment.metadata.agreementId;
    if (metaId !== agreementId) {
      return sendJson(res, 400, { error: 'payment_metadata_mismatch' });
    }
    if (Number(payment.amount) !== Number(a.amountPi)) {
      return sendJson(res, 400, { error: 'payment_amount_mismatch', expected: a.amountPi, got: payment.amount });
    }
    const approved = await piApi('/payments/' + encodeURIComponent(paymentId) + '/approve', { method: 'POST', apiKey: true });
    a.paymentId = paymentId;
    await saveAgreement(a);
    return sendJson(res, 200, { approved: true, payment: approved, agreement: publicView(a) });
  } catch (e) {
    const status = e.code === 'PI_KEY_MISSING' ? 503 : 502;
    return sendJson(res, status, { error: 'approval_failed', detail: e.message });
  }
};
