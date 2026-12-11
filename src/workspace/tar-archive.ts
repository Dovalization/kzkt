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
const NAME_BYTES = 100;
const PREFIX_BYTES = 155;

const encoder = new TextEncoder();

const toOctal = (value: number, width: number): string =>
  `${value.toString(8).padStart(width - 1, "0")}\0`;

const splitPath = (path: string): { name: string; prefix: string } => {
  if (encoder.encode(path).length <= NAME_BYTES) return { name: path, prefix: "" };

  const cuts = [...path.matchAll(/\//g)].map((match) => match.index);
  const cut = cuts.find((index) => encoder.encode(path.slice(index + 1)).length <= NAME_BYTES);
  const prefix = cut === undefined ? path : path.slice(0, cut);
  if (cut === undefined || encoder.encode(prefix).length > PREFIX_BYTES) {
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

  write(name, 0);
  write(toOctal(0o644, 8), 100);
  write(toOctal(0, 8), 108);
  write(toOctal(0, 8), 116);
  write(toOctal(content.length, 12), 124);
  write(toOctal(modifiedSeconds, 12), 136);
  write("        ", 148);
  write("0", 156);
  write("ustar\u000000", 257);
  write(prefix, 345);

  const checksum = header.reduce((total, byte) => total + byte, 0);
  write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148);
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
