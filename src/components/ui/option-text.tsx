interface OptionTextProps {
  label: string;
  /** What the option does, where its name does not say it. */
  help?: string | undefined;
  /** What the model does not count for this option. */
  caveat?: string | undefined;
  /** The id of the two lines, for the option's description. */
  descriptionId?: string | undefined;
}

/**
 * The text of one option, in every selector of the app: the name, and under it what it does and
 * what is not counted, where the option has these.
 */
export function OptionText({ label, help, caveat, descriptionId }: OptionTextProps) {
  if (help === undefined && caveat === undefined) return <span>{label}</span>;

  return (
    <span className="flex min-w-0 flex-col whitespace-normal">
      <span className="font-medium">{label}</span>
      <span id={descriptionId} className="flex flex-col text-xs">
        {help !== undefined && <span className="text-muted-foreground">{help}</span>}
        {caveat !== undefined && <span className="text-muted-foreground-subtle">{caveat}</span>}
      </span>
    </span>
  );
}
