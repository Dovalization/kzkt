import { toast, toNamedMessage } from "@/components/ui/toast";
import { type FailurePlace, listFailureLinks } from "@/components/workspace/failure-steps";

import type { AppErrorAction } from "@/shared/errors/app-error";
import type { ReactNode } from "react";

interface ToastStep {
  children: ReactNode;
  onClick: () => void;
}

interface NamedFailure {
  /** What the title says before the name: "Could not delete". */
  action: string;
  name: string;
  /** What the name is: "the branch". */
  thing: string;
}

/** What could not be done: "Could not commit". */
export type FailureTitle = string | NamedFailure;

interface ShownFailure extends FailurePlace {
  title: FailureTitle;
  /** The steps that only the caller can take, by the name of the step. */
  steps?: Partial<Record<AppErrorAction, ToastStep>>;
}

const RELOAD: ToastStep = {
  children: "Reload",
  onClick: () => {
    window.location.reload();
  },
};

/** The first step of the error that can be taken from a toast. */
const findStep = ({ steps = {}, ...place }: ShownFailure): ToastStep | undefined => {
  const links = listFailureLinks(place, `${window.location.pathname}${window.location.search}`);
  const allSteps: Partial<Record<AppErrorAction, ToastStep>> = { reload: RELOAD, ...steps };
  const action = place.error.actions.find(
    (each) => allSteps[each] !== undefined || links[each] !== undefined,
  );
  if (action === undefined) return undefined;

  const link = links[action];
  const own = allSteps[action];
  if (own !== undefined || link === undefined) return own;
  return {
    children: link.label,
    onClick: () => {
      if (link.opens === "tab") window.open(link.href, "_blank", "noopener,noreferrer");
      else window.location.assign(link.href);
    },
  };
};

/** Says in a red toast why something failed while a person works, with the step that helps. */
export const showFailure = (failure: ShownFailure): void => {
  const { title, error } = failure;
  const isNamed = typeof title !== "string";
  const message = isNamed ? toNamedMessage(title) : { title, description: undefined };
  const step = findStep(failure);

  toast.add({
    title: message.title,
    description: (
      <>
        {message.description}
        <span className="block">{error.reason}</span>
        <span className="block">{error.nextStep}</span>
      </>
    ),
    type: "error",
    data: { title: isNamed ? `${title.action} ${title.thing}` : title, error },
    ...(step && { actionProps: step }),
  });
};
