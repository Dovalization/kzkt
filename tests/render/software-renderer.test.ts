import { describe, expect, it } from "vitest";

import {
  animatesOnOpen,
  isSoftwareRendererName,
  readRendererName,
} from "@/render/software-renderer";

describe("isSoftwareRendererName", () => {
  it.each([
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
    "llvmpipe (LLVM 15.0.7, 256 bits)",
    "Mesa softpipe",
    "llvmpipe",
    "Google SwiftShader",
    "Microsoft Basic Render Driver",
    "Gallium 0.4 on llvmpipe (LLVM 17.0.6, 256 bits)",
    "Mesa lavapipe",
  ])("takes %s for a software renderer", (rendererName) => {
    expect(isSoftwareRendererName(rendererName)).toBe(true);
  });

  it.each([
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)",
    "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)",
    "AMD Radeon Pro 5500M OpenGL Engine",
    "Adreno (TM) 740",
    "Mali-G715",
  ])("takes %s for a GPU", (rendererName) => {
    expect(isSoftwareRendererName(rendererName)).toBe(false);
  });

  it("claims nothing when the browser hides the name", () => {
    expect(isSoftwareRendererName(undefined)).toBe(false);
    expect(isSoftwareRendererName("")).toBe(false);
  });
});

describe("readRendererName", () => {
  const buildContext = (debugInfo: { UNMASKED_RENDERER_WEBGL: number } | null, value: unknown) =>
    ({
      getExtension: () => debugInfo,
      getParameter: () => value,
    }) as unknown as WebGLRenderingContext;

  it("reads the unmasked name", () => {
    const gl = buildContext({ UNMASKED_RENDERER_WEBGL: 37446 }, "llvmpipe");

    expect(readRendererName(gl)).toBe("llvmpipe");
  });

  it("returns nothing when the extension is missing", () => {
    expect(readRendererName(buildContext(null, "llvmpipe"))).toBeUndefined();
  });

  it("returns nothing when the name is not text", () => {
    expect(
      readRendererName(buildContext({ UNMASKED_RENDERER_WEBGL: 37446 }, null)),
    ).toBeUndefined();
  });
});

describe("animatesOnOpen", () => {
  it("animates on a GPU when the user has not chosen", () => {
    expect(animatesOnOpen(undefined, false)).toBe(true);
  });

  it("starts paused on a software renderer when the user has not chosen", () => {
    expect(animatesOnOpen(undefined, true)).toBe(false);
  });

  it("follows the user's choice over the detection", () => {
    expect(animatesOnOpen(true, true)).toBe(true);
    expect(animatesOnOpen(false, false)).toBe(false);
  });
});
