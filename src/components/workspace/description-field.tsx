import { useId } from "react";

import { Textarea } from "@/components/ui/textarea";

interface DescriptionFieldProps {
  value: string;
  isReadOnly?: boolean;
  onValueChange: (value: string) => void;
}

/** What a person writes about a design, which its card shows. It may stay empty. */
export function DescriptionField({
  value,
  isReadOnly = false,
  onValueChange,
}: DescriptionFieldProps) {
  const fieldId = useId();
  const helpId = useId();

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={fieldId}>
        Description <span className="text-muted-foreground">(optional)</span>
      </label>
      <Textarea
        id={fieldId}
        rows={2}
        value={value}
        readOnly={isReadOnly}
        aria-describedby={helpId}
        onChange={(event) => {
          onValueChange(event.target.value);
        }}
      />
      <p id={helpId} className="text-xs text-muted-foreground">
        The card of the design shows two lines of it.
      </p>
    </div>
  );
}
