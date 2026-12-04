/**
 * Centralized Round-Ending Detection
 * Strictly follows Phase 1 & Multiplayer Specifications
 */

import { MIN_SEEDS_FOR_ROUND_CONTINUATION } from "./constants";
import { getTotalBoardSeeds } from "./board";
import type { GameState } from "./types";

export type RoundEndReason =
  | "BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD"
  | null;

/**
 * Resolves the authoritative minimum board seed threshold required to continue a round
 * based strictly on the original configured match player count (`state.playerCount`):
 * - 2, 3, or 4 players: 4 seeds (round ends when < 4)
 * - 5 players: 5 seeds (round ends when < 5)
 * - 6 players: 6 seeds (round ends when < 6)
 *
 * Disqualifications during a match do NOT change the match's round-ending threshold.
 */
export function getRoundEndThreshold(state: GameState): number {
  switch (state.playerCount ?? 2) {
    case 5:
      return 5;
    case 6:
      return 6;
    default:
      return MIN_SEEDS_FOR_ROUND_CONTINUATION;
  }
}

/**
 * Authoritative Round-Ending Evaluator
 *
 * Ends the round only when the player's hand is empty (`seedsInHand === 0`)
 * and remaining board seeds are strictly less than `getRoundEndThreshold(state)`.
 */
export function shouldEndRound(state: GameState): boolean {
  // If seeds are actively held in hand mid-sowing, the round does not end mid-hand
  if (state.seedsInHand > 0) {
    return false;
  }

  const totalBoardSeeds = getTotalBoardSeeds(state);
  const threshold = getRoundEndThreshold(state);

  return totalBoardSeeds < threshold;
}

/**
 * Returns the specific reason why a round has ended, or null if the round should continue.
 */
export function getRoundEndReason(state: GameState): RoundEndReason {
  if (state.seedsInHand > 0) {
    return null;
  }

  const totalBoardSeeds = getTotalBoardSeeds(state);
  const threshold = getRoundEndThreshold(state);

  if (totalBoardSeeds < threshold) {
    return "BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD";
  }

  return null;
}
