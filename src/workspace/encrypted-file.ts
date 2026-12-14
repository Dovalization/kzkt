/**
 * One file of a private store, as it is kept on disk (ADR-047).
 *
 * An 8-byte header, a 12-byte IV, then the AES-GCM ciphertext and its 16-byte tag. The header is
 * the additional data, so a changed header fails like a changed byte of content. Its first byte is
 * `0x00`, which no text file, zlib object (`0x78`), pack (`PACK`) or index (`DIRC`) starts with, so
 * a reader can tell an encrypted file from one that was written before the store was encrypted.
 */

const MAGIC = [0x00, 0x4b, 0x5a, 0x4b, 0x54, 0x45]; // 0x00 "KZKTE"
const ENCRYPTED_FILE_VERSION = 1;
const KEY_ID = 1;
const HEADER = Uint8Array.from([...MAGIC, ENCRYPTED_FILE_VERSION, KEY_ID]);
const IV_BYTES = 12;
const ENCRYPTED_PREFIX_BYTES = HEADER.length + IV_BYTES;

export const isEncryptedFile = (stored: Uint8Array): boolean =>
  stored.length >= HEADER.length && MAGIC.every((byte, index) => stored[index] === byte);

export const toEncryptedFile = async (
  key: CryptoKey,
  content: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> => {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: HEADER },
    key,
    content,
  );

  const stored = new Uint8Array(ENCRYPTED_PREFIX_BYTES + ciphertext.byteLength);
  stored.set(HEADER, 0);
  stored.set(iv, HEADER.length);
  stored.set(new Uint8Array(ciphertext), ENCRYPTED_PREFIX_BYTES);
  return stored;
};

/** The file is sealed with another key, or it changed since. A caller can tell this from a fault. */
export class WrongKeyError extends Error {
  constructor() {
    super("This file was encrypted with another key, or it has changed since.");
    this.name = "WrongKeyError";
  }
}

/** Throws, rather than returning bytes that are not the content, when the file cannot be read. */
export const fromEncryptedFile = async (
  key: CryptoKey,
  stored: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> => {
  const header = stored.subarray(0, HEADER.length);
  if (header[MAGIC.length] !== ENCRYPTED_FILE_VERSION || header[MAGIC.length + 1] !== KEY_ID) {
    throw new Error(
      "This file was encrypted by a newer kzkt, or with a key this one does not have.",
    );
  }

  try {
    const content = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: stored.subarray(HEADER.length, ENCRYPTED_PREFIX_BYTES),
        additionalData: header,
      },
      key,
      stored.subarray(ENCRYPTED_PREFIX_BYTES),
    );
    return new Uint8Array(content);
  } catch {
    throw new WrongKeyError();
  }
};
