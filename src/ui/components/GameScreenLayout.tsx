/**
 * Board-First Adaptive Gameplay Screen Layout (2–6 Players)
 * Gives the 3D Board3D Canvas the full unobstructed viewport layer (`inset: 0`),
 * while rendering borderless player profiles, compact top message bar, and
 * compact bottom camera/menu controls as edge-anchored non-obstructive overlays.
 * Uses ResizeObserver to feed live overlay clearances into BoardCamera framing.
 */

import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Board3D } from "../../three/Board3D";
import type { BoardCameraMode, CameraViewportPadding } from "../../three/scene/BoardCamera";
import type { VisualSeedAnimationEvent } from "../../adapters/engineToVisualEvents";
import type { GameMode, GameState } from "../../engine/types";
import type { InteractionState } from "../hooks/useChannemaneGame";
import {
  PLAYER_LAYOUT_CONFIG,
  formatPlayerDisplayName,
  getPlayerStateEntry,
  hasSideRailProfiles,
  resolveSupportedPlayerCount,
  type PlayerProfileSlot,
  type PlayerSlotAssignment,
} from "../config/playerLayoutConfig";
import { PlayerProfile } from "./PlayerProfile";
import { GameMessageBar } from "./GameMessageBar";
import { CameraModeSelector } from "./CameraModeSelector";
import { GameMenu } from "./GameMenu";

export interface GameScreenLayoutProps {
  gameState: GameState;
  authoritativeGameState: GameState;
  gameMode: GameMode;
  aiDifficulty?: string | null;
  aiPlayer: GameState["aiPlayer"];
  selectablePits: number[];
  claimableBonuses: number[];
  interactionState: InteractionState;
  highlightedContinuationPit: number | null;
  highlightedCapturePit: number | null;
  isAnimating: boolean;
  activeDropPit: number | null;
  visualHandSeeds: number;
  visualEvents: VisualSeedAnimationEvent[];
  lastActionError: string | null;
  animationSpeed: "SLOW" | "FAST";
  cameraMode: BoardCameraMode;
  onCameraModeChange: (mode: BoardCameraMode) => void;
  isMuted: boolean;
  onToggleAudio: () => void;
  onOpenRules: () => void;
  onRequestNewGame: () => void;
  onRequestExit: () => void;
  onSelectPit: (pitId: number) => void;
  onConfirmContinuation: (pitId: number) => void;
  onConfirmCapture: (pitId: number) => void;
  onClaimBonus: (pitId: number) => void;
  onVisualSettlementComplete: () => void;
  isRoundSettled: boolean;
  onReopenSettlementModal: () => void;
  onStartNextRound: () => void;
}

const DEFAULT_VIEWPORT_PADDING: CameraViewportPadding = {
  top: 42,
  bottom: 42,
  left: 6,
  right: 6,
};

export const GameScreenLayout: React.FC<GameScreenLayoutProps> = ({
  gameState,
  authoritativeGameState,
  gameMode,
  aiDifficulty = null,
  aiPlayer,
  selectablePits,
  claimableBonuses,
  interactionState,
  highlightedContinuationPit,
  highlightedCapturePit,
  isAnimating,
  activeDropPit,
  visualHandSeeds,
  visualEvents,
  lastActionError,
  animationSpeed,
  cameraMode,
  onCameraModeChange,
  isMuted,
  onToggleAudio,
  onOpenRules,
  onRequestNewGame,
  onRequestExit,
  onSelectPit,
  onConfirmContinuation,
  onConfirmCapture,
  onClaimBonus,
  onVisualSettlementComplete,
  isRoundSettled,
  onReopenSettlementModal,
  onStartNextRound,
}) => {
  const playerCount = resolveSupportedPlayerCount(gameState);
  const assignments = PLAYER_LAYOUT_CONFIG[playerCount];
  const sideRailsEnabled = hasSideRailProfiles(playerCount);
  const disqualifiedPlayers = gameState.disqualifiedPlayers ?? [];

  const containerRef = useRef<HTMLDivElement>(null);
  const topOverlayRef = useRef<HTMLDivElement>(null);
  const bottomOverlayRef = useRef<HTMLDivElement>(null);
  const slotElementsRef = useRef<Partial<Record<PlayerProfileSlot, HTMLDivElement | null>>>({});

  const [cameraViewportPadding, setCameraViewportPadding] =
    useState<CameraViewportPadding>(DEFAULT_VIEWPORT_PADDING);

  const measureOverlayClearances = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const cRect = container.getBoundingClientRect();
    if (cRect.width <= 0 || cRect.height <= 0) return;

    const gap = cRect.height <= 520 ? 4 : 6;
    const edgeBuffer = cRect.height <= 520 ? 4 : 8;

    let topClear = edgeBuffer;
    const topEl = topOverlayRef.current;
    if (topEl) {
      const r = topEl.getBoundingClientRect();
      if (r.height > 0) {
        topClear = Math.max(topClear, r.bottom - cRect.top + gap);
      }
    }

    for (const slot of ["upper-left", "upper-right"] as const) {
      const el = slotElementsRef.current[slot];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) {
        topClear = Math.max(topClear, r.bottom - cRect.top + gap);
      }
    }

    let bottomClear = edgeBuffer;
    const botEl = bottomOverlayRef.current;
    if (botEl) {
      const r = botEl.getBoundingClientRect();
      if (r.height > 0) {
        bottomClear = Math.max(bottomClear, cRect.bottom - r.top + gap);
      }
    }

    for (const slot of ["lower-left", "lower-right"] as const) {
      const el = slotElementsRef.current[slot];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) {
        bottomClear = Math.max(bottomClear, cRect.bottom - r.top + gap);
      }
    }

    let leftClear = edgeBuffer;
    let rightClear = edgeBuffer;
    const middleLeftEl = slotElementsRef.current["middle-left"];
    if (middleLeftEl) {
      const r = middleLeftEl.getBoundingClientRect();
      if (r.width > 0) {
        leftClear = Math.max(leftClear, r.right - cRect.left + gap);
      }
    }

    const middleRightEl = slotElementsRef.current["middle-right"];
    if (middleRightEl) {
      const r = middleRightEl.getBoundingClientRect();
      if (r.width > 0) {
        rightClear = Math.max(rightClear, cRect.right - r.left + gap);
      }
    }

    const nextPadding: CameraViewportPadding = {
      top: Math.ceil(topClear),
      bottom: Math.ceil(bottomClear),
      left: Math.ceil(leftClear),
      right: Math.ceil(rightClear),
      canvasWidth: Math.round(cRect.width),
      canvasHeight: Math.round(cRect.height),
    };

    setCameraViewportPadding((prev) => {
      if (
        prev.top === nextPadding.top &&
        prev.bottom === nextPadding.bottom &&
        prev.left === nextPadding.left &&
        prev.right === nextPadding.right &&
        prev.canvasWidth === nextPadding.canvasWidth &&
        prev.canvasHeight === nextPadding.canvasHeight
      ) {
        return prev;
      }
      return nextPadding;
    });
  }, []);

  useLayoutEffect(() => {
    measureOverlayClearances();

    const observedElements: HTMLElement[] = [];
    if (containerRef.current) observedElements.push(containerRef.current);
    if (topOverlayRef.current) observedElements.push(topOverlayRef.current);
    if (bottomOverlayRef.current) observedElements.push(bottomOverlayRef.current);
    for (const el of Object.values(slotElementsRef.current)) {
      if (el) observedElements.push(el);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && observedElements.length > 0) {
      resizeObserver = new ResizeObserver(() => {
        measureOverlayClearances();
      });
      for (const el of observedElements) {
        resizeObserver.observe(el);
      }
    }

    window.addEventListener("resize", measureOverlayClearances);
    window.addEventListener("orientationchange", measureOverlayClearances);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureOverlayClearances);
      window.removeEventListener("orientationchange", measureOverlayClearances);
    };
  }, [measureOverlayClearances, playerCount, gameMode, disqualifiedPlayers.length]);

  const renderSlotProfile = (assignment: PlayerSlotAssignment) => {
    const playerEntry = getPlayerStateEntry(gameState, assignment.player);
    if (!playerEntry) return null;

    const isAIPlayer = gameMode === "ai" && assignment.player === (aiPlayer ?? "PLAYER_2");
    const isEliminated = disqualifiedPlayers.includes(assignment.player);
    const isCurrentTurn = gameState.currentPlayer === assignment.player && !isEliminated;

    return (
      <div
        key={assignment.player}
        ref={(el) => {
          if (el) {
            slotElementsRef.current[assignment.slot] = el;
          } else {
            delete slotElementsRef.current[assignment.slot];
          }
        }}
        className={`layout-slot layout-slot-${assignment.slot}`}
        data-testid={`layout-slot-${assignment.slot}`}
      >
        <PlayerProfile
          player={assignment.player}
          playerNumber={assignment.playerNumber}
          label={formatPlayerDisplayName(assignment.player, isAIPlayer)}
          storageCount={playerEntry.storage}
          isCurrentTurn={isCurrentTurn}
          isEliminated={isEliminated}
          isAI={isAIPlayer}
          slot={assignment.slot}
        />
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className={`game-screen-layout mode-${playerCount}p ${sideRailsEnabled ? "has-side-rails" : "no-side-rails"}`}
      data-testid="game-screen-layout"
      data-player-count={playerCount}
      data-game-mode={gameMode}
      data-ai-difficulty={aiDifficulty ?? ""}
    >
      {/* Full-Viewport 3D Board Layer (Primary Visual Stage) */}
      <main
        className={`game-board-slot ${sideRailsEnabled ? "board-with-rails" : "board-full-middle"}`}
        data-testid="layout-board-center"
      >
        <Board3D
          gameState={gameState}
          authoritativeGameState={authoritativeGameState}
          selectablePits={selectablePits}
          activeDropPit={activeDropPit}
          isAnimating={isAnimating}
          visualEvents={visualEvents}
          highlightedContinuationPit={highlightedContinuationPit}
          highlightedCapturePit={highlightedCapturePit}
          claimableBonuses={claimableBonuses}
          interactionState={interactionState}
          animationSpeed={animationSpeed}
          onSelectPit={onSelectPit}
          onConfirmContinuation={onConfirmContinuation}
          onConfirmCapture={onConfirmCapture}
          onClaimBonus={onClaimBonus}
          onVisualSettlementComplete={onVisualSettlementComplete}
          cameraMode={cameraMode}
          onCameraModeChange={onCameraModeChange}
          showControls={false}
          cameraViewportPadding={cameraViewportPadding}
        />

        {/* Floating Settlement Review Action Bar (Preserved for Round Board Inspection) */}
        {isRoundSettled && (
          <div
            className="round-settlement-action-bar floating-settlement-bar"
            data-testid="settlement-review-bar"
            role="region"
            aria-label="Round settlement review controls"
          >
            <div className="settlement-bar-info">
              <span>
                🏁 <strong>Round {gameState.round} Settled!</strong> Reviewing board state.
              </span>
            </div>
            <div className="settlement-bar-buttons">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onReopenSettlementModal}
                data-testid="reopen-settlement-btn"
              >
                📊 View Summary
              </button>
              <button
                type="button"
                className="btn"
                onClick={onStartNextRound}
                data-testid="advance-next-round-btn"
              >
                Start Next Round →
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Compact Top-Centered Game Message Overlay */}
      <div ref={topOverlayRef} className="layout-top-center" data-testid="layout-top-center">
        <GameMessageBar
          currentPlayer={gameState.currentPlayer}
          gamePhase={isRoundSettled ? "ROUND_SETTLEMENT" : gameState.phase}
          turnPhase={gameState.turnPhase}
          round={gameState.round}
          isAnimating={isAnimating}
          visualHandSeeds={visualHandSeeds}
          interactionState={interactionState}
          hasClaimableBonus={claimableBonuses.length > 0}
          gameMode={gameMode}
          aiPlayer={aiPlayer ?? "PLAYER_2"}
          disqualifiedPlayers={disqualifiedPlayers}
          visualEvents={visualEvents}
          lastActionError={lastActionError}
        />
      </div>

      {/* Borderless Player Profiles Positioned at Outer Edges */}
      {assignments.map(renderSlotProfile)}

      {/* Compact Bottom-Centered Controls Overlay: Board-View Selector + Hamburger Menu */}
      <div
        ref={bottomOverlayRef}
        className="layout-bottom-center"
        data-testid="layout-bottom-center"
      >
        <div className="bottom-controls-cluster" data-testid="board-3d-controls-bar">
          <CameraModeSelector value={cameraMode} onChange={onCameraModeChange} />
          <GameMenu
            isMuted={isMuted}
            onToggleAudio={onToggleAudio}
            onOpenRules={onOpenRules}
            onRequestNewGame={onRequestNewGame}
            onRequestExit={onRequestExit}
          />
        </div>
      </div>
    </div>
  );
};
