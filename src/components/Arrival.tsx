"use client";

import { ARRIVE_KEY } from "@/lib/fly";
import { Landing } from "./Handover";

/** Right after signing in: the monogram flies from the opening screen into the till's header. */
export default function Arrival() {
  return (
    <Landing
      note={ARRIVE_KEY}
      target="[data-till-mark]"
      label="Opening the till"
    />
  );
}
