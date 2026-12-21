import "server-only";

import { toServedConnections } from "@/git-provider/config";
import { parseConnections } from "@/git-provider/identity";
import { env } from "@/shared/infra/env";
import { readSessionToken } from "@/shared/infra/session-token";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";

/** The connection set WITH its credentials, server-side only. */
export async function readCurrentConnections(): Promise<GitProviderConnections> {
  const token = await readSessionToken();
  return toServedConnections(parseConnections(token?.["connections"]), env);
}

/** One connection by key, or nothing. The key comes from a URL, so it is data. */
export async function findConnectionByKey(
  connectionKey: string,
): Promise<GitProviderConnection | undefined> {
  return (await readCurrentConnections())[connectionKey];
}

export async function findConnectionByHost(
  host: string,
): Promise<GitProviderConnection | undefined> {
  const connections = await readCurrentConnections();
  return Object.values(connections).find((connection) => connection.host === host);
}
