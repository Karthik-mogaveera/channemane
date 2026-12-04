/**
 * Adaptive Full-Viewport Gameplay Screen Layout (2–6 Players)
 * Implements a zero-scroll 3x3 responsive grid arranging player profiles around
 * the centered 3D Channemane board, with top-centered game messages and
 * bottom-centered camera selector + hamburger menu.
 */

import React from "react";
import { Board3D } from "../../three/Board3D";
import type { BoardCameraMode } from "../../three/scene/BoardCamera";
import type { VisualSeedAnimationEvent } from "../../adapters/engineToVisualEvents";
import type { GameMode, GameState } from "../../engine/types";
import type { InteractionState } from "../hooks/useChannemaneGame";
import {
  PLAYER_LAYOUT_CONFIG,
  formatPlayerDisplayName,
  getPlayerStateEntry,
  hasSideRailProfiles,
  resolveSupportedPlayerCount,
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

  const renderSlotProfile = (assignment: PlayerSlotAssignment) => {
    const playerEntry = getPlayerStateEntry(gameState, assignment.player);
    if (!playerEntry) return null;

    const isAIPlayer = gameMode === "ai" && assignment.player === (aiPlayer ?? "PLAYER_2");
    const isEliminated = disqualifiedPlayers.includes(assignment.player);
    const isCurrentTurn = gameState.currentPlayer === assignment.player && !isEliminated;

    return (
      <div
        key={assignment.player}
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
      className={`game-screen-layout mode-${playerCount}p ${sideRailsEnabled ? "has-side-rails" : "no-side-rails"}`}
      data-testid="game-screen-layout"
      data-player-count={playerCount}
      data-game-mode={gameMode}
      data-ai-difficulty={aiDifficulty ?? ""}
    >
      {/* Top-Centered Game Message Bar */}
      <div className="layout-top-center" data-testid="layout-top-center">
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

      {/* Player Profiles Positioned Around the Central Board */}
      {assignments.map(renderSlotProfile)}

      {/* Central 3D Board Region (Receives Largest Viewport Share) */}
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

      {/* Bottom-Centered Controls: Board-View Selector + Hamburger Menu */}
      <div className="layout-bottom-center" data-testid="layout-bottom-center">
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
