import { useEffect, useRef } from "react";

import { createScene, type Scene } from "@/render/scene";

import { CanvasHost } from "./CanvasHost";
import { Inspector } from "./Inspector";

export const App = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Strict mode runs this effect twice and `createScene` is async, so the
    // first run's promise can resolve *after* the second has taken over. Without
    // this flag it parks its already-destroyed scene in the ref, and the next
    // resize calls into a torn-down Application.
    const active = { current: true };

    const pending = createScene(host).then((scene) => {
      if (active.current) sceneRef.current = scene;
      return scene;
    });

    const onResize = () => sceneRef.current?.resize();
    window.addEventListener("resize", onResize);

    return () => {
      active.current = false;
      window.removeEventListener("resize", onResize);
      void pending.then((scene) => scene.destroy());
      sceneRef.current = null;
    };
  }, []);

  return (
    <div className="app">
      <CanvasHost ref={hostRef} />
      <Inspector />
    </div>
  );
};
