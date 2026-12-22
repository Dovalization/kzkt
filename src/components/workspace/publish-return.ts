import { useEffect } from "react";

/** `sessionStorage` key: the design whose Publish dialog opens again after a trip to connect. */
const PUBLISH_RETURN_KEY = "kzkt.publish-return";

/**
 * Notes that Publish was open on the design at `address`, before a link in it leaves the app. It is
 * the address of a page and no part of the design, and it stays in this tab.
 */
export const writePublishReturn = (address: string): void => {
  sessionStorage.setItem(PUBLISH_RETURN_KEY, address);
};

interface PublishReturn {
  address: string;
  /** False until the design can be published, and the note waits for it. */
  isReady: boolean;
  open: () => void;
}

/** Opens Publish again where it was open on this design. The note is read once, for any design. */
export const usePublishReturn = ({ address, isReady, open }: PublishReturn): void => {
  useEffect(() => {
    if (!isReady) return;
    const remembered = sessionStorage.getItem(PUBLISH_RETURN_KEY);
    sessionStorage.removeItem(PUBLISH_RETURN_KEY);
    if (remembered === address) open();
  }, [address, isReady, open]);
};
