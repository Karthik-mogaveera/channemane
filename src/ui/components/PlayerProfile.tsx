/**
 * Reusable Spatial Player Profile Component (2–6 Players)
 * Displays compact player avatar, real-time authoritative storage seed count beside/above avatar,
 * player label, clear active-turn indicator (border, glow, and non-color badge), and eliminated state.
 */

import React from "react";
import type { Player } from "../../engine/types";
import type { PlayerProfileSlot } from "../config/playerLayoutConfig";

export interface PlayerProfileProps {
  player: Player;
  playerNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  storageCount: number;
  isCurrentTurn: boolean;
  isEliminated: boolean;
  isAI?: boolean;
  slot: PlayerProfileSlot;
}

export const PlayerProfile: React.FC<PlayerProfileProps> = React.memo(
  ({
    player,
    playerNumber,
    label,
    storageCount,
    isCurrentTurn,
    isEliminated,
    isAI = false,
    slot,
  }) => {
    const isActiveTurn = isCurrentTurn && !isEliminated;
    const isRightAligned = slot === "upper-right" || slot === "lower-right";
    const isVerticalSide = slot === "middle-left" || slot === "middle-right";

    const arrangementClass = isVerticalSide
      ? "arrangement-vertical"
      : isRightAligned
      ? "arrangement-right"
      : "arrangement-left";

    const turnBadgeText = isAI ? "AI TURN" : "YOUR TURN";

    const ariaLabel = [
      label,
      isEliminated ? "Eliminated" : `${storageCount} seeds in storage`,
      isActiveTurn ? "Current turn" : "",
    ]
      .filter(Boolean)
      .join(", ");

    return (
      <div
        className={[
          "player-profile",
          "player-card",
          `p${playerNumber}`,
          `slot-${slot}`,
          arrangementClass,
          isActiveTurn ? "active" : "",
          isEliminated ? "disqualified is-eliminated" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-testid={`player-card-${playerNumber}`}
        data-player={player}
        data-slot={slot}
        data-active-turn={isActiveTurn ? "true" : "false"}
        data-eliminated={isEliminated ? "true" : "false"}
        aria-current={isActiveTurn ? "true" : undefined}
        aria-label={ariaLabel}
      >
        <div className="player-profile-main">
          <div
            className={`player-avatar-box p${playerNumber}`}
            data-testid={`player-avatar-${playerNumber}`}
            aria-hidden="true"
          >
            <svg
              className="player-avatar-svg"
              viewBox="0 0 40 40"
              width="28"
              height="28"
              focusable="false"
            >
              <circle cx="20" cy="14" r="6.2" />
              <path d="M9.5 32.5c0-5.8 4.7-9.5 10.5-9.5s10.5 3.7 10.5 9.5" />
            </svg>
            {isAI && <span className="player-ai-chip">AI</span>}
          </div>

          <span
            className="player-storage-count"
            data-testid={`player-storage-${playerNumber}`}
            title={
              isEliminated
                ? `${label} eliminated (${storageCount} seeds)`
                : `${label} storage: ${storageCount}`
            }
          >
            {storageCount}
          </span>
        </div>

        <div className="player-profile-meta">
          <span
            className="player-profile-label"
            data-testid={`player-label-${playerNumber}`}
          >
            {label}
          </span>

          {isActiveTurn && (
            <span
              className="player-turn-pill"
              data-testid={`player-turn-badge-${playerNumber}`}
            >
              {turnBadgeText}
            </span>
          )}

          {isEliminated && (
            <span
              className="player-eliminated-pill"
              data-testid={`player-eliminated-${playerNumber}`}
            >
              Eliminated
            </span>
          )}
        </div>
      </div>
    );
  }
);

PlayerProfile.displayName = "PlayerProfile";
