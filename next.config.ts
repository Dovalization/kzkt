import type { NextConfig } from "next";

/**
 * Deliberately bare.
 *
 * Turbopack is Next 16's default and there is nothing here to destabilise it —
 * axm and arch-type pass `--webpack` only because of MDX plugin instability,
 * and this repo has no MDX. If a Pixi or WASM-shaped bundling problem shows up,
 * `next dev --webpack` / `next build --webpack` is the documented fallback.
 */
const nextConfig: NextConfig = {};

export default nextConfig;
