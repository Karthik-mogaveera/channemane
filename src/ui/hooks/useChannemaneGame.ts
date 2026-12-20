/**
 * Engine-UI Controller Adapter Hook
 * Connects the headless ChannemaneGame engine to reactive React UI state.
 * Strictly adheres to single source of truth: does NOT duplicate game rules.
 */

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { ChannemaneGame } from "../../engine/simulation";
import type {
  GameState,
  Player,
  ActionResult,
  GameMode,
  AIDifficulty,
} from "../../engine/types";
import {
  selectBeginnerMove,
  selectExpertMove,
  selectMasterMove,
  expertAIClient,
} from "../../engine/ai";
import type { TurnResult } from "../../engine/game";
import type { ClaimBonusResult } from "../../engine/bonus";
import type { RoundSetupResult } from "../../engine/roundSetup";
import { executeRoundSettlement, type RoundSettlementResult } from "../../engine/settlement";
import {
  isMatchOver,
  checkAndHandleMatchEnd,
  type MatchEndResult,
} from "../../engine/matchEnd";
import type { TurnStepResult } from "../../engine/simulation";
import { soundManager } from "../audio/soundManager";
import {
  createSettlementVisualEvent,
  type VisualSeedAnimationEvent,
} from "../../adapters/engineToVisualEvents";
import type { SupportedPlayerCount } from "../../three/config/boardVisualConfigs";

export type AnimationSpeed = "SLOW" | "FAST";

export const ANIMATION_SPEED_CONFIG = {
  SLOW: { stepDelayMs: 380, label: "🎬 Slow Mode" },
  FAST: { stepDelayMs: 140, label: "⚡ Fast Mode" },
} as const;

export interface AnimationSettings {
  enabled: boolean;
  speed: AnimationSpeed;
  stepDelayMs: number;
}

export interface UseChannemaneGameOptions {
  waitForVisualSettlement?: boolean;
  deferAudioToVisual?: boolean;
}

export type InteractionState =
  | "WAITING_FOR_START"
  | "SOWING_ANIMATION"
  | "WAITING_FOR_CONTINUATION"
  | "WAITING_FOR_CAPTURE"
  | "TURN_COMPLETION"
  | "ROUND_SETTLEMENT"
  | "MATCH_COMPLETE";

export interface UseChannemaneGameReturn {
  // Authoritative & Visual Game State
  gameState: GameState;
  authoritativeGameState: GameState;
  isReviewingBoard: boolean;
  reviewBoardState: GameState | null;
  selectablePits: number[];
  claimableBonuses: number[];

  // Interaction State Machine
  interactionState: InteractionState;
  highlightedContinuationPit: number | null;
  highlightedCapturePit: number | null;

  // Visual & Animation State
  isAnimating: boolean;
  activeDropPit: number | null;
  visualHandSeeds: number;
  visualEvents: VisualSeedAnimationEvent[];
  completeVisualSettlement: () => void;
  lastActionError: string | null;

  // Round / Match End Summaries
  settlementSummary: RoundSettlementResult | null;
  matchSummary: MatchEndResult | null;
  dismissSettlementModal: () => void;
  reopenSettlementModal: () => void;
  dismissMatchModal: () => void;

  // Turn-Start Notification (Feature 3)
  turnNotification: string | null;
  dismissTurnNotification: () => void;

  // Modals & Controls
  isRulesOpen: boolean;
  setIsRulesOpen: (open: boolean) => void;
  animationSettings: AnimationSettings;
  setAnimationSettings: (settings: AnimationSettings) => void;
  toggleAnimationSpeed: () => void;

  // Game Mode & Difficulty
  gameMode: GameMode;
  aiDifficulty: AIDifficulty | null;
  aiPlayer: Player;
  setGameMode: (
    mode: GameMode,
    difficulty?: AIDifficulty | null,
    aiPlayer?: Player
  ) => void;
  setAiPlayer: (player: Player) => void;

  // Player Actions
  selectPit: (pitId: number) => ActionResult<TurnResult> | null;
  confirmContinuation: (pitId: number) => ActionResult<TurnStepResult>;
  confirmCapture: (pitId: number) => ActionResult<TurnStepResult>;
  claimBonus: (pitId: number) => ActionResult<ClaimBonusResult>;
  startNextRound: () => ActionResult<RoundSetupResult>;
  restartMatch: (
    startingPlayer?: Player,
    mode?: GameMode,
    difficulty?: AIDifficulty | null,
    aiPlayer?: Player,
    playerCount?: 2 | 3 | 4 | 5 | 6
  ) => void;
  clearError: () => void;
}

export function useChannemaneGame(
  initialStartingPlayer: Player = "PLAYER_1",
  initialAnimationSettings?: Partial<AnimationSettings>,
  initialGameState?: GameState,
  initialGameMode: GameMode = "local",
  initialDifficulty: AIDifficulty | null = null,
  initialAIPlayer: Player = "PLAYER_2",
  initialPlayerCount: 2 | 3 | 4 | 5 | 6 = 2,
  options: UseChannemaneGameOptions = {}
): UseChannemaneGameReturn {
  const [gameMode, setGameModeState] = useState<GameMode>(
    () => initialGameState?.gameMode ?? initialGameMode
  );
  const [aiDifficulty, setAiDifficultyState] = useState<AIDifficulty | null>(
    () => initialGameState?.aiDifficulty ?? initialDifficulty
  );
  const [aiPlayer, setAiPlayerState] = useState<Player>(
    () => initialGameState?.aiPlayer ?? initialAIPlayer
  );
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4 | 5 | 6>(
    () => initialGameState?.playerCount ?? initialPlayerCount
  );

  const gameRef = useRef<ChannemaneGame>(
    new ChannemaneGame(
      initialStartingPlayer,
      initialGameState,
      initialGameState?.gameMode ?? initialGameMode,
      initialGameState?.aiDifficulty ?? initialDifficulty,
      initialGameState?.aiPlayer ?? initialAIPlayer,
      initialGameState?.playerCount ?? initialPlayerCount
    )
  );
  const [gameState, setGameState] = useState<GameState>(() =>
    gameRef.current.getState()
  );

  const [isReviewingBoard, setIsReviewingBoard] = useState<boolean>(false);
  const [reviewBoardState, setReviewBoardState] = useState<GameState | null>(null);

  const [interactionState, setInteractionState] = useState<InteractionState>(() => {
    const s = gameRef.current.getState();
    if (s.phase === "MATCH_END" || (s.phase === "ROUND_SETTLEMENT" && isMatchOver(s))) {
      return "MATCH_COMPLETE";
    }
    if (s.phase === "ROUND_SETTLEMENT") return "ROUND_SETTLEMENT";
    return "WAITING_FOR_START";
  });
  const [highlightedContinuationPit, setHighlightedContinuationPit] = useState<number | null>(null);
  const [highlightedCapturePit, setHighlightedCapturePit] = useState<number | null>(null);

  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const [activeDropPit, setActiveDropPit] = useState<number | null>(null);
  const [visualHandSeeds, setVisualHandSeeds] = useState<number>(0);

  const [lastActionError, setLastActionError] = useState<string | null>(null);

  const [settlementSummary, setSettlementSummary] =
    useState<RoundSettlementResult | null>(() => {
      const s = gameRef.current.getState();
      if (s.phase === "ROUND_SETTLEMENT" && !isMatchOver(s)) {
        const res = executeRoundSettlement(s);
        return res.success ? res.data : null;
      }
      return null;
    });
  const lastSettlementRef = useRef<RoundSettlementResult | null>(settlementSummary);

  const [matchSummary, setMatchSummary] = useState<MatchEndResult | null>(() => {
    const s = gameRef.current.getState();
    if (s.phase === "MATCH_END" || (s.phase === "ROUND_SETTLEMENT" && isMatchOver(s))) {
      return checkAndHandleMatchEnd(s);
    }
    return null;
  });
  const [isRulesOpen, setIsRulesOpen] = useState<boolean>(false);

  const [animationSettings, setAnimationSettings] = useState<AnimationSettings>(
    () => ({
      enabled: initialAnimationSettings?.enabled ?? true,
      speed: initialAnimationSettings?.speed ?? "SLOW",
      stepDelayMs:
        initialAnimationSettings?.stepDelayMs ??
        (initialAnimationSettings?.speed === "FAST"
          ? ANIMATION_SPEED_CONFIG.FAST.stepDelayMs
          : ANIMATION_SPEED_CONFIG.SLOW.stepDelayMs),
    })
  );

  const [turnNotification, setTurnNotificationState] = useState<string | null>(null);
  const turnNotificationRef = useRef<string | null>(null);
  const setTurnNotification = useCallback((val: string | null) => {
    turnNotificationRef.current = val;
    setTurnNotificationState(val);
  }, []);
  const turnNotificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [turnCount, setTurnCount] = useState<number>(1);
  const lastNotifiedTurnIdRef = useRef<number>(0);

  const animationTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const aiTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiBonusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settlementFallbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recentBonusClaimsRef = useRef<Map<number, number>>(new Map());
  const activeModeRef = useRef<GameMode>(gameMode);
  activeModeRef.current = gameMode;
  const activeDifficultyRef = useRef<AIDifficulty | null>(aiDifficulty);
  activeDifficultyRef.current = aiDifficulty;
  const activeAiPlayerRef = useRef<Player>(aiPlayer);
  activeAiPlayerRef.current = aiPlayer;

  const [visualEvents, setVisualEvents] = useState<VisualSeedAnimationEvent[]>([]);
  const visualSequenceRef = useRef<number>(0);
  const lastSeedPitRef = useRef<number | null>(null);

  const waitForVisualSettlementRef = useRef<boolean>(
    Boolean(options.waitForVisualSettlement)
  );
  waitForVisualSettlementRef.current = Boolean(options.waitForVisualSettlement);

  const deferAudioToVisualRef = useRef<boolean>(
    Boolean(options.deferAudioToVisual)
  );
  deferAudioToVisualRef.current = Boolean(options.deferAudioToVisual);

  const animationEnabledRef = useRef<boolean>(animationSettings.enabled);
  animationEnabledRef.current = animationSettings.enabled;

  interface PendingSettlementOutcome {
    currentState: GameState;
    isMatchCompleted: boolean;
    finalMatchResult?: MatchEndResult;
    settlement?: RoundSettlementResult | null;
  }
  const pendingSettlementRef = useRef<PendingSettlementOutcome | null>(null);

  const pushVisualEvents = useCallback(
    (...newEvents: VisualSeedAnimationEvent[]) => {
      if (newEvents.length === 0) return;
      const stamped = newEvents.map((ev) => ({
        ...ev,
        sequence: ++visualSequenceRef.current,
      }));
      setVisualEvents((prev) => [...prev.slice(-80), ...stamped]);
    },
    []
  );

  const replaceVisualEvents = useCallback(
    (...newEvents: VisualSeedAnimationEvent[]) => {
      const stamped = newEvents.map((ev) => ({
        ...ev,
        sequence: ++visualSequenceRef.current,
      }));
      setVisualEvents(stamped);
    },
    []
  );

  // Clear pending animation, AI, and notification timers on unmount
  useEffect(() => {
    return () => {
      animationTimeoutsRef.current.forEach((t) => clearTimeout(t));
      animationTimeoutsRef.current = [];
      if (aiTimeoutRef.current) {
        clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      if (aiBonusTimeoutRef.current) {
        clearTimeout(aiBonusTimeoutRef.current);
        aiBonusTimeoutRef.current = null;
      }
      if (turnNotificationTimeoutRef.current) {
        clearTimeout(turnNotificationTimeoutRef.current);
        turnNotificationTimeoutRef.current = null;
        lastNotifiedTurnIdRef.current = 0;
      }
      if (settlementFallbackTimeoutRef.current) {
        clearTimeout(settlementFallbackTimeoutRef.current);
        settlementFallbackTimeoutRef.current = null;
      }
      expertAIClient.cancelPendingSearch();
    };
  }, []);

  const clearError = useCallback(() => {
    setLastActionError(null);
  }, []);

  const dismissSettlementModal = useCallback(() => {
    const currentState = gameRef.current.getState();
    if (
      gameState.phase === "MATCH_END" ||
      currentState.phase === "MATCH_END" ||
      isMatchOver(currentState) ||
      matchSummary !== null
    ) {
      return;
    }
    setSettlementSummary(null);
    setIsReviewingBoard(true);
  }, [gameState.phase, matchSummary]);

  const reopenSettlementModal = useCallback(() => {
    const currentState = gameRef.current.getState();
    if (
      gameState.phase === "MATCH_END" ||
      currentState.phase === "MATCH_END" ||
      isMatchOver(currentState) ||
      matchSummary !== null
    ) {
      return;
    }
    if (lastSettlementRef.current) {
      setSettlementSummary(lastSettlementRef.current);
    }
  }, [gameState.phase, matchSummary]);

  const dismissMatchModal = useCallback(() => {
    // When match is ended, dismiss is prevented so user stays on victor screen until Play Again
  }, []);

  const toggleAnimationSpeed = useCallback(() => {
    setAnimationSettings((prev) => {
      const nextSpeed: AnimationSpeed =
        prev.speed === "SLOW" ? "FAST" : "SLOW";
      return {
        enabled: true,
        speed: nextSpeed,
        stepDelayMs: ANIMATION_SPEED_CONFIG[nextSpeed].stepDelayMs,
      };
    });
  }, []);

  const commitSettlementOutcome = useCallback(
    (pending: PendingSettlementOutcome) => {
      const { currentState, isMatchCompleted, finalMatchResult, settlement } = pending;
      setIsAnimating(false);
      setActiveDropPit(null);
      setVisualHandSeeds(0);
      setHighlightedContinuationPit(null);
      setHighlightedCapturePit(null);

      if (isMatchCompleted && finalMatchResult) {
        currentState.phase = "MATCH_END";
        if (finalMatchResult.winner) {
          currentState.winner = finalMatchResult.winner;
        }
        setGameState({ ...currentState });
        soundManager.playSound("matchVictory");
        setMatchSummary(finalMatchResult);
        setSettlementSummary(null);
        setInteractionState("MATCH_COMPLETE");
        return;
      }

      soundManager.playSound("roundSettlement");
      if (settlement) {
        lastSettlementRef.current = settlement;
        setGameState(currentState);
        setSettlementSummary(settlement);
        setMatchSummary(null);
        setInteractionState("ROUND_SETTLEMENT");
        return;
      }

      setGameState(currentState);
      setInteractionState("ROUND_SETTLEMENT");
    },
    []
  );

  const completeVisualSettlement = useCallback(() => {
    if (settlementFallbackTimeoutRef.current) {
      clearTimeout(settlementFallbackTimeoutRef.current);
      settlementFallbackTimeoutRef.current = null;
    }
    const pending = pendingSettlementRef.current;
    if (!pending) return;
    pendingSettlementRef.current = null;
    commitSettlementOutcome(pending);
  }, [commitSettlementOutcome]);

  useEffect(() => {
    if ((!options.waitForVisualSettlement || !animationSettings.enabled) && pendingSettlementRef.current) {
      completeVisualSettlement();
    }
  }, [options.waitForVisualSettlement, animationSettings.enabled, completeVisualSettlement]);

  /**
   * Centralized Gameplay Completion Handler
   * Strictly enforces priority:
   * 1. Update authoritative game state.
   * 2. If match has ended, transition to MATCH_COMPLETE, set matchSummary,
   *    and clear/suppress settlementSummary so modals never compete.
   * 3. Else if round has settled, transition to ROUND_SETTLEMENT and set settlementSummary.
   * 4. Otherwise return to WAITING_FOR_START.
   */
  const handleGameplayCompletion = useCallback(
    (outcome?: {
      roundEnded?: boolean;
      roundSettlement?: RoundSettlementResult;
      matchEnded?: boolean;
      matchResult?: MatchEndResult;
    }) => {
      if (turnNotificationTimeoutRef.current) {
        clearTimeout(turnNotificationTimeoutRef.current);
        turnNotificationTimeoutRef.current = null;
      }
      if (settlementFallbackTimeoutRef.current) {
        clearTimeout(settlementFallbackTimeoutRef.current);
        settlementFallbackTimeoutRef.current = null;
      }
      setTurnNotification(null);

      const currentState = gameRef.current.getState();

      if (outcome?.roundSettlement) {
        lastSettlementRef.current = outcome.roundSettlement;
        setReviewBoardState(outcome.roundSettlement.preSettlementState ?? null);
      }

      const isMatchCompleted =
        Boolean(outcome?.matchEnded) ||
        Boolean(outcome?.matchResult?.isMatchEnd) ||
        currentState.phase === "MATCH_END" ||
        ((outcome?.roundEnded || currentState.phase === "ROUND_SETTLEMENT") &&
          isMatchOver(currentState));

      const finalMatchResult: MatchEndResult | undefined = isMatchCompleted
        ? outcome?.matchResult?.isMatchEnd
          ? outcome.matchResult
          : checkAndHandleMatchEnd(currentState)
        : undefined;

      if (outcome?.roundSettlement) {
        lastSettlementRef.current = outcome.roundSettlement;
      }

      const settlement =
        outcome?.roundSettlement ??
        lastSettlementRef.current ??
        gameRef.current.getLastTurnResult()?.roundSettlement ??
        null;

      const isRoundSettled =
        Boolean(outcome?.roundEnded) ||
        Boolean(outcome?.roundSettlement) ||
        currentState.phase === "ROUND_SETTLEMENT";

      if (isMatchCompleted || isRoundSettled) {
        const shouldWaitFor3D =
          waitForVisualSettlementRef.current && animationEnabledRef.current;

        if (shouldWaitFor3D) {
          const eventsToPush: VisualSeedAnimationEvent[] = [];
          const count = (currentState.playerCount ?? 2) as SupportedPlayerCount;
          if (settlement) {
            eventsToPush.push(createSettlementVisualEvent(settlement, count));
          } else {
            eventsToPush.push({
              type: "ROUND_SETTLEMENT",
              seedsCount: 0,
              pitTransfers: [],
              playerCount: count,
              roundNumber: currentState.round,
              winner: finalMatchResult?.winner ?? null,
            });
          }
          if (isMatchCompleted && finalMatchResult) {
            eventsToPush.push({
              type: "MATCH_RESULT",
              seedsCount: 0,
              winner: finalMatchResult.winner,
              playerCount: count,
            });
          } else if (settlement) {
            eventsToPush.push({
              type: "ROUND_RESULT",
              seedsCount: 0,
              roundNumber: currentState.round,
              winner: settlement.roundWinner,
              playerCount: count,
            });
          }

          pendingSettlementRef.current = {
            currentState,
            isMatchCompleted,
            finalMatchResult,
            settlement,
          };

          setIsAnimating(true);
          setActiveDropPit(null);
          setVisualHandSeeds(0);
          setHighlightedContinuationPit(null);
          setHighlightedCapturePit(null);
          setGameState({ ...currentState });
          setSettlementSummary(null);
          setMatchSummary(null);
          setInteractionState("ROUND_SETTLEMENT");
          pushVisualEvents(...eventsToPush);

          // Safety guard if Board3D unmounts or WebGL is unavailable before emitting completion
          if (settlementFallbackTimeoutRef.current) {
            clearTimeout(settlementFallbackTimeoutRef.current);
          }
          settlementFallbackTimeoutRef.current = setTimeout(() => {
            settlementFallbackTimeoutRef.current = null;
            completeVisualSettlement();
          }, 8500);
          return;
        }

        commitSettlementOutcome({
          currentState,
          isMatchCompleted,
          finalMatchResult,
          settlement,
        });
        return;
      }

      setIsAnimating(false);
      setActiveDropPit(null);
      setVisualHandSeeds(0);
      setHighlightedContinuationPit(null);
      setHighlightedCapturePit(null);
      setTurnCount((c) => c + 1);
      setGameState(currentState);
      setSettlementSummary(null);
      setMatchSummary(null);
      setInteractionState("WAITING_FOR_START");
    },
    [commitSettlementOutcome, completeVisualSettlement, pushVisualEvents, setTurnNotification]
  );

  /**
   * Schedules recursive stepping through the active distribution batch.
   * Pauses cleanly when reaching WAITING_FOR_CONTINUATION or WAITING_FOR_CAPTURE.
   */
  const scheduleSowingSteps = useCallback(
    (delay: number) => {
      // Clear any lingering pending timeouts before starting a new sequence
      animationTimeoutsRef.current.forEach((t) => clearTimeout(t));
      animationTimeoutsRef.current = [];

      const scheduleNext = () => {
        let timeout: ReturnType<typeof setTimeout>;
        timeout = setTimeout(() => {
          // Remove executed timeout reference
          animationTimeoutsRef.current = animationTimeoutsRef.current.filter((t) => t !== timeout);

          if (!gameRef.current.isTurnInProgress()) {
            const lastTurnRes = gameRef.current.getLastTurnResult();
            handleGameplayCompletion(lastTurnRes ?? undefined);
            return;
          }

          const stepRes = gameRef.current.stepTurn();
          if (!stepRes.success) {
            setIsAnimating(false);
            setActiveDropPit(null);
            setVisualHandSeeds(0);
            setLastActionError(stepRes.error);
            setInteractionState("WAITING_FOR_START");
            return;
          }

          const currentState = gameRef.current.getState();
          setGameState(currentState);
          setVisualHandSeeds(currentState.seedsInHand);

          if (stepRes.data.type === "WAITING_FOR_CONTINUATION") {
            setIsAnimating(false);
            setActiveDropPit(null);
            setHighlightedContinuationPit(stepRes.data.nextContinuationPitId ?? null);
            setInteractionState("WAITING_FOR_CONTINUATION");
            // PAUSE: Do not schedule next step. Awaiting player tap!
            return;
          }

          if (stepRes.data.type === "WAITING_FOR_CAPTURE") {
            setIsAnimating(false);
            setActiveDropPit(null);
            setHighlightedCapturePit(stepRes.data.capturablePitId ?? null);
            setInteractionState("WAITING_FOR_CAPTURE");
            // PAUSE: Do not schedule next step. Awaiting player tap!
            return;
          }

          if (stepRes.data.pitId !== undefined) {
            if (!deferAudioToVisualRef.current) {
              soundManager.playSound("sowDrop");
            }
            setActiveDropPit(stepRes.data.pitId);
            pushVisualEvents({
              type: "DROP_INTO_PIT",
              fromPitId: lastSeedPitRef.current ?? undefined,
              targetPitId: stepRes.data.pitId,
              seedsCount: 1,
              resultingSeedsInTarget:
                stepRes.data.resultingSeeds ?? currentState.pits[stepRes.data.pitId]?.seeds ?? 1,
              remainingInHand: currentState.seedsInHand,
              playerCount: (currentState.playerCount ?? 2) as SupportedPlayerCount,
            });
            lastSeedPitRef.current = stepRes.data.pitId;
          }

          if (stepRes.data.isComplete) {
            handleGameplayCompletion(stepRes.data);
          } else {
            scheduleNext();
          }
        }, delay);

        animationTimeoutsRef.current.push(timeout);
      };

      scheduleNext();
    },
    [handleGameplayCompletion, pushVisualEvents]
  );

  /**
   * Selects starting pit and begins sowing animation batch.
   */
  const selectPit = useCallback(
    (pitId: number): ActionResult<TurnResult> | null => {
      if (
        isAnimating ||
        isReviewingBoard ||
        interactionState !== "WAITING_FOR_START" ||
        gameRef.current.isTurnInProgress()
      ) {
        return null;
      }

      if (gameState.phase === "MATCH_END") {
        setLastActionError("The match has ended. Start a new game to play again.");
        return null;
      }

      // Automatically dismiss active turn announcement when sowing begins
      if (turnNotificationTimeoutRef.current) {
        clearTimeout(turnNotificationTimeoutRef.current);
        turnNotificationTimeoutRef.current = null;
      }
      if (settlementFallbackTimeoutRef.current) {
        clearTimeout(settlementFallbackTimeoutRef.current);
        settlementFallbackTimeoutRef.current = null;
      }
      setTurnNotification(null);

      clearError();
      const startRes = gameRef.current.startTurn(pitId);
      if (!startRes.success) {
        setLastActionError(startRes.error);
        return { success: false, error: startRes.error };
      }

      const pickupState = gameRef.current.getState();
      if (!deferAudioToVisualRef.current || !animationSettings.enabled) {
        soundManager.playSound("scoop");
      }

      lastSeedPitRef.current = pitId;
      setGameState(pickupState);
      setActiveDropPit(pitId);
      setVisualHandSeeds(pickupState.seedsInHand);
      setInteractionState("SOWING_ANIMATION");

      const delay = animationSettings.enabled
        ? animationSettings.stepDelayMs
        : 0;

      if (delay > 0) {
        pushVisualEvents({
          type: "LIFT_FROM_PIT",
          sourcePitId: pitId,
          seedsCount: pickupState.seedsInHand,
          remainingInHand: pickupState.seedsInHand,
          playerCount: (pickupState.playerCount ?? 2) as SupportedPlayerCount,
        });
      }

      if (delay === 0) {
        // Fast stepping until pause point or completion
        while (gameRef.current.isTurnInProgress()) {
          const awaitingCont = gameRef.current.getAwaitingContinuationPit();
          if (awaitingCont !== null) {
            setHighlightedContinuationPit(awaitingCont);
            setInteractionState("WAITING_FOR_CONTINUATION");
            setGameState(gameRef.current.getState());
            return {
              success: true,
              data: {
                pitSelected: pitId,
                sowResult: {
                  startPitId: pitId,
                  finalDestinationPit: pitId,
                  nextOpenPitAfterDestination: null,
                  shouldEvaluateCapture: false,
                  steps: [],
                  scoopsCount: 1,
                },
                captureResult: { nextOpenPitId: null, capturedPitId: null, capturedSeeds: 0 },
                roundEnded: false,
                matchEnded: false,
                turnPassed: false,
                nextPlayer: pickupState.currentPlayer,
              },
            };
          }
          const awaitingCap = gameRef.current.getAwaitingCapturePit();
          if (awaitingCap !== null) {
            setHighlightedCapturePit(awaitingCap);
            setInteractionState("WAITING_FOR_CAPTURE");
            setGameState(gameRef.current.getState());
            return {
              success: true,
              data: {
                pitSelected: pitId,
                sowResult: {
                  startPitId: pitId,
                  finalDestinationPit: pitId,
                  nextOpenPitAfterDestination: null,
                  shouldEvaluateCapture: false,
                  steps: [],
                  scoopsCount: 1,
                },
                captureResult: { nextOpenPitId: null, capturedPitId: null, capturedSeeds: 0 },
                roundEnded: false,
                matchEnded: false,
                turnPassed: false,
                nextPlayer: pickupState.currentPlayer,
              },
            };
          }

          const stepRes = gameRef.current.stepTurn();
          if (!stepRes.success) {
            setIsAnimating(false);
            setActiveDropPit(null);
            setVisualHandSeeds(0);
            setLastActionError(stepRes.error);
            setInteractionState("WAITING_FOR_START");
            return { success: false, error: stepRes.error };
          }
          if (stepRes.data.type === "WAITING_FOR_CONTINUATION") {
            setHighlightedContinuationPit(stepRes.data.nextContinuationPitId ?? null);
            setInteractionState("WAITING_FOR_CONTINUATION");
            setGameState(gameRef.current.getState());
            return {
              success: true,
              data: {
                pitSelected: pitId,
                sowResult: {
                  startPitId: pitId,
                  finalDestinationPit: pitId,
                  nextOpenPitAfterDestination: null,
                  shouldEvaluateCapture: false,
                  steps: [],
                  scoopsCount: 1,
                },
                captureResult: { nextOpenPitId: null, capturedPitId: null, capturedSeeds: 0 },
                roundEnded: false,
                matchEnded: false,
                turnPassed: false,
                nextPlayer: pickupState.currentPlayer,
              },
            };
          }
          if (stepRes.data.type === "WAITING_FOR_CAPTURE") {
            setHighlightedCapturePit(stepRes.data.capturablePitId ?? null);
            setInteractionState("WAITING_FOR_CAPTURE");
            setGameState(gameRef.current.getState());
            return {
              success: true,
              data: {
                pitSelected: pitId,
                sowResult: {
                  startPitId: pitId,
                  finalDestinationPit: pitId,
                  nextOpenPitAfterDestination: null,
                  shouldEvaluateCapture: false,
                  steps: [],
                  scoopsCount: 1,
                },
                captureResult: { nextOpenPitId: null, capturedPitId: null, capturedSeeds: 0 },
                roundEnded: false,
                matchEnded: false,
                turnPassed: false,
                nextPlayer: pickupState.currentPlayer,
              },
            };
          }
        }

        const lastTurnRes = gameRef.current.getLastTurnResult();
        handleGameplayCompletion(lastTurnRes ?? undefined);
        return { success: true, data: lastTurnRes! };
      }

      setIsAnimating(true);
      scheduleSowingSteps(delay);

      return {
        success: true,
        data: {
          pitSelected: pitId,
          sowResult: {
            startPitId: pitId,
            finalDestinationPit: pitId,
            nextOpenPitAfterDestination: null,
            shouldEvaluateCapture: false,
            steps: [],
            scoopsCount: 1,
          },
          captureResult: {
            nextOpenPitId: null,
            capturedPitId: null,
            capturedSeeds: 0,
          },
          roundEnded: false,
          matchEnded: false,
          turnPassed: false,
          nextPlayer: pickupState.currentPlayer,
        },
      };
    },
    [isAnimating, isReviewingBoard, interactionState, gameState.phase, animationSettings, clearError, scheduleSowingSteps, turnNotification]
  );

  /**
   * Confirms manual continuation on the required pit.
   */
  const confirmContinuation = useCallback(
    (pitId: number): ActionResult<TurnStepResult> => {
      if (interactionState !== "WAITING_FOR_CONTINUATION") {
        return { success: false, error: "Not waiting for continuous sowing confirmation" };
      }
      const expectedPit = gameRef.current.getAwaitingContinuationPit();
      if (expectedPit !== pitId) {
        return {
          success: false,
          error: `Invalid continuation pit ${pitId}; expected ${expectedPit}`,
        };
      }

      clearError();
      const res = gameRef.current.continueSowing(pitId);
      if (!res.success) {
        setLastActionError(res.error);
        return res;
      }

      const stateAfterScoop = gameRef.current.getState();
      if (!deferAudioToVisualRef.current || !animationSettings.enabled) {
        soundManager.playSound("scoop");
      }

      lastSeedPitRef.current = pitId;
      setHighlightedContinuationPit(null);
      setGameState(stateAfterScoop);
      setVisualHandSeeds(stateAfterScoop.seedsInHand);
      setActiveDropPit(pitId);
      setInteractionState("SOWING_ANIMATION");

      const delay = animationSettings.enabled ? animationSettings.stepDelayMs : 0;
      if (delay > 0) {
        pushVisualEvents({
          type: "SCOOP_FROM_PIT",
          sourcePitId: pitId,
          seedsCount: stateAfterScoop.seedsInHand,
          remainingInHand: stateAfterScoop.seedsInHand,
          playerCount: (stateAfterScoop.playerCount ?? 2) as SupportedPlayerCount,
        });
      }
      if (delay === 0) {
        while (gameRef.current.isTurnInProgress()) {
          const awaitingCont = gameRef.current.getAwaitingContinuationPit();
          if (awaitingCont !== null) {
            setHighlightedContinuationPit(awaitingCont);
            setInteractionState("WAITING_FOR_CONTINUATION");
            setGameState(gameRef.current.getState());
            return res;
          }
          const awaitingCap = gameRef.current.getAwaitingCapturePit();
          if (awaitingCap !== null) {
            setHighlightedCapturePit(awaitingCap);
            setInteractionState("WAITING_FOR_CAPTURE");
            setGameState(gameRef.current.getState());
            return res;
          }
          const stepRes = gameRef.current.stepTurn();
          if (!stepRes.success) {
            setIsAnimating(false);
            setActiveDropPit(null);
            setVisualHandSeeds(0);
            setLastActionError(stepRes.error);
            setInteractionState("WAITING_FOR_START");
            return { success: false, error: stepRes.error };
          }
          if (stepRes.data.type === "WAITING_FOR_CONTINUATION") {
            setHighlightedContinuationPit(stepRes.data.nextContinuationPitId ?? null);
            setInteractionState("WAITING_FOR_CONTINUATION");
            setGameState(gameRef.current.getState());
            return res;
          }
          if (stepRes.data.type === "WAITING_FOR_CAPTURE") {
            setHighlightedCapturePit(stepRes.data.capturablePitId ?? null);
            setInteractionState("WAITING_FOR_CAPTURE");
            setGameState(gameRef.current.getState());
            return res;
          }
        }
        const lastTurnRes = gameRef.current.getLastTurnResult();
        handleGameplayCompletion(lastTurnRes ?? undefined);
        return res;
      }

      setIsAnimating(true);
      scheduleSowingSteps(delay);
      return res;
    },
    [interactionState, animationSettings, clearError, scheduleSowingSteps]
  );

  /**
   * Confirms manual capture on the highlighted capturable pit.
   */
  const confirmCapture = useCallback(
    (pitId: number): ActionResult<TurnStepResult> => {
      if (interactionState !== "WAITING_FOR_CAPTURE") {
        return { success: false, error: "Not waiting for capture confirmation" };
      }
      const expectedPit = gameRef.current.getAwaitingCapturePit();
      if (expectedPit !== pitId) {
        return {
          success: false,
          error: `Invalid capture pit ${pitId}; expected ${expectedPit}`,
        };
      }

      const capturingPlayer = gameRef.current.getState().currentPlayer;
      clearError();
      const res = gameRef.current.confirmCapture(pitId);
      if (!res.success) {
        setLastActionError(res.error);
        return res;
      }

      if (!deferAudioToVisualRef.current || !animationSettings.enabled) {
        soundManager.playSound("capture");
      }

      const capResult = res.data.captureResult;
      if (
        animationSettings.enabled &&
        capResult &&
        capResult.capturedPitId !== null &&
        capResult.capturedSeeds > 0
      ) {
        pushVisualEvents({
          type: "CAPTURE_TO_STORAGE",
          sourcePitId: capResult.capturedPitId,
          targetPlayerStorage: capturingPlayer,
          seedsCount: capResult.capturedSeeds,
          playerCount: (gameRef.current.getState().playerCount ?? 2) as SupportedPlayerCount,
        });
      }

      setHighlightedCapturePit(null);
      handleGameplayCompletion(res.data);
      return res;
    },
    [interactionState, clearError, animationSettings.enabled, pushVisualEvents, handleGameplayCompletion]
  );

  /**
   * Claims an available bonus on a pit.
   * Works both during active sowing and after sowing has finished.
   */
  const claimBonus = useCallback(
    (pitId: number): ActionResult<ClaimBonusResult> => {
      const liveState = gameRef.current.getState();
      if (
        isReviewingBoard ||
        gameState.phase === "ROUND_SETTLEMENT" ||
        gameState.phase === "MATCH_END" ||
        liveState.phase === "ROUND_SETTLEMENT" ||
        liveState.phase === "MATCH_END" ||
        pendingSettlementRef.current !== null
      ) {
        return {
          success: false,
          error: "Cannot claim bonuses while reviewing the board or during round settlement.",
        };
      }

      const targetPit = liveState.pits[pitId];
      const now = Date.now();
      const recentClaimAt = recentBonusClaimsRef.current.get(pitId) ?? 0;
      if (
        (!targetPit || !targetPit.bonusAvailable || targetPit.seeds !== 4) &&
        now - recentClaimAt < 800
      ) {
        return {
          success: false,
          error: `Bonus claim for pit ${pitId} already processed.`,
        };
      }

      const prevPlayer = liveState.currentPlayer;
      const bonusPitOwner = targetPit?.owner;
      clearError();
      const res = gameRef.current.claimBonus(pitId);
      if (!res.success) {
        setLastActionError(res.error);
      } else {
        recentBonusClaimsRef.current.set(pitId, Date.now());
        if (!deferAudioToVisualRef.current || !animationSettings.enabled) {
          soundManager.playSound("bonusClaim");
        }
        const postBonusState = gameRef.current.getState();
        const owner = bonusPitOwner ?? postBonusState.pits[pitId]?.owner;
        if (animationSettings.enabled && owner) {
          pushVisualEvents({
            type: "CLAIM_BONUS_TO_STORAGE",
            sourcePitId: pitId,
            targetPlayerStorage: owner,
            seedsCount: res.data.seedsClaimed ?? 4,
            playerCount: (postBonusState.playerCount ?? 2) as SupportedPlayerCount,
          });
        }
        if (res.data.roundEnded || res.data.matchEnded) {
          animationTimeoutsRef.current.forEach((t) => clearTimeout(t));
          animationTimeoutsRef.current = [];
          handleGameplayCompletion(res.data);
        } else if (
          (interactionState === "WAITING_FOR_CONTINUATION" ||
            interactionState === "WAITING_FOR_CAPTURE") &&
          !gameRef.current.isTurnInProgress()
        ) {
          handleGameplayCompletion(gameRef.current.getLastTurnResult() ?? undefined);
        } else {
          if (postBonusState.currentPlayer !== prevPlayer) {
            setTurnCount((c) => c + 1);
          }
          setGameState(postBonusState);
        }
      }
      return res;
    },
    [
      isReviewingBoard,
      gameState.phase,
      interactionState,
      clearError,
      animationSettings.enabled,
      pushVisualEvents,
      handleGameplayCompletion,
    ]
  );

  /**
   * Advances to next round after round settlement (Issue 8).
   * Guards against duplicate invocations.
   */
  const startNextRound = useCallback((): ActionResult<RoundSetupResult> => {
    const currentState = gameRef.current.getState();
    if (
      gameState.phase === "MATCH_END" ||
      currentState.phase === "MATCH_END" ||
      (currentState.phase === "ROUND_SETTLEMENT" && isMatchOver(currentState)) ||
      matchSummary !== null
    ) {
      const errorMsg = "Cannot start next round: match is already completed.";
      setLastActionError(errorMsg);
      return {
        success: false,
        error: errorMsg,
      };
    }
    if (gameState.phase !== "ROUND_SETTLEMENT" && currentState.phase !== "ROUND_SETTLEMENT") {
      const errorMsg = `Cannot start next round: game is in phase ${gameState.phase}, expected ROUND_SETTLEMENT`;
      setLastActionError(errorMsg);
      return {
        success: false,
        error: errorMsg,
      };
    }

    clearError();
    const res = gameRef.current.startNextRound();
    if (!res.success) {
      setLastActionError(res.error);
      return res;
    }

    animationTimeoutsRef.current.forEach((t) => clearTimeout(t));
    animationTimeoutsRef.current = [];
    if (aiTimeoutRef.current) {
      clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    if (aiBonusTimeoutRef.current) {
      clearTimeout(aiBonusTimeoutRef.current);
      aiBonusTimeoutRef.current = null;
    }
    if (turnNotificationTimeoutRef.current) {
      clearTimeout(turnNotificationTimeoutRef.current);
      turnNotificationTimeoutRef.current = null;
    }
    if (settlementFallbackTimeoutRef.current) {
      clearTimeout(settlementFallbackTimeoutRef.current);
      settlementFallbackTimeoutRef.current = null;
    }
    setTurnNotification(null);
    setTurnCount((c) => c + 1);

    pendingSettlementRef.current = null;
    lastSeedPitRef.current = null;
    setIsAnimating(false);
    setActiveDropPit(null);
    setVisualHandSeeds(0);
    setIsReviewingBoard(false);
    setReviewBoardState(null);
    setSettlementSummary(null);
    lastSettlementRef.current = null;

    const nextRoundState = gameRef.current.getState();
    setGameState(nextRoundState);
    setInteractionState("WAITING_FOR_START");
    setHighlightedContinuationPit(null);
    setHighlightedCapturePit(null);
    replaceVisualEvents({
      type: "NEXT_ROUND",
      seedsCount: 0,
      roundNumber: nextRoundState.round,
      playerCount: (nextRoundState.playerCount ?? 2) as SupportedPlayerCount,
    });
    return res;
  }, [clearError, gameState.phase, matchSummary, replaceVisualEvents]);

  /**
   * Sets game mode and AI difficulty.
   */
  const setGameMode = useCallback(
    (
      mode: GameMode,
      difficulty: AIDifficulty | null = null,
      newAiPlayer: Player = "PLAYER_2"
    ) => {
      if (aiTimeoutRef.current) {
        clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      if (aiBonusTimeoutRef.current) {
        clearTimeout(aiBonusTimeoutRef.current);
        aiBonusTimeoutRef.current = null;
      }
      if (turnNotificationTimeoutRef.current) {
        clearTimeout(turnNotificationTimeoutRef.current);
        turnNotificationTimeoutRef.current = null;
      }
      if (settlementFallbackTimeoutRef.current) {
        clearTimeout(settlementFallbackTimeoutRef.current);
        settlementFallbackTimeoutRef.current = null;
      }
      setTurnNotification(null);
      setTurnCount((c) => c + 1);
      lastNotifiedTurnIdRef.current = 0;

      setGameModeState(mode);
      setAiDifficultyState(difficulty);
      setAiPlayerState(newAiPlayer);
      if (mode === "ai") {
        setPlayerCount(2);
      }
      gameRef.current.setGameMode(mode, difficulty, newAiPlayer);
      setGameState(gameRef.current.getState());
    },
    []
  );

  const setAiPlayer = useCallback((player: Player) => {
    setAiPlayerState(player);
    const currentMode = gameRef.current.getGameMode();
    const currentDiff = gameRef.current.getAIDifficulty();
    gameRef.current.setGameMode(currentMode, currentDiff, player);
    setGameState(gameRef.current.getState());
  }, []);

  /**
   * Restarts the match with a fresh board.
   */
  const restartMatch = useCallback(
    (
      startingPlayer: Player = "PLAYER_1",
      mode?: GameMode,
      difficulty?: AIDifficulty | null,
      newAiPlayer?: Player,
      newPlayerCount?: 2 | 3 | 4 | 5 | 6
    ) => {
      animationTimeoutsRef.current.forEach((t) => clearTimeout(t));
      animationTimeoutsRef.current = [];
      if (aiTimeoutRef.current) {
        clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      if (aiBonusTimeoutRef.current) {
        clearTimeout(aiBonusTimeoutRef.current);
        aiBonusTimeoutRef.current = null;
      }
      expertAIClient.cancelPendingSearch();
      if (turnNotificationTimeoutRef.current) {
        clearTimeout(turnNotificationTimeoutRef.current);
        turnNotificationTimeoutRef.current = null;
      }
      if (settlementFallbackTimeoutRef.current) {
        clearTimeout(settlementFallbackTimeoutRef.current);
        settlementFallbackTimeoutRef.current = null;
      }
      setTurnNotification(null);
      setTurnCount((c) => c + 1);
      lastNotifiedTurnIdRef.current = 0;

      pendingSettlementRef.current = null;
      lastSeedPitRef.current = null;
      setIsAnimating(false);
      setActiveDropPit(null);
      setVisualHandSeeds(0);
      setIsReviewingBoard(false);
      setReviewBoardState(null);
      setLastActionError(null);
      setSettlementSummary(null);
      lastSettlementRef.current = null;
      setMatchSummary(null);
      setHighlightedContinuationPit(null);
      setHighlightedCapturePit(null);
      setInteractionState("WAITING_FOR_START");

      const chosenMode = mode ?? gameMode;
      const chosenDiff = difficulty !== undefined ? difficulty : aiDifficulty;
      const chosenAiPlayer = newAiPlayer ?? aiPlayer;
      const chosenPlayerCount: 2 | 3 | 4 | 5 | 6 =
        chosenMode === "ai"
          ? 2
          : (newPlayerCount ?? (mode ? 2 : playerCount));
      setGameModeState(chosenMode);
      setAiDifficultyState(chosenDiff);
      setAiPlayerState(chosenAiPlayer);
      setPlayerCount(chosenPlayerCount);

      gameRef.current = new ChannemaneGame(
        startingPlayer,
        undefined,
        chosenMode,
        chosenDiff,
        chosenAiPlayer,
        chosenPlayerCount
      );
      const restartedState = gameRef.current.getState();
      setGameState(restartedState);
      replaceVisualEvents({
        type: "NEXT_ROUND",
        seedsCount: 0,
        roundNumber: restartedState.round,
        playerCount: chosenPlayerCount,
      });
    },
    [gameMode, aiDifficulty, aiPlayer, playerCount, replaceVisualEvents]
  );

  const effectiveGameState: GameState = useMemo(() => {
    if (isReviewingBoard && reviewBoardState) {
      return reviewBoardState;
    }
    return gameState;
  }, [isReviewingBoard, reviewBoardState, gameState]);

  const dismissTurnNotification = useCallback(() => {
    if (turnNotificationTimeoutRef.current) {
      clearTimeout(turnNotificationTimeoutRef.current);
      turnNotificationTimeoutRef.current = null;
    }
    setTurnNotification(null);
  }, []);

  /**
   * Turn-Start Notification Effect (Feature 3 & Local Multiplayer)
   * Displays "Your turn" or "AI turn" (in AI mode) or "Player X's Turn" (in Local mode)
   * transient popup before each player's turn begins.
   * Disables player interactions and delays AI decision-making for ~800ms.
   */
  useEffect(() => {
    if (
      (gameMode !== "ai" && gameMode !== "local") ||
      gameState.phase !== "PLAYING" ||
      interactionState !== "WAITING_FOR_START" ||
      isAnimating ||
      isReviewingBoard ||
      settlementSummary !== null ||
      matchSummary !== null
    ) {
      return;
    }

    if (lastNotifiedTurnIdRef.current === turnCount) {
      return;
    }

    lastNotifiedTurnIdRef.current = turnCount;
    let notificationText: string;
    if (gameMode === "ai") {
      const currentAI = gameState.aiPlayer ?? aiPlayer ?? "PLAYER_2";
      notificationText =
        gameState.currentPlayer === currentAI ? "Bot turn" : "Your turn";
    } else {
      notificationText =
        gameState.currentPlayer === "PLAYER_1"
          ? "Player 1's Turn"
          : gameState.currentPlayer === "PLAYER_2"
          ? "Player 2's Turn"
          : gameState.currentPlayer === "PLAYER_3"
          ? "Player 3's Turn"
          : gameState.currentPlayer === "PLAYER_4"
          ? "Player 4's Turn"
          : gameState.currentPlayer === "PLAYER_5"
          ? "Player 5's Turn"
          : "Player 6's Turn";
    }

    setTurnNotification(notificationText);

    if (turnNotificationTimeoutRef.current) {
      clearTimeout(turnNotificationTimeoutRef.current);
    }

    const duration = 800;
    turnNotificationTimeoutRef.current = setTimeout(() => {
      turnNotificationTimeoutRef.current = null;
      setTurnNotification(null);
    }, duration);
  }, [
    gameMode,
    gameState.phase,
    gameState.currentPlayer,
    gameState.aiPlayer,
    aiPlayer,
    interactionState,
    isAnimating,
    isReviewingBoard,
    settlementSummary,
    matchSummary,
    turnCount,
  ]);

  /**
   * AI Turn Orchestration & Auto-Bonus Effect (Beginner, Expert & Master)
   * Seamlessly coordinates AI turns:
   * 1. Confirms gameMode === "ai", aiDifficulty is "beginner" | "expert" | "master", and phase === "PLAYING".
   * 2. Automatically claims AI-owned bonuses (never human bonuses), during both AI & human turns.
   * 3. Waits until any active turn-notification finishes before initiating moves.
   * 4. Strictly routes each difficulty to its own engine ("beginner" -> selectBeginnerMove,
   *    "expert" -> expertAIClient.requestDecision, "master" -> expertAIClient.requestMasterDecision).
   * 5. Guards async callbacks against mode switches, difficulty changes, restarts, and stale searches.
   * 6. Automatically confirms continuation and capture when paused.
   */
  useEffect(() => {
    let isCancelled = false;

    const cleanup = () => {
      isCancelled = true;
      if (aiTimeoutRef.current) {
        clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      if (aiBonusTimeoutRef.current) {
        clearTimeout(aiBonusTimeoutRef.current);
        aiBonusTimeoutRef.current = null;
      }
      expertAIClient.cancelPendingSearch();
    };

    if (aiTimeoutRef.current) {
      clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    if (aiBonusTimeoutRef.current) {
      clearTimeout(aiBonusTimeoutRef.current);
      aiBonusTimeoutRef.current = null;
    }
    expertAIClient.cancelPendingSearch();

    if (
      gameMode !== "ai" ||
      (aiDifficulty !== "beginner" && aiDifficulty !== "expert" && aiDifficulty !== "master") ||
      gameState.phase !== "PLAYING" ||
      isAnimating ||
      isReviewingBoard ||
      turnNotification !== null
    ) {
      return cleanup;
    }

    const expectedDifficulty = aiDifficulty;
    const currentAI = gameState.aiPlayer ?? aiPlayer ?? "PLAYER_2";

    const isStillActiveForAI = (
      freshState: GameState,
      requireTurnOwner: boolean
    ): boolean => {
      if (isCancelled) return false;
      const effectiveMode = freshState.gameMode ?? activeModeRef.current;
      const effectiveDiff = freshState.aiDifficulty ?? activeDifficultyRef.current;
      const effectiveAI = freshState.aiPlayer ?? activeAiPlayerRef.current ?? "PLAYER_2";
      if (effectiveMode !== "ai" || effectiveDiff !== expectedDifficulty) {
        return false;
      }
      if (freshState.phase !== "PLAYING") {
        return false;
      }
      if (requireTurnOwner && (freshState.currentPlayer !== effectiveAI || freshState.currentPlayer !== currentAI)) {
        return false;
      }
      return true;
    };

    // Feature 1: AI Auto-Collect Bonuses that belong to AI
    const aiBonuses = gameRef.current
      .getClaimableBonuses(currentAI)
      .filter((id) => gameState.pits[id]?.owner === currentAI);

    if (aiBonuses.length > 0) {
      const targetBonusPit = aiBonuses[0];
      const bonusDelay = animationSettings.enabled ? 250 : 0;
      aiBonusTimeoutRef.current = setTimeout(() => {
        aiBonusTimeoutRef.current = null;
        const fresh = gameRef.current.getState();
        if (
          isStillActiveForAI(fresh, false) &&
          fresh.pits[targetBonusPit]?.owner === currentAI &&
          fresh.pits[targetBonusPit]?.bonusAvailable
        ) {
          claimBonus(targetBonusPit);
        }
      }, bonusDelay);
      return cleanup;
    }

    // AI Turn actions require active turn to belong to AI player
    if (gameState.currentPlayer !== currentAI) {
      return cleanup;
    }

    // A. AI Starting Pit Selection
    if (interactionState === "WAITING_FOR_START") {
      if (expectedDifficulty === "beginner") {
        const thinkingDelay = animationSettings.enabled ? 500 : 0;
        aiTimeoutRef.current = setTimeout(() => {
          aiTimeoutRef.current = null;
          const current = gameRef.current.getState();
          if (
            isStillActiveForAI(current, true) &&
            !gameRef.current.isTurnInProgress()
          ) {
            const pitToPlay = selectBeginnerMove(current, currentAI);
            if (pitToPlay !== null && isStillActiveForAI(gameRef.current.getState(), true)) {
              selectPit(pitToPlay);
            }
          }
        }, thinkingDelay);
        return cleanup;
      }

      if (expectedDifficulty === "expert" || expectedDifficulty === "master") {
        const isMaster = expectedDifficulty === "master";
        const thinkingDelay = animationSettings.enabled ? 300 : 0;
        aiTimeoutRef.current = setTimeout(async () => {
          aiTimeoutRef.current = null;
          const current = gameRef.current.getState();
          if (
            isStillActiveForAI(current, true) &&
            !gameRef.current.isTurnInProgress()
          ) {
            try {
              const result = isMaster
                ? await expertAIClient.requestMasterDecision(current, currentAI)
                : await expertAIClient.requestDecision(current, currentAI);
              const pitToPlay = result.pitId;
              const freshState = gameRef.current.getState();
              if (
                pitToPlay !== null &&
                isStillActiveForAI(freshState, true) &&
                !gameRef.current.isTurnInProgress()
              ) {
                selectPit(pitToPlay);
              }
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              if (isCancelled || message === "Search canceled") return;
              const freshState = gameRef.current.getState();
              if (!isStillActiveForAI(freshState, true) || gameRef.current.isTurnInProgress()) {
                return;
              }
              try {
                const fallback = isMaster
                  ? selectMasterMove(freshState, currentAI)
                  : selectExpertMove(freshState, currentAI);
                if (fallback.pitId !== null) {
                  selectPit(fallback.pitId);
                  return;
                }
              } catch (fallbackErr) {
                setLastActionError(
                  `${isMaster ? "Master" : "Expert"} Bot error: ${
                    fallbackErr instanceof Error ? fallbackErr.message : message
                  }`
                );
                return;
              }
              setLastActionError(`${isMaster ? "Master" : "Expert"} Bot error: ${message}`);
            }
          }
        }, thinkingDelay);
        return cleanup;
      }
    }

    // B. AI Continuous Sowing Confirmation
    if (
      interactionState === "WAITING_FOR_CONTINUATION" &&
      highlightedContinuationPit !== null
    ) {
      const targetPit = highlightedContinuationPit;
      const continuationDelay = animationSettings.enabled ? 350 : 0;
      aiTimeoutRef.current = setTimeout(() => {
        aiTimeoutRef.current = null;
        if (isStillActiveForAI(gameRef.current.getState(), true)) {
          confirmContinuation(targetPit);
        }
      }, continuationDelay);
      return cleanup;
    }

    // C. AI Capture Confirmation
    if (
      interactionState === "WAITING_FOR_CAPTURE" &&
      highlightedCapturePit !== null
    ) {
      const targetPit = highlightedCapturePit;
      const captureDelay = animationSettings.enabled ? 350 : 0;
      aiTimeoutRef.current = setTimeout(() => {
        aiTimeoutRef.current = null;
        if (isStillActiveForAI(gameRef.current.getState(), true)) {
          confirmCapture(targetPit);
        }
      }, captureDelay);
      return cleanup;
    }

    return cleanup;
  }, [
    gameMode,
    aiDifficulty,
    aiPlayer,
    gameState,
    interactionState,
    isAnimating,
    isReviewingBoard,
    turnNotification,
    highlightedContinuationPit,
    highlightedCapturePit,
    animationSettings.enabled,
    selectPit,
    confirmContinuation,
    confirmCapture,
    claimBonus,
  ]);

  const selectablePits = useMemo(() => {
    if (
      isAnimating ||
      isReviewingBoard ||
      gameState.phase === "ROUND_SETTLEMENT" ||
      gameState.phase === "MATCH_END" ||
      interactionState !== "WAITING_FOR_START" ||
      turnNotification !== null
    ) {
      return [];
    }
    const currentAI = gameState.aiPlayer ?? aiPlayer ?? "PLAYER_2";
    if (gameMode === "ai" && gameState.currentPlayer === currentAI) {
      return [];
    }
    return gameRef.current.getSelectablePits();
  }, [isAnimating, isReviewingBoard, gameState, interactionState, gameMode, aiPlayer, turnNotification]);

  const claimableBonuses = useMemo(() => {
    if (
      isReviewingBoard ||
      gameState.phase === "ROUND_SETTLEMENT" ||
      gameState.phase === "MATCH_END" ||
      interactionState === "ROUND_SETTLEMENT" ||
      interactionState === "MATCH_COMPLETE"
    )
      return [];
    return gameRef.current.getClaimableBonuses();
  }, [isReviewingBoard, gameState, interactionState]);

  return {
    gameState: effectiveGameState,
    authoritativeGameState: gameState,
    gameMode,
    aiDifficulty,
    aiPlayer,
    turnNotification,
    dismissTurnNotification,
    setGameMode,
    setAiPlayer,
    isReviewingBoard,
    reviewBoardState,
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
    dismissSettlementModal,
    reopenSettlementModal,
    dismissMatchModal,
    isRulesOpen,
    setIsRulesOpen,
    animationSettings,
    setAnimationSettings,
    toggleAnimationSpeed,
    selectPit,
    confirmContinuation,
    confirmCapture,
    claimBonus,
    startNextRound,
    restartMatch,
    clearError,
  };
}
