/**
 * The heading above a table or a group of figures inside an Analysis page: a short
 * orange rule, then the title in the display face. The same mark as on the cards,
 * so the pages read as one set.
 */
export default function SectionHeading({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div>
      <span aria-hidden="true" className="bg-sage mb-2.5 block h-0.5 w-6" />
      <h3 className="font-display text-maroon text-xl">{children}</h3>
    </div>
  );
}
