import type { NextConfig } from "next";

/**
 * Deliberately bare.
 *
 * Turbopack is Next 16's default and there is nothing here to destabilise it —
 * axm and arch-type pass `--webpack` only because of MDX plugin instability,
 * and this repo has no MDX. If a Pixi or WASM-shaped bundling problem shows up,
 * `next dev --webpack` / `next build --webpack` is the documented fallback.
 */
const nextConfig: NextConfig = {
  /**
   * Dev-only, and ignored in a production build.
   *
   * Next blocks client chunks and HMR for a dev request whose origin it does
   * not recognise, which makes `127.0.0.1:3000` load the server-rendered page
   * and then silently never mount anything behind a `dynamic(..., { ssr:
   * false })` — the board, in this app, so you get chrome around an empty
   * canvas with nothing in the console.
   *
   * It is worth allowing because `localhost` and `127.0.0.1` are different
   * cookie hosts, which is the cheapest way to hold two sessions open at once:
   * exactly what verifying the owner/editor/viewer split needs.
   */
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
