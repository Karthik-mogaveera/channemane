import { test, expect, type Page } from "@playwright/test";
import * as THREE from "three";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CAMERA_FOV_DEG = 38;
const TOP_VIEW_Z_EPSILON = 0.001;

const BOARD_SIZE_BY_COUNT: Record<2 | 3 | 4 | 5 | 6, { width: number; depth: number }> = {
  2: { width: 18.2, depth: 4.8 },
  3: { width: 18.2, depth: 7.4 },
  4: { width: 18.4, depth: 8.2 },
  5: { width: 18.4, depth: 10.6 },
  6: { width: 20.8, depth: 10.6 },
};

const TARGET_VIEWPORTS: ReadonlyArray<{ width: number; height: number; name: string }> = [
  { width: 1920, height: 1080, name: "desktop-1920x1080" },
  { width: 1366, height: 768, name: "laptop-1366x768" },
  { width: 1024, height: 768, name: "tablet-1024x768" },
  { width: 820, height: 1180, name: "tablet-portrait-820x1180" },
  { width: 844, height: 390, name: "mobile-landscape-844x390" },
  { width: 740, height: 360, name: "mobile-landscape-740x360" },
  { width: 667, height: 375, name: "mobile-landscape-667x375" },
  { width: 640, height: 360, name: "mobile-landscape-640x360" },
];

function computeProjectedBoardRect(
  playerCount: 2 | 3 | 4 | 5 | 6,
  canvasBox: Rect,
  pad: { top: number; bottom: number; left: number; right: number }
): Rect {
  const cfg = BOARD_SIZE_BY_COUNT[playerCount];
  const aspect = canvasBox.width / Math.max(1, canvasBox.height);
  const halfW = canvasBox.width * 0.5;
  const halfH = canvasBox.height * 0.5;
  const padX = Math.max(0, pad.left, pad.right);
  const padY = Math.max(0, pad.top, pad.bottom);
  const wRatio = Math.min(1, Math.max(80, halfW - padX) / halfW);
  const hRatio = Math.min(1, Math.max(60, halfH - padY) / halfH);

  const halfVFovRad = THREE.MathUtils.degToRad(CAMERA_FOV_DEG * 0.5);
  const tanHalfV = Math.tan(halfVFovRad);
  const tanHalfH = tanHalfV * aspect;
  const marginFactor = 1.04;
  const distance = Math.max(
    (cfg.depth * 0.5 * marginFactor) / (tanHalfV * hRatio),
    (cfg.width * 0.5 * marginFactor) / (tanHalfH * wRatio)
  );

  const cam = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, aspect, 0.1, 1000);
  cam.position.set(0, distance, TOP_VIEW_Z_EPSILON);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();

  const minNdcX = new THREE.Vector3(-cfg.width * 0.5, 0, 0).project(cam).x;
  const maxNdcX = new THREE.Vector3(cfg.width * 0.5, 0, 0).project(cam).x;
  const topNdcY = new THREE.Vector3(0, 0, -cfg.depth * 0.5).project(cam).y;
  const bottomNdcY = new THREE.Vector3(0, 0, cfg.depth * 0.5).project(cam).y;

  const left = canvasBox.x + (minNdcX * 0.5 + 0.5) * canvasBox.width;
  const right = canvasBox.x + (maxNdcX * 0.5 + 0.5) * canvasBox.width;
  const top = canvasBox.y + (-topNdcY * 0.5 + 0.5) * canvasBox.height;
  const bottom = canvasBox.y + (-bottomNdcY * 0.5 + 0.5) * canvasBox.height;

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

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
  await page.waitForTimeout(250);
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
    const stage = byTestId("board-3d-canvas-stage");
    const canvas = document.querySelector('[data-testid="board-3d-canvas-stage"] canvas');

    const profiles: Array<{
      p: number;
      card: Rect | null;
      storage: Rect | null;
      avatarActive: boolean;
      cardBg: string;
      cardBorderW: string;
    }> = [];
    for (let p = 1; p <= count; p++) {
      const cardEl = byTestId(`player-card-${p}`);
      const cardStyle = cardEl ? window.getComputedStyle(cardEl) : null;
      const avatarEl = byTestId(`player-avatar-${p}`);
      profiles.push({
        p,
        card: getRect(cardEl),
        storage: getRect(byTestId(`player-storage-${p}`)),
        avatarActive: avatarEl ? avatarEl.classList.contains("is-active-turn") : false,
        cardBg: cardStyle ? cardStyle.backgroundColor : "",
        cardBorderW: cardStyle ? cardStyle.borderTopWidth : "",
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
      turnBadgeCount: document.querySelectorAll('[data-testid^="player-turn-badge-"]').length,
      pad: {
        top: Number(stage?.getAttribute("data-pad-top") ?? "0"),
        bottom: Number(stage?.getAttribute("data-pad-bottom") ?? "0"),
        left: Number(stage?.getAttribute("data-pad-left") ?? "0"),
        right: Number(stage?.getAttribute("data-pad-right") ?? "0"),
      },
      profiles,
    };
  }, playerCount);

  expect(snapshot.scrollWidth).toBeLessThanOrEqual(snapshot.clientWidth + 1);
  expect(snapshot.scrollHeight).toBeLessThanOrEqual(snapshot.clientHeight + 1);

  const { msgBox, canvasBox, controlsBox, selectorBox, menuBtnBox, profiles, pad, turnBadgeCount } =
    snapshot;

  expect(turnBadgeCount).toBe(0);
  expect(msgBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  expect(controlsBox).not.toBeNull();
  expect(selectorBox).not.toBeNull();
  expect(menuBtnBox).not.toBeNull();

  // Board-first Canvas layer fills the entire available viewport container
  expect(canvasBox!.width).toBeGreaterThanOrEqual(viewport.width - 32);
  expect(canvasBox!.height).toBeGreaterThanOrEqual(viewport.height - 24);

  const boardRect = computeProjectedBoardRect(playerCount, canvasBox!, pad);
  expect(boardRect.width).toBeGreaterThan(240);
  expect(boardRect.height).toBeGreaterThan(100);
  expect(boardRect.x).toBeGreaterThanOrEqual(-1);
  expect(boardRect.y).toBeGreaterThanOrEqual(-1);
  expect(boardRect.x + boardRect.width).toBeLessThanOrEqual(viewport.width + 2);
  expect(boardRect.y + boardRect.height).toBeLessThanOrEqual(viewport.height + 2);

  // Top message overlay & bottom controls overlay never intersect the rendered 3D board slab
  expect(msgBox!.y + msgBox!.height).toBeLessThanOrEqual(boardRect.y + 2);
  expect(controlsBox!.y).toBeGreaterThanOrEqual(boardRect.y + boardRect.height - 2);
  expect(menuBtnBox!.x).toBeGreaterThanOrEqual(selectorBox!.x + selectorBox!.width);
  expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(viewport.width + 2);
  expect(controlsBox!.y + controlsBox!.height).toBeLessThanOrEqual(viewport.height + 2);

  const profileBoxes: Array<{ p: number; box: Rect }> = [];
  for (const item of profiles) {
    expect(item.card).not.toBeNull();
    expect(item.storage).not.toBeNull();
    // Borderless transparent profile styling (no enclosing card box)
    expect(item.cardBg).toBe("rgba(0, 0, 0, 0)");
    expect(item.cardBorderW).toBe("0px");
    if (item.p === 1) {
      expect(item.avatarActive).toBe(true);
    } else {
      expect(item.avatarActive).toBe(false);
    }

    const box = item.card!;
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 2);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 2);

    expect(rectsOverlap(box, msgBox!)).toBe(false);
    expect(rectsOverlap(box, boardRect)).toBe(false);
    expect(rectsOverlap(box, controlsBox!)).toBe(false);
    profileBoxes.push({ p: item.p, box });
  }

  for (let i = 0; i < profileBoxes.length; i++) {
    for (let j = i + 1; j < profileBoxes.length; j++) {
      expect(rectsOverlap(profileBoxes[i]!.box, profileBoxes[j]!.box)).toBe(false);
    }
  }

  return { msgBox: msgBox!, canvasBox: canvasBox!, boardRect, controlsBox: controlsBox!, profileBoxes };
}

test.describe("Responsive 2P–6P Spatial Layout & Geometry E2E Suite", () => {
  for (const count of [2, 3, 4, 5, 6] as const) {
    test(`verifies ${count}P spatial profile positions match hand-drawn layout at 1366x768`, async ({
      page,
    }) => {
      const vp = { width: 1366, height: 768 };
      await page.setViewportSize(vp);
      await launchPlayerCount(page, count);

      const { boardRect, profileBoxes } = await assertZeroOverflowAndNoOverlaps(page, count, vp);
      const byP = Object.fromEntries(profileBoxes.map((item) => [item.p, item.box])) as Record<
        number,
        Rect
      >;
      const midX = vp.width / 2;

      // Player 1 is always upper-left
      expect(byP[1]!.x + byP[1]!.width).toBeLessThan(midX);
      expect(byP[1]!.y + byP[1]!.height).toBeLessThanOrEqual(boardRect.y + 2);

      if (count === 2) {
        // Player 2 is lower-right diagonally opposite Player 1
        expect(byP[2]!.x).toBeGreaterThan(midX);
        expect(byP[2]!.y).toBeGreaterThanOrEqual(boardRect.y + boardRect.height - 2);
      } else {
        // 3P–6P: Player 2 is upper-right
        expect(byP[2]!.x).toBeGreaterThan(midX);
        expect(byP[2]!.y + byP[2]!.height).toBeLessThanOrEqual(boardRect.y + 2);
      }

      if (count === 3) {
        // Player 3 is lower-right
        expect(byP[3]!.x).toBeGreaterThan(midX);
        expect(byP[3]!.y).toBeGreaterThanOrEqual(boardRect.y + boardRect.height - 2);
      }

      if (count === 4) {
        // Player 4 is lower-left, Player 3 is lower-right
        expect(byP[4]!.x + byP[4]!.width).toBeLessThan(midX);
        expect(byP[4]!.y).toBeGreaterThanOrEqual(boardRect.y + boardRect.height - 2);
        expect(byP[3]!.x).toBeGreaterThan(midX);
        expect(byP[3]!.y).toBeGreaterThanOrEqual(boardRect.y + boardRect.height - 2);
      }

      if (count === 5) {
        // Player 3 middle-right beside centered board; Player 4 lower-left; Player 5 lower-right
        expect(byP[3]!.x).toBeGreaterThanOrEqual(boardRect.x + boardRect.width - 2);
        expect(byP[3]!.y).toBeGreaterThan(byP[2]!.y);
        expect(byP[3]!.y).toBeLessThan(byP[5]!.y);
        expect(byP[4]!.x + byP[4]!.width).toBeLessThan(midX);
        expect(byP[5]!.x).toBeGreaterThan(midX);
      }

      if (count === 6) {
        // Player 4 middle-left, Player 3 middle-right, Player 5 lower-left, Player 6 lower-right
        expect(byP[4]!.x + byP[4]!.width).toBeLessThanOrEqual(boardRect.x + 2);
        expect(byP[3]!.x).toBeGreaterThanOrEqual(boardRect.x + boardRect.width - 2);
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
    { width: 640, height: 360, name: "mobile-landscape-640x360", count: 4 as const },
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

  for (const vp of [
    { width: 1366, height: 768, name: "desktop-1366x768" },
    { width: 1024, height: 768, name: "tablet-1024x768" },
    { width: 740, height: 360, name: "mobile-landscape-740x360" },
    { width: 640, height: 360, name: "mobile-landscape-640x360" },
  ]) {
    test(`verifies horizontal seed-count side placement without avatar/name overlap in 5P and 6P at ${vp.name}`, async ({
      page,
    }) => {
      const checkPlayerAlignment = async (playerNum: number, expectedSide: "left" | "right") => {
        const rects = await page.evaluate((p) => {
          const r = (id: string) => {
            const el = document.querySelector(`[data-testid="${id}"]`);
            if (!el) return null;
            const b = el.getBoundingClientRect();
            return { x: b.x, y: b.y, width: b.width, height: b.height };
          };
          return {
            avatar: r(`player-avatar-${p}`),
            storage: r(`player-storage-${p}`),
            label: r(`player-label-${p}`),
          };
        }, playerNum);

        expect(rects.avatar).not.toBeNull();
        expect(rects.storage).not.toBeNull();
        expect(rects.label).not.toBeNull();

        if (expectedSide === "left") {
          expect(rects.storage!.x + rects.storage!.width).toBeLessThanOrEqual(rects.avatar!.x + 1);
        } else {
          expect(rects.storage!.x).toBeGreaterThanOrEqual(rects.avatar!.x + rects.avatar!.width - 1);
        }

        // Seed count must sit horizontally beside avatar and never overlap avatar or player name
        expect(rectsOverlap(rects.storage!, rects.avatar!, 0.5)).toBe(false);
        expect(rectsOverlap(rects.storage!, rects.label!, 0.5)).toBe(false);
      };

      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 5-Player mode: P3 middle-right seed count on LEFT, matching P2 & P5
      await launchPlayerCount(page, 5);
      await assertZeroOverflowAndNoOverlaps(page, 5, vp);
      await checkPlayerAlignment(1, "right");
      await checkPlayerAlignment(2, "left");
      await checkPlayerAlignment(3, "left");
      await checkPlayerAlignment(4, "right");
      await checkPlayerAlignment(5, "left");

      // 6-Player mode: P3 middle-right seed count on LEFT, P4 middle-left seed count on RIGHT
      await launchPlayerCount(page, 6);
      await assertZeroOverflowAndNoOverlaps(page, 6, vp);
      await checkPlayerAlignment(1, "right");
      await checkPlayerAlignment(2, "left");
      await checkPlayerAlignment(3, "left");
      await checkPlayerAlignment(4, "right");
      await checkPlayerAlignment(5, "right");
      await checkPlayerAlignment(6, "left");
    });
  }
});
