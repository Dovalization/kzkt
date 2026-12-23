import { Kbd, KbdGroup } from "@/components/ui/kbd";

/**
 * The keys of a menu item, at its right end. The item says them to a screen reader through
 * `aria-keyshortcuts`, so they stay out of its name.
 */
export function MenuKeys({ keys }: { keys: readonly string[] }) {
  return (
    <KbdGroup aria-hidden className="ml-auto pl-5">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}
