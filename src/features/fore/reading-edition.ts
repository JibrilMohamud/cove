import type JSZip from "jszip";
import type { CatalogBook } from "./client";

const text = (node: Element) => (node.textContent || "").replace(/\s+/g, " ").trim();
const sourceLabel =
  /^(?:the full project gutenberg|project gutenberg|transcrib(?:er|ers)[’']? (?:notes?|note)|producer[’']?s? notes?)/i;
function localReference(base: string, href: string) {
  if (/^(?:[a-z]+:|\/\/)/i.test(href)) return null;
  const url = new URL(href, "https://reading.invalid/" + base);
  try {
    return decodeURIComponent(url.pathname.slice(1)) + decodeURIComponent(url.hash);
  } catch {
    return null;
  }
}
function eraseSupplement(node: Element) {
  // Keep the same sibling slot: existing CFIs into the actual book do not
  // shift merely because a source-supplied header has been removed.
  node.replaceChildren();
  node.setAttribute("hidden", "");
  node.setAttribute("style", "display:none!important");
  node.setAttribute("data-cove-source-supplement", "removed");
}

/** Presentation derivative of an already authorized public-domain EPUB.
 * Originals, source evidence and territorial authorization remain canonical.
 * Never apply this policy to uploads, licensed editions or uncertain rights. */
export async function prepareReadingEdition(
  zip: JSZip,
  opf: Document,
  opfPath: string,
  book?: CatalogBook,
) {
  const omitted = new Set<string>();
  const chapters = new Map<string, Set<string>>();
  const enabled = book?.sourceName === "gutenberg" && book.copyright === false && !book.uploaded;
  const documents = new Map<string, Document>();
  const items = Array.from(opf.getElementsByTagNameNS("*", "item"));
  for (const item of items) {
    const href = item.getAttribute("href") || "";
    const path = localReference(opfPath, href)?.split("#")[0];
    if (!path || !/xhtml|html/.test(item.getAttribute("media-type") || "") || !zip.file(path))
      continue;
    const doc = new DOMParser().parseFromString(
      await zip.file(path)!.async("string"),
      "application/xhtml+xml",
    );
    if (doc.querySelector("parsererror")) continue;
    documents.set(path, doc);
  }
  const declaration = enabled && String(book.sourceExternalId) === "1";
  for (const [path, doc] of documents) {
    if (!enabled) continue;
    const body = doc.getElementsByTagNameNS("*", "body")[0];
    if (!body) continue;
    if (declaration && doc.getElementById("declaration")) {
      // This specific source edition explicitly identifies these four extras
      // as additions to its HTML transcription. Keep the Declaration itself.
      const original = doc.querySelector(".etext");
      if (original && /When in the Course of human events/.test(original.textContent || "")) {
        for (const child of Array.from(body.children)) {
          if (child === original || child.contains(original)) continue;
          for (const target of [child, ...Array.from(child.querySelectorAll("[id]"))])
            if (target.id) omitted.add(path + "#" + target.id);
          eraseSupplement(child);
        }
        const title = original.querySelector("h1,h2");
        if (title) {
          title.textContent = "The Declaration of Independence";
          title.setAttribute("data-cove-chapter-start", "");
        }
      }
    }
    for (const node of Array.from(
      doc.querySelectorAll(
        "#pg-header, #pg-footer, #pg-start-separator, #pg-end-separator, #project-gutenberg-license, .pg-boilerplate, .pgboilerplate, .transnote",
      ),
    )) {
      if (node.id) omitted.add(path + "#" + node.id);
      eraseSupplement(node);
    }
    // Dedicated license and source-added facsimile wrappers are non-linear;
    // retain their spine slots so saved positions in genuine chapters survive.
    const empty = !text(body) && !body.querySelector("img,svg");
    const addedGallery = declaration && /\.jpg\..*\.wrap-\d+\.html\.xhtml$/.test(path);
    if (empty || addedGallery) {
      omitted.add(path);
      const item = items.find(
        (value) =>
          localReference(opfPath, value.getAttribute("href") || "")?.split("#")[0] === path,
      );
      if (item)
        for (const ref of Array.from(opf.getElementsByTagNameNS("*", "itemref")))
          if (ref.getAttribute("idref") === item.getAttribute("id"))
            ref.setAttribute("linear", "no");
    }
    const title = doc.getElementsByTagNameNS("*", "title")[0];
    if (title && /project gutenberg/i.test(text(title))) title.textContent = book.title;
  }
  // Both EPUB 3 and NCX navigation use the same exclusions. Original chapter,
  // prologue, author preface, illustrations and footnotes remain in order.
  for (const [path, doc] of documents) {
    for (const anchor of Array.from(doc.querySelectorAll("nav a[href]"))) {
      const href = anchor.getAttribute("href") || "";
      const target = localReference(path, href);
      if (!target) continue;
      const [file, fragment = ""] = target.split("#");
      const sourceExtra =
        enabled &&
        (sourceLabel.test(text(anchor)) ||
          omitted.has(target) ||
          omitted.has(file) ||
          (declaration && /#(?:introduction|transcribers|handwritten)$/.test(target)));
      if (sourceExtra) {
        omitted.add(target);
        anchor.closest("li")?.remove();
        continue;
      }
      if (!chapters.has(file)) chapters.set(file, new Set());
      if (fragment) chapters.get(file)!.add(fragment);
    }
  }
  for (const item of items) {
    if (item.getAttribute("media-type") !== "application/x-dtbncx+xml") continue;
    const path = localReference(opfPath, item.getAttribute("href") || "")?.split("#")[0];
    if (!path || !zip.file(path)) continue;
    const doc = new DOMParser().parseFromString(
      await zip.file(path)!.async("string"),
      "application/xml",
    );
    if (doc.querySelector("parsererror")) continue;
    for (const point of Array.from(doc.getElementsByTagNameNS("*", "navPoint"))) {
      const content = Array.from(point.children).find((node) => node.localName === "content");
      const target = localReference(path, content?.getAttribute("src") || "");
      if (!target) continue;
      const [file, fragment = ""] = target.split("#");
      const label = Array.from(point.children).find((node) => node.localName === "navLabel");
      if (
        enabled &&
        (omitted.has(target) || omitted.has(file) || (label && sourceLabel.test(text(label))))
      ) {
        omitted.add(target);
        point.remove();
        continue;
      }
      if (!chapters.has(file)) chapters.set(file, new Set());
      if (fragment) chapters.get(file)!.add(fragment);
    }
    zip.file(path, new XMLSerializer().serializeToString(doc));
  }
  for (const [path, doc] of documents) {
    for (const id of chapters.get(path) || []) {
      const target = doc.getElementById(id);
      const heading =
        target?.closest("h1,h2,h3,h4,h5,h6") ||
        target?.querySelector("h1,h2,h3,h4,h5,h6") ||
        target?.parentElement?.nextElementSibling;
      if (heading && /^h[1-6]$/i.test(heading.tagName))
        heading.setAttribute("data-cove-chapter-start", "");
    }
    zip.file(path, new XMLSerializer().serializeToString(doc));
  }
  zip.file(opfPath, new XMLSerializer().serializeToString(opf));
  return {
    omittedTocTargets: [...omitted],
    readingEdition: enabled ? "cove-public-reading-v1" : null,
  };
}

export function readingTocTargetOmitted(href: string, omitted: string[]) {
  let value: string;
  try {
    value = decodeURIComponent(href).replace(/^\/+/, "");
  } catch {
    return false;
  }
  return omitted.some(
    (target) => target === value || target.endsWith("/" + value) || value.endsWith("/" + target),
  );
}
