# ProofNote — Verifiable Pi Receipts & Agreements

**Pi Next Hackathon entry (Pi Network).** ProofNote turns informal Pi payments between Pioneers into shared, verifiable receipts: create an agreement, pay with the official Pi payment flow, and both sides get a receipt anyone can verify by ID — no more screenshot disputes.

Live demo: https://proofnote.vercel.app (open in Pi Browser for Pi sign-in and payments; receipt verification works in any browser).

## How it works

1. **Agree** — a Pioneer creates an agreement: title, counterparty Pi username, amount in Pi, terms.
2. **Pay** — payment runs through Pi's U2A flow (`Pi.createPayment` → server-side approval → blockchain transaction → server-side completion). The backend only approves payments whose amount and `metadata.agreementId` match the agreement.
3. **Prove** — a receipt is issued with a unique ID, the Pi transaction ID, and a SHA-256 hash chained to the previous receipt. The counterparty confirms receipt in-app; only then does the receipt become CONFIRMED.
4. **Verify** — anyone can enter a receipt ID on the public verify page and recompute its integrity — no login needed.

## Pi integration

- Pi JS SDK (`https://sdk.minepi.com/pi-sdk.js`, `Pi.init({version: "2.0"})`) with `Pi.authenticate(['username', 'payments'], onIncompletePaymentFound)`.
- Backend verifies every access token against the Pi Platform API (`GET /v2/me`) before trusting identity.
- U2A payments: `POST /v2/payments/{id}/approve`, `POST /v2/payments/{id}/complete`, `POST /v2/payments/{id}/cancel` with the Server API Key kept server-side only.
- Incomplete payments surfaced by `onIncompletePaymentFound` are completed (if they carry a txid) or cancelled before any new payment starts.
- PiNet-friendly: outside Pi Browser the app serves the public verification experience and guides users into Pi Browser for sign-in and payment. Pi Authentication is the only login; all transactions are in Pi.

## Architecture

- `public/` — mobile-first web UI (no heavy framework).
- `api/` — Node serverless functions: auth verification, agreements CRUD + counterparty confirmation, payment approve/complete/cancel, public verify, health.
- Storage: Vercel Blob, one immutable versioned JSON record per agreement version (`agreements/<id>/<seq>-<rand>.json`); latest version wins, so reads never serve stale CDN copies.
- Hash chain: each receipt stores `hash = SHA-256(canonical agreement || prevHash)`; verification recomputes it.

## Run locally

```bash
npm install
npm test        # smoke tests: full agreement lifecycle
npm run dev     # http://localhost:3314 (add ?preview=1 for the simulated preview flow)
```

Real Pi sign-in/payment verification activates when `PI_API_KEY` (Server API Key from the Pi Developer Portal) is set in the server environment and the app is opened inside Pi Browser. Without it, the app runs its read-only + clearly-labelled preview experience.

## Status

Stage 1 (Dec 2026): MVP live with persistent store and full agreement lifecycle verified in production. Next: Pi Testnet app registration + end-to-end Test-Pi payment test, then Mainnet registration and hackathon submission before 5 Jan 2027 23:59 PST.

## Privacy

ProofNote collects only the Pi username/uid from Pi Authentication, the agreement content users write, and Pi payment identifiers. No emails, phone numbers, passwords, or passphrases are ever requested. See the in-app privacy policy.
