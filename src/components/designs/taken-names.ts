import { listUnsavedDesigns } from "@/design/storage/unsaved";
import { readRepositories } from "@/workspace/storage/workspace";

/** The design names this tab, and the workspace when there is one, already use. */
export const readTakenNames = async (workspaceId: string | undefined): Promise<Set<string>> => {
  const inTab = listUnsavedDesigns(window.sessionStorage).map(({ name }) => name);
  const inWorkspace =
    workspaceId === undefined
      ? []
      : (await readRepositories(workspaceId)).flatMap(({ designs }) => designs);
  return new Set([...inTab, ...inWorkspace]);
};
