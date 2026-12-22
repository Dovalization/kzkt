import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConnectNoticeListener } from "@/components/git-provider/connect-notice-listener";

const addToast = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ toast: { add: addToast } }));

beforeEach(() => {
  addToast.mockReset();
  document.cookie = "kzkt.connect-notice=; path=/; max-age=0";
});

describe("a request that waits for an owner", () => {
  it("is said once, on the page that the person comes back to", () => {
    document.cookie = "kzkt.connect-notice=request-sent; path=/";
    render(<ConnectNoticeListener />);
    render(<ConnectNoticeListener />);

    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith({
      title: "Request sent",
      description: "KZKT can use the repositories after an owner of the organisation approves it.",
      type: "success",
    });
  });

  it("is not said for no notice, or for one that this build does not know", () => {
    render(<ConnectNoticeListener />);
    document.cookie = "kzkt.connect-notice=something-else; path=/";
    render(<ConnectNoticeListener />);

    expect(addToast).not.toHaveBeenCalled();
  });
});
