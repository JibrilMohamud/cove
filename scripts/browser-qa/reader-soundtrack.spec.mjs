import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("reader music is opt-in, attributed, and chapter-aware", async ({ page, request }) => {
  const seeded = await request.post("/__qa/seed?progress=1");
  expect(seeded.ok()).toBeTruthy();
  const requested = [];
  await page.route("**/api/fore/books/*/literary-profile/playlist?**", (route) => {
    const url = new URL(route.request().url());
    requested.push(Object.fromEntries(url.searchParams));
    return route.fulfill({
      json: {
        productId: "prd_gutenberg_1342",
        provisional: false,
        scope: { requested: "chapter", effective: "chapter", duration: "chapter" },
        playlist: {
          completion: "estimated_session_covered",
          tracks: [
            {
              id: "cm_101",
              reasons: ["measured intensity fits reading target"],
              recording: {
                id: "cm_101",
                title: "A mock rights-cleared reading piece",
                composer: "Fixture composer",
                performer: "Fixture performer",
                attribution: "Fixture performer, fixture source; CC BY 4.0",
                license: "CC BY 4.0",
                licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
                sourcePage: "https://commons.wikimedia.org/wiki/File:Fixture.ogg",
                audioUrl: "/api/fore/soundtracks/recordings/cm_101/audio",
                durationSeconds: 120,
                fingerprint: "pinned-master",
              },
            },
          ],
        },
      },
    });
  });
  await page.goto("/read/1342");
  // The server-rendered reader chrome exists before React attaches click handlers.
  // Do not click until client hydration completes on mobile WebKit/Firefox.
  await expect(page.locator('html[data-cove-client-ready="true"]')).toHaveCount(1);
  const launcher = page.locator('button[aria-label="Reading soundtrack"]');
  await expect(launcher).toBeAttached({ timeout: 45000 });
  // The reader intentionally auto-hides chrome while reading; it must be
  // hydrated before a programmatic click can exercise the user handler.
  await launcher.evaluate((button) => button.click());
  const pane = page.getByRole("region", { name: "Reading soundtrack" });
  await expect(pane).toBeVisible();
  await expect(pane.getByText("A mock rights-cleared reading piece")).toBeVisible();
  const player = pane.locator("audio");
  await expect(player).toHaveAttribute("preload", "none");
  expect(await player.evaluate((node) => node.paused)).toBe(true);
  expect(await player.getAttribute("autoplay")).toBeNull();
  await pane.getByText("Mood & details", { exact: true }).click();
  await expect(pane.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by/4.0/",
  );
  // Mock only media transport: prove that a shared recording at the next
  // chapter/style boundary restarts even when its source identity is unchanged.
  await player.evaluate((node) => {
    node.__qaPlayCalls = 0;
    node.play = async () => {
      node.__qaPlayCalls++;
      node.dispatchEvent(new Event("play"));
    };
    node.dispatchEvent(new Event("play"));
  });
  await pane.getByLabel("Style", { exact: true }).selectOption("focus");
  await expect.poll(() => requested.some((q) => q.mode === "focus")).toBeTruthy();
  await expect(pane.getByText("New music starts after this track.")).toBeVisible();
  await player.evaluate((node) => node.dispatchEvent(new Event("ended")));
  await expect.poll(() => player.evaluate((node) => node.__qaPlayCalls)).toBe(1);
  await pane.getByRole("button", { name: "Close soundtrack" }).click();
  // Closing removes every visible control while keeping the audio alive.
  await expect(pane).toBeHidden();
  expect(await page.locator(".reader-soundtrack audio").count()).toBe(1);
  expect(
    await page.locator(".reader-soundtrack audio").evaluate((node) => node.__qaPlayCalls),
  ).toBe(1);
});

test("reader music continues past the end of a playlist without repeating", async ({
  page,
  request,
}) => {
  const seeded = await request.post("/__qa/seed?progress=1");
  expect(seeded.ok()).toBeTruthy();
  const track = (id, title) => ({
    id,
    reasons: ["measured intensity fits reading target"],
    recording: {
      id,
      title,
      composer: "Fixture composer",
      performer: "Fixture performer",
      attribution: "Fixture performer, fixture source; CC BY 4.0",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      sourcePage: "https://commons.wikimedia.org/wiki/File:Fixture.ogg",
      audioUrl: "/api/fore/soundtracks/recordings/" + id + "/audio",
      durationSeconds: 120,
      fingerprint: "pinned-" + id,
    },
  });
  const played = [];
  await page.route("**/api/fore/books/*/literary-profile/playlist?**", (route) => {
    const heard = new URL(route.request().url()).searchParams.get("played");
    played.push(heard);
    const next = heard?.split(",").includes("cm_101")
      ? track("cm_102", "The continuation piece")
      : track("cm_101", "The only planned piece");
    return route.fulfill({
      json: {
        productId: "prd_gutenberg_1342",
        provisional: false,
        scope: { requested: "chapter", effective: "chapter", duration: "chapter" },
        playlist: { completion: "track_limit", tracks: [next] },
      },
    });
  });
  await page.goto("/read/1342");
  await expect(page.locator('html[data-cove-client-ready="true"]')).toHaveCount(1);
  const launcher = page.locator('button[aria-label="Reading soundtrack"]');
  await expect(launcher).toBeAttached({ timeout: 45000 });
  await launcher.evaluate((button) => button.click());
  const pane = page.getByRole("region", { name: "Reading soundtrack" });
  await expect(pane.getByText("The only planned piece")).toBeVisible();
  // Shown is not heard: re-plans before playback must not skip this piece.
  await page.waitForTimeout(1500);
  expect(played.every((p) => !p)).toBe(true);
  await expect(pane.getByText("The only planned piece")).toBeVisible();
  const player = pane.locator("audio");
  await player.evaluate((node) => {
    node.__qaPlayCalls = 0;
    node.play = async () => {
      node.__qaPlayCalls++;
      node.dispatchEvent(new Event("play"));
    };
    node.dispatchEvent(new Event("play"));
  });
  // The last queued track is playing: the next stretch is fetched with it marked heard.
  await expect.poll(() => played.some((p) => p?.split(",").includes("cm_101"))).toBeTruthy();
  await player.evaluate((node) => node.dispatchEvent(new Event("ended")));
  await expect(pane.getByText("The continuation piece")).toBeVisible();
  await expect.poll(() => player.evaluate((node) => node.__qaPlayCalls)).toBeGreaterThan(0);
  await expect(pane.getByText(/Playlist finished|could not continue/)).toHaveCount(0);
});

test("a piece planned for a later passage waits for a slow reader", async ({ page, request }) => {
  const seeded = await request.post("/__qa/seed?progress=1");
  expect(seeded.ok()).toBeTruthy();
  const track = (id, title, start, end) => ({
    id,
    reasons: ["measured intensity fits reading target"],
    anchor: { start, end },
    recording: {
      id,
      title,
      composer: "Fixture composer",
      performer: "Fixture performer",
      attribution: "Fixture performer, fixture source; CC BY 4.0",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      sourcePage: "https://commons.wikimedia.org/wiki/File:Fixture.ogg",
      audioUrl: "/api/fore/soundtracks/recordings/" + id + "/audio",
      durationSeconds: 120,
      fingerprint: "pinned-" + id,
    },
  });
  const fillerRequests = [];
  await page.route("**/api/fore/books/*/literary-profile/playlist?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const at = Number(params.get("progress") || 0);
    if (params.has("sessionSeconds")) fillerRequests.push(Object.fromEntries(params));
    const tracks = params.has("sessionSeconds")
      ? [track("cm_fill", "A filler for this passage", at, Math.min(1, at + 0.01))]
      : [
          track("cm_now", "The opening piece", at, Math.min(1, at + 0.01)),
          // Planned for a passage far ahead of where this reader is.
          track(
            "cm_climax",
            "The climax piece",
            Math.min(0.94, at + 0.3),
            Math.min(0.99, at + 0.35),
          ),
        ];
    return route.fulfill({
      json: {
        productId: "prd_gutenberg_1342",
        provisional: false,
        scope: { requested: "chapter", effective: "chapter", duration: "chapter" },
        playlist: { completion: "estimated_session_covered", tracks },
      },
    });
  });
  await page.goto("/read/1342");
  await expect(page.locator('html[data-cove-client-ready="true"]')).toHaveCount(1);
  const launcher = page.locator('button[aria-label="Reading soundtrack"]');
  await expect(launcher).toBeAttached({ timeout: 45000 });
  await launcher.evaluate((button) => button.click());
  const pane = page.getByRole("region", { name: "Reading soundtrack" });
  await expect(pane.getByText("The opening piece")).toBeVisible();
  const player = pane.locator("audio");
  await player.evaluate((node) => {
    node.play = async () => node.dispatchEvent(new Event("play"));
    node.dispatchEvent(new Event("play"));
  });
  // The opening piece ends while the reader has not moved on.
  await player.evaluate((node) => node.dispatchEvent(new Event("ended")));
  await expect(pane.getByText("A filler for this passage")).toBeVisible();
  await expect(pane.getByText("The climax piece")).toHaveCount(0);
  expect(fillerRequests).toHaveLength(1);
  expect(Number(fillerRequests[0].sessionSeconds)).toBeGreaterThan(60);
  // The climax piece is excluded from the filler search; it keeps its place.
  expect(fillerRequests[0].played.split(",")).toContain("cm_climax");
});
