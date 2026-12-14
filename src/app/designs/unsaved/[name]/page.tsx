import { notFound, redirect } from "next/navigation";

import { z } from "zod";

import { sceneHref } from "@/app/scenes";
import { DESIGN_NAME } from "@/proxy-exemptions";
import { SHARED_STORE } from "@/workspace/local-store";

const Params = z.object({ name: z.string().regex(DESIGN_NAME) });

interface UnsavedDesignPageProps {
  params: Promise<{ name: string }>;
}

export default async function UnsavedDesignPage({ params }: UnsavedDesignPageProps) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) notFound();

  redirect(sceneHref.localDesign(SHARED_STORE.addressSegment, parsed.data.name));
}
