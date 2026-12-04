import { test, expect, type Page } from "@playwright/test";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const TARGET_VIEWPORTS: ReadonlyArray<{ width: number; height: number; name: string }> = [
  { width: 1920, height: 1080, name: "desktop-1920x1080" },
  { width: 1366, height: 768, name: "laptop-1366x768" },
  { width: 1024, height: 768, name: "tablet-1024x768" },
  { width: 820, height: 1180, name: "tablet-portrait-820x1180" },
  { width: 844, height: 390, name: "mobile-landscape-844x390" },
  { width: 740, height: 360, name: "mobile-landscape-740x360" },
  { width: 667, height: 375, name: "mobile-landscape-667x375" },
];

function rectsOverlap(a: Rect, b: Rect, tolerance = 1.5): boolean {
  return !(
    a.x + a.width <= b.x + tolerance ||
    b.x + b.width <= a.x + tolerance ||
    a.y + a.height <= b.y + tolerance ||
    b.y + b.height <= a.y + tolerance
  );
}

async function launchPlayerCount(page: Page, playerCount: 2 | 3 | 4 | 5 | 6) {
  await page.goto("/");
  await page.getByTestId("menu-btn-local").click();
  await page.getByTestId(`player-count-btn-${playerCount}`).click();
  await expect(page.getByTestId("game-screen-layout")).toBeVisible();
  await expect(page.locator('[data-testid="board-3d-canvas-stage"] canvas')).toBeVisible();
  await page.getByTestId("turn-notification-popup").waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(200);
}

async function assertZeroOverflowAndNoOverlaps(
  page: Page,
  playerCount: 2 | 3 | 4 | 5 | 6,
  viewport: { width: number; height: number }
) {
  const snapshot = await page.evaluate((count) => {
    const getRect = (el: Element | null): Rect | null => {
      if (!el) return null;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) {
        return null;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };

    const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    const canvas = document.querySelector('[data-testid="board-3d-canvas-stage"] canvas');

    const profiles: Array<{ p: number; card: Rect | null; storage: Rect | null }> = [];
    for (let p = 1; p <= count; p++) {
      profiles.push({
        p,
        card: getRect(byTestId(`player-card-${p}`)),
        storage: getRect(byTestId(`player-storage-${p}`)),
      });
    }

    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      msgBox: getRect(byTestId("turn-banner")),
      canvasBox: getRect(canvas),
      controlsBox: getRect(byTestId("board-3d-controls-bar")),
      selectorBox: getRect(byTestId("camera-mode-selector")),
      menuBtnBox: getRect(byTestId("game-menu-btn")),
      profiles,
    };
  }, playerCount);

  expect(snapshot.scrollWidth).toBeLessThanOrEqual(snapshot.clientWidth + 1);
  expect(snapshot.scrollHeight).toBeLessThanOrEqual(snapshot.clientHeight + 1);

  const { msgBox, canvasBox, controlsBox, selectorBox, menuBtnBox, profiles } = snapshot;

  expect(msgBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  expect(controlsBox).not.toBeNull();
  expect(selectorBox).not.toBeNull();
  expect(menuBtnBox).not.toBeNull();

  // Board receives substantial interactive space without clipping or overflow
  expect(canvasBox!.width).toBeGreaterThan(220);
  expect(canvasBox!.height).toBeGreaterThan(150);
  expect(canvasBox!.x).toBeGreaterThanOrEqual(-1);
  expect(canvasBox!.y).toBeGreaterThanOrEqual(-1);
  expect(canvasBox!.x + canvasBox!.width).toBeLessThanOrEqual(viewport.width + 2);
  expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(viewport.height + 2);

  // Message bar stays centered at top, controls centered below board, menu beside selector
  expect(msgBox!.y + msgBox!.height).toBeLessThanOrEqual(canvasBox!.y + 2);
  expect(controlsBox!.y).toBeGreaterThanOrEqual(canvasBox!.y + canvasBox!.height - 2);
  expect(menuBtnBox!.x).toBeGreaterThanOrEqual(selectorBox!.x + selectorBox!.width);
  expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(viewport.width + 2);
  expect(controlsBox!.y + controlsBox!.height).toBeLessThanOrEqual(viewport.height + 2);

  const profileBoxes: Array<{ p: number; box: Rect }> = [];
  for (const item of profiles) {
    expect(item.card).not.toBeNull();
    expect(item.storage).not.toBeNull();
    const box = item.card!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 2);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 2);

    expect(rectsOverlap(box, msgBox!)).toBe(false);
    expect(rectsOverlap(box, canvasBox!)).toBe(false);
    expect(rectsOverlap(box, controlsBox!)).toBe(false);
    profileBoxes.push({ p: item.p, box });
  }

  for (let i = 0; i < profileBoxes.length; i++) {
    for (let j = i + 1; j < profileBoxes.length; j++) {
      expect(rectsOverlap(profileBoxes[i]!.box, profileBoxes[j]!.box)).toBe(false);
    }
  }

  return { msgBox: msgBox!, canvasBox: canvasBox!, controlsBox: controlsBox!, profileBoxes };
}

test.describe("Responsive 2P–6P Spatial Layout & Geometry E2E Suite", () => {
  for (const count of [2, 3, 4, 5, 6] as const) {
    test(`verifies ${count}P spatial profile positions match hand-drawn layout at 1366x768`, async ({
      page,
    }) => {
      const vp = { width: 1366, height: 768 };
      await page.setViewportSize(vp);
      await launchPlayerCount(page, count);

      const { canvasBox, profileBoxes } = await assertZeroOverflowAndNoOverlaps(page, count, vp);
      const byP = Object.fromEntries(profileBoxes.map((item) => [item.p, item.box])) as Record<
        number,
        Rect
      >;
      const midX = vp.width / 2;

      // Player 1 is always upper-left
      expect(byP[1]!.x + byP[1]!.width).toBeLessThan(midX);
      expect(byP[1]!.y).toBeLessThan(canvasBox.y);

      if (count === 2) {
        // Player 2 is lower-right diagonally opposite Player 1
        expect(byP[2]!.x).toBeGreaterThan(midX);
        expect(byP[2]!.y).toBeGreaterThan(canvasBox.y + canvasBox.height - 2);
      } else {
        // 3P–6P: Player 2 is upper-right
        expect(byP[2]!.x).toBeGreaterThan(midX);
        expect(byP[2]!.y).toBeLessThan(canvasBox.y);
      }

      if (count === 3) {
        // Player 3 is lower-right
        expect(byP[3]!.x).toBeGreaterThan(midX);
        expect(byP[3]!.y).toBeGreaterThan(canvasBox.y + canvasBox.height - 2);
      }

      if (count === 4) {
        // Player 4 is lower-left, Player 3 is lower-right
        expect(byP[4]!.x + byP[4]!.width).toBeLessThan(midX);
        expect(byP[4]!.y).toBeGreaterThan(canvasBox.y + canvasBox.height - 2);
        expect(byP[3]!.x).toBeGreaterThan(midX);
        expect(byP[3]!.y).toBeGreaterThan(canvasBox.y + canvasBox.height - 2);
      }

      if (count === 5) {
        // Player 3 middle-right beside centered board; Player 4 lower-left; Player 5 lower-right
        expect(byP[3]!.x).toBeGreaterThanOrEqual(canvasBox.x + canvasBox.width - 2);
        expect(byP[3]!.y).toBeGreaterThan(byP[2]!.y);
        expect(byP[3]!.y).toBeLessThan(byP[5]!.y);
        expect(byP[4]!.x + byP[4]!.width).toBeLessThan(midX);
        expect(byP[5]!.x).toBeGreaterThan(midX);
      }

      if (count === 6) {
        // Player 4 middle-left, Player 3 middle-right, Player 5 lower-left, Player 6 lower-right
        expect(byP[4]!.x + byP[4]!.width).toBeLessThanOrEqual(canvasBox.x + 2);
        expect(byP[3]!.x).toBeGreaterThanOrEqual(canvasBox.x + canvasBox.width - 2);
        expect(byP[5]!.x + byP[5]!.width).toBeLessThan(midX);
        expect(byP[6]!.x).toBeGreaterThan(midX);
      }
    });
  }

  for (const vp of TARGET_VIEWPORTS) {
    test(`zero scroll and non-overlapping 6P spatial layout and menu bounds at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await launchPlayerCount(page, 6);
      await assertZeroOverflowAndNoOverlaps(page, 6, vp);

      // Open hamburger menu and confirm dropdown fits cleanly inside viewport
      await page.getByTestId("game-menu-btn").click();
      const dropdown = page.getByTestId("game-menu-dropdown");
      await expect(dropdown).toBeVisible();
      const dropBox = await dropdown.boundingBox();
      expect(dropBox).not.toBeNull();
      expect(dropBox!.x).toBeGreaterThanOrEqual(0);
      expect(dropBox!.y).toBeGreaterThanOrEqual(0);
      expect(dropBox!.x + dropBox!.width).toBeLessThanOrEqual(vp.width + 2);
      expect(dropBox!.y + dropBox!.height).toBeLessThanOrEqual(vp.height + 2);
      await page.keyboard.press("Escape");
    });
  }

  for (const check of [
    { width: 1920, height: 1080, name: "desktop-1920x1080", count: 2 as const },
    { width: 820, height: 1180, name: "tablet-portrait-820x1180", count: 2 as const },
    { width: 740, height: 360, name: "mobile-landscape-740x360", count: 5 as const },
    { width: 667, height: 375, name: "mobile-landscape-667x375", count: 4 as const },
  ]) {
    test(`zero scroll and non-overlapping ${check.count}P spatial layout at ${check.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: check.width, height: check.height });
      await launchPlayerCount(page, check.count);
      await assertZeroOverflowAndNoOverlaps(page, check.count, check);
    });
  }

  test("touch mobile portrait viewport shows rotate-device OrientationPrompt overlay", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByTestId("orientation-prompt-overlay")).toBeVisible();
    await expect(page.getByText("Rotate Your Device")).toBeVisible();
    await context.close();
  });
});
