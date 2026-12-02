import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const ids = [
  "prd_413f8907e134eef9887df2bc89685da8",
  "prd_1fce09b690fac763239f59c52c0bd49e",
  "prd_324e4115b26c7ba8c70509e5b2107fb8",
  "prd_0d3fc698d542f35047fd5e94261f4139",
  "prd_c82139cc9aa9cfeaacf205b6da5a73f3",
  "prd_af5f788b166bb104cc7fc808f2f791dd",
  "prd_282c3f89b57899363774b7038126e057",
  "prd_618dfc2f090b0a6a43c0cc1180c0a64b",
  "prd_d1f43056a9121fa8c952ed6d1809bb9b",
  "prd_f4433a1f753a7140f7097ed34d1eacef",
];
const origin = "https://www.covereads.com";
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  for (const id of ids) {
    const response = await page.goto(origin + "/api/fore/books/" + id + "/cover", {
      waitUntil: "load",
      timeout: 30_000,
    });
    assert.equal(response?.status(), 200, "Cover endpoint failed: " + id);
    assert.match(response.headers()["content-type"], /^image\/webp/i);
    await page.waitForFunction(() => {
      const image = document.querySelector("img");
      return image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
    });
    console.log("Verified served WebP:", id);
  }
  await page.goto(origin + "/?page=2", { waitUntil: "domcontentloaded", timeout: 30_000 });
  for (const id of ids) {
    const card = page.locator('a.cover-link[href="/books/' + id + '"]');
    await card.waitFor({ state: "visible", timeout: 60_000 });
    await card.scrollIntoViewIfNeeded();
    const image = card.locator("img");
    await image.waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForFunction(
      (href) => {
        const img = document.querySelector('a.cover-link[href="' + href + '"] img');
        return img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0;
      },
      "/books/" + id,
      { timeout: 30_000 },
    );
    console.log("Verified page-two rendered artwork:", id);
  }
  await page.screenshot({ path: "cover-pilot-page-two.png", fullPage: true });
} finally {
  await browser.close();
}
