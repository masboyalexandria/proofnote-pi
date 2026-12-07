'use strict';
const { getAgreement, ensureSeeded, publicView, sendJson } = require('./_lib');

// GET /api/agreements/:id  (rewritten to /api/agreement?id=...)
module.exports = async (req, res) => {
  await ensureSeeded();
  const url = new URL(req.url, 'http://localhost');
  const id = url.searchParams.get('id') || '';
  const a = await getAgreement(id);
  if (!a) return sendJson(res, 404, { error: 'agreement_not_found' });
  return sendJson(res, 200, { agreement: publicView(a) });
};
