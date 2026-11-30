/**
 * The maroon screen in the middle of a hand-over: signing in ends on it, the till's
 * loading state is it, and signing out passes through it on the way back. The same
 * picture each time, with the monogram in the same place, so a page change hidden
 * behind it reads as one movement.
 */
export default function OpeningScreen({
  label = "Opening the till",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="opening relative grid h-dvh w-full place-items-center overflow-hidden"
    >
      <div className="flex flex-col items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/monogram-orange.png"
          alt=""
          data-opening-mark
          className="h-20 w-auto md:h-24"
        />
        <p className="text-sage/90 mt-6 text-[11px] tracking-[0.32em] uppercase">
          {label}
        </p>
        <span
          aria-hidden="true"
          className="opening-line mt-4 block h-px w-28"
        />
      </div>
    </div>
  );
}
