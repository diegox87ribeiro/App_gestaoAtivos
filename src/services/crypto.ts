import { PBKDF2_ITERATIONS } from '../domain/enums';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isWebCryptoAvailable(): boolean {
  return typeof globalThis !== 'undefined' && Boolean(globalThis.crypto?.subtle);
}

export interface PasswordHashResult {
  hash: string;
  salt: string;
  iterations: number;
}

/**
 * Deriva hash PBKDF2-SHA-256 com salt aleatório por usuário (mínimo 210.000 iterações).
 */
export async function hashPassword(
  password: string,
  iterations: number = PBKDF2_ITERATIONS,
  existingSaltHex?: string
): Promise<PasswordHashResult> {
  if (!isWebCryptoAvailable()) {
    throw new Error(
      'Web Crypto API (crypto.subtle) não está disponível neste contexto. Use HTTPS ou localhost.'
    );
  }

  const effectiveIterations = Math.max(PBKDF2_ITERATIONS, iterations);
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : globalThis.crypto.getRandomValues(new Uint8Array(16));

  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: effectiveIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    hash: bytesToHex(new Uint8Array(derivedBits)),
    salt: bytesToHex(saltBytes),
    iterations: effectiveIterations,
  };
}

export async function verifyPassword(
  password: string,
  expectedHash: string,
  saltHex: string,
  iterations: number
): Promise<boolean> {
  const derived = await hashPassword(password, iterations, saltHex);
  return timingSafeEqualHex(derived.hash, expectedHash);
}
