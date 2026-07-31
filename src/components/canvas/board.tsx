import { useEffect, useRef } from "react";

import { createScene, type Scene } from "@/render/scene";

/**
 * The Pixi boundary. Everything below this file touches `window`, `Application`
 * and `requestAnimationFrame`, so this module must never be evaluated on the
 * server — `workspace.tsx` imports it dynamically with `ssr: false`.
 *
 * The host element and the scene lifecycle live together on purpose: the div
 * and the `Application` that owns it have the same lifetime, and splitting them
 * across two components is part of what made the teardown race hard to see.
 */
export const Board = () => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Strict mode runs this effect twice and `createScene` is async, so the
    // first run's promise can resolve *after* the second has taken over. Without
    // this flag it parks its already-destroyed scene in the ref, and the next
    // resize calls into a torn-down Application.
    const active = { current: true };
    const scene = { current: null as Scene | null };

    const pending = createScene(host).then((created) => {
      if (active.current) scene.current = created;
      return created;
    });

    const onResize = () => scene.current?.resize();
    window.addEventListener("resize", onResize);

    return () => {
      active.current = false;
      window.removeEventListener("resize", onResize);
      void pending.then((created) => created.destroy());
      scene.current = null;
    };
  }, []);

  return <div className="board" ref={hostRef} />;
};
