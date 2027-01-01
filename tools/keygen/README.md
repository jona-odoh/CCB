# CCB Asset Declaration — License Key Generator

Standalone offline tool for issuing and renewing yearly Ed25519-signed licenses for CCB State Offices.
Uses Node.js built-in `node:crypto` (Node 18+) — **zero external npm dependencies**.

> **SECURITY**: Keep `private_key.pem` strictly offline and NEVER commit it to Git or ship it with the app. `tools/keygen/*.pem` is ignored in `.gitignore`.

## 1. Generate Vendor Keypair (One-Time)

```bash
node tools/keygen/keygen.js generate-keypair
```

This creates:
- `tools/keygen/private_key.pem` — keep offline in a secure vault.
- `tools/keygen/public_key.txt` — raw 32-byte Base64 public key.

Copy the Base64 string from `public_key.txt` into `EMBEDDED_PUBLIC_KEY_B64` in `src/services/license.js` before building the installer.

## 2. Issue a 1-Year License for a State Office

Ask the state office for their **Machine ID** (shown on Settings → License) if you want machine-bound activation, or omit `--machine-id` for an unbound state-office license.

```bash
node tools/keygen/keygen.js issue-license \
  --state "NAS" \
  --office "Code of Conduct Bureau, Nasarawa State Office" \
  --machine-id "CCB-1A2B3C4D-9E8F7A6B" \
  --plan standard \
  --days 365 \
  --private-key tools/keygen/private_key.pem \
  --out license_nas.txt
```

## 3. Renew an Existing License

Extends 365 days from current expiry if renewed early, or from today if already expired:

```bash
node tools/keygen/keygen.js renew-license \
  --license-key "<EXISTING_KEY>" \
  --private-key tools/keygen/private_key.pem \
  --days 365 \
  --out license_nas_renewed.txt
```

## 4. Verify a License Key

Verifies using both `node:crypto` and WebCrypto `crypto.subtle` Ed25519 (exact same algorithm used in `src/services/license.js`):

```bash
node tools/keygen/keygen.js verify-license \
  --license-key "<KEY>" \
  --public-key tools/keygen/public_key.txt
```
