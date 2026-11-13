/**
 * One colour for one category, on every chart of the Analysis page.
 *
 * The first three categories of the catalogue take the three colours below, in a fixed
 * order, whatever the date range or stall filter shows; every other category shares
 * greys. So a category never changes colour between charts or when a filter hides
 * another one, which is what lets the reader carry the colour from one chart to the next.
 *
 * The three colours (the brand's wine and orange, and an indigo) pass the palette
 * checks for every pair of marks on the card surface: lightness band, chroma, colour-
 * blind separation and the normal-vision floor. The orange is low-contrast on cream, so
 * every chart that uses it also carries direct labels, a legend and a table view.
 */
export const CATEGORY_COLOURS = ["#9c3450", "#f49b49", "#5b6fb5"] as const;
export const OTHER_COLOUR = "#a89c92";
const OTHER_SHADES = ["#a89c92", "#c4bab1", "#8b8078"] as const;

/** The colour for a category, given the catalogue's category order. */
export function categoryColour(name: string, order: string[]): string {
  const i = order.indexOf(name);
  if (i >= 0 && i < CATEGORY_COLOURS.length) return CATEGORY_COLOURS[i];
  const j = i >= CATEGORY_COLOURS.length ? i - CATEGORY_COLOURS.length : 0;
  return OTHER_SHADES[Math.min(j, OTHER_SHADES.length - 1)];
}
