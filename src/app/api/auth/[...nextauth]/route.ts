import { handlers } from "@/shared/infra/auth";

/**
 * The one Route Handler in the app, and not really a choice: an OAuth callback
 * is an HTTP endpoint GitHub calls, so it cannot be a Server Action. Everything
 * the app itself mutates goes through an action instead.
 */
export const { GET, POST } = handlers;
