import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { StoreMoveResult } from "@/components/canvas/design-provider";
import type { AppError } from "@/shared/errors/app-error";

/** Why the files of the design did not move. */
export const toMoveError = (outcome: Exclude<StoreMoveResult, { kind: "moved" }>): AppError =>
  outcome.kind === "held" ? toAppError(new AppFailure("change-in-progress")) : outcome.error;
