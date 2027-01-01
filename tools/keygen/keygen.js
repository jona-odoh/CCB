#!/usr/bin/env node
/**
 * CCB License Key Generator
 * Uses @noble/ed25519 for Ed25519 signing
 * 
 * Commands:
 *   generate-keypair    - Generate new Ed25519 keypair
 *   issue-license       - Issue a new license key for a state office
 *   renew-license       - Renew an existing license key
 *   verify-license      - Verify a license key
 */

import { ed25519 } from '@noble/ed25519';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, resolve, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const KEYS_DIR = resolve(__dirname, 'keys');

// Ensure keys directory exists
if (!existsSync(KEYS_DIR)) {
  // In script context, we'll just use current dir
}

function base64UrlEncode(bytes) {
  return Buffer.from(bytes).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function base64UrlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  return Buffer.from(str, 'base64');
}

function base64Encode(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function base64Decode(str) {
  return Buffer.from(str, 'base64');
}

function generateKeypair() {
  const privateKey = ed25519.utils.randomPrivateKey();
  const publicKey = ed25519.getPublicKey(privateKey);
  
  return {
    privateKey: base64Encode(privateKey),
    publicKey: base64Encode(publicKey),
  };
}

function signPayload(payloadJson, privateKeyB64) {
  const privateKey = base64Decode(privateKeyB64);
  const data = Buffer.from(payloadJson, 'utf8');
  const signature = ed25519.sign(data, privateKey);
  return base64Encode(signature);
}

function verifySignature(payloadJson, signatureB64, publicKeyB64) {
  try {
    const publicKey = base64Decode(publicKeyB64);
    const signature = base64Decode(signatureB64);
    const data = Buffer.from(payloadJson, 'utf8');
    return ed25519.verify(signature, data, publicKey);
  } catch (e) {
    return false;
  }
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

async function cmdGenerateKeypair(args) {
  const outDir = args['--out-dir'] || __dirname;
  const { privateKey, publicKey } = generateKeypair();
  
  const privPath = join(outDir, 'private_key.pem');
  const pubPath = join(outDir, 'public_key.txt');
  
  writeFileSync(privPath, privateKey);
  writeFileSync(pubPath, publicKey);
  
  console.log('✅ Keypair generated');
  console.log(`   Private key: ${privPath} (KEEP SECURE!)`);
  console.log(`   Public key:  ${pubPath}`);
  console.log(`\nPublic key (for embedding in app):`);
  console.log(publicKey);
  console.log('\n⚠️  Add private_key.pem to .gitignore!');
}

async function cmdIssueLicense(args) {
  const state = args['--state'];
  const office = args['--office'];
  const plan = args['--plan'] || 'standard';
  const machineId = args['--machine-id'] || '';
  const days = parseInt(args['--days'] || '365', 10);
  const privateKeyPath = args['--private-key'];
  
  if (!state || !office || !privateKeyPath) {
    console.error('Usage: issue-license --state <name> --office <name> --plan <plan> [--machine-id <id>] [--days <365>] --private-key <path>');
    process.exit(1);
  }
  
  if (!existsSync(privateKeyPath)) {
    console.error(`Private key not found: ${privateKeyPath}`);
    process.exit(1);
  }
  
  const privateKeyB64 = readFileSync(privateKeyPath, 'utf8').trim();
  const now = new Date();
  const issued = formatDate(now);
  const expiry = formatDate(addDays(now, days));
  
  const payload = {
    state,
    office,
    issued,
    expiry,
    machine_id: machineId,
    plan,
  };
  
  const payloadJson = JSON.stringify(payload);
  const signatureB64 = signPayload(payloadJson, privateKeyB64);
  
  // License key format: payload_base64url.signature_base64url
  const licenseKey = base64UrlEncode(Buffer.from(payloadJson, 'utf8')) + '.' + base64UrlEncode(Buffer.from(signatureB64, 'base64'));
  
  console.log('✅ License key issued');
  console.log(`   State:      ${state}`);
  console.log(`   Office:     ${office}`);
  console.log(`   Plan:       ${plan}`);
  console.log(`   Issued:     ${issued}`);
  console.log(`   Expiry:     ${expiry}`);
  console.log(`   Machine ID: ${machineId || '(not bound)'}`);
  console.log(`\nLicense Key:`);
  console.log(licenseKey);
  console.log('\n--- Give this key to the state office ---');
  
  // Also save to file for record
  const recordPath = join(__dirname, `license_${state.toLowerCase().replace(/\s+/g, '_')}_${issued}.txt`);
  writeFileSync(recordPath, licenseKey);
  console.log(`\nSaved to: ${recordPath}`);
}

async function cmdRenewLicense(args) {
  const licenseKey = args['--license-key'];
  const privateKeyPath = args['--private-key'];
  const days = parseInt(args['--days'] || '365', 10);
  
  if (!licenseKey || !privateKeyPath) {
    console.error('Usage: renew-license --license-key <key> --private-key <path> [--days <365>]');
    process.exit(1);
  }
  
  if (!existsSync(privateKeyPath)) {
    console.error(`Private key not found: ${privateKeyPath}`);
    process.exit(1);
  }
  
  const privateKeyB64 = readFileSync(privateKeyPath, 'utf8').trim();
  
  // Parse existing license
  const parts = licenseKey.split('.');
  if (parts.length !== 2) {
    console.error('Invalid license key format');
    process.exit(1);
  }
  
  const payloadB64 = parts[0];
  const payloadJson = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64url').toString('utf8');
  const payload = JSON.parse(payloadJson);
  
  // Determine new expiry
  const currentExpiry = new Date(payload.expiry + 'T23:59:59');
  const now = new Date();
  const baseDate = currentExpiry > now ? currentExpiry : now;
  const newExpiry = formatDate(addDays(baseDate, days));
  
  const newPayload = { ...payload, issued: formatDate(now), expiry: newExpiry };
  const newPayloadJson = JSON.stringify(newPayload);
  const signatureB64 = signPayload(newPayloadJson, privateKeyB64);
  
  const newLicenseKey = base64UrlEncode(Buffer.from(newPayloadJson, 'utf8')) + '.' + base64UrlEncode(Buffer.from(signatureB64, 'base64'));
  
  console.log('✅ License renewed');
  console.log(`   State:      ${newPayload.state}`);
  console.log(`   Office:     ${newPayload.office}`);
  console.log(`   Previous expiry: ${payload.expiry}`);
  console.log(`   New expiry:     ${newExpiry}`);
  console.log(`   Extended from: ${baseDate > now ? 'current expiry' : 'today'}`);
  console.log(`\nNew License Key:`);
  console.log(newLicenseKey);
  
  const recordPath = join(__dirname, `license_${newPayload.state.toLowerCase().replace(/\s+/g, '_')}_renewed_${formatDate(now)}.txt`);
  writeFileSync(recordPath, newLicenseKey);
  console.log(`\nSaved to: ${recordPath}`);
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
  
  const publicKeyB64 = readFileSync(publicKeyPath, 'utf8').trim();
  
  const parts = licenseKey.split('.');
  if (parts.length !== 2) {
    console.error('Invalid license key format');
    process.exit(1);
  }
  
  const payloadB64 = parts[0];
  const signatureB64 = parts[1];
  
  const payloadJson = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64url').toString('utf8');
  const payload = JSON.parse(payloadJson);
  
  const isValid = verifySignature(payloadJson, signatureB64, publicKeyB64);
  
  console.log('License Details:');
  console.log(`  State:        ${payload.state}`);
  console.log(`  Office:       ${payload.office}`);
  console.log(`  Plan:         ${payload.plan}`);
  console.log(`  Issued:       ${payload.issued}`);
  console.log(`  Expiry:       ${payload.expiry}`);
  console.log(`  Machine ID:   ${payload.machine_id || '(not bound)'}`);
  console.log(`  Signature:    ${isValid ? '✅ VALID' : '❌ INVALID'}`);
  
  const expiryDate = new Date(payload.expiry + 'T23:59:59');
  const now = new Date();
  const daysLeft = Math.ceil((expiryDate - now) / (1000 * 60 * 60 * 24));
  console.log(`  Days left:    ${daysLeft > 0 ? daysLeft : 'EXPIRED'} (${daysLeft > 0 ? '' : Math.abs(daysLeft)} days ago)`);
  
  if (!isValid) {
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  
  // Parse named arguments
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
      console.log('CCB License Key Generator');
      console.log('');
      console.log('Commands:');
      console.log('  generate-keypair    Generate new Ed25519 keypair');
      console.log('  issue-license       Issue a new license key');
      console.log('  renew-license       Renew an existing license');
      console.log('  verify-license      Verify a license key');
      console.log('');
      console.log('Examples:');
      console.log('  node keygen.js generate-keypair');
      console.log('  node keygen.js issue-license --state "NASARAWA" --office "CCB Nasarawa" --plan standard --private-key private_key.pem');
      console.log('  node keygen.js renew-license --license-key "xxx.yyy" --private-key private_key.pem');
      console.log('  node keygen.js verify-license --license-key "xxx.yyy" --public-key public_key.txt');
      process.exit(1);
  }
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});