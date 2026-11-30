/** A greeting for the time of day, in India time. */
export function greetingFor(d: Date): string {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(d),
  );
  return h < 5
    ? "Burning the midnight oil"
    : h < 12
      ? "Good morning"
      : h < 17
        ? "Good afternoon"
        : h < 21
          ? "Good evening"
          : "Good night";
}
