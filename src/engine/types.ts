/**
 * Authoritative Channemane Game Types and State Models
 * Strictly follows Phase 1 & Phase 2 Specification
 */

export type Player = "PLAYER_1" | "PLAYER_2" | "PLAYER_3" | "PLAYER_4" | "PLAYER_5" | "PLAYER_6";

export type PitStatus = "OPEN" | "CLOSED";

export type GameMode = "local" | "ai";

export type AIDifficulty = "beginner" | "expert" | "master";

export type GamePhase =
  | "GAME_START"
  | "ROUND_SETUP"
  | "PLAYING"
  | "ROUND_SETTLEMENT"
  | "MATCH_END";

export type TurnPhase =
  | "PLAYER_TURN"
  | "PIT_SELECTED"
  | "SOWING"
  | "CONTINUOUS_SOWING"
  | "CAPTURE_CHECK"
  | "TURN_END";

/**
 * Pit representation (Section 15)
 */
export interface Pit {
  id: number;
  owner: Player;
  seeds: number;
  status: PitStatus;
  bonusAvailable: boolean;
}

/**
 * Player state representation (Section 15)
 */
export interface PlayerState {
  storage: number;
  roundCaptured: number;
  roundWins: number;
}

/**
 * Authoritative Game State representation
 */
export interface GameState {
  round: number;
  phase: GamePhase;
  turnPhase: TurnPhase;

  currentPlayer: Player;
  startingPlayer: Player;

  pits: Pit[];

  players: {
    player1: PlayerState;
    player2: PlayerState;
    player3?: PlayerState;
    player4?: PlayerState;
    player5?: PlayerState;
    player6?: PlayerState;
  };

  /**
   * Number of players in the match (default 2, 3, 4, 5, or 6)
   */
  playerCount?: 2 | 3 | 4 | 5 | 6;

  /**
   * List of permanently disqualified players
   */
  disqualifiedPlayers?: Player[];

  /**
   * Total seeds explicitly removed from active play upon player disqualifications
   * (e.g., 20 seeds after first elimination, 40 seeds after second elimination).
   */
  removedSeeds?: number;

  /**
   * Seeds currently held in hand during active sowing (default 0).
   * Ensures the seed conservation invariant is mathematically true
   * even during mid-sowing step execution.
   */
  seedsInHand: number;

  selectedPit: number | null;
  lastPit: number | null;

  winner: Player | null;
  roundWinner: Player | null;

  /**
   * Selected game mode (local or AI) and difficulty if playing against AI
   */
  gameMode?: GameMode;
  aiDifficulty?: AIDifficulty | null;
  /**
   * Controlled AI player identity when gameMode === "ai" (defaults to "PLAYER_2")
   */
  aiPlayer?: Player;
}

/**
 * Result wrapper for deterministic state mutations and validations
 */
export type ActionResult<T = GameState> =
  | { success: true; data: T }
  | { success: false; error: string };

/**
 * Sowing step event for replay, headless simulation, and UI animation
 */
export interface SowStep {
  pitId: number;
  seedsPlaced: number;
  resultingSeeds: number;
  bonusTriggered: boolean;
  bonusOwner: Player | null;
  seedsRemainingInHand: number;
}

/**
 * Deterministic fine-grained turn animation events for real-time visualization (Issue 6)
 */
export type TurnAnimationEvent =
  | {
      type: "PICKUP";
      pitId: number;
      seedsPickedUp: number;
    }
  | {
      type: "DROP";
      pitId: number;
      seedsPlaced: number;
      resultingSeeds: number;
      seedsRemainingInHand: number;
      bonusTriggered: boolean;
      bonusOwner: Player | null;
    }
  | {
      type: "SCOOP";
      pitId: number;
      seedsScooped: number;
    }
  | {
      type: "CAPTURE";
      capturedPitId: number;
      capturingPlayer: Player;
      seedsCaptured: number;
      newStorageTotal: number;
    };

/**
 * Type guard for Player
 */
export function isPlayer(
  value: unknown,
  allowThreePlayer = false,
  allowFourPlayer = false,
  allowFivePlayer = false,
  allowSixPlayer = false
): value is Player {
  return (
    value === "PLAYER_1" ||
    value === "PLAYER_2" ||
    (allowThreePlayer && value === "PLAYER_3") ||
    (allowFourPlayer && value === "PLAYER_4") ||
    (allowFivePlayer && value === "PLAYER_5") ||
    (allowSixPlayer && value === "PLAYER_6")
  );
}

/**
 * Type guard for PitStatus
 */
export function isPitStatus(value: unknown): value is PitStatus {
  return value === "OPEN" || value === "CLOSED";
}

/**
 * Type guard for GamePhase
 */
export function isGamePhase(value: unknown): value is GamePhase {
  return (
    typeof value === "string" &&
    [
      "GAME_START",
      "ROUND_SETUP",
      "PLAYING",
      "ROUND_SETTLEMENT",
      "MATCH_END",
    ].includes(value)
  );
}

/**
 * Type guard for TurnPhase
 */
export function isTurnPhase(value: unknown): value is TurnPhase {
  return (
    typeof value === "string" &&
    [
      "PLAYER_TURN",
      "PIT_SELECTED",
      "SOWING",
      "CONTINUOUS_SOWING",
      "CAPTURE_CHECK",
      "TURN_END",
    ].includes(value)
  );
}
