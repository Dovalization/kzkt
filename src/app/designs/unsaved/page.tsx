import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { SHARED_STORE } from "@/workspace/local-store";

/** A visitor's designs were in the tab until ADR-047. They are in the shared store now. */
export default function UnsavedDesignsPage() {
  redirect(sceneHref.localStore(SHARED_STORE.addressSegment));
}
