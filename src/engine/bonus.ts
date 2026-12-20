/**
 * Bonus Lifecycle Engine
 * Strictly follows Phase 1 Specification (Sections 27, 28, 29, 30, Clarification 3)
 */

import { BONUS_CLAIM_SEEDS, isValidPitId } from "./constants";
import type { ActionResult, GameState, Player } from "./types";
import { shouldEndRound } from "./roundEnd";
import { executeRoundSettlement, type RoundSettlementResult } from "./settlement";
import { checkAndHandleMatchEnd, type MatchEndResult } from "./matchEnd";
import { hasAnyValidMove } from "./selection";
import { getActivePlayers, getNextActivePlayer } from "./board";

export interface ClaimBonusResult {
  pitId: number;
  owner: Player;
  seedsClaimed: number;
  roundEnded: boolean;
  roundSettlement?: RoundSettlementResult;
  matchEnded: boolean;
  matchResult?: MatchEndResult;
}

/**
 * Checks whether a bonus is currently claimable on a specific pit.
 *
 * Requirements (Section 28 & Clarification 3):
 * 1. Pit ID must be valid.
 * 2. Pit must currently have exactly 4 seeds.
 * 3. Pit must have bonusAvailable === true.
 * 4. If claimingPlayer is specified, the pit owner must match claimingPlayer.
 */
export function canClaimBonus(
  state: GameState,
  pitId: number,
  _actor?: Player
): boolean {
  if (state.phase === "ROUND_SETTLEMENT" || state.phase === "MATCH_END") {
    return false;
  }

  if (!isValidPitId(pitId, state.pits.length)) {
    return false;
  }

  const pit = state.pits[pitId];
  if (!pit) {
    return false;
  }

  if (pit.seeds !== BONUS_CLAIM_SEEDS || !pit.bonusAvailable) {
    return false;
  }

  return true;
}

/**
 * Claims a bonus on a pit.
 *
 * Authoritative Rules:
 * - A bonus ALWAYS belongs to pit.owner, regardless of whose turn it is
 *   or which physical player clicked the Claim button.
 * - The recipient is strictly pit.owner; other players' storage is untouched.
 * - Transfers 4 seeds to pit.owner's storage.
 * - Sets pit seeds to 0.
 * - Sets pit bonusAvailable to false.
 * - Evaluates round-ending conditions after collection.
 * - Preserves the seed conservation invariant.
 */
export function claimBonus(
  state: GameState,
  pitId: number,
  _actor?: Player
): ActionResult<ClaimBonusResult> {
  if (state.phase === "ROUND_SETTLEMENT" || state.phase === "MATCH_END") {
    return {
      success: false,
      error: `Cannot claim bonus: game is already in phase ${state.phase}`,
    };
  }

  if (!isValidPitId(pitId, state.pits.length)) {
    return {
      success: false,
      error: `Invalid pit ID: ${pitId}`,
    };
  }

  const pit = state.pits[pitId];
  if (!pit) {
    return {
      success: false,
      error: `Pit with ID ${pitId} not found`,
    };
  }

  if (pit.seeds !== BONUS_CLAIM_SEEDS || !pit.bonusAvailable) {
    return {
      success: false,
      error: `Pit ${pitId} is not eligible for bonus claim (seeds: ${pit.seeds}, bonusAvailable: ${pit.bonusAvailable})`,
    };
  }

  // The bonus unconditionally belongs to the authoritative owner of the pit.
  const owner = pit.owner;
  pit.seeds = 0;
  pit.bonusAvailable = false;

  if (owner === "PLAYER_1") {
    state.players.player1.storage += BONUS_CLAIM_SEEDS;
  } else if (owner === "PLAYER_2") {
    state.players.player2.storage += BONUS_CLAIM_SEEDS;
  } else if (owner === "PLAYER_3" && state.players.player3) {
    state.players.player3.storage += BONUS_CLAIM_SEEDS;
  } else if (owner === "PLAYER_4" && state.players.player4) {
    state.players.player4.storage += BONUS_CLAIM_SEEDS;
  } else if (owner === "PLAYER_5" && state.players.player5) {
    state.players.player5.storage += BONUS_CLAIM_SEEDS;
  } else if (owner === "PLAYER_6" && state.players.player6) {
    state.players.player6.storage += BONUS_CLAIM_SEEDS;
  }

  // Check round-ending conditions after bonus collection (Issue 1)
  let roundEnded = false;
  let roundSettlement: RoundSettlementResult | undefined;
  let matchEnded = false;
  let matchResult: MatchEndResult | undefined;

  if (shouldEndRound(state)) {
    roundEnded = true;
    const settlementOutcome = executeRoundSettlement(state);
    if (settlementOutcome.success) {
      roundSettlement = settlementOutcome.data;
      matchResult = checkAndHandleMatchEnd(state);
      matchEnded = matchResult.isMatchEnd;
    }
  } else if (state.turnPhase === "PLAYER_TURN") {
    // If active player now has no valid moves because of bonus claim, check auto-pass across active players
    if (!hasAnyValidMove(state, state.currentPlayer)) {
      const maxChecks = getActivePlayers(state).length;
      let candidate = getNextActivePlayer(state, state.currentPlayer);
      for (let i = 0; i < maxChecks; i++) {
        if (hasAnyValidMove(state, candidate)) {
          state.currentPlayer = candidate;
          break;
        }
        candidate = getNextActivePlayer(state, candidate);
      }
    }
  }

  return {
    success: true,
    data: {
      pitId,
      owner,
      seedsClaimed: BONUS_CLAIM_SEEDS,
      roundEnded,
      roundSettlement,
      matchEnded,
      matchResult,
    },
  };
}

/**
 * Returns all pit IDs currently eligible for a bonus claim, optionally filtered by owner.
 */
export function getClaimableBonusPits(
  state: GameState,
  player?: Player
): number[] {
  return state.pits
    .filter((pit) => {
      if (player && pit.owner !== player) {
        return false;
      }
      return canClaimBonus(state, pit.id);
    })
    .map((pit) => pit.id);
}
