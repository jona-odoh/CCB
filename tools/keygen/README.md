# CCB License Key Generator

This tool generates Ed25519 keypairs and signs license keys for the CCB State Office Management System.

## ⚠️ SECURITY: PRIVATE KEYS MUST NEVER BE COMMITTED TO THE REPOSITORY

- Private keys (`.pem` files) are in `.gitignore`
- Only the public key is embedded in the application
- The vendor (CCB HQ) keeps the private key secure
- Each state office gets a signed license key

## Prerequisites

```bash
cd tools/keygen
npm install @noble/ed25519
```

## Quick Start

### 1. Generate a new keypair (run once)

```bash
node keygen.js generate-keypair
```

This creates:
- `private_key.pem` - **KEEP SECURE, NEVER SHARE**
- `public_key.txt` - Embed this in `src/services/license.js` (EMBEDDED_PUBLIC_KEY_B64)

### 2. Issue a license key for a state office

```bash
node keygen.js issue-license \
  --state "NASARAWA" \
  --office "Code of Conduct Bureau, Nasarawa State Office" \
  --plan "standard" \
  --machine-id "CCB-ABC12345-XYZ7890" \
  --private-key ./private_key.pem
```

Output: a license key string like `eyJzdGF0ZSI6Ik5BU0FSQVdBIi...MEUCIQD...`

Give this key to the state office. They enter it in the Activation screen.

### 3. Renew a license (extend by 1 year from current expiry)

```bash
node keygen.js renew-license \
  --license-key "eyJzdGF0ZSI6Ik5BU0FSQVdBIi...MEUCIQD..." \
  --private-key ./private_key.pem
```

If the license is already expired, it extends from today.

### 4. Verify a license key (decode and check)

```bash
node keygen.js verify-license \
  --license-key "eyJzdGF0ZSI6Ik5BU0FSQVdBIi...MEUCIQD..." \
  --public-key ./public_key.txt
```

## Command Reference

```
node keygen.js generate-keypair [--out-dir ./keys]
node keygen.js issue-license --state <name> --office <name> --plan <plan> [--machine-id <id>] [--days <365>] --private-key <path>
node keygen.js renew-license --license-key <key> --private-key <path> [--days <365>]
node keygen.js verify-license --license-key <key> --public-key <path>
```

## License Key Format

The license key is a base64url-encoded string: `payload_base64.signature_base64`

Payload JSON structure:
```json
{
  "state": "NASARAWA",
  "office": "Code of Conduct Bureau, Nasarawa State Office",
  "issued": "2027-01-15",
  "expiry": "2028-01-15",
  "machine_id": "CCB-ABC12345-XYZ7890",
  "plan": "standard"
}
```

- `state`: State name (used for display)
- `office`: Full office name (displayed on slips)
- `issued`: Issue date (ISO 8601, YYYY-MM-DD)
- `expiry`: Expiry date (ISO 8601, YYYY-MM-DD)
- `machine_id`: Optional machine binding (from the office's Machine ID)
- `plan`: License plan (currently "standard" only)

## Embedding the Public Key

After generating the keypair, copy the content of `public_key.txt` (base64 string) and replace the placeholder in:

**File:** `src/services/license.js`
```javascript
const EMBEDDED_PUBLIC_KEY_B64 = 'YOUR_PUBLIC_KEY_HERE';
```

Then rebuild the app: `npm run build && npm run tauri build`

## Security Notes

1. **Private key never leaves HQ** - Only HQ generates/renews licenses
2. **Machine binding optional** - If provided, license only works on that machine
3. **Tamper detection** - App verifies signature on every startup; manual DB edits fail verification
4. **Offline verification** - Uses WebCrypto API, no network required
5. **Grace period** - 14 days after expiry before read-only mode

## Example: Issuing to Multiple States

```bash
# For each state
node keygen.js issue-license --state "LAGOS" --office "CCB Lagos State Office" --plan standard --private-key private_key.pem
node keygen.js issue-license --state "KANO" --office "CCB Kano State Office" --plan standard --private-key private_key.pem
node keygen.js issue-license --state "RIVERS" --office "CCB Rivers State Office" --plan standard --private-key private_key.pem
```

Each produces a unique license key bound to that state's machine ID (if provided).

## Troubleshooting

**"Invalid license signature"** - Public key in app doesn't match private key used to sign
- Verify `EMBEDDED_PUBLIC_KEY_B64` matches `public_key.txt`

**"License is bound to a different machine"** - Machine ID mismatch
- Check the state office's Machine ID in Settings > License
- Re-issue with correct `--machine-id`

**"WebCrypto Ed25519 not available"** - Browser/WebView doesn't support Ed25519
- Requires Edge 110+ / Chrome 110+ / WebView2 runtime (included in Tauri)
- Fallback: minimal JS verification (limited)