/**
 * Channemane Main Application Component
 * Coordinates Main Menu, Difficulty Selection, and Game Board screens.
 */

import React, { useEffect, useState } from "react";
import { useChannemaneGame } from "./ui/hooks/useChannemaneGame";
import { useOrientation } from "./ui/hooks/useOrientation";
import { useSoundEffects } from "./ui/hooks/useSoundEffects";
import { GameScreenLayout } from "./ui/components/GameScreenLayout";
import { SettlementModal } from "./ui/components/SettlementModal";
import { MatchEndModal } from "./ui/components/MatchEndModal";
import { RulesModal } from "./ui/components/RulesModal";
import { OrientationPrompt } from "./ui/components/OrientationPrompt";
import { MainMenu } from "./ui/components/MainMenu";
import { DifficultySelect } from "./ui/components/DifficultySelect";
import { FirstPlayerModal } from "./ui/components/FirstPlayerModal";
import { NoticeModal } from "./ui/components/NoticeModal";
import { TurnNotification } from "./ui/components/TurnNotification";
import { MultiplayerSelect, type MultiplayerPlayerCount } from "./ui/components/MultiplayerSelect";
import { AudioProvider } from "./audio/AudioProvider";
import type { BoardCameraMode } from "./three/scene/BoardCamera";
import type { GameMode, AIDifficulty, Player } from "./engine/types";

export type AppScreen = "MAIN_MENU" | "DIFFICULTY_SELECT" | "MULTIPLAYER_SELECT" | "GAME";

export interface AppProps {
  initialScreen?: AppScreen;
  initialGameMode?: GameMode;
  initialDifficulty?: AIDifficulty | null;
  initialGameState?: import("./engine/types").GameState;
  initialAnimationSettings?: Partial<import("./ui/hooks/useChannemaneGame").AnimationSettings>;
}

export const App: React.FC<AppProps> = ({
  initialScreen = "MAIN_MENU",
  initialGameMode = "local",
  initialDifficulty = null,
  initialGameState,
  initialAnimationSettings,
}) => {
  const [currentScreen, setCurrentScreen] = useState<AppScreen>(initialScreen);
  const [selectedDifficultyForFirstPlayer, setSelectedDifficultyForFirstPlayer] =
    useState<AIDifficulty | null>(null);
  const [comingSoonNotice, setComingSoonNotice] = useState<{
    difficulty: AIDifficulty;
    selectedFirstPlayer: "player" | "ai";
  } | null>(null);
  const [wipPlayerCount, setWipPlayerCount] = useState<MultiplayerPlayerCount | null>(null);
  const [chosenStartingPlayer, setChosenStartingPlayer] =
    useState<Player>(initialGameState?.startingPlayer ?? "PLAYER_1");
  const [cameraMode, setCameraMode] = useState<BoardCameraMode>("TOP");
  const [pendingConfirmation, setPendingConfirmation] = useState<"NEW_GAME" | "EXIT" | null>(
    null
  );
  const { isPortraitBlocked } = useOrientation();
  const { isMuted, toggleMute } = useSoundEffects();

  useEffect(() => {
    if (typeof document === "undefined") return;
    const isGameActive = currentScreen === "GAME";
    document.documentElement.classList.toggle("game-screen-active", isGameActive);
    return () => {
      document.documentElement.classList.remove("game-screen-active");
    };
  }, [currentScreen]);

  const {
    gameState,
    authoritativeGameState,
    gameMode,
    aiDifficulty,
    setGameMode,
    selectablePits,
    claimableBonuses,
    interactionState,
    highlightedContinuationPit,
    highlightedCapturePit,
    isAnimating,
    activeDropPit,
    visualHandSeeds,
    visualEvents,
    completeVisualSettlement,
    lastActionError,
    settlementSummary,
    matchSummary,
    turnNotification,
    dismissTurnNotification,
    isRulesOpen,
    setIsRulesOpen,
    animationSettings,
    selectPit,
    confirmContinuation,
    confirmCapture,
    claimBonus,
    startNextRound,
    restartMatch,
    dismissSettlementModal,
    reopenSettlementModal,
    dismissMatchModal,
  } = useChannemaneGame(
    "PLAYER_1",
    initialAnimationSettings,
    initialGameState,
    initialGameMode,
    initialDifficulty,
    "PLAYER_2",
    2,
    {
      waitForVisualSettlement: true,
      deferAudioToVisual: true,
    }
  );

  const isRoundSettled =
    !isAnimating &&
    (authoritativeGameState.phase === "ROUND_SETTLEMENT" ||
      gameState.phase === "ROUND_SETTLEMENT") &&
    authoritativeGameState.phase !== "MATCH_END" &&
    gameState.phase !== "MATCH_END" &&
    !matchSummary;

  // Navigation handlers
  const handlePlayAI = () => {
    setSelectedDifficultyForFirstPlayer(null);
    setComingSoonNotice(null);
    setCurrentScreen("DIFFICULTY_SELECT");
  };

  const handleSelectDifficulty = (difficulty: AIDifficulty) => {
    setSelectedDifficultyForFirstPlayer(difficulty);
  };

  const handleSelectFirstPlayer = (firstPlayer: "player" | "ai") => {
    const startingPlayer: Player = firstPlayer === "player" ? "PLAYER_1" : "PLAYER_2";
    setChosenStartingPlayer(startingPlayer);

    if (
      selectedDifficultyForFirstPlayer === "beginner" ||
      selectedDifficultyForFirstPlayer === "expert" ||
      selectedDifficultyForFirstPlayer === "master"
    ) {
      setGameMode("ai", selectedDifficultyForFirstPlayer, "PLAYER_2");
      restartMatch(startingPlayer, "ai", selectedDifficultyForFirstPlayer, "PLAYER_2", 2);
      setCameraMode("TOP");
      setSelectedDifficultyForFirstPlayer(null);
      setCurrentScreen("GAME");
    } else if (selectedDifficultyForFirstPlayer) {
      setComingSoonNotice({
        difficulty: selectedDifficultyForFirstPlayer,
        selectedFirstPlayer: firstPlayer,
      });
      setSelectedDifficultyForFirstPlayer(null);
    }
  };

  const handlePlayBeginnerFromComingSoon = () => {
    const startingPlayer: Player =
      comingSoonNotice?.selectedFirstPlayer === "player" ? "PLAYER_1" : "PLAYER_2";
    setChosenStartingPlayer(startingPlayer);
    setGameMode("ai", "beginner", "PLAYER_2");
    restartMatch(startingPlayer, "ai", "beginner", "PLAYER_2", 2);
    setCameraMode("TOP");
    setComingSoonNotice(null);
    setCurrentScreen("GAME");
  };

  const handleBackToMenuFromComingSoon = () => {
    setComingSoonNotice(null);
    setSelectedDifficultyForFirstPlayer(null);
    restartMatch("PLAYER_1", "local", null, undefined, 2);
    setCameraMode("TOP");
    setCurrentScreen("MAIN_MENU");
  };

  const handleChangeDifficultyFromComingSoon = () => {
    setComingSoonNotice(null);
    setSelectedDifficultyForFirstPlayer(null);
    setCurrentScreen("DIFFICULTY_SELECT");
  };

  const handlePlayLocal = (playerCount: 2 | 3 | 4 | 5 | 6 = 2) => {
    setChosenStartingPlayer("PLAYER_1");
    setSelectedDifficultyForFirstPlayer(null);
    setComingSoonNotice(null);
    setWipPlayerCount(null);
    setGameMode("local", null);
    restartMatch("PLAYER_1", "local", null, undefined, playerCount);
    setCameraMode("TOP");
    setCurrentScreen("GAME");
  };

  const handleOpenMultiplayerSelect = () => {
    setSelectedDifficultyForFirstPlayer(null);
    setComingSoonNotice(null);
    setWipPlayerCount(null);
    setCurrentScreen("MULTIPLAYER_SELECT");
  };

  const handleSelectPlayerCount = (count: MultiplayerPlayerCount) => {
    if (count === 2) {
      handlePlayLocal(2);
    } else if (count === 3) {
      handlePlayLocal(3);
    } else if (count === 4) {
      handlePlayLocal(4);
    } else if (count === 5) {
      handlePlayLocal(5);
    } else if (count === 6) {
      handlePlayLocal(6);
    } else {
      setWipPlayerCount(count);
    }
  };

  const handleReturnToMenu = () => {
    setPendingConfirmation(null);
    setSelectedDifficultyForFirstPlayer(null);
    setComingSoonNotice(null);
    setWipPlayerCount(null);
    restartMatch("PLAYER_1", "local", null, undefined, 2);
    setCameraMode("TOP");
    setCurrentScreen("MAIN_MENU");
  };

  return (
    <AudioProvider>
      <div className={`app-container ${currentScreen === "GAME" ? "app-game-screen" : ""}`.trim()}>
      {/* Mobile Portrait Blocking Screen (Requirement 2) */}
      {isPortraitBlocked && <OrientationPrompt />}

      {/* Screen 1: Main Menu */}
      {currentScreen === "MAIN_MENU" && (
        <MainMenu
          onPlayAI={handlePlayAI}
          onPlayLocal={handleOpenMultiplayerSelect}
          onOpenRules={() => setIsRulesOpen(true)}
        />
      )}

      {/* Screen 2: Local Multiplayer Player Count Selection */}
      {currentScreen === "MULTIPLAYER_SELECT" && (
        <>
          <MultiplayerSelect
            onSelectPlayerCount={handleSelectPlayerCount}
            onBack={handleReturnToMenu}
          />

          {/* Work in Progress Modal for 4-6 Players */}
          {wipPlayerCount !== null && (
            <NoticeModal
              isOpen={wipPlayerCount !== null}
              title="Work in Progress"
              subtitle={
                <p className="wip-subtitle" data-testid="wip-player-count">
                  {wipPlayerCount}-Player Multiplayer
                </p>
              }
              message={
                <p className="wip-description" data-testid="wip-message">
                  Multiplayer for this player count is currently under development. Stay tuned for future updates!
                </p>
              }
              onClose={() => setWipPlayerCount(null)}
              testId="wip-modal"
              cardTestId="wip-card"
              titleId="wip-title"
              cardClassName="wip-card"
              closeButtonText="Got it"
              closeButtonTestId="wip-modal-ok-btn"
            />
          )}
        </>
      )}

      {/* Screen 3: AI Difficulty Selection */}
      {currentScreen === "DIFFICULTY_SELECT" && (
        <>
          <DifficultySelect
            onSelectDifficulty={handleSelectDifficulty}
            onBack={handleReturnToMenu}
          />

          {/* "Who will Play first" Dialog (Feature 2) */}
          {selectedDifficultyForFirstPlayer && (
            <FirstPlayerModal
              difficulty={selectedDifficultyForFirstPlayer}
              onSelectFirstPlayer={handleSelectFirstPlayer}
              onBack={() => setSelectedDifficultyForFirstPlayer(null)}
            />
          )}

          {/* Expert & Master Safeguard "Coming Soon" Modal */}
          {comingSoonNotice && (
            <NoticeModal
              isOpen={Boolean(comingSoonNotice)}
              title="Coming Soon!"
              subtitle={
                <p className="coming-soon-subtitle">
                  <strong>
                    {comingSoonNotice.difficulty === "expert"
                      ? "Expert"
                      : comingSoonNotice.difficulty === "master"
                      ? "Master"
                      : "Selected"}{" "}
                    Bot
                  </strong>{" "}
                  difficulty is currently under development.
                </p>
              }
              message={
                <p className="coming-soon-description">
                  Currently, <strong>Beginner Bot</strong> and <strong>Local Multiplayer</strong> are fully playable.
                  Would you like to play against Beginner Bot or choose another option?
                </p>
              }
              onClose={handleBackToMenuFromComingSoon}
              testId="coming-soon-modal"
              cardTestId="coming-soon-notice"
              titleId="coming-soon-title"
              cardClassName="coming-soon-card"
              actions={
                <div className="coming-soon-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handlePlayBeginnerFromComingSoon}
                    data-testid="coming-soon-play-beginner-btn"
                  >
                    🟢 Play Beginner Bot
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleChangeDifficultyFromComingSoon}
                    data-testid="coming-soon-change-diff-btn"
                  >
                    🔄 Change Difficulty
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleBackToMenuFromComingSoon}
                    data-testid="coming-soon-back-btn"
                  >
                    🏠 Return to Main Menu
                  </button>
                </div>
              }
            />
          )}
        </>
      )}

      {/* Screen 3: Existing Game Board & Controls */}
      {currentScreen === "GAME" && (
        <>
          {/* Turn-Start Notification Popup (Feature 3) */}
          <TurnNotification
            notification={turnNotification}
            onDismiss={dismissTurnNotification}
          />

          {/* Responsive Spatial Game Screen (2–6 Players) */}
          <GameScreenLayout
            gameState={gameState}
            authoritativeGameState={authoritativeGameState}
            gameMode={gameMode}
            aiDifficulty={aiDifficulty}
            aiPlayer={gameState.aiPlayer ?? "PLAYER_2"}
            selectablePits={selectablePits}
            claimableBonuses={claimableBonuses}
            interactionState={interactionState}
            highlightedContinuationPit={highlightedContinuationPit}
            highlightedCapturePit={highlightedCapturePit}
            isAnimating={isAnimating}
            activeDropPit={activeDropPit}
            visualHandSeeds={visualHandSeeds}
            visualEvents={visualEvents}
            lastActionError={lastActionError}
            animationSpeed={animationSettings.speed}
            cameraMode={cameraMode}
            onCameraModeChange={setCameraMode}
            isMuted={isMuted}
            onToggleAudio={toggleMute}
            onOpenRules={() => setIsRulesOpen(true)}
            onRequestNewGame={() => setPendingConfirmation("NEW_GAME")}
            onRequestExit={() => setPendingConfirmation("EXIT")}
            onSelectPit={selectPit}
            onConfirmContinuation={confirmContinuation}
            onConfirmCapture={confirmCapture}
            onClaimBonus={claimBonus}
            onVisualSettlementComplete={completeVisualSettlement}
            isRoundSettled={isRoundSettled}
            onReopenSettlementModal={reopenSettlementModal}
            onStartNextRound={startNextRound}
          />

          {/* New Game Confirmation Modal */}
          {pendingConfirmation === "NEW_GAME" && (
            <NoticeModal
              isOpen={true}
              icon="🔄"
              title="Start a New Game?"
              message="Are you sure you want to restart the match? Current match progress will be lost."
              onClose={() => setPendingConfirmation(null)}
              testId="confirm-new-game-modal"
              cardTestId="confirm-new-game-card"
              titleId="confirm-new-game-title"
              actions={
                <div className="confirm-action-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingConfirmation(null)}
                    data-testid="confirm-new-game-cancel"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setPendingConfirmation(null);
                      setCameraMode("TOP");
                      restartMatch(
                        chosenStartingPlayer,
                        gameMode,
                        aiDifficulty,
                        undefined,
                        gameState.playerCount || 2
                      );
                    }}
                    data-testid="confirm-new-game-confirm"
                  >
                    Start New Game
                  </button>
                </div>
              }
            />
          )}

          {/* Exit Match Confirmation Modal */}
          {pendingConfirmation === "EXIT" && (
            <NoticeModal
              isOpen={true}
              icon="🏠"
              title="Exit to Main Menu?"
              message="Are you sure you want to leave the current match and return to the main menu?"
              onClose={() => setPendingConfirmation(null)}
              testId="confirm-exit-modal"
              cardTestId="confirm-exit-card"
              titleId="confirm-exit-title"
              actions={
                <div className="confirm-action-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingConfirmation(null)}
                    data-testid="confirm-exit-cancel"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setPendingConfirmation(null);
                      setCameraMode("TOP");
                      handleReturnToMenu();
                    }}
                    data-testid="confirm-exit-confirm"
                  >
                    Exit Match
                  </button>
                </div>
              }
            />
          )}

          {/* Settlement Modal (End of Round) */}
          {settlementSummary && !matchSummary && (
            <SettlementModal
              settlement={settlementSummary}
              onStartNextRound={startNextRound}
              onClose={dismissSettlementModal}
            />
          )}

          {/* Match End Modal (Victory) */}
          {matchSummary && (
            <MatchEndModal
              matchResult={matchSummary}
              onNewMatch={() => {
                setCameraMode("TOP");
                restartMatch(
                  chosenStartingPlayer,
                  gameMode,
                  aiDifficulty,
                  undefined,
                  gameState.playerCount || 2
                );
              }}
              onHome={() => {
                setCameraMode("TOP");
                handleReturnToMenu();
              }}
              onClose={dismissMatchModal}
            />
          )}
        </>
      )}

      {/* Rules Modal (Shared across Main Menu, Difficulty Select, and Game) */}
      <RulesModal
        isOpen={isRulesOpen}
        onClose={() => setIsRulesOpen(false)}
        activePlayerCount={currentScreen === "GAME" ? (gameState.playerCount ?? 2) : undefined}
      />
    </div>
  </AudioProvider>
  );
};

export default App;
