import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { AppError } from "@/shared/errors/app-error";
import type { AppErrorCode, AppErrorFacts } from "@/shared/errors/catalogue";

/**
 * The one Result shape, as `code-style.md` CS004 enforces it.
 *
 * Server Actions return this rather than throwing. A thrown error crossing the
 * server/client boundary in production is replaced by a generic digest — the
 * message never reaches the caller — so "throw and let the UI show it" quietly
 * becomes "throw and show nothing useful". A returned value survives the
 * serialisation intact.
 */
export type Result<T> = { success: true; data: T } | { success: false; error: AppError };

export function succeed<T>(data: T): Result<T> {
  return { success: true, data };
}

export function fail<T>(code: AppErrorCode, facts?: AppErrorFacts): Result<T> {
  return { success: false, error: toAppError(new AppFailure(code, facts)) };
}
