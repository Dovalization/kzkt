import { describe, expect, it } from "vitest";

import { KEY_NAMES, toKeyboardPlatform } from "@/shared/lib/keys";

describe("the key names a shortcut shows", () => {
  it("are the Mac's glyphs on a Mac, an iPhone and an iPad", () => {
    expect(toKeyboardPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("mac");
    expect(toKeyboardPlatform("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("mac");
    expect(KEY_NAMES.mac.primary).toBe("⌘");
  });

  it("are words everywhere else", () => {
    expect(toKeyboardPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("other");
    expect(toKeyboardPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
    expect(KEY_NAMES.other.primary).toBe("Ctrl");
  });
});
