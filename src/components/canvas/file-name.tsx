interface FileNameProps {
  name: string;
}

/** The name of a file, or of a key in one, in the typeface of code. */
export function FileName({ name }: FileNameProps) {
  return <code className="font-mono">{name}</code>;
}
