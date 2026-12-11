import { readRepositories } from "@/workspace/storage/workspace";

/** The design names a store already uses. A name is unique in a store, because it is the address. */
export const readTakenNames = async (workspaceId: string): Promise<Set<string>> =>
  new Set((await readRepositories(workspaceId)).flatMap(({ designs }) => designs));
