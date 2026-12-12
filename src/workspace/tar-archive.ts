/**
 * A POSIX ustar archive of files, for a backup that `tar -xf` unpacks anywhere.
 *
 * Files only: `tar` makes each folder from the paths. A path that ustar cannot hold, more than
 * 100 bytes after a split into a prefix of at most 155, is refused rather than cut.
 */

export interface ArchiveFile {
  /** Relative, with `/` between folders. */
  path: string;
  content: Uint8Array;
}

const BLOCK_BYTES = 512;

/** Where each field of a ustar header starts, and how many bytes it holds. POSIX.1-1988 */
const USTAR_FIELD = {
  name: { offset: 0, bytes: 100 },
  mode: { offset: 100, bytes: 8 },
  ownerId: { offset: 108, bytes: 8 },
  groupId: { offset: 116, bytes: 8 },
  size: { offset: 124, bytes: 12 },
  modifiedTime: { offset: 136, bytes: 12 },
  checksum: { offset: 148, bytes: 8 },
  typeFlag: { offset: 156, bytes: 1 },
  magic: { offset: 257, bytes: 8 },
  prefix: { offset: 345, bytes: 155 },
} as const;

const encoder = new TextEncoder();

const toOctal = (value: number, width: number): string =>
  `${value.toString(8).padStart(width - 1, "0")}\0`;

const splitPath = (path: string): { name: string; prefix: string } => {
  if (encoder.encode(path).length <= USTAR_FIELD.name.bytes) return { name: path, prefix: "" };

  const cuts = [...path.matchAll(/\//g)].map((match) => match.index);
  const cut = cuts.find(
    (index) => encoder.encode(path.slice(index + 1)).length <= USTAR_FIELD.name.bytes,
  );
  const prefix = cut === undefined ? path : path.slice(0, cut);
  if (cut === undefined || encoder.encode(prefix).length > USTAR_FIELD.prefix.bytes) {
    throw new Error(`The path ${path} is too long for a tar archive.`);
  }
  return { name: path.slice(cut + 1), prefix };
};

const toHeader = ({ path, content }: ArchiveFile, modifiedSeconds: number): Uint8Array => {
  const header = new Uint8Array(BLOCK_BYTES);
  const { name, prefix } = splitPath(path);
  const write = (text: string, offset: number) => {
    header.set(encoder.encode(text), offset);
  };

  const { mode, ownerId, groupId, size, modifiedTime, checksum, typeFlag, magic } = USTAR_FIELD;
  write(name, USTAR_FIELD.name.offset);
  write(toOctal(0o644, mode.bytes), mode.offset);
  write(toOctal(0, ownerId.bytes), ownerId.offset);
  write(toOctal(0, groupId.bytes), groupId.offset);
  write(toOctal(content.length, size.bytes), size.offset);
  write(toOctal(modifiedSeconds, modifiedTime.bytes), modifiedTime.offset);
  // The checksum is summed with its own field as spaces.
  write(" ".repeat(checksum.bytes), checksum.offset);
  write("0", typeFlag.offset);
  write("ustar\u000000", magic.offset);
  write(prefix, USTAR_FIELD.prefix.offset);

  const sum = header.reduce((total, byte) => total + byte, 0);
  write(`${sum.toString(8).padStart(6, "0")}\0 `, checksum.offset);
  return header;
};

const toPaddedLength = (length: number): number => Math.ceil(length / BLOCK_BYTES) * BLOCK_BYTES;

export const toTarArchive = (
  files: readonly ArchiveFile[],
  modifiedSeconds: number,
): Uint8Array<ArrayBuffer> => {
  const size = files.reduce(
    (total, file) => total + BLOCK_BYTES + toPaddedLength(file.content.length),
    2 * BLOCK_BYTES,
  );
  const archive = new Uint8Array(size);

  files.reduce((offset, file) => {
    archive.set(toHeader(file, modifiedSeconds), offset);
    archive.set(file.content, offset + BLOCK_BYTES);
    return offset + BLOCK_BYTES + toPaddedLength(file.content.length);
  }, 0);
  return archive;
};
