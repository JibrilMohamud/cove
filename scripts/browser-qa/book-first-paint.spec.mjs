import { test, expect } from "@playwright/test";

// Public book metadata is already fetched for SEO. The initial server HTML
// is the whole public page (title, author, description), while the parts
// that depend on the reader (read/buy/library actions) wait, marked busy,
// for the second, account-scoped detail query.
test("book detail paints publicly authorized page in initial server HTML", async ({ page }) => {
  const response = await page.goto("/book/1342", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const html = await response.text();
  expect(html).toMatch(/<h1[^>]*>[^<]*Pride and Prejudice/);
  expect(html).toContain("About this book");
  // Reader-specific actions are never guessed in the server's HTML.
  expect(html).toContain("detail-actions-pending");
  expect(html).not.toMatch(/>\s*Read now\s*</);
  await expect(page.locator(".detail-main h1")).toBeVisible();
  await expect(page.locator(".detail-main h1")).not.toHaveText("");
  // The reader's own actions arrive once their detail has loaded.
  await expect(page.locator(".detail-actions:not(.detail-actions-pending)")).toBeVisible({
    timeout: 30_000,
  });
});
