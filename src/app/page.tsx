import { readSessionStore } from "@/app/designs/session-store";
import { NewDesignOfSession } from "@/components/menu/new-design-of-session";
import { StartPage } from "@/components/menu/start-page";

export default async function MenuPage() {
  const session = await readSessionStore();
  const newDesign = <NewDesignOfSession session={session} entry="button" />;

  return <StartPage session={session} newDesign={newDesign} />;
}
