#!/usr/bin/env node
/**
 * CCB License Key Generator (Zero external dependencies - uses Node built-in node:crypto Ed25519)
 * Requires Node.js 18+
 *
 * Commands:
 *   generate-keypair    - Generate new Ed25519 keypair (private_key.pem + public_key.txt)
 *   issue-license       - Issue a new 1-year license key for a state office
 *   renew-license       - Renew an existing license key (extends from current expiry if early, else today)
 *   verify-license      - Verify a license key against a public key
 */

import crypto from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url');
}

function rawPublicKeyB64FromKeyObject(publicKey) {
  const jwk = publicKey.export({ format: 'jwk' });
  return Buffer.from(jwk.x, 'base64url').toString('base64');
}

function publicKeyObjectFromRawB64(rawB64) {
  const raw = Buffer.from(rawB64.trim(), 'base64');
  if (raw.length !== 32) {
    throw new Error(`Invalid raw Ed25519 public key length: ${raw.length} (expected 32 bytes)`);
  }
  return crypto.createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
    format: 'jwk',
  });
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function signPayload(payloadJson, privateKeyPem) {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, Buffer.from(payloadJson, 'utf8'), privateKey);
}

function verifyPayload(payloadJson, signatureBytes, publicKeyRawB64) {
  try {
    const publicKey = publicKeyObjectFromRawB64(publicKeyRawB64);
    return crypto.verify(null, Buffer.from(payloadJson, 'utf8'), publicKey, signatureBytes);
  } catch {
    return false;
  }
}

async function cmdGenerateKeypair(args) {
  const outDir = args['--out-dir'] || __dirname;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');

  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pubRawB64 = rawPublicKeyB64FromKeyObject(publicKey);

  const privPath = join(outDir, 'private_key.pem');
  const pubPath = join(outDir, 'public_key.txt');

  writeFileSync(privPath, privPem, { mode: 0o600 });
  writeFileSync(pubPath, pubRawB64 + '\n');

  console.log('Keypair generated (Ed25519)');
  console.log(`  Private key: ${privPath} (KEEP SECRET - NEVER COMMIT)`);
  console.log(`  Public key:  ${pubPath}`);
  console.log(`\nRaw 32-byte Public Key (Base64 - embed in src/services/license.js EMBEDDED_PUBLIC_KEY_B64):`);
  console.log(pubRawB64);
}

async function cmdIssueLicense(args) {
  const state = args['--state'];
  const office = args['--office'];
  const plan = args['--plan'] || 'standard';
  const machineId = args['--machine-id'] || '';
  const days = parseInt(args['--days'] || '365', 10);
  const privateKeyPath = args['--private-key'];

  if (!state || !office || !privateKeyPath) {
    console.error('Usage: issue-license --state <name> --office <name> [--plan standard] [--machine-id <id>] [--days 365] --private-key <path>');
    process.exit(1);
  }
  if (!existsSync(privateKeyPath)) {
    console.error(`Private key not found: ${privateKeyPath}`);
    process.exit(1);
  }

  const privateKeyPem = readFileSync(privateKeyPath, 'utf8');
  const now = new Date();
  const issued = formatDate(now);
  const expiry = formatDate(addDays(now, days));

  const payload = {
    license_id: crypto.randomUUID(),
    product_id: 'ccb',
    state: String(state).trim().toUpperCase(),
    office,
    issued,
    expiry,
    machine_id: machineId || null,
    plan,
    permanent: false,
    version: '1.x',
  };

  const payloadJson = JSON.stringify(payload);
  const signature = signPayload(payloadJson, privateKeyPem);
  const licenseKey = `${base64UrlEncode(Buffer.from(payloadJson, 'utf8'))}.${base64UrlEncode(signature)}`;

  console.log('License key issued:');
  console.log(`  License ID: ${payload.license_id}`);
  console.log(`  Product ID: ${payload.product_id}`);
  console.log(`  State:      ${payload.state}`);
  console.log(`  Office:     ${office}`);
  console.log(`  Plan:       ${plan}`);
  console.log(`  Issued:     ${issued}`);
  console.log(`  Expiry:     ${expiry}`);
  console.log(`  Machine ID: ${machineId || '(unbound)'}`);
  console.log(`\nLicense Key:\n${licenseKey}`);

  if (args['--out']) {
    writeFileSync(args['--out'], licenseKey + '\n');
    console.log(`\nSaved to: ${args['--out']}`);
  }
}

async function cmdRenewLicense(args) {
  const licenseKey = args['--license-key'];
  const privateKeyPath = args['--private-key'];
  const days = parseInt(args['--days'] || '365', 10);

  if (!licenseKey || !privateKeyPath) {
    console.error('Usage: renew-license --license-key <key> --private-key <path> [--days 365]');
    process.exit(1);
  }
  if (!existsSync(privateKeyPath)) {
    console.error(`Private key not found: ${privateKeyPath}`);
    process.exit(1);
  }

  const privateKeyPem = readFileSync(privateKeyPath, 'utf8');
  const parts = licenseKey.trim().split('.');
  if (parts.length !== 2) {
    console.error('Invalid license key format');
    process.exit(1);
  }

  const payload = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
  const currentExpiry = new Date(payload.expiry + 'T23:59:59');
  const now = new Date();
  const baseDate = currentExpiry > now ? currentExpiry : now;
  const newExpiry = formatDate(addDays(baseDate, days));

  const newPayload = {
    ...payload,
    license_id: crypto.randomUUID(),
    product_id: payload.product_id || 'ccb',
    issued: formatDate(now),
    expiry: newExpiry,
  };
  const newPayloadJson = JSON.stringify(newPayload);
  const signature = signPayload(newPayloadJson, privateKeyPem);
  const newLicenseKey = `${base64UrlEncode(Buffer.from(newPayloadJson, 'utf8'))}.${base64UrlEncode(signature)}`;

  console.log('License renewed:');
  console.log(`  State:           ${newPayload.state}`);
  console.log(`  Office:          ${newPayload.office}`);
  console.log(`  Previous expiry: ${payload.expiry}`);
  console.log(`  New expiry:      ${newExpiry}`);
  console.log(`  Extended from:   ${currentExpiry > now ? 'current expiry' : 'today'}`);
  console.log(`\nNew License Key:\n${newLicenseKey}`);

  if (args['--out']) {
    writeFileSync(args['--out'], newLicenseKey + '\n');
    console.log(`\nSaved to: ${args['--out']}`);
  }
}

async function cmdVerifyLicense(args) {
  const licenseKey = args['--license-key'];
  const publicKeyPath = args['--public-key'];

  if (!licenseKey || !publicKeyPath) {
    console.error('Usage: verify-license --license-key <key> --public-key <path>');
    process.exit(1);
  }
  if (!existsSync(publicKeyPath)) {
    console.error(`Public key not found: ${publicKeyPath}`);
    process.exit(1);
  }

  const publicKeyRawB64 = readFileSync(publicKeyPath, 'utf8').trim();
  const parts = licenseKey.trim().split('.');
  if (parts.length !== 2) {
    console.error('Invalid license key format');
    process.exit(1);
  }

  const payloadJson = base64UrlDecode(parts[0]).toString('utf8');
  const signature = base64UrlDecode(parts[1]);
  const payload = JSON.parse(payloadJson);

  const nodeValid = verifyPayload(payloadJson, signature, publicKeyRawB64);

  // Also test exact WebCrypto SubtleCrypto Ed25519 path used by src/services/license.js
  const rawPub = Buffer.from(publicKeyRawB64, 'base64');
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    rawPub,
    { name: 'Ed25519' },
    false,
    ['verify']
  );
  const webCryptoValid = await globalThis.crypto.subtle.verify(
    { name: 'Ed25519' },
    cryptoKey,
    signature,
    new TextEncoder().encode(payloadJson)
  );

  console.log('License Verification:');
  console.log(`  License ID:       ${payload.license_id || 'Legacy (none)'}`);
  console.log(`  Product ID:       ${payload.product_id || 'Legacy (none)'}`);
  console.log(`  State:            ${payload.state}`);
  console.log(`  Office:           ${payload.office}`);
  console.log(`  Plan:             ${payload.plan}`);
  console.log(`  Issued:           ${payload.issued}`);
  console.log(`  Expiry:           ${payload.expiry}`);
  console.log(`  Machine ID:       ${payload.machine_id || '(unbound)'}`);
  console.log(`  node:crypto:      ${nodeValid ? 'VALID' : 'INVALID'}`);
  console.log(`  WebCrypto Ed25519:${webCryptoValid ? 'VALID' : 'INVALID'}`);

  if (!nodeValid || !webCryptoValid) {
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const parsedArgs = {};
  for (let i = 1; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i];
      const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
      parsedArgs[key] = value;
      if (value !== true) i++;
    }
  }

  switch (command) {
    case 'generate-keypair':
      await cmdGenerateKeypair(parsedArgs);
      break;
    case 'issue-license':
      await cmdIssueLicense(parsedArgs);
      break;
    case 'renew-license':
      await cmdRenewLicense(parsedArgs);
      break;
    case 'verify-license':
      await cmdVerifyLicense(parsedArgs);
      break;
    default:
      console.log('CCB License Key Generator (node:crypto Ed25519, zero dependencies)');
      console.log('Commands: generate-keypair | issue-license | renew-license | verify-license');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
