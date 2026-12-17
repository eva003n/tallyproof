// Receipt cryptography using the Web Crypto API (browser and Node 20+).
// The database computes:
//   hash = SHA-256("<election_id>:<server_salt>:<nonce>:<recorded_at>")
// The voter's browser supplies the nonce and recomputes the hash from the
// returned inputs, so a voter can check the server did not invent a receipt.

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/** 32 random bytes as 64 lowercase hex characters. */
export function newNonce(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return hex(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return hex(digest);
}

export type ReceiptInputs = {
  electionId: string;
  serverSalt: string;
  nonce: string;
  recordedAt: string;
};

export function receiptPreimage(r: ReceiptInputs): string {
  return `${r.electionId}:${r.serverSalt}:${r.nonce}:${r.recordedAt}`;
}

export async function computeReceiptHash(r: ReceiptInputs): Promise<string> {
  return sha256Hex(receiptPreimage(r));
}

/** Strip spaces and lowercase; returns null unless it is 64 hex characters. */
export function normalizeHash(input: string): string | null {
  const h = input.replace(/\s+/g, '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(h) ? h : null;
}

/** "9f3a61c2…" → "9f3a 61c2 …" for display. */
export function groupHash(hash: string, size = 4): string {
  return hash.match(new RegExp(`.{1,${size}}`, 'g'))?.join(' ') ?? hash;
}
