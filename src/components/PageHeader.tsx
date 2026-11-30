/**
 * The title that opens every page: a large display heading with a small
 * all-capitals line under it, and room on the right for the page's own actions.
 * The same shape as "The Trunk" on the Register, so the pages read as one set.
 */
export default function PageHeader({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-1 pb-1">
      <div>
        <h2 className="font-display text-maroon text-[clamp(1.9rem,3.2vw,2.6rem)] leading-none tracking-[-0.015em]">
          {title}
        </h2>
        {note && (
          <p className="text-olive/80 mt-2.5 text-[11px] tracking-[0.24em] uppercase">
            {note}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}
