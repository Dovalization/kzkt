"use client";

import { useEffect, useState } from "react";

import { type PersistentStorage, requestPersistentStorage } from "@/workspace/storage/filesystem";

/**
 * Whether this origin has the `persistent-storage` permission, asked once.
 *
 * **Once per page, not once per mount, and that is why this is a hook rather
 * than an effect written inline.** `persist()` may raise a permission prompt,
 * so a second component asking is a second prompt for a question the browser
 * has already answered.
 *
 * `undefined` while it is in flight, and callers must read that as "not yet"
 * rather than as a denial: the ask is a round trip through a permission the
 * browser may prompt for, and warning before the answer arrives shows one to
 * somebody who is about to be granted.
 */
type Storage = Pick<StorageManager, "persist" | "persisted">;

/**
 * The ambient ask, memoised; an injected one never is.
 *
 * Only the browser's own `StorageManager` can prompt, so it is the only one
 * worth asking once — and memoising an injected one would key a cache on object
 * identity, which grows without bound if a caller passes a fresh literal and
 * makes two stories share whichever answer arrived first.
 */
const ambient = { asking: undefined as Promise<PersistentStorage> | undefined };

const askOnce = (storage: Storage | undefined): Promise<PersistentStorage> => {
  if (storage !== undefined) return requestPersistentStorage(storage);

  ambient.asking ??= requestPersistentStorage();
  return ambient.asking;
};

/**
 * The `StorageManager` arrives as an argument for `requestPersistentStorage`'s
 * own reason — a story asserting the denied state should not have to redefine
 * `navigator.storage`, which leaks across every story sharing the browser
 * process.
 */
export function usePersistentStorage(storage?: Storage): PersistentStorage | undefined {
  const [permission, setPermission] = useState<PersistentStorage | undefined>(undefined);

  useEffect(() => {
    const live = { mounted: true };
    void askOnce(storage).then((answer) => {
      if (live.mounted) setPermission(answer);
    });

    return () => {
      live.mounted = false;
    };
  }, [storage]);

  return permission;
}
