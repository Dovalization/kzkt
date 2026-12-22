import { Folder, FolderLock } from "lucide-react";

import { SHARED_STORE, toStoreTitle } from "@/workspace/local-store";

import type { LocalStore } from "@/workspace/local-store";
import type { LucideProps } from "lucide-react";

interface StoreIconProps extends LucideProps {
  store: LocalStore;
}

interface StoreNameProps {
  store: LocalStore;
  /** The icon's size, which follows the text it sits in. */
  iconClassName: string;
}

/** A folder for "Shared in this browser" and a locked folder for "My local designs". */
export function StoreIcon({ store, ...iconProps }: StoreIconProps) {
  const Icon = store.workspaceId === SHARED_STORE.workspaceId ? Folder : FolderLock;
  return <Icon aria-hidden {...iconProps} />;
}

/** A store's name with its icon before it. */
export function StoreName({ store, iconClassName }: StoreNameProps) {
  return (
    <span className="inline-flex items-center gap-2">
      <StoreIcon store={store} className={iconClassName} />
      {toStoreTitle(store)}
    </span>
  );
}
