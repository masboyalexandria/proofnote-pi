'use strict';
const { getAgreement, saveAgreement, ensureSeeded, publicView, sendJson, readBody } = require('./_lib');

// POST /api/preview-pay  { agreementId, previewUser }
// PREVIEW ONLY: simulates a completed Pi payment so the UX can be walked
// outside Pi Browser (judges, desktop). It refuses to touch records that are
// not preview records, and stamps the txid as preview so it can never be
// mistaken for a real blockchain transaction. Real payments always go
// through /api/payments-approve + /api/payments-complete.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  await ensureSeeded();
  const { agreementId, previewUser } = await readBody(req);
  const a = await getAgreement(agreementId);
  if (!a) return sendJson(res, 404, { error: 'agreement_not_found' });
  if (!a.preview) return sendJson(res, 403, { error: 'preview_pay_only_for_preview_records' });
  if (previewUser !== a.creator) return sendJson(res, 403, { error: 'only_creator_pays' });
  if (a.status !== 'OPEN') return sendJson(res, 409, { error: 'agreement_not_open', status: a.status });
  a.paymentId = 'preview-payment-' + a.id;
  a.txid = 'preview-tx-' + a.id;
  a.status = 'PAID';
  await saveAgreement(a);
  return sendJson(res, 200, { preview: true, agreement: publicView(a) });
};
