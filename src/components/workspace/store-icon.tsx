import { Folder, FolderLock } from "lucide-react";

import { SHARED_STORE } from "@/workspace/local-store";

import type { LocalStore } from "@/workspace/local-store";
import type { LucideProps } from "lucide-react";

interface StoreIconProps extends LucideProps {
  store: LocalStore;
}

/** A folder for "Shared in this browser" and a locked folder for "My local designs". */
export function StoreIcon({ store, ...iconProps }: StoreIconProps) {
  const Icon = store.workspaceId === SHARED_STORE.workspaceId ? Folder : FolderLock;
  return <Icon aria-hidden {...iconProps} />;
}
