"use client";

import dynamic from "next/dynamic";
import OpeningScreen from "./OpeningScreen";

/**
 * Rendered only in the browser. The till reads `window` and `document` as soon
 * as it mounts (the clock, visibility, the share sheet), none of which exist on
 * the server, and rendering it there first would only produce a flash of a
 * different page that hydration then has to correct.
 */
const Pos = dynamic(() => import("./Pos"), {
  ssr: false,
  loading: () => <OpeningScreen />,
});

export default function PosShell() {
  return <Pos />;
}
