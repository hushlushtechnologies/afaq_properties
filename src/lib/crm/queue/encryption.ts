import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypts one enquiry before it leaves the website, so the database provider
 * only ever stores unreadable text. The submission ID is bound to the result:
 * an entry copied to a different ID cannot be decrypted.
 */
export function encrypt(text: string, submissionId: string, keyHex: string) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, Buffer.from(keyHex, "hex"), iv);
  cipher.setAAD(Buffer.from(submissionId));
  const encrypted = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

/** Returns null if the entry was changed or encrypted with another key. */
export function decrypt(
  value: string,
  submissionId: string,
  keyHex: string,
): string | null {
  try {
    const data = Buffer.from(value, "base64");
    const decipher = createDecipheriv(
      ALGORITHM,
      Buffer.from(keyHex, "hex"),
      data.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(submissionId));
    decipher.setAuthTag(data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(data.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
