'use strict';
const { sendJson, readBody, piApi } = require('./_lib');

// POST /api/payments-cancel  { paymentId }
// Marks a payment cancelled on the Pi Platform (used for incomplete payments
// surfaced by onIncompletePaymentFound that cannot be completed).
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  const { paymentId } = await readBody(req);
  if (!paymentId) return sendJson(res, 400, { error: 'paymentId_required' });
  try {
    const cancelled = await piApi('/payments/' + encodeURIComponent(paymentId) + '/cancel', { method: 'POST', apiKey: true });
    return sendJson(res, 200, { cancelled: true, payment: cancelled });
  } catch (e) {
    const status = e.code === 'PI_KEY_MISSING' ? 503 : 502;
    return sendJson(res, status, { error: 'cancel_failed', detail: e.message });
  }
};
