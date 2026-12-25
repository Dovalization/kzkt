import { redirect } from "next/navigation";

import { sceneHref } from "@/app/scenes";

export default function RootPage(): never {
  redirect(sceneHref.menu());
}
