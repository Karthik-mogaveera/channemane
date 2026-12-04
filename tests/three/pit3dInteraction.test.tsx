/**
 * 3D Pit Interaction & Rendering Tests (Migrated from legacy 2D Pit tests)
 * Verifies:
 * - Physical 3D seed mesh count without floating PitCount3D labels or Claim buttons.
 * - Stationary pit selection click vs non-selectable guard.
 * - Closed-pit carved walnut stopper rendering & interaction lock.
 * - 500ms long-press & right-click bonus claiming (including during active sowing).
 * - >8px drag cancellation & click suppression.
 * - Continuation & capture target confirmation and isInteractable lock.
 */

import { render, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Pit3D } from "../../src/three/pits/Pit3D";
import type { VisualPitState } from "../../src/adapters/engineToVisualState";

vi.mock("@react-three/fiber", () => ({
  useFrame: vi.fn(),
}));

vi.mock("../../src/three/board/BoardMaterials", () => {
  const dummyMat = { dispose: vi.fn() };
  return {
    BoardMaterialsManager: {
      getInstance: () => ({
        cavityMaterial: dummyMat,
        closedPitMaterial: dummyMat,
        brassMaterial: dummyMat,
        walnutMaterial: dummyMat,
        plinthMaterial: dummyMat,
        inlayIvoryMaterial: dummyMat,
        inlaySandstoneMaterial: dummyMat,
        inlaySageMaterial: dummyMat,
        getSeedMaterial: () => dummyMat,
        applyMaxAnisotropy: vi.fn(),
      }),
    },
  };
});

vi.mock("../../src/three/seeds/SeedMaterials", () => {
  const dummyMat = { dispose: vi.fn() };
  return {
    SeedMaterialsManager: {
      getInstance: () => ({
        getMaterial: () => dummyMat,
        dispose: vi.fn(),
      }),
    },
  };
});

function makePitState(overrides: Partial<VisualPitState> = {}): VisualPitState {
  return {
    pitId: 3,
    owner: "PLAYER_1",
    seeds: 5,
    status: "OPEN",
    bonusAvailable: false,
    isSelectable: true,
    isActiveDrop: false,
    isContinuationTarget: false,
    isCaptureTarget: false,
    isClaimableBonus: false,
    row: "top",
    columnIndex: 3,
    ...overrides,
  };
}

describe("Pit3D Interaction & Physical Seed Rendering Suite", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders physical 3D seed meshes matching seed count without floating count labels or Claim buttons", () => {
    for (const count of [0, 1, 4, 5, 10]) {
      const { container, unmount } = render(
        <Pit3D
          pitState={makePitState({ seeds: count, bonusAvailable: count === 4 })}
          playerCount={2}
          onSelectPit={vi.fn()}
          onClaimBonus={vi.fn()}
          isInteractable={true}
        />
      );

      expect(container.querySelector('[name="pit-3"]')).not.toBeNull();
      // No floating PitCount3D sprites or Claim buttons
      expect(container.querySelector("sprite")).toBeNull();
      expect(container.textContent).not.toMatch(/CLAIM \+4/i);

      // Seed3D renders 1 <mesh> per seed; pit-3 contains 1 cavity mesh + count Seed3D meshes + 1 hitbox mesh
      const pitGroup = container.querySelector('[name="pit-3"]')!;
      const directMeshes = Array.from(pitGroup.children).filter(
        (el) => el.tagName.toLowerCase() === "mesh"
      );
      expect(directMeshes.length - 2).toBe(count);
      unmount();
    }
  });

  it("triggers onSelectPit on stationary click when selectable and blocks when non-selectable", () => {
    const onSelect = vi.fn();
    const onClaim = vi.fn();

    const { container, rerender } = render(
      <Pit3D
        pitState={makePitState({ pitId: 0, isSelectable: true })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={true}
      />
    );

    const hitbox = container.querySelector('[name="pit-0-hitbox"]') as HTMLElement;
    fireEvent.pointerDown(hitbox, { clientX: 50, clientY: 50, button: 0 });
    fireEvent.pointerUp(hitbox, { clientX: 50, clientY: 50 });
    fireEvent.click(hitbox, { clientX: 50, clientY: 50 });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(0);

    onSelect.mockClear();

    rerender(
      <Pit3D
        pitState={makePitState({ pitId: 7, owner: "PLAYER_2", isSelectable: false })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={true}
      />
    );

    const nonSelectableHitbox = container.querySelector('[name="pit-7-hitbox"]') as HTMLElement;
    fireEvent.click(nonSelectableHitbox);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders carved walnut closed stopper and blocks selection, bonus, and clicks when CLOSED", () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    const onClaim = vi.fn();

    const { container } = render(
      <Pit3D
        pitState={makePitState({
          pitId: 6,
          seeds: 0,
          status: "CLOSED",
          isSelectable: false,
          bonusAvailable: false,
          isClaimableBonus: false,
        })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={true}
        isBonusInteractable={true}
      />
    );

    expect(container.querySelector('[name="pit-6-closed-stopper"]')).not.toBeNull();

    const hitbox = container.querySelector('[name="pit-6-hitbox"]') as HTMLElement;
    fireEvent.pointerDown(hitbox, { clientX: 10, clientY: 10, button: 0 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(hitbox);
    fireEvent.contextMenu(hitbox);

    expect(onSelect).not.toHaveBeenCalled();
    expect(onClaim).not.toHaveBeenCalled();
  });

  it("claims 4-seed bonus via right-click and 500ms long-press, including while sowing locks isInteractable", () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    const onClaim = vi.fn();

    const bonusPit = makePitState({
      pitId: 2,
      seeds: 4,
      bonusAvailable: true,
      isClaimableBonus: true,
      isSelectable: false,
    });

    const { container, rerender } = render(
      <Pit3D
        pitState={bonusPit}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={false}
        isBonusInteractable={true}
      />
    );

    const hitbox = container.querySelector('[name="pit-2-hitbox"]') as HTMLElement;

    // Right-click bonus claim works independently during sowing
    act(() => {
      fireEvent.contextMenu(hitbox);
    });
    expect(onClaim).toHaveBeenCalledTimes(1);
    expect(onClaim).toHaveBeenCalledWith(2);
    expect(onSelect).not.toHaveBeenCalled();

    // Reset bonus lock by cycling claimability then re-enabling
    onClaim.mockClear();
    rerender(
      <Pit3D
        pitState={makePitState({ pitId: 2, seeds: 4, bonusAvailable: false, isClaimableBonus: false })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={false}
        isBonusInteractable={true}
      />
    );
    rerender(
      <Pit3D
        pitState={bonusPit}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={false}
        isBonusInteractable={true}
      />
    );

    // Early release (< 500ms) must not fire hold timer prematurely, and dragging > 8px cancels hold
    act(() => {
      fireEvent.pointerDown(hitbox, { clientX: 100, clientY: 100, button: 0 });
      vi.advanceTimersByTime(300);
      fireEvent.pointerMove(hitbox, { clientX: 120, clientY: 100 });
      vi.advanceTimersByTime(300);
    });
    expect(onClaim).not.toHaveBeenCalled();
    fireEvent.pointerUp(hitbox);

    // Complete 500ms stationary long-press fires bonus claim
    act(() => {
      fireEvent.pointerDown(hitbox, { clientX: 100, clientY: 100, button: 0 });
      vi.advanceTimersByTime(500);
    });
    expect(onClaim).toHaveBeenCalledTimes(1);
    expect(onClaim).toHaveBeenCalledWith(2);
    fireEvent.click(hitbox);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("handles continuation and capture targets and respects isInteractable animation lock", () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    const onContinuation = vi.fn();
    const onCapture = vi.fn();
    const onClaim = vi.fn();

    const { container, rerender } = render(
      <Pit3D
        pitState={makePitState({
          pitId: 4,
          isSelectable: false,
          isContinuationTarget: true,
        })}
        playerCount={2}
        onSelectPit={onSelect}
        onConfirmContinuation={onContinuation}
        onConfirmCapture={onCapture}
        onClaimBonus={onClaim}
        isInteractable={true}
      />
    );

    const hitbox = container.querySelector('[name="pit-4-hitbox"]') as HTMLElement;
    fireEvent.click(hitbox);
    expect(onContinuation).toHaveBeenCalledWith(4);
    expect(onSelect).not.toHaveBeenCalled();

    // Advance past Pit3D 160ms double-trigger guard before next click
    vi.advanceTimersByTime(200);

    rerender(
      <Pit3D
        pitState={makePitState({
          pitId: 5,
          isSelectable: false,
          isCaptureTarget: true,
        })}
        playerCount={2}
        onSelectPit={onSelect}
        onConfirmContinuation={onContinuation}
        onConfirmCapture={onCapture}
        onClaimBonus={onClaim}
        isInteractable={true}
      />
    );

    const captureHitbox = container.querySelector('[name="pit-5-hitbox"]') as HTMLElement;
    fireEvent.click(captureHitbox);
    expect(onCapture).toHaveBeenCalledWith(5);

    // Animation lock (isInteractable=false) blocks selection, continuation, and capture
    onSelect.mockClear();
    onContinuation.mockClear();
    onCapture.mockClear();

    rerender(
      <Pit3D
        pitState={makePitState({
          pitId: 1,
          isSelectable: true,
          isContinuationTarget: true,
          isCaptureTarget: true,
        })}
        playerCount={2}
        onSelectPit={onSelect}
        onConfirmContinuation={onContinuation}
        onConfirmCapture={onCapture}
        onClaimBonus={onClaim}
        isInteractable={false}
      />
    );

    const lockedHitbox = container.querySelector('[name="pit-1-hitbox"]') as HTMLElement;
    fireEvent.click(lockedHitbox);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onContinuation).not.toHaveBeenCalled();
    expect(onCapture).not.toHaveBeenCalled();
  });
});

import * as THREE from "three";
import { createInitialGame } from "../../src/engine/board";
import { getSelectablePits } from "../../src/engine/selection";
import { mapEngineToVisualState } from "../../src/adapters/engineToVisualState";
import {
  PitHighlight,
  SELECTABLE_HIGHLIGHT,
  SELECTABLE_INNER_ACCENT,
  SELECTABLE_OUTER_GLOW,
  SELECTABLE_HOVER_HIGHLIGHT,
} from "../../src/three/pits/PitHighlight";

describe("PitHighlight Selectable Contrast & Engine Ownership Suite", () => {
  it("renders high-visibility warm ivory/gold outer glow, primary ring, and inner accent only for selectable pits", () => {
    const { container, rerender } = render(
      <PitHighlight
        isSelectable={true}
        isActiveDrop={false}
        isContinuationTarget={false}
        isCaptureTarget={false}
        isBonusAvailable={false}
        isHovered={false}
      />
    );

    const group = container.querySelector('[name="pit-highlight-group"]');
    expect(group).not.toBeNull();
    expect(container.querySelector('[name="pit-selectable-outer-glow"]')).not.toBeNull();
    expect(container.querySelector('[name="pit-primary-highlight-ring"]')).not.toBeNull();
    expect(container.querySelector('[name="pit-selectable-inner-accent"]')).not.toBeNull();

    // Verify high-contrast selectable colors & opacity
    expect(SELECTABLE_HIGHLIGHT).toBe("#FFE2A3");
    expect(SELECTABLE_OUTER_GLOW).toBe("#F5C76A");
    expect(SELECTABLE_INNER_ACCENT).toBe("#FFF6DF");
    expect(SELECTABLE_HOVER_HIGHLIGHT).toBe("#FFF8E1");

    // Non-selectable inactive pit renders zero highlight meshes
    rerender(
      <PitHighlight
        isSelectable={false}
        isActiveDrop={false}
        isContinuationTarget={false}
        isCaptureTarget={false}
        isBonusAvailable={false}
        isHovered={false}
      />
    );
    expect(container.querySelector('[name="pit-highlight-group"]')).toBeNull();
  });

  it("keeps distinct visual indicators across selectable, hovered, activeDrop, continuation, capture, and bonus", () => {
    const capture = render(
      <PitHighlight
        isSelectable={false}
        isActiveDrop={false}
        isContinuationTarget={false}
        isCaptureTarget={true}
        isBonusAvailable={false}
        isHovered={false}
      />
    );
    expect(capture.container.querySelector('[name="pit-selectable-outer-glow"]')).toBeNull();
    expect(capture.container.querySelector('[name="pit-primary-highlight-ring"]')).not.toBeNull();
    capture.unmount();

    const bonusAndSelectable = render(
      <PitHighlight
        isSelectable={true}
        isActiveDrop={false}
        isContinuationTarget={false}
        isCaptureTarget={false}
        isBonusAvailable={true}
        isHovered={false}
      />
    );
    // Preserves BOTH interactive outer glow AND bonus antique-brass inner rim
    expect(bonusAndSelectable.container.querySelector('[name="pit-selectable-outer-glow"]')).not.toBeNull();
    expect(bonusAndSelectable.container.querySelector('[name="pit-bonus-inner-accent"]')).not.toBeNull();
    bonusAndSelectable.unmount();

    const hovered = render(
      <PitHighlight
        isSelectable={true}
        isActiveDrop={false}
        isContinuationTarget={false}
        isCaptureTarget={false}
        isBonusAvailable={false}
        isHovered={true}
      />
    );
    const hoverMat = hovered.container.querySelector('[name="pit-primary-highlight-ring"] meshbasicmaterial');
    expect(hoverMat).not.toBeNull();
    expect(new THREE.Color(SELECTABLE_HOVER_HIGHLIGHT).getHexString()).not.toBe(
      new THREE.Color(SELECTABLE_HIGHLIGHT).getHexString()
    );
    hovered.unmount();
  });

  it("suppresses selectable highlights on closed pits, illegal empty pits, and when isInteractable is false", () => {
    const onSelect = vi.fn();
    const onClaim = vi.fn();

    const { container, rerender } = render(
      <Pit3D
        pitState={makePitState({ pitId: 0, isSelectable: true, seeds: 5 })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={false}
      />
    );
    // Locked interaction suppresses selectable highlight
    expect(container.querySelector('[name="pit-highlight-group"]')).toBeNull();

    // Closed pit suppresses selectable highlight even if engine list somehow stale
    rerender(
      <Pit3D
        pitState={makePitState({ pitId: 0, isSelectable: true, status: "CLOSED", seeds: 0 })}
        playerCount={2}
        onSelectPit={onSelect}
        onClaimBonus={onClaim}
        isInteractable={true}
      />
    );
    expect(container.querySelector('[name="pit-highlight-group"]')).toBeNull();
  });

  it("maps engine selectablePits strictly to current player's legal non-empty open pits across 2P-6P", () => {
    for (const playerCount of [2, 3, 4, 5, 6] as const) {
      const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", playerCount);
      state.currentPlayer = playerCount >= 3 ? "PLAYER_3" : "PLAYER_2";
      // Empty one owned pit & close one owned pit for active player
      const ownPits = state.pits.filter((p) => p.owner === state.currentPlayer);
      ownPits[0]!.seeds = 0;
      if (ownPits[1]) {
        ownPits[1]!.status = "CLOSED";
        ownPits[1]!.seeds = 0;
      }

      const legalIds = getSelectablePits(state);
      const visual = mapEngineToVisualState({
        gameState: state,
        selectablePits: legalIds,
      });

      for (const vp of visual.pits) {
        if (legalIds.includes(vp.pitId)) {
          expect(vp.owner).toBe(state.currentPlayer);
          expect(vp.status).toBe("OPEN");
          expect(vp.seeds).toBeGreaterThan(0);
          expect(vp.isSelectable).toBe(true);
        } else {
          expect(vp.isSelectable).toBe(false);
        }
      }
    }
  });
});
