'use strict';
const { sendJson, persistent } = require('./_lib');

module.exports = (req, res) => {
  sendJson(res, 200, {
    ok: true,
    app: 'ProofNote',
    persistentStore: persistent,
    piApiKeyConfigured: Boolean(process.env.PI_API_KEY),
    sandbox: process.env.PI_SANDBOX !== 'false',
    note: process.env.PI_API_KEY
      ? 'Pi Platform API key is configured; real Pi auth/payment verification is active.'
      : 'PI_API_KEY not set yet: Pi auth/payment server verification activates once the Testnet app is registered and the key is added in Vercel env.',
  });
};
