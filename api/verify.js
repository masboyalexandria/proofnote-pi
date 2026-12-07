'use strict';
const { getAgreement, ensureSeeded, publicView, verifyIntegrity, sendJson } = require('./_lib');

// GET /api/verify/:receiptId  (rewritten to /api/verify?id=...)
// Public verification (PiNet-friendly, no login): returns the receipt plus a
// recomputed integrity check over its canonical content + chain link.
module.exports = async (req, res) => {
  await ensureSeeded();
  const url = new URL(req.url, 'http://localhost');
  const id = url.searchParams.get('id') || '';
  const a = await getAgreement(id);
  if (!a) return sendJson(res, 404, { found: false, error: 'receipt_not_found' });
  return sendJson(res, 200, {
    found: true,
    integrity: verifyIntegrity(a) ? 'VALID' : 'INVALID',
    receipt: publicView(a),
    explorer: a.txid && !String(a.txid).startsWith('demo-') && !String(a.txid).startsWith('preview-')
      ? 'https://blockexplorer.minepi.com/tx/' + a.txid
      : null,
  });
};
