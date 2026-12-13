"use client";

import { useEffect, useRef } from "react";
import { type RoomRef, subscribeConsent, trackLinkOpened } from "@/lib/analytics";

export function useTrackLinkOpened(entry: "url_state" | RoomRef | undefined): void {
  const reported = useRef(false);

  useEffect(() => {
    if (!entry || reported.current) return;
    const capture = () => {
      if (!reported.current) reported.current = trackLinkOpened(entry);
    };
    capture();
    return subscribeConsent(capture);
  }, [entry]);
}
