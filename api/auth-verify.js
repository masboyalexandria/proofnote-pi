'use strict';
const { sendJson, readBody, verifyAccessToken } = require('./_lib');

// POST /api/auth/verify  { accessToken }
// Verifies the Pi access token against the Platform API /me endpoint and
// returns the canonical user record. The client-supplied user object is never
// trusted (Pi SDK reference: backend must verify identity with /me).
module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });
  const { accessToken } = await readBody(req);
  if (!accessToken) return sendJson(res, 400, { error: 'accessToken_required' });
  try {
    const me = await verifyAccessToken(accessToken);
    return sendJson(res, 200, { user: { uid: me.uid, username: me.username } });
  } catch (e) {
    return sendJson(res, 401, { error: 'token_verification_failed', detail: e.message });
  }
};
