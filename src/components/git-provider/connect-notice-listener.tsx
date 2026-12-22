"use client";

import { useEffect } from "react";

import { toast } from "@/components/ui/toast";
import { CONNECT_NOTICE_COOKIE, REQUEST_SENT_NOTICE } from "@/git-provider/connect-notice";

/** Says once that a request to use an organisation's repositories waits for its owner. */
export function ConnectNoticeListener() {
  useEffect(() => {
    const isRequestSent = document.cookie
      .split("; ")
      .includes(`${CONNECT_NOTICE_COOKIE}=${REQUEST_SENT_NOTICE}`);
    if (!isRequestSent) return;

    document.cookie = `${CONNECT_NOTICE_COOKIE}=; path=/; max-age=0`;
    toast.add({
      title: "Request sent",
      description: "KZKT can use the repositories after an owner of the organisation approves it.",
      type: "success",
    });
  }, []);
  return null;
}
