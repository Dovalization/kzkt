import type { NextConfig } from "next";

/**
 * Deliberately bare.
 *
 * Turbopack is Next 16's default and there is nothing here to destabilise it —
 * the usual reason to pass `--webpack` is MDX plugin instability, and this
 * repo has no MDX. If a Pixi or WASM-shaped bundling problem shows up,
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

  /**
   * Storybook ships inside the app, at `/storybook`.
   *
   * `pnpm build-storybook` writes into `public/`, so the deployed app serves
   * the design system from its own origin rather than from a second project —
   * and `proxy.ts` gates it like every other route, which is what keeps a
   * private repo's component library private.
   *
   * A rewrite, so the URL stays `/storybook` rather than showing an
   * `index.html` nobody typed. That only works because `.storybook/main.ts`
   * injects a `<base href="/storybook/">` into the built HTML: Storybook emits
   * RELATIVE asset paths on purpose — the Vite builder hardcodes `base: './'`
   * so a build can be dropped in any subfolder — and on a page whose path has
   * no trailing slash those resolve against `/` and 404. The base tag gives
   * them the directory they expect without rewriting the emitted paths.
   */
  async rewrites() {
    return [{ source: "/storybook", destination: "/storybook/index.html" }];
  },

  /**
   * Storybook's hashed bundles, cached hard.
   *
   * Next serves everything in `public/` as `Cache-Control: public, max-age=0`,
   * which is the right default for a folder whose filenames are stable — and
   * the wrong one for three and a half megabytes whose names already carry a
   * content hash. Without this, opening the design system revalidates every
   * chunk on every visit.
   *
   * Scoped to `assets/` alone. The rest of the build — `index.html`,
   * `index.json`, `sb-manager/runtime.js` — keeps stable names and changes in
   * place, so caching those is how you get a stale Storybook that will not
   * tell you why.
   */
  async headers() {
    return [
      // Only the app itself may put one of its pages in a frame. Not `'none'`: Storybook is served
      // from this origin, and its manager frames its own preview.
      {
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }],
      },
      {
        source: "/storybook/assets/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
