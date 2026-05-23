/**
 * Client-side encryption utilities for CloudVaultX
 *
 * Uses Web Crypto API for AES-GCM encryption.
 * Each file gets a unique random 16-byte salt so that two files encrypted with
 * the same principal produce different keys, preventing cross-file attacks.
 *
 * Wire format (encrypted blob):
 *   [ MAGIC (4 bytes) | SALT (16 bytes) | IV (12 bytes) | CIPHERTEXT ]
 *
 * Backward-compatibility: blobs that don't start with the magic marker are
 * assumed to be legacy (static-salt) format and decoded with the old path.
 */

import type { Principal } from "@dfinity/principal";

const ALGORITHM = "AES-GCM";
const KEY_LENGTH = 256;
const IV_LENGTH = 12; // 96-bit GCM IV
const SALT_LENGTH = 16; // 128-bit per-file salt

// 4-byte magic header that marks the new salt-prefixed format
const MAGIC = new Uint8Array([0xc1, 0x0d, 0x4e, 0x78]);
const MAGIC_LENGTH = MAGIC.length;

const LEGACY_SALT = new TextEncoder().encode("CloudVaultX-E2EE");

// ─── Key derivation ──────────────────────────────────────────────────────────

async function deriveKey(
  principal: Principal,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const principalBytes = new Uint8Array(principal.toUint8Array());

  const baseKey = await crypto.subtle.importKey(
    "raw",
    principalBytes,
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt.buffer as ArrayBuffer,
      iterations: 100_000,
      hash: "SHA-256",
    },
    baseKey,
    { name: ALGORITHM, length: KEY_LENGTH },
    false,
    ["encrypt", "decrypt"],
  );
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Encrypts a file and returns the encrypted bytes as a new File object.
 *
 * Wire format:
 *   MAGIC (4) | SALT (16) | IV (12) | CIPHERTEXT
 */
export async function encryptFileToFile(
  file: File,
  principal: Principal,
  onProgress?: (progress: number) => void,
): Promise<File> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  const key = await deriveKey(principal, salt);
  if (onProgress) onProgress(30);

  const fileData = await file.arrayBuffer();
  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    key,
    fileData,
  );
  if (onProgress) onProgress(80);

  const result = new Uint8Array(
    MAGIC_LENGTH + SALT_LENGTH + IV_LENGTH + ciphertext.byteLength,
  );
  result.set(MAGIC, 0);
  result.set(salt, MAGIC_LENGTH);
  result.set(iv, MAGIC_LENGTH + SALT_LENGTH);
  result.set(
    new Uint8Array(ciphertext),
    MAGIC_LENGTH + SALT_LENGTH + IV_LENGTH,
  );

  if (onProgress) onProgress(100);

  return new File([result], file.name, { type: "application/octet-stream" });
}

/**
 * Decrypts encrypted data and returns a Blob with the given MIME type.
 *
 * Handles both the new (salt-prefixed) format and the legacy (static-salt) format.
 */
export async function decryptFileToBlob(
  encryptedData: Uint8Array,
  mimeType: string,
  principal: Principal,
  onProgress?: (progress: number) => void,
): Promise<Blob> {
  const decrypted = await decryptToArrayBuffer(
    encryptedData,
    principal,
    onProgress,
  );
  return new Blob([decrypted], { type: mimeType });
}

async function decryptToArrayBuffer(
  data: Uint8Array,
  principal: Principal,
  onProgress?: (progress: number) => void,
): Promise<ArrayBuffer> {
  // Detect format by checking for the magic header
  const isNewFormat =
    data.length >= MAGIC_LENGTH + SALT_LENGTH + IV_LENGTH &&
    MAGIC.every((b, i) => data[i] === b);

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;

  if (isNewFormat) {
    salt = data.slice(MAGIC_LENGTH, MAGIC_LENGTH + SALT_LENGTH);
    iv = data.slice(
      MAGIC_LENGTH + SALT_LENGTH,
      MAGIC_LENGTH + SALT_LENGTH + IV_LENGTH,
    );
    ciphertext = data.slice(MAGIC_LENGTH + SALT_LENGTH + IV_LENGTH);
  } else {
    // Legacy format: IV (12) | CIPHERTEXT — static salt used for key derivation
    salt = LEGACY_SALT;
    iv = data.slice(0, IV_LENGTH);
    ciphertext = data.slice(IV_LENGTH);
  }

  if (onProgress) onProgress(20);
  const key = await deriveKey(principal, salt);
  if (onProgress) onProgress(40);

  const decrypted = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: iv.buffer as ArrayBuffer },
    key,
    ciphertext.buffer as ArrayBuffer,
  );
  if (onProgress) onProgress(100);
  return decrypted;
}

// ─── MIME helpers ────────────────────────────────────────────────────────────

const MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  wmv: "video/x-ms-wmv",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  rtf: "application/rtf",
  zip: "application/zip",
  rar: "application/x-rar-compressed",
  "7z": "application/x-7z-compressed",
  json: "application/json",
  xml: "application/xml",
  csv: "text/csv",
};

export function getMimeType(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_MAP[ext] ?? "application/octet-stream";
}
