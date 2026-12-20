/**
 * Board Initialization and Invariant Utilities
 * Strictly follows Phase 1 & Phase 2 Specification
 */

import {
  TOTAL_PITS,
  TOTAL_SEEDS,
  INITIAL_SEEDS_PER_PIT,
  getPitOwner,
  THREE_PLAYER_TOTAL_PITS,
  THREE_PLAYER_TOTAL_SEEDS,
  THREE_PLAYER_RECOVERY_SEEDS,
  FOUR_PLAYER_TOTAL_PITS,
  FOUR_PLAYER_TOTAL_SEEDS,
  FIVE_PLAYER_TOTAL_PITS,
  FIVE_PLAYER_TOTAL_SEEDS,
  SIX_PLAYER_TOTAL_PITS,
  SIX_PLAYER_TOTAL_SEEDS,
} from "./constants";
import type { GameState, Pit, Player, GameMode, AIDifficulty } from "./types";

/**
 * Creates the initial game state for Round 1.
 * For 2-player: all 14 pits are OPEN with 5 seeds each (70 total seeds).
 * For 3-player: all 15 pits are OPEN with 5 seeds each (75 total seeds).
 * For 4-player: all 16 pits are OPEN with 5 seeds each (80 total seeds).
 * For 5-player: all 20 pits are OPEN with 5 seeds each (100 total seeds).
 * For 6-player: all 24 pits are OPEN with 5 seeds each (120 total seeds).
 */
export function createInitialGame(
  startingPlayer: Player = "PLAYER_1",
  gameMode: GameMode = "local",
  aiDifficulty: AIDifficulty | null = null,
  aiPlayer: Player = "PLAYER_2",
  playerCount: 2 | 3 | 4 | 5 | 6 = 2
): GameState {
  const effectivePlayerCount: 2 | 3 | 4 | 5 | 6 = gameMode === "ai" ? 2 : playerCount;
  const isSixPlayer = effectivePlayerCount === 6;
  const isFivePlayer = effectivePlayerCount === 5;
  const isFourPlayer = effectivePlayerCount === 4;
  const isThreePlayer = effectivePlayerCount === 3;
  const pitCount = isSixPlayer
    ? SIX_PLAYER_TOTAL_PITS
    : isFivePlayer
    ? FIVE_PLAYER_TOTAL_PITS
    : isFourPlayer
    ? FOUR_PLAYER_TOTAL_PITS
    : isThreePlayer
    ? THREE_PLAYER_TOTAL_PITS
    : TOTAL_PITS;
  const pits: Pit[] = [];

  for (let i = 0; i < pitCount; i++) {
    const owner = getPitOwner(i, pitCount);
    if (!owner) {
      throw new Error(`Invalid pit index ${i}`);
    }
    pits.push({
      id: i,
      owner,
      seeds: INITIAL_SEEDS_PER_PIT,
      status: "OPEN",
      bonusAvailable: false,
    });
  }

  return {
    round: 1,
    phase: "PLAYING",
    turnPhase: "PLAYER_TURN",
    currentPlayer: startingPlayer,
    startingPlayer,
    pits,
    players: {
      player1: {
        storage: 0,
        roundCaptured: 0,
        roundWins: 0,
      },
      player2: {
        storage: 0,
        roundCaptured: 0,
        roundWins: 0,
      },
      ...(isThreePlayer || isFourPlayer || isFivePlayer || isSixPlayer
        ? {
            player3: {
              storage: 0,
              roundCaptured: 0,
              roundWins: 0,
            },
          }
        : {}),
      ...(isFourPlayer || isFivePlayer || isSixPlayer
        ? {
            player4: {
              storage: 0,
              roundCaptured: 0,
              roundWins: 0,
            },
          }
        : {}),
      ...(isFivePlayer || isSixPlayer
        ? {
            player5: {
              storage: 0,
              roundCaptured: 0,
              roundWins: 0,
            },
          }
        : {}),
      ...(isSixPlayer
        ? {
            player6: {
              storage: 0,
              roundCaptured: 0,
              roundWins: 0,
            },
          }
        : {}),
    },
    playerCount: effectivePlayerCount,
    disqualifiedPlayers: isThreePlayer || isFourPlayer || isFivePlayer || isSixPlayer ? [] : undefined,
    removedSeeds: isFourPlayer || isFivePlayer || isSixPlayer ? 0 : undefined,
    seedsInHand: 0,
    selectedPit: null,
    lastPit: null,
    winner: null,
    roundWinner: null,
    gameMode,
    aiDifficulty,
    aiPlayer: gameMode === "ai" ? aiPlayer : undefined,
  };
}

/**
 * Calculates total seeds across all pits on the board.
 */
export function getTotalBoardSeeds(state: GameState): number {
  return state.pits.reduce((sum, pit) => sum + pit.seeds, 0);
}

/**
 * Calculates total seeds on a specific player's side of the board.
 */
export function getPlayerSideSeeds(state: GameState, player: Player): number {
  return state.pits
    .filter((pit) => pit.owner === player)
    .reduce((sum, pit) => sum + pit.seeds, 0);
}

/**
 * Calculates the grand total of all seeds currently in active play:
 * sum(all pit seeds) + Player 1 storage + Player 2 storage + (Player 3 storage) + (Player 4 storage) + seedsInHand
 */
export function getTotalSeeds(state: GameState): number {
  const boardSeeds = getTotalBoardSeeds(state);
  return (
    boardSeeds +
    state.players.player1.storage +
    state.players.player2.storage +
    (state.players.player3?.storage ?? 0) +
    (state.players.player4?.storage ?? 0) +
    (state.players.player5?.storage ?? 0) +
    (state.players.player6?.storage ?? 0) +
    (state.seedsInHand ?? 0)
  );
}

/**
 * Verifies whether the mandatory seed conservation invariant is currently satisfied.
 * - 2-player: exactly 70 seeds.
 * - 3-player normal: exactly 75 seeds.
 * - 3-player recovery (after 1 disqualification): exactly 50 seeds.
 * - 4-player: active seeds + explicitly removed seeds === 80 seeds.
 * - 5-player: active seeds + explicitly removed seeds === 100 seeds.
 * - 6-player: active seeds + explicitly removed seeds === 120 seeds.
 */
export function verifySeedConservation(state: GameState): boolean {
  if (state.playerCount === 6) {
    return getTotalSeeds(state) + (state.removedSeeds ?? 0) === SIX_PLAYER_TOTAL_SEEDS;
  }
  if (state.playerCount === 5) {
    return getTotalSeeds(state) + (state.removedSeeds ?? 0) === FIVE_PLAYER_TOTAL_SEEDS;
  }
  if (state.playerCount === 4) {
    return getTotalSeeds(state) + (state.removedSeeds ?? 0) === FOUR_PLAYER_TOTAL_SEEDS;
  }
  if (state.playerCount === 3) {
    if (state.removedSeeds !== undefined) {
      return getTotalSeeds(state) + state.removedSeeds === THREE_PLAYER_TOTAL_SEEDS;
    }
    const expected =
      state.disqualifiedPlayers && state.disqualifiedPlayers.length === 1
        ? THREE_PLAYER_RECOVERY_SEEDS
        : THREE_PLAYER_TOTAL_SEEDS;
    return getTotalSeeds(state) === expected;
  }
  return getTotalSeeds(state) === TOTAL_SEEDS;
}

/**
 * Creates a deep copy of the game state to ensure pure, immutable state transitions.
 */
export function cloneGameState(state: GameState): GameState {
  return {
    ...state,
    pits: state.pits.map((pit) => ({ ...pit })),
    players: {
      player1: { ...state.players.player1 },
      player2: { ...state.players.player2 },
      ...(state.players.player3
        ? { player3: { ...state.players.player3 } }
        : {}),
      ...(state.players.player4
        ? { player4: { ...state.players.player4 } }
        : {}),
      ...(state.players.player5
        ? { player5: { ...state.players.player5 } }
        : {}),
      ...(state.players.player6
        ? { player6: { ...state.players.player6 } }
        : {}),
    },
    disqualifiedPlayers: state.disqualifiedPlayers
      ? [...state.disqualifiedPlayers]
      : undefined,
    removedSeeds: state.removedSeeds,
  };
}

/**
 * Returns list of active (non-disqualified) players in turn order.
 */
export function getActivePlayers(state: GameState): Player[] {
  const all: Player[] =
    state.playerCount === 6
      ? ["PLAYER_1", "PLAYER_2", "PLAYER_3", "PLAYER_4", "PLAYER_5", "PLAYER_6"]
      : state.playerCount === 5
      ? ["PLAYER_1", "PLAYER_2", "PLAYER_3", "PLAYER_4", "PLAYER_5"]
      : state.playerCount === 4
      ? ["PLAYER_1", "PLAYER_2", "PLAYER_3", "PLAYER_4"]
      : state.playerCount === 3
      ? ["PLAYER_1", "PLAYER_2", "PLAYER_3"]
      : ["PLAYER_1", "PLAYER_2"];
  const disqualified = state.disqualifiedPlayers ?? [];
  return all.filter((p) => !disqualified.includes(p));
}

export function getPlayerStorage(state: GameState, player: Player): number {
  if (player === "PLAYER_1") return state.players.player1.storage;
  if (player === "PLAYER_2") return state.players.player2.storage;
  if (player === "PLAYER_3") return state.players.player3?.storage ?? 0;
  if (player === "PLAYER_4") return state.players.player4?.storage ?? 0;
  if (player === "PLAYER_5") return state.players.player5?.storage ?? 0;
  return state.players.player6?.storage ?? 0;
}

/**
 * Returns the next active player in circular turn order skipping disqualified players.
 */
export function getNextActivePlayer(
  state: GameState,
  fromPlayer: Player = state.currentPlayer
): Player {
  const active = getActivePlayers(state);
  if (active.length === 0) return fromPlayer;
  const idx = active.indexOf(fromPlayer);
  if (idx === -1) return active[0];
  return active[(idx + 1) % active.length];
}
