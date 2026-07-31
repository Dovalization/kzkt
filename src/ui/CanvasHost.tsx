import type { Ref } from "react";

interface CanvasHostProps {
  ref: Ref<HTMLDivElement>;
}

export const CanvasHost = ({ ref }: CanvasHostProps) => <div className="canvas-host" ref={ref} />;
