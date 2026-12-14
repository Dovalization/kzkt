export function describeWorkerError({
  message,
  filename,
  lineno,
}: Pick<ErrorEvent, "message" | "filename" | "lineno">): string {
  return `${message} (${filename}:${String(lineno)})`;
}
