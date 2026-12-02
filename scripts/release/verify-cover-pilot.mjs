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
const repairedIds = [
  "prd_30188aece29771b6b8ddc6e6dd74a669",
  "prd_bbc3eadeec0c088871d9768e099ad2bf",
  "prd_810c6cec750383a4399d692e82f4d429",
  "prd_93d88322e8f7d81f4d79ab0417f82854",
  "prd_5ae5e3b5319a27c91463c7c88d8d276d",
  "prd_596f298652522630eba550c3a14655d8",
  "prd_42afe20cafcaa954eb35ef386a34a6f5",
  "prd_3631e366c13bea620bd3b416b448f236",
  "prd_71b2a86ac80d85c4e38368a283d68698",
  "prd_6f35cd4e0286984af28b597314ba99f7",
  "prd_b31e4cf7d022733dd2d29d2cc5b491ae",
  "prd_b0a8d618082a01adbb32ed2823b48cac",
  "prd_5b9c7e7e2402522ac0421ac12fbc13fb",
  "prd_917ac2a01286ddd397c9ea853f6a744c",
  "prd_f176e0ab0ec60a41a3451db0525b3475",
  "prd_6aae37c4affe443280d90b4fc217dcd8",
  "prd_dc87cc8d8e37e056cd150242e0b47723",
  "prd_d89c16e05cb7a74309997bf832c51153",
  "prd_486c8c3aa88c1719c1ab8b24b76f39c4",
  "prd_816dd5b4177d6c879d0d04d88c16675d",
  "prd_619655554145e2319858d0fa63da49ce",
  "prd_45b6d55e7e1d18e46c483463f65b5ee6",
  "prd_4e878ec6f96bc6eccd337aec88a1f398",
  "prd_c4ae18540d2806577e6add71b8c12953",
  "prd_ec8999b6e446ccaf054726df0dbba9d2",
  "prd_ae283d61c4e6f3d56af7af735fd62514",
  "prd_ce5c647b9a564f000b3926889182795a",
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
  for (const id of repairedIds) {
    const epub = await context.request.get(origin + "/api/fore/books/" + id + "/epub", {
      timeout: 60_000,
    });
    assert.equal(epub.status(), 200, "Repaired EPUB unavailable: " + id);
    assert.match(epub.headers()["content-type"], /^application\/epub\+zip/i);
    assert.equal((await epub.body()).subarray(0, 2).toString(), "PK");
    await epub.dispose();
    const cover = await page.goto(origin + "/api/fore/books/" + id + "/cover", {
      waitUntil: "load",
      timeout: 30_000,
    });
    assert.equal(cover?.status(), 200, "Repaired cover unavailable: " + id);
    assert.match(cover.headers()["content-type"], /^image\/webp/i);
    await page.waitForFunction(() => {
      const image = document.querySelector("img");
      return image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
    });
    console.log("Verified repaired EPUB and rendered cover:", id);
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
