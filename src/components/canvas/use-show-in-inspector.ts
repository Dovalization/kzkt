import { useSidebarIfProvided } from "@/components/ui/sidebar";

import { setOpensInspectorOnSelect } from "./board-preferences";
import { useInteractionStore } from "./interaction-provider";
import { buildSubjectSelection } from "./subject-link";

import type { LinkedSubject } from "@/board/subject-links";

const INSPECTOR = "[data-slot=sidebar-container]";

/**
 * Puts the cursor in a field of the inspector once the inspector stands still. The panel beside a
 * field takes its place from the field when the focus comes, and it does not follow a slide.
 */
const focusSettledField = (selector: string): void => {
  window.requestAnimationFrame(() => {
    const inspector = document.querySelector(INSPECTOR);
    const slides = inspector?.getAnimations?.() ?? [];
    void Promise.allSettled(slides.map((slide) => slide.finished)).then(() => {
      const field = inspector?.querySelector<HTMLElement>(selector);
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
    });
  });
};

/**
 * Selects a node or an edge, brings it into view and opens the inspector on it, also where the
 * user closed the inspector: the button that calls this promises something that is in there.
 */
export const useShowInInspector = (): ((subject: LinkedSubject, field?: string) => void) => {
  const interaction = useInteractionStore();
  const sidebar = useSidebarIfProvided();

  return (subject, field) => {
    // With nothing selected there is no inspector to open yet, and the preference opens it.
    setOpensInspectorOnSelect(true);
    sidebar?.setOpen(true);
    interaction.getState().setSelection(buildSubjectSelection(subject));
    interaction.getState().requestReveal(subject);
    if (field !== undefined) focusSettledField(field);
  };
};
