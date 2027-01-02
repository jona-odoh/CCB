# CCB Asset Declaration — License Key Generator

Standalone offline tool for issuing and renewing yearly Ed25519-signed licenses for CCB State Offices.
Uses Node.js built-in `node:crypto` (Node 18+) — **zero external npm dependencies**.

> **SECURITY**: Always store the private key **outside** this repository (e.g. `C:\dev\ccb-keys\private.pem`). Never commit private keys or issued license files. Both `*.pem` and `license_*.txt` are ignored in `.gitignore`.

## 1. Generate Vendor Keypair (One-Time)

```powershell
node tools/keygen/keygen.js generate-keypair --out-dir C:\dev\ccb-keys
Move-Item -Force C:\dev\ccb-keys\private_key.pem C:\dev\ccb-keys\private.pem
```

Copy the raw 32-byte Base64 public key from `C:\dev\ccb-keys\public_key.txt` into `EMBEDDED_PUBLIC_KEY_B64` in `src/services/license.js` before building the installer.

## 2. Issue a 1-Year License for a State Office

Unbound (state office license):
```powershell
node tools/keygen/keygen.js issue-license `
  --state "NAS" `
  --office "Code of Conduct Bureau Nasarawa State Office" `
  --plan standard `
  --days 365 `
  --private-key C:\dev\ccb-keys\private.pem `
  --out C:\dev\ccb-keys\license_nas.txt
```

Machine-bound (add `--machine-id` from Settings → License):
```powershell
node tools/keygen/keygen.js issue-license `
  --state "NAS" `
  --office "Code of Conduct Bureau Nasarawa State Office" `
  --machine-id "CCB-XXXXXXXX-YYYYYYYY" `
  --plan standard `
  --days 365 `
  --private-key C:\dev\ccb-keys\private.pem `
  --out C:\dev\ccb-keys\license_nas.txt
```

## 3. Renew an Existing License

Extends 365 days from current expiry if renewed early, or from today if already expired:

```powershell
node tools/keygen/keygen.js renew-license `
  --license-key "<EXISTING_KEY>" `
  --private-key C:\dev\ccb-keys\private.pem `
  --days 365 `
  --out C:\dev\ccb-keys\license_nas_renewed.txt
```

## 4. Verify a License Key

Verifies using both `node:crypto` and WebCrypto `crypto.subtle` Ed25519 (exact same algorithm used in `src/services/license.js`):

```powershell
node tools/keygen/keygen.js verify-license `
  --license-key "<KEY>" `
  --public-key C:\dev\ccb-keys\public_key.txt
```
