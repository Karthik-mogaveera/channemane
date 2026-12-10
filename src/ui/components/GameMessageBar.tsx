/**
 * Top-Centered Game Message Bar Component
 * Displays authoritative turn prompts, sowing progress, capture/bonus announcements,
 * round/match completion notices, and compact round indicator without shifting layout height.
 */

import React, { useEffect, useRef, useState } from "react";
import type { GameMode, GamePhase, Player, TurnPhase } from "../../engine/types";
import type { VisualSeedAnimationEvent } from "../../adapters/engineToVisualEvents";
import type { InteractionState } from "../hooks/useChannemaneGame";

export interface GameMessageBarProps {
  currentPlayer: Player;
  gamePhase: GamePhase;
  turnPhase?: TurnPhase;
  round: number;
  isAnimating: boolean;
  visualHandSeeds: number;
  interactionState?: InteractionState;
  hasClaimableBonus?: boolean;
  gameMode?: GameMode;
  aiPlayer?: Player;
  disqualifiedPlayers?: Player[];
  visualEvents?: VisualSeedAnimationEvent[];
  lastActionError?: string | null;
}

function getPlayerUpperLabel(player: Player): string {
  switch (player) {
    case "PLAYER_1":
      return "PLAYER 1";
    case "PLAYER_2":
      return "PLAYER 2";
    case "PLAYER_3":
      return "PLAYER 3";
    case "PLAYER_4":
      return "PLAYER 4";
    case "PLAYER_5":
      return "PLAYER 5";
    case "PLAYER_6":
      return "PLAYER 6";
  }
}

function getPlayerTurnClass(player: Player): string {
  return `p${player.replace("PLAYER_", "")}-turn`;
}

function getPlayerDotColor(player: Player): string {
  switch (player) {
    case "PLAYER_1":
      return "var(--p1-crimson)";
    case "PLAYER_2":
      return "var(--p2-indigo)";
    case "PLAYER_3":
      return "var(--p3-emerald, #536B48)";
    case "PLAYER_4":
      return "var(--p4-amber, #8C6108)";
    case "PLAYER_5":
      return "var(--p5-purple, #72516D)";
    case "PLAYER_6":
      return "var(--p6-teal, #2F6662)";
  }
}

export const GameMessageBar: React.FC<GameMessageBarProps> = ({
  currentPlayer,
  gamePhase,
  round,
  isAnimating,
  visualHandSeeds,
  interactionState = "WAITING_FOR_START",
  hasClaimableBonus = false,
  gameMode = "local",
  aiPlayer = "PLAYER_2",
  disqualifiedPlayers = [],
  visualEvents = [],
  lastActionError = null,
}) => {
  const [eventNotice, setEventNotice] = useState<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const prevDisqCountRef = useRef<number>(disqualifiedPlayers.length);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushTimedNotice = (msg: string, ms = 2200) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setEventNotice(msg);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setEventNotice(null);
    }, ms);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (disqualifiedPlayers.length > prevDisqCountRef.current) {
      const newlyEliminated = disqualifiedPlayers[disqualifiedPlayers.length - 1];
      if (newlyEliminated) {
        pushTimedNotice(`${getPlayerUpperLabel(newlyEliminated)} ELIMINATED`, 2600);
      }
    }
    prevDisqCountRef.current = disqualifiedPlayers.length;
  }, [disqualifiedPlayers]);

  useEffect(() => {
    if (!visualEvents || visualEvents.length === 0) return;

    let latestMsg: string | null = null;
    let highestSeq = lastSeqRef.current;

    for (const ev of visualEvents) {
      const seq = ev.sequence ?? 0;
      if (seq <= lastSeqRef.current) continue;
      if (seq > highestSeq) highestSeq = seq;

      if (ev.type === "CAPTURE_TO_STORAGE" && ev.seedsCount > 0) {
        const who = ev.targetPlayerStorage
          ? getPlayerUpperLabel(ev.targetPlayerStorage)
          : "CAPTURE";
        latestMsg = `Capture successful! ${who} +${ev.seedsCount} seeds`;
      } else if (ev.type === "CLAIM_BONUS_TO_STORAGE" && ev.seedsCount > 0) {
        const who = ev.targetPlayerStorage
          ? getPlayerUpperLabel(ev.targetPlayerStorage)
          : "BONUS";
        latestMsg = `Bonus claimed! ${who} +${ev.seedsCount} seeds`;
      } else if (ev.type === "NEXT_ROUND" && (ev.roundNumber ?? round) > 1) {
        latestMsg = `New round started · Round ${ev.roundNumber ?? round}`;
      }
    }

    lastSeqRef.current = highestSeq;
    if (latestMsg) {
      pushTimedNotice(latestMsg);
    }
  }, [visualEvents, round]);

  const playerText = getPlayerUpperLabel(currentPlayer);
  const isAITurn = gameMode === "ai" && currentPlayer === aiPlayer;
  let playerClass = getPlayerTurnClass(currentPlayer);
  let indicatorDotColor = getPlayerDotColor(currentPlayer);

  let statusText = isAITurn ? `${playerText}'S TURN (BOT)` : `${playerText}'S TURN`;

  if (lastActionError) {
    statusText = lastActionError;
    playerClass = "capture-prompt";
    indicatorDotColor = "var(--color-danger)";
  } else if (gamePhase === "MATCH_END") {
    statusText = "Match completed";
    playerClass = "bonus-prompt";
    indicatorDotColor = "var(--color-bonus)";
  } else if (gamePhase === "ROUND_SETTLEMENT") {
    statusText = `Round ${round} completed`;
    playerClass = "continuation-prompt";
    indicatorDotColor = "var(--color-bonus)";
  } else if (interactionState === "WAITING_FOR_CONTINUATION") {
    statusText = "Choose the highlighted pit to continue sowing.";
    playerClass = "continuation-prompt";
    indicatorDotColor = "var(--indicator-continuation, #8C6108)";
  } else if (interactionState === "WAITING_FOR_CAPTURE") {
    statusText = "Tap the highlighted pit to collect its seeds.";
    playerClass = "capture-prompt";
    indicatorDotColor = "var(--indicator-capture-light, #C85A4D)";
  } else if (isAnimating) {
    statusText = `${playerText} IS SOWING...`;
  } else if (eventNotice) {
    statusText = `${statusText} · ${eventNotice}`;
  } else if (hasClaimableBonus) {
    statusText = `${statusText} · Bonus available`;
  }

  return (
    <div
      className="game-message-bar turn-banner"
      role="status"
      aria-live="polite"
      data-testid="turn-banner"
    >
      <div className={`turn-badge ${playerClass}`} data-testid="turn-indicator" title={statusText}>
        <span
          className="turn-indicator-dot"
          style={{ background: indicatorDotColor }}
          aria-hidden="true"
        />
        <span className="turn-status-text" data-testid="turn-status-text">
          {statusText}
        </span>
      </div>

      <div className="game-message-meta">
        {hasClaimableBonus && interactionState === "WAITING_FOR_START" && !isAnimating && (
          <span
            className="bonus-hint-compact"
            data-testid="bonus-hint"
            title="Hold a glowing bonus pit to collect +4 seeds"
          >
            ✨ +4 Bonus
          </span>
        )}

        {isAnimating && visualHandSeeds > 0 && (
          <span className="hand-status-indicator" data-testid="hand-seeds-indicator">
            <span>Seeds in Hand:</span>
            <strong>{visualHandSeeds}</strong>
          </span>
        )}

        <span className="match-info-pill" data-testid="round-indicator">
          Round {round}
        </span>
      </div>
    </div>
  );
};

GameMessageBar.displayName = "GameMessageBar";
