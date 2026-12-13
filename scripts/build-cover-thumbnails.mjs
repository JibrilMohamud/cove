import sharp from "sharp";
import { mkdir, readdir, stat } from "node:fs/promises";

// Originals remain available to detail pages. Shelf images have a bounded
// pixel/transfer budget, including covers extracted from text-only EPUBs.
await mkdir("public/covers/thumbs", { recursive: true });
let originalBytes = 0,
  thumbnailBytes = 0,
  count = 0;
for (const file of (await readdir("public/covers")).sort()) {
  if (!/^[0-9]+\.(jpg|png)$/.test(file)) continue;
  const source = "public/covers/" + file;
  const target = "public/covers/thumbs/" + file.replace(/\.(jpg|png)$/, ".webp");
  const result = await sharp(source, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 320, height: 480, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, effort: 5 })
    .toFile(target);
  originalBytes += (await stat(source)).size;
  thumbnailBytes += result.size;
  count++;
}
if (!count) throw Error("No shelf cover originals found");
console.log(JSON.stringify({ covers: count, originalBytes, thumbnailBytes }));
