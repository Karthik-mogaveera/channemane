/**
 * Authoritative Spatial Player Layout Configuration (2–6 Players)
 * Maps each supported match player count to screen layout slots matching
 * the spatial reference layouts while deriving names, storage counts,
 * turns, and eliminations strictly from GameState.
 */

import type { GameState, Player, PlayerState } from "../../engine/types";

export type SupportedPlayerCount = 2 | 3 | 4 | 5 | 6;

export type PlayerProfileSlot =
  | "upper-left"
  | "upper-right"
  | "middle-left"
  | "middle-right"
  | "lower-left"
  | "lower-right";

export interface PlayerSlotAssignment {
  player: Player;
  playerNumber: 1 | 2 | 3 | 4 | 5 | 6;
  slot: PlayerProfileSlot;
}

export const PLAYER_LAYOUT_CONFIG: Record<
  SupportedPlayerCount,
  readonly PlayerSlotAssignment[]
> = {
  2: [
    { player: "PLAYER_1", playerNumber: 1, slot: "upper-left" },
    { player: "PLAYER_2", playerNumber: 2, slot: "lower-right" },
  ],
  3: [
    { player: "PLAYER_1", playerNumber: 1, slot: "upper-left" },
    { player: "PLAYER_2", playerNumber: 2, slot: "upper-right" },
    { player: "PLAYER_3", playerNumber: 3, slot: "lower-right" },
  ],
  4: [
    { player: "PLAYER_1", playerNumber: 1, slot: "upper-left" },
    { player: "PLAYER_2", playerNumber: 2, slot: "upper-right" },
    { player: "PLAYER_4", playerNumber: 4, slot: "lower-left" },
    { player: "PLAYER_3", playerNumber: 3, slot: "lower-right" },
  ],
  5: [
    { player: "PLAYER_1", playerNumber: 1, slot: "upper-left" },
    { player: "PLAYER_2", playerNumber: 2, slot: "upper-right" },
    { player: "PLAYER_3", playerNumber: 3, slot: "middle-right" },
    { player: "PLAYER_4", playerNumber: 4, slot: "lower-left" },
    { player: "PLAYER_5", playerNumber: 5, slot: "lower-right" },
  ],
  6: [
    { player: "PLAYER_1", playerNumber: 1, slot: "upper-left" },
    { player: "PLAYER_2", playerNumber: 2, slot: "upper-right" },
    { player: "PLAYER_4", playerNumber: 4, slot: "middle-left" },
    { player: "PLAYER_3", playerNumber: 3, slot: "middle-right" },
    { player: "PLAYER_5", playerNumber: 5, slot: "lower-left" },
    { player: "PLAYER_6", playerNumber: 6, slot: "lower-right" },
  ],
};

export function resolveSupportedPlayerCount(gameState: GameState): SupportedPlayerCount {
  const count = gameState.playerCount;
  if (count === 6 || count === 5 || count === 4 || count === 3 || count === 2) {
    return count;
  }
  const pitCount = gameState.pits.length;
  if (pitCount === 24) return 6;
  if (pitCount === 20) return 5;
  if (pitCount === 16) return 4;
  if (pitCount === 15) return 3;
  return 2;
}

export function getPlayerStateEntry(
  gameState: GameState,
  player: Player
): PlayerState | undefined {
  switch (player) {
    case "PLAYER_1":
      return gameState.players.player1;
    case "PLAYER_2":
      return gameState.players.player2;
    case "PLAYER_3":
      return gameState.players.player3;
    case "PLAYER_4":
      return gameState.players.player4;
    case "PLAYER_5":
      return gameState.players.player5;
    case "PLAYER_6":
      return gameState.players.player6;
  }
}

export function formatPlayerDisplayName(player: Player, isAI = false): string {
  const num = player.replace("PLAYER_", "");
  return isAI ? `Player ${num} (Bot)` : `Player ${num}`;
}

export function hasSideRailProfiles(playerCount: SupportedPlayerCount): boolean {
  return playerCount === 5 || playerCount === 6;
}
