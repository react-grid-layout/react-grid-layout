import { test, expect } from "@playwright/test";
import { openScenario, artifacts, screenshot } from "./scenarioDriver";

test.afterEach(async ({ page }, info) => {
  await artifacts(page, info);
});

test("drags an item across two grids, handles leave + re-enter, and commits transfer", async ({
  page
}, info) => {
  await openScenario(page, "cross-grid-transfer", "vertical");
  await screenshot(page, info, "start");

  const itemA = page.locator('#grid-left [data-item="a"]');
  const rightBox = (await page.locator("#grid-right").boundingBox())!;
  const aBox = (await itemA.boundingBox())!;

  const startX = aBox.x + aBox.width / 2;
  const startY = aBox.y + aBox.height / 2;
  const targetX = rightBox.x + rightBox.width / 2;
  const targetY = rightBox.y + 130;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 6 });

  // Target shows ghost placeholder; source hides its placeholder.
  await expect(page.locator("#grid-right .react-grid-placeholder")).toHaveCount(
    1
  );
  await expect(page.locator("#grid-left .react-grid-placeholder")).toHaveCount(
    0
  );
  await screenshot(page, info, "mid-hover");

  // Leave back to source, then re-enter the exact same target coordinates (B2).
  await page.mouse.move(startX, startY, { steps: 4 });
  await expect(page.locator("#grid-right .react-grid-placeholder")).toHaveCount(
    0
  );
  await page.mouse.move(targetX, targetY, { steps: 6 });
  await expect(page.locator("#grid-right .react-grid-placeholder")).toHaveCount(
    1
  );

  // Release to commit transfer.
  await page.mouse.up();
  await expect(page.locator('#grid-left [data-item="a"]')).toHaveCount(0);
  await expect(page.locator('#grid-right [data-item="a"]')).toHaveCount(1);
  await expect(page.locator("#grid-right .react-grid-placeholder")).toHaveCount(
    0
  );
  await screenshot(page, info, "end");
});

test("renderOverlay escapes an overflow:auto source container and commits transfer", async ({
  page
}, info) => {
  await openScenario(page, "cross-grid-transfer-overflow", "vertical");
  const itemA = page.locator('#grid-left [data-item="a"]');
  const rightBox = (await page.locator("#grid-right").boundingBox())!;
  const aBox = (await itemA.boundingBox())!;

  const startX = aBox.x + aBox.width / 2;
  const startY = aBox.y + aBox.height / 2;
  const targetX = rightBox.x + rightBox.width / 2;
  const targetY = rightBox.y + 130;

  await page.mouse.move(startX, startY);
  await page.mouse.down();

  const overlay = page.locator(".react-grid-transfer-overlay");
  await expect(overlay).toHaveCount(1);

  await page.mouse.move(targetX, targetY, { steps: 6 });
  const overlayBox = (await overlay.boundingBox())!;
  // Overlay is positioned over the right grid, outside the clipped left scroll box.
  expect(overlayBox.x + overlayBox.width / 2).toBeGreaterThan(rightBox.x);
  await expect(page.locator("#grid-right .react-grid-placeholder")).toHaveCount(
    1
  );
  await screenshot(page, info, "overlay-mid");

  await page.mouse.up();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('#grid-left [data-item="a"]')).toHaveCount(0);
  await expect(page.locator('#grid-right [data-item="a"]')).toHaveCount(1);
});
