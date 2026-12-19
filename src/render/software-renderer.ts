const SOFTWARE_RENDERER_NAMES =
  /swiftshader|llvmpipe|softpipe|lavapipe|software rasterizer|basic render driver/i;

/** True when the graphics driver draws on the CPU, as a machine with no GPU, a VM or a remote desktop does. */
export const isSoftwareRendererName = (rendererName: string | undefined): boolean =>
  rendererName !== undefined && SOFTWARE_RENDERER_NAMES.test(rendererName);

/** The driver's own name for the renderer. Absent when the browser hides it. */
export const readRendererName = (
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): string | undefined => {
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  if (!debugInfo) return undefined;

  const rendererName: unknown = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
  return typeof rendererName === "string" ? rendererName : undefined;
};

/** The user's choice in Board settings wins. With no choice, the board animates unless it draws on the CPU. */
export const animatesOnOpen = (choice: boolean | undefined, isSoftwareRenderer: boolean): boolean =>
  choice ?? !isSoftwareRenderer;
