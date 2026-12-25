import { z } from "zod";

import { SESSION_READ_PATH } from "@/shared/infra/session-read";

/** Auth.js answers `null` when there is no session. */
const SessionAnswer = z.object({ user: z.object({}) }).nullable();

/** `true` unless the server says there is no session: a failed request is not a sign-out. */
export const askWhetherSignedIn = async (signal?: AbortSignal): Promise<boolean> => {
  try {
    const response = await fetch(SESSION_READ_PATH, {
      cache: "no-store",
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) return true;
    const answer = SessionAnswer.safeParse(await response.json());
    return !answer.success || answer.data !== null;
  } catch {
    return true;
  }
};
