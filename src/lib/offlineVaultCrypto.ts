/**
 * Browser-side authenticated decryption for Offline Pack & Go Encrypted Answer Vaults.
 * Uses Web Crypto API (PBKDF2-SHA256 + HMAC-SHA256 + AES-256-CTR) in secure contexts,
 * with a compact, zero-dependency pure-JS fallback so standalone .html files work 100%
 * offline even on file:// origins where window.crypto.subtle may be unavailable.
 */

export const OFFLINE_VAULT_ALG = 'PBKDF2-SHA256+AES-256-CTR+HMAC-SHA256' as const;
export const OFFLINE_VAULT_KDF = 'PBKDF2-SHA256' as const;
const MAC_DOMAIN_PREFIX = 'SMARTM1-OFFLINE-VAULT-V1|';

export interface OfflineAnswerKeyEntry {
  correctIndex: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation: string;
  hint?: string;
  explanation_illustration_data?: Record<string, unknown>;
}

export type OfflineAnswerKeyMap = Record<string, OfflineAnswerKeyEntry>;

export interface EncryptedAnswerVault {
  alg: typeof OFFLINE_VAULT_ALG;
  kdf: typeof OFFLINE_VAULT_KDF;
  iterations: number;
  saltB64: string;
  ivB64: string;
  tagB64: string;
  ctB64: string;
  keyCount: number;
  pinHint?: string;
  lockedBy: string;
  lockedByRole: string;
  lockedAt: string;
}

function bytesToB64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') return Buffer.from(bytes).toString('base64');
  let bin=''; for (let i=0;i<bytes.length;i+=1) bin+=String.fromCharCode(bytes[i]); return btoa(bin);
}
function b64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/* ==================== PURE-JS FALLBACK (SHA-256, HMAC, PBKDF2, AES-256-CTR) ==================== */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Pure(msg: Uint8Array): Uint8Array {
  const bitLen = msg.length * 8;
  const padLen = ((55 - (msg.length % 64)) + 64) % 64;
  const padded = new Uint8Array(msg.length + 1 + padLen + 8);
  padded.set(msg, 0);
  padded[msg.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padded.length - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => odv.setUint32(idx * 4, val, false));
  return out;
}

function hmacSha256Pure(key: Uint8Array, data: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha256Pure(key) : key;
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  ipad.fill(0x36);
  opad.fill(0x5c);
  for (let i = 0; i < k.length; i += 1) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  return sha256Pure(concatBytes(opad, sha256Pure(concatBytes(ipad, data))));
}

function pbkdf2Sha256Pure(password: Uint8Array, salt: Uint8Array, iterations: number, dkLen: number): Uint8Array {
  const blocks = Math.ceil(dkLen / 32);
  const out = new Uint8Array(blocks * 32);
  const saltBlock = new Uint8Array(salt.length + 4);
  saltBlock.set(salt, 0);
  const sdv = new DataView(saltBlock.buffer);

  for (let blk = 1; blk <= blocks; blk += 1) {
    sdv.setUint32(salt.length, blk, false);
    let u = hmacSha256Pure(password, saltBlock);
    const t = new Uint8Array(u);
    for (let it = 1; it < iterations; it += 1) {
      u = hmacSha256Pure(password, u);
      for (let j = 0; j < 32; j += 1) t[j] ^= u[j];
    }
    out.set(t, (blk - 1) * 32);
  }
  return out.subarray(0, dkLen);
}

const AES_SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);

const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];

function aes256ExpandKey(key: Uint8Array): Uint8Array {
  const rk = new Uint8Array(240);
  rk.set(key, 0);
  let bytes = 32;
  let rconIdx = 0;
  const temp = new Uint8Array(4);
  while (bytes < 240) {
    temp[0] = rk[bytes - 4];
    temp[1] = rk[bytes - 3];
    temp[2] = rk[bytes - 2];
    temp[3] = rk[bytes - 1];
    if (bytes % 32 === 0) {
      const t0 = temp[0];
      temp[0] = AES_SBOX[temp[1]] ^ AES_RCON[rconIdx++];
      temp[1] = AES_SBOX[temp[2]];
      temp[2] = AES_SBOX[temp[3]];
      temp[3] = AES_SBOX[t0];
    } else if (bytes % 32 === 16) {
      temp[0] = AES_SBOX[temp[0]];
      temp[1] = AES_SBOX[temp[1]];
      temp[2] = AES_SBOX[temp[2]];
      temp[3] = AES_SBOX[temp[3]];
    }
    for (let i = 0; i < 4; i += 1) {
      rk[bytes] = rk[bytes - 32] ^ temp[i];
      bytes += 1;
    }
  }
  return rk;
}

function xtime(x: number): number {
  return ((x << 1) ^ ((x & 0x80) ? 0x1b : 0)) & 0xff;
}

function aes256EncryptBlock(block: Uint8Array, rk: Uint8Array): Uint8Array {
  const s = new Uint8Array(block);
  for (let i = 0; i < 16; i += 1) s[i] ^= rk[i];
  for (let round = 1; round <= 14; round += 1) {
    // SubBytes
    for (let i = 0; i < 16; i += 1) s[i] = AES_SBOX[s[i]];
    // ShiftRows
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    // MixColumns (rounds 1..13)
    if (round < 14) {
      for (let c = 0; c < 16; c += 4) {
        const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
        const xr = a0 ^ a1 ^ a2 ^ a3;
        s[c] = a0 ^ xr ^ xtime(a0 ^ a1);
        s[c + 1] = a1 ^ xr ^ xtime(a1 ^ a2);
        s[c + 2] = a2 ^ xr ^ xtime(a2 ^ a3);
        s[c + 3] = a3 ^ xr ^ xtime(a3 ^ a0);
      }
    }
    // AddRoundKey
    const off = round * 16;
    for (let i = 0; i < 16; i += 1) s[i] ^= rk[off + i];
  }
  return s;
}

function aes256CtrPure(key: Uint8Array, iv: Uint8Array, input: Uint8Array): Uint8Array {
  const rk = aes256ExpandKey(key);
  const ctr = new Uint8Array(iv);
  const out = new Uint8Array(input.length);
  for (let off = 0; off < input.length; off += 16) {
    const ks = aes256EncryptBlock(ctr, rk);
    const lim = Math.min(16, input.length - off);
    for (let i = 0; i < lim; i += 1) {
      out[off + i] = input[off + i] ^ ks[i];
    }
    // Big-endian 128-bit counter increment (matches Node.js OpenSSL EVP_aes_256_ctr & WebCrypto AES-CTR length=128)
    for (let j = 15; j >= 0; j -= 1) {
      ctr[j] = (ctr[j] + 1) & 0xff;
      if (ctr[j] !== 0) break;
    }
  }
  return out;
}

/* ==================== PUBLIC DECRYPT API ==================== */

async function decryptViaWebCrypto(
  pinBytes: Uint8Array,
  salt: Uint8Array,
  iv: Uint8Array,
  expectedTag: Uint8Array,
  ciphertext: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const subtle = globalThis.crypto.subtle;
  const baseKey = await subtle.importKey('raw', pinBytes as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const derivedBits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    512
  );
  const derived = new Uint8Array(derivedBits);
  const encKeyBytes = derived.slice(0, 32);
  const macKeyBytes = derived.slice(32, 64);

  const macKey = await subtle.importKey(
    'raw',
    macKeyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const prefixBytes = new TextEncoder().encode(MAC_DOMAIN_PREFIX);
  const macInput = concatBytes(prefixBytes, salt, iv, ciphertext);
  const computedTag = new Uint8Array(await subtle.sign('HMAC', macKey, macInput as BufferSource));
  if (!constantTimeEqual(computedTag, expectedTag)) {
    throw new Error('INVALID_PIN');
  }

  const aesKey = await subtle.importKey('raw', encKeyBytes as BufferSource, { name: 'AES-CTR' }, false, ['decrypt']);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-CTR', counter: iv as BufferSource, length: 128 },
    aesKey,
    ciphertext as BufferSource
  );
  return new Uint8Array(plainBuf);
}

function decryptViaPureJs(
  pinBytes: Uint8Array,
  salt: Uint8Array,
  iv: Uint8Array,
  expectedTag: Uint8Array,
  ciphertext: Uint8Array,
  iterations: number
): Uint8Array {
  const derived = pbkdf2Sha256Pure(pinBytes, salt, iterations, 64);
  const encKeyBytes = derived.subarray(0, 32);
  const macKeyBytes = derived.subarray(32, 64);

  const prefixBytes = new TextEncoder().encode(MAC_DOMAIN_PREFIX);
  const macInput = concatBytes(prefixBytes, salt, iv, ciphertext);
  const computedTag = hmacSha256Pure(macKeyBytes, macInput);
  if (!constantTimeEqual(computedTag, expectedTag)) {
    throw new Error('INVALID_PIN');
  }

  return aes256CtrPure(encKeyBytes, iv, ciphertext);
}

/**
 * Verifies the Parent/Teacher PIN and decrypts the Offline Answer Vault completely offline.
 * Throws a user-friendly Thai error if the PIN is wrong or the vault was tampered with.
 */
export async function decryptOfflineAnswerVault(
  vault: EncryptedAnswerVault,
  rawPin: string
): Promise<OfflineAnswerKeyMap> {
  const pin = String(rawPin || '').trim();
  if (!pin) {
    throw new Error('กรุณากรอกรหัสออฟไลน์ของแอดมิน');
  }
  if (!vault || vault.alg !== OFFLINE_VAULT_ALG || !vault.ctB64 || !vault.saltB64 || !vault.ivB64 || !vault.tagB64) {
    throw new Error('ข้อมูลคลังเฉลยเข้ารหัสไม่สมบูรณ์');
  }

  const pinBytes = new TextEncoder().encode(pin);
  const salt = b64ToBytes(vault.saltB64);
  const iv = b64ToBytes(vault.ivB64);
  const expectedTag = b64ToBytes(vault.tagB64);
  const ciphertext = b64ToBytes(vault.ctB64);
  const iterations = Number(vault.iterations) > 0 ? Number(vault.iterations) : 100_000;
  // A crafted pack with a huge iteration count would freeze the
  // device at unlock time; real packs use 100_000 (old) or 600_000 (new).
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 600_000) {
    throw new Error('ข้อมูลคลังเฉลยเข้ารหัสไม่สมบูรณ์');
  }

  let plainBytes: Uint8Array;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
      plainBytes = await decryptViaWebCrypto(pinBytes, salt, iv, expectedTag, ciphertext, iterations);
    } else {
      plainBytes = decryptViaPureJs(pinBytes, salt, iv, expectedTag, ciphertext, iterations);
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'INVALID_PIN') {
      throw new Error('รหัสออฟไลน์ของแอดมินไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
    }
    // If WebCrypto fails on an exotic environment, fall back cleanly to pure JS before giving up
    try {
      plainBytes = decryptViaPureJs(pinBytes, salt, iv, expectedTag, ciphertext, iterations);
    } catch {
      throw new Error('รหัสออฟไลน์ของแอดมินไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
    }
  }

  try {
    const jsonText = new TextDecoder().decode(plainBytes);
    const parsed = JSON.parse(jsonText) as OfflineAnswerKeyMap;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('INVALID_PAYLOAD');
    }
    return parsed;
  } catch {
    throw new Error('ไม่สามารถถอดรหัสคลังเฉลยได้ (ข้อมูลอาจเสียหาย)');
  }
}

/**
 * Returns a self-contained ES2018 inline JS snippet for standalone Portable HTML files
 * that implements `decryptVaultOffline(vault, pin)` using Web Crypto API with pure-JS fallback.
 */
export function buildPortableHtmlDecryptorScript(): string {
  return `
const VAULT_PREFIX = ${JSON.stringify(MAC_DOMAIN_PREFIX)};
function b64ToU8(b64){const b=atob(b64),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;}
function catU8(arrs){let n=0;arrs.forEach(a=>n+=a.length);const o=new Uint8Array(n);let p=0;arrs.forEach(a=>{o.set(a,p);p+=a.length;});return o;}
function ctEq(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;}
const _SK=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
function _sha256(m){const bl=m.length*8,pl=((55-(m.length%64))+64)%64,p=new Uint8Array(m.length+1+pl+8);p.set(m,0);p[m.length]=0x80;const dv=new DataView(p.buffer);dv.setUint32(p.length-8,Math.floor(bl/0x100000000),false);dv.setUint32(p.length-4,bl>>>0,false);let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;const w=new Uint32Array(64);for(let o=0;o<p.length;o+=64){for(let i=0;i<16;i++)w[i]=dv.getUint32(o+i*4,false);for(let i=16;i<64;i++){const s0=((w[i-15]>>>7)|(w[i-15]<<25))^((w[i-15]>>>18)|(w[i-15]<<14))^(w[i-15]>>>3),s1=((w[i-2]>>>17)|(w[i-2]<<15))^((w[i-2]>>>19)|(w[i-2]<<13))^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;}let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;for(let i=0;i<64;i++){const S1=((e>>>6)|(e<<26))^((e>>>11)|(e<<21))^((e>>>25)|(e<<7)),ch=(e&f)^(~e&g),t1=(h+S1+ch+_SK[i]+w[i])>>>0,S0=((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10)),maj=(a&b)^(a&c)^(b&c),t2=(S0+maj)>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}h0=(h0+a)>>>0;h1=(h1+b)>>>0;h2=(h2+c)>>>0;h3=(h3+d)>>>0;h4=(h4+e)>>>0;h5=(h5+f)>>>0;h6=(h6+g)>>>0;h7=(h7+h)>>>0;}const out=new Uint8Array(32),odv=new DataView(out.buffer);[h0,h1,h2,h3,h4,h5,h6,h7].forEach((v,i)=>odv.setUint32(i*4,v,false));return out;}
function _hmac(k,d){const kk=k.length>64?_sha256(k):k,ip=new Uint8Array(64).fill(0x36),op=new Uint8Array(64).fill(0x5c);for(let i=0;i<kk.length;i++){ip[i]^=kk[i];op[i]^=kk[i];}return _sha256(catU8([op,_sha256(catU8([ip,d]))]));}
function _pbkdf2(pw,sa,it,len){const bl=Math.ceil(len/32),o=new Uint8Array(bl*32),sb=new Uint8Array(sa.length+4);sb.set(sa,0);const dv=new DataView(sb.buffer);for(let b=1;b<=bl;b++){dv.setUint32(sa.length,b,false);let u=_hmac(pw,sb);const t=new Uint8Array(u);for(let i=1;i<it;i++){u=_hmac(pw,u);for(let j=0;j<32;j++)t[j]^=u[j];}o.set(t,(b-1)*32);}return o.subarray(0,len);}
const _SB=new Uint8Array([0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16]);
const _RC=[0x01,0x02,0x04,0x08,0x10,0x20,0x40];
function _xt(x){return((x<<1)^((x&0x80)?0x1b:0))&0xff;}
function _ek(k){const r=new Uint8Array(240);r.set(k,0);let b=32,ri=0;const t=new Uint8Array(4);while(b<240){t[0]=r[b-4];t[1]=r[b-3];t[2]=r[b-2];t[3]=r[b-1];if(b%32===0){const x=t[0];t[0]=_SB[t[1]]^_RC[ri++];t[1]=_SB[t[2]];t[2]=_SB[t[3]];t[3]=_SB[x];}else if(b%32===16){t[0]=_SB[t[0]];t[1]=_SB[t[1]];t[2]=_SB[t[2]];t[3]=_SB[t[3]];}for(let i=0;i<4;i++){r[b]=r[b-32]^t[i];b++;}}return r;}
function _eb(bl,rk){const s=new Uint8Array(bl);for(let i=0;i<16;i++)s[i]^=rk[i];for(let rd=1;rd<=14;rd++){for(let i=0;i<16;i++)s[i]=_SB[s[i]];let t=s[1];s[1]=s[5];s[5]=s[9];s[9]=s[13];s[13]=t;t=s[2];s[2]=s[10];s[10]=t;t=s[6];s[6]=s[14];s[14]=t;t=s[15];s[15]=s[11];s[11]=s[7];s[7]=s[3];s[3]=t;if(rd<14){for(let c=0;c<16;c+=4){const a0=s[c],a1=s[c+1],a2=s[c+2],a3=s[c+3],xr=a0^a1^a2^a3;s[c]=a0^xr^_xt(a0^a1);s[c+1]=a1^xr^_xt(a1^a2);s[c+2]=a2^xr^_xt(a2^a3);s[c+3]=a3^xr^_xt(a3^a0);}}const o=rd*16;for(let i=0;i<16;i++)s[i]^=rk[o+i];}return s;}
function _ctr(k,iv,inp){const rk=_ek(k),c=new Uint8Array(iv),out=new Uint8Array(inp.length);for(let o=0;o<inp.length;o+=16){const ks=_eb(c,rk),l=Math.min(16,inp.length-o);for(let i=0;i<l;i++)out[o+i]=inp[o+i]^ks[i];for(let j=15;j>=0;j--){c[j]=(c[j]+1)&0xff;if(c[j]!==0)break;}}return out;}
async function decryptVaultOffline(vault, rawPin){
  const pin=String(rawPin||'').trim();
  if(!pin)throw new Error('กรุณากรอกรหัสออฟไลน์ของแอดมิน');
  const pw=new TextEncoder().encode(pin),sa=b64ToU8(vault.saltB64),iv=b64ToU8(vault.ivB64),tg=b64ToU8(vault.tagB64),ct=b64ToU8(vault.ctB64),it=Number(vault.iterations)||100000;
  if(!Number.isInteger(it)||it<10000||it>600000)throw new Error('ข้อมูลคลังเฉลยเข้ารหัสไม่สมบูรณ์');
  const pr=new TextEncoder().encode(VAULT_PREFIX);
  let pt;
  if(window.crypto&&window.crypto.subtle){
    try{
      const bk=await crypto.subtle.importKey('raw',pw,'PBKDF2',false,['deriveBits']);
      const dk=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:sa,iterations:it,hash:'SHA-256'},bk,512));
      const ek=dk.slice(0,32),mk=dk.slice(32,64);
      const hk=await crypto.subtle.importKey('raw',mk,{name:'HMAC',hash:'SHA-256'},false,['sign']);
      const ctTag=new Uint8Array(await crypto.subtle.sign('HMAC',hk,catU8([pr,sa,iv,ct])));
      if(!ctEq(ctTag,tg))throw new Error('INVALID_PIN');
      const ak=await crypto.subtle.importKey('raw',ek,{name:'AES-CTR'},false,['decrypt']);
      pt=new Uint8Array(await crypto.subtle.decrypt({name:'AES-CTR',counter:iv,length:128},ak,ct));
    }catch(e){
      if(e&&e.message==='INVALID_PIN')throw new Error('รหัสออฟไลน์ของแอดมินไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      const dk=_pbkdf2(pw,sa,it,64);
      if(!ctEq(_hmac(dk.subarray(32,64),catU8([pr,sa,iv,ct])),tg))throw new Error('รหัสออฟไลน์ของแอดมินไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      pt=_ctr(dk.subarray(0,32),iv,ct);
    }
  }else{
    const dk=_pbkdf2(pw,sa,it,64);
    if(!ctEq(_hmac(dk.subarray(32,64),catU8([pr,sa,iv,ct])),tg))throw new Error('รหัสออฟไลน์ของแอดมินไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
    pt=_ctr(dk.subarray(0,32),iv,ct);
  }
  return JSON.parse(new TextDecoder().decode(pt));
}
`.trim();
}

/* ===== Generic encrypted payload (whole question pack) ===== */
export interface EncryptedOfflinePayload { alg: typeof OFFLINE_VAULT_ALG; kdf: typeof OFFLINE_VAULT_KDF; iterations: number; saltB64: string; ivB64: string; tagB64: string; ctB64: string; }
async function deriveOfflineKey(code: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const codeBytes=new TextEncoder().encode(code);
  // WebCrypto PBKDF2 is native and fast at 600k iterations; the
  // pure-JS path remains for file:// / non-secure contexts.
  if (globalThis.crypto && globalThis.crypto.subtle) {
    try {
      const baseKey=await globalThis.crypto.subtle.importKey('raw', codeBytes as BufferSource, 'PBKDF2', false, ['deriveBits']);
      const bits=await globalThis.crypto.subtle.deriveBits(
        { name:'PBKDF2', salt: salt as BufferSource, iterations, hash:'SHA-256' }, baseKey, 512);
      return new Uint8Array(bits);
    } catch { /* fall through to pure JS */ }
  }
  return pbkdf2Sha256Pure(codeBytes,salt,iterations,64);
}
export async function encryptOfflinePayload(plaintext: string, rawCode: string): Promise<EncryptedOfflinePayload> {
  const code=String(rawCode||'').trim(); if(code.length<4) throw new Error('รหัสออฟไลน์ต้องมีอย่างน้อย 4 ตัวอักษร');
  const salt=new Uint8Array(16); const iv=new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt); globalThis.crypto.getRandomValues(iv);
  // New bundles: OWASP PBKDF2-HMAC-SHA256 work factor. The count is
  // stored in the payload, so old 100k bundles still open.
  const iterations=600_000;
  const derived=await deriveOfflineKey(code,salt,iterations);
  const ct=aes256CtrPure(derived.subarray(0,32),iv,new TextEncoder().encode(plaintext));
  const tag=hmacSha256Pure(derived.subarray(32,64),concatBytes(new TextEncoder().encode(MAC_DOMAIN_PREFIX),salt,iv,ct));
  return {alg:OFFLINE_VAULT_ALG,kdf:OFFLINE_VAULT_KDF,iterations,saltB64:bytesToB64(salt),ivB64:bytesToB64(iv),tagB64:bytesToB64(tag),ctB64:bytesToB64(ct)};
}
export async function decryptOfflinePayload(payload: EncryptedOfflinePayload, rawCode: string): Promise<string> {
  const code=String(rawCode||'').trim(); if(!code) throw new Error('กรุณาใส่รหัสออฟไลน์ที่ผู้ดูแลระบบตั้งไว้');
  if(!payload||payload.alg!==OFFLINE_VAULT_ALG||!payload.ctB64) throw new Error('ไฟล์ชุดข้อสอบไม่ได้เข้ารหัสทั้งชุด');
  const salt=b64ToBytes(payload.saltB64), iv=b64ToBytes(payload.ivB64), ct=b64ToBytes(payload.ctB64);
  const iterations=payload.iterations||100_000;
  if(!Number.isInteger(iterations)||iterations<10_000||iterations>600_000) throw new Error('ไฟล์ชุดข้อสอบเข้ารหัสไม่สมบูรณ์');
  const derived=await deriveOfflineKey(code,salt,iterations);
  const tag=hmacSha256Pure(derived.subarray(32,64),concatBytes(new TextEncoder().encode(MAC_DOMAIN_PREFIX),salt,iv,ct));
  if(!constantTimeEqual(tag,b64ToBytes(payload.tagB64))) throw new Error('รหัสออฟไลน์ไม่ถูกต้อง');
  return new TextDecoder().decode(aes256CtrPure(derived.subarray(0,32),iv,ct));
}
export async function makeOfflineCodeVerifier(code:string):Promise<{saltB64:string;verifierB64:string}>{
  const salt=new Uint8Array(16); globalThis.crypto.getRandomValues(salt);
  const v=pbkdf2Sha256Pure(new TextEncoder().encode(code.trim()),salt,100_000,32);
  return {saltB64:bytesToB64(salt),verifierB64:bytesToB64(v)};
}
export async function checkOfflineCodeVerifier(code:string,saltB64:string,verifierB64:string):Promise<boolean>{
  const v=pbkdf2Sha256Pure(new TextEncoder().encode(code.trim()),b64ToBytes(saltB64),100_000,32);
  return constantTimeEqual(v,b64ToBytes(verifierB64));
}
