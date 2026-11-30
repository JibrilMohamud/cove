/** CSS generated boxes keep chapter starts on the left without inserting DOM
 * nodes into book text (which would invalidate saved CFI sibling positions). */
export function alignChapterSpreads(
  doc: Document,
  pageWidth: number,
  pageHeight: number,
  divisor: number,
) {
  const starts = Array.from(doc.querySelectorAll<HTMLElement>("[data-cove-chapter-start]"));
  for (const heading of starts) heading.removeAttribute("data-cove-left-start");
  if (divisor !== 2 || !Number.isFinite(pageWidth) || pageWidth < 100 || pageHeight < 100) return;
  doc.documentElement.style.setProperty("--cove-blank-page-height", pageHeight + "px");
  const origin = doc.body.getBoundingClientRect().left;
  for (const heading of starts) {
    const column = Math.max(
      0,
      Math.floor((heading.getBoundingClientRect().left - origin + 2) / pageWidth),
    );
    if (column % 2) heading.setAttribute("data-cove-left-start", "");
  }
}
