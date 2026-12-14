import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { SHARED_STORE } from "@/workspace/local-store";

export default function UnsavedDesignsPage() {
  redirect(sceneHref.localStore(SHARED_STORE.addressSegment));
}
