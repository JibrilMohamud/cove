# EPUB cover restoration

The serving Vercel bundle was observed selecting Gutenberg external image URLs for PNG covers even when the corresponding local artwork was available. Six actual stored EPUBs (1, 10, 100, 1000, 10000, 10001) were inspected: their declared covers matched the recovered objects byte-for-byte. Do not unpack EPUBs during an interactive catalog or product request.

This source change provides a bounded, offline extractor for approved numeric Gutenberg EPUBs; it checks source SHA-256, archive bounds and local references, emits 480×720-bounded WebP images, and writes a per-book receipt. It prefers an EPUB 3 declared cover, then EPUB 2 cover metadata, then a raster image in the first spine page. For purely textual pages, the extractor renders a bounded 480×720 reflow of the actual first readable page text. The rasterizer never executes EPUB scripts or loads remote resources; it is an approximation of the page layout rather than a screenshot of arbitrary EPUB CSS. Publication is deliberately separate: validate the receipt against the owner-authorized cover inventory, upload only approved outputs to the isolated artwork bucket, and project the matching URL through the owner. Never copy private user-uploaded or paid EPUB artwork automatically.

Run locally with Pillow installed:
`python scripts/extract-epub-covers.py approved-manifest.json local-epubs output`

The frontend prefers an owner-supplied exact matching extracted cover URL, retains bundled originals, and retries the available candidate URLs on image failure. Catalog cards with a known public product ID use the product route directly instead of introducing a serial edition resolution. Edition-specific routes still exist for other links.

This PR is not a production deployment receipt. The existing live owner's emergency changes remain distinct from main. Do not replace that serving owner with the unreconciled source build. The earlier attempt to activate a live cover projection was blocked by the deployment interface; this source change does not bypass that restriction. Full-catalog backfill, owner URL projection, production browser verification and end-to-end latency measurement remain outstanding.
