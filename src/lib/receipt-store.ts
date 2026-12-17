// The receipt lives only in the voter's browser (sessionStorage) after casting:
// the server keeps no link between a voter and their receipt.
import type { ReceiptInputs } from './receipt';

export type StoredReceipt = ReceiptInputs & {
  hash: string;
  ledgerPosition: number;
  electionTitle: string;
  positions: number;
  timezone: string;
  locallyVerified: boolean;
};

export const receiptKey = (electionId: string) => `tallyproof:receipt:${electionId}`;

export function saveReceipt(r: StoredReceipt) {
  sessionStorage.setItem(receiptKey(r.electionId), JSON.stringify(r));
}

export function readReceipt(electionId: string): StoredReceipt | null {
  try {
    const raw = sessionStorage.getItem(receiptKey(electionId));
    return raw ? (JSON.parse(raw) as StoredReceipt) : null;
  } catch {
    return null;
  }
}
