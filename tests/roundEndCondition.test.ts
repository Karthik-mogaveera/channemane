import { describe, it, expect } from "vitest";
import {
  shouldEndRound,
  getRoundEndReason,
  getRoundEndThreshold,
} from "../src/engine/roundEnd";
import {
  createInitialGame,
  getTotalBoardSeeds,
  getPlayerSideSeeds,
  verifySeedConservation,
} from "../src/engine/board";
import { executeRoundSettlement } from "../src/engine/settlement";
import { claimBonus } from "../src/engine/bonus";
import { playTurn } from "../src/engine/game";
import { ChannemaneGame } from "../src/engine/simulation";
import type { GameState } from "../src/engine/types";

/**
 * Helper to construct a valid GameState with precise seed distributions
 * and storages adjusted to satisfy the mandatory 70-seed conservation invariant.
 */
function createGameStateWithSeeds(
  p1SideSeeds: number,
  p2SideSeeds: number,
  options?: {
    currentPlayer?: "PLAYER_1" | "PLAYER_2";
    p1PitsDistribution?: number[];
    p2PitsDistribution?: number[];
    p1Storage?: number;
    p2Storage?: number;
  }
): GameState {
  const game = createInitialGame(options?.currentPlayer ?? "PLAYER_1");
  game.currentPlayer = options?.currentPlayer ?? "PLAYER_1";

  // Distribute P1 seeds across pits 0..6
  if (options?.p1PitsDistribution && options.p1PitsDistribution.length === 7) {
    for (let i = 0; i < 7; i++) {
      game.pits[i].seeds = options.p1PitsDistribution[i];
    }
  } else {
    // Default distribution: place seeds in starting pits
    for (let i = 0; i < 7; i++) {
      game.pits[i].seeds = 0;
    }
    if (p1SideSeeds > 0) {
      // spread across first few pits
      let remaining = p1SideSeeds;
      let pitIdx = 0;
      while (remaining > 0) {
        game.pits[pitIdx].seeds += 1;
        remaining--;
        pitIdx = (pitIdx + 1) % 7;
      }
    }
  }

  // Distribute P2 seeds across pits 7..13
  if (options?.p2PitsDistribution && options.p2PitsDistribution.length === 7) {
    for (let i = 0; i < 7; i++) {
      game.pits[7 + i].seeds = options.p2PitsDistribution[i];
    }
  } else {
    for (let i = 7; i < 14; i++) {
      game.pits[i].seeds = 0;
    }
    if (p2SideSeeds > 0) {
      let remaining = p2SideSeeds;
      let pitIdx = 7;
      while (remaining > 0) {
        game.pits[pitIdx].seeds += 1;
        remaining--;
        pitIdx = 7 + ((pitIdx - 7 + 1) % 7);
      }
    }
  }

  // Adjust storage to ensure sum(pits) + storage1 + storage2 = 70
  const boardSeeds = p1SideSeeds + p2SideSeeds;
  const storageTotalNeeded = 70 - boardSeeds;

  if (options?.p1Storage !== undefined && options?.p2Storage !== undefined) {
    game.players.player1.storage = options.p1Storage;
    game.players.player2.storage = options.p2Storage;
  } else if (options?.p1Storage !== undefined) {
    game.players.player1.storage = options.p1Storage;
    game.players.player2.storage = storageTotalNeeded - options.p1Storage;
  } else {
    const half = Math.floor(storageTotalNeeded / 2);
    game.players.player1.storage = half;
    game.players.player2.storage = storageTotalNeeded - half;
  }

  return game;
}

describe("Authoritative Round-Ending Rule: totalBoardSeeds < 4", () => {
  describe("Mandatory 10-Scenario Test Matrix", () => {
    // Test 1: P1 side = 0, P2 side = 3, Total = 3 -> Round ends
    it("Test 1: Player 1 = 0, Player 2 = 3, Total = 3 -> Round ends", () => {
      const state = createGameStateWithSeeds(0, 3);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(0);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(3);
      expect(getTotalBoardSeeds(state)).toBe(3);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 2: P1 side = 1, P2 side = 2, Total = 3 -> Round ends
    it("Test 2: Player 1 = 1, Player 2 = 2, Total = 3 -> Round ends", () => {
      const state = createGameStateWithSeeds(1, 2);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(1);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(2);
      expect(getTotalBoardSeeds(state)).toBe(3);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 3: P1 side = 2, P2 side = 1, Total = 3 -> Round ends
    it("Test 3: Player 1 = 2, Player 2 = 1, Total = 3 -> Round ends", () => {
      const state = createGameStateWithSeeds(2, 1);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(2);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(1);
      expect(getTotalBoardSeeds(state)).toBe(3);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 4: P1 side = 3, P2 side = 0, Total = 3 -> Round ends
    it("Test 4: Player 1 = 3, Player 2 = 0, Total = 3 -> Round ends", () => {
      const state = createGameStateWithSeeds(3, 0);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(3);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(0);
      expect(getTotalBoardSeeds(state)).toBe(3);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 5: P1 side = 0, P2 side = 2, Total = 2 -> Round ends
    it("Test 5: Player 1 = 0, Player 2 = 2, Total = 2 -> Round ends", () => {
      const state = createGameStateWithSeeds(0, 2);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(0);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(2);
      expect(getTotalBoardSeeds(state)).toBe(2);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 6: P1 side = 1, P2 side = 1, Total = 2 -> Round ends
    it("Test 6: Player 1 = 1, Player 2 = 1, Total = 2 -> Round ends", () => {
      const state = createGameStateWithSeeds(1, 1);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(1);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(1);
      expect(getTotalBoardSeeds(state)).toBe(2);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 7: P1 side = 2, P2 side = 0, Total = 2 -> Round ends
    it("Test 7: Player 1 = 2, Player 2 = 0, Total = 2 -> Round ends", () => {
      const state = createGameStateWithSeeds(2, 0);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(2);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(0);
      expect(getTotalBoardSeeds(state)).toBe(2);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 8: P1 side = 1, P2 side = 0, Total = 1 -> Round ends
    it("Test 8: Player 1 = 1, Player 2 = 0, Total = 1 -> Round ends", () => {
      const state = createGameStateWithSeeds(1, 0);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(1);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(0);
      expect(getTotalBoardSeeds(state)).toBe(1);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 9: P1 side = 0, P2 side = 1, Total = 1 -> Round ends
    it("Test 9: Player 1 = 0, Player 2 = 1, Total = 1 -> Round ends", () => {
      const state = createGameStateWithSeeds(0, 1);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(0);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(1);
      expect(getTotalBoardSeeds(state)).toBe(1);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });

    // Test 10: P1 side = 0, P2 side = 0, Total = 0 -> Round ends
    it("Test 10: Player 1 = 0, Player 2 = 0, Total = 0 -> Round ends", () => {
      const state = createGameStateWithSeeds(0, 0);
      expect(getPlayerSideSeeds(state, "PLAYER_1")).toBe(0);
      expect(getPlayerSideSeeds(state, "PLAYER_2")).toBe(0);
      expect(getTotalBoardSeeds(state)).toBe(0);
      expect(verifySeedConservation(state)).toBe(true);

      expect(shouldEndRound(state)).toBe(true);
      expect(getRoundEndReason(state)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
    });
  });

  describe("Boundary Tests (totalBoardSeeds >= 4)", () => {
    // Total board seeds = 4: condition alone must NOT end the round
    it("Boundary Test: totalBoardSeeds = 4 (2 on P1, 2 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(2, 2);
      expect(getTotalBoardSeeds(state)).toBe(4);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 4 (4 on P1, 0 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(4, 0);
      expect(getTotalBoardSeeds(state)).toBe(4);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 4 (0 on P1, 4 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(0, 4);
      expect(getTotalBoardSeeds(state)).toBe(4);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 4 (1 on P1, 3 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(1, 3);
      expect(getTotalBoardSeeds(state)).toBe(4);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 4 (3 on P1, 1 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(3, 1);
      expect(getTotalBoardSeeds(state)).toBe(4);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    // Total board seeds = 5: condition alone must NOT end the round
    it("Boundary Test: totalBoardSeeds = 5 (3 on P1, 2 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(3, 2);
      expect(getTotalBoardSeeds(state)).toBe(5);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 5 (5 on P1, 0 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(5, 0);
      expect(getTotalBoardSeeds(state)).toBe(5);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });

    it("Boundary Test: totalBoardSeeds = 5 (0 on P1, 5 on P2) must NOT end round", () => {
      const state = createGameStateWithSeeds(0, 5);
      expect(getTotalBoardSeeds(state)).toBe(5);
      expect(shouldEndRound(state)).toBe(false);
      expect(getRoundEndReason(state)).toBeNull();
    });
  });

  describe("Rule Invariants Verification", () => {
    it("does not depend on currentPlayer", () => {
      const stateP1Turn = createGameStateWithSeeds(1, 2, { currentPlayer: "PLAYER_1" });
      const stateP2Turn = createGameStateWithSeeds(1, 2, { currentPlayer: "PLAYER_2" });

      expect(shouldEndRound(stateP1Turn)).toBe(true);
      expect(shouldEndRound(stateP2Turn)).toBe(true);

      const stateP1Turn4 = createGameStateWithSeeds(2, 2, { currentPlayer: "PLAYER_1" });
      const stateP2Turn4 = createGameStateWithSeeds(2, 2, { currentPlayer: "PLAYER_2" });

      expect(shouldEndRound(stateP1Turn4)).toBe(false);
      expect(shouldEndRound(stateP2Turn4)).toBe(false);
    });

    it("does not depend on specific pit distribution (single pit vs distributed)", () => {
      // 3 seeds all in pit P0
      const singlePit = createGameStateWithSeeds(3, 0, {
        p1PitsDistribution: [3, 0, 0, 0, 0, 0, 0],
      });
      // 3 seeds distributed across P0, P2, P5
      const distributed = createGameStateWithSeeds(3, 0, {
        p1PitsDistribution: [1, 0, 1, 0, 0, 1, 0],
      });

      expect(shouldEndRound(singlePit)).toBe(true);
      expect(shouldEndRound(distributed)).toBe(true);
    });

    it("does not prematurely end round while seeds are in hand mid-sowing", () => {
      const state = createGameStateWithSeeds(1, 1);
      state.seedsInHand = 5; // player is actively holding and dropping seeds

      expect(shouldEndRound(state)).toBe(false);
    });
  });

  describe("Round Settlement and Seed Conservation (70 seeds)", () => {
    it("settles remaining seeds correctly, clears board, and preserves 70-seed invariant", () => {
      // Setup state with 1 seed on P1 side (P2 has 1), 2 seeds on P2 side (P9 has 2)
      // Storage: P1 has 33, P2 has 34 -> total = 1 + 2 + 33 + 34 = 70
      const state = createGameStateWithSeeds(1, 2, {
        p1PitsDistribution: [0, 0, 1, 0, 0, 0, 0],
        p2PitsDistribution: [0, 0, 2, 0, 0, 0, 0],
        p1Storage: 33,
        p2Storage: 34,
      });

      expect(shouldEndRound(state)).toBe(true);

      const settlementRes = executeRoundSettlement(state);
      expect(settlementRes.success).toBe(true);

      // Remaining seeds transferred to owners:
      // P1 gets 1 seed -> 33 + 1 = 34
      // P2 gets 2 seeds -> 34 + 2 = 36
      expect(state.players.player1.storage).toBe(34);
      expect(state.players.player2.storage).toBe(36);
      expect(state.roundWinner).toBe("PLAYER_2");

      // Board is completely cleared
      expect(getTotalBoardSeeds(state)).toBe(0);
      for (const pit of state.pits) {
        expect(pit.seeds).toBe(0);
        expect(pit.bonusAvailable).toBe(false);
      }

      // Seed conservation preserved: 34 + 36 = 70
      expect(verifySeedConservation(state)).toBe(true);
      expect(state.phase).toBe("ROUND_SETTLEMENT");
    });
  });

  describe("Integration with Turn and Simulation Engine", () => {
    it("triggers round ending and settlement during playTurn when totalBoardSeeds drops below 4", () => {
      // Construct a state where P0 has 1 seed, next pit P1 is empty,
      // opposite pit P12 has 2 seeds.
      // Sowing from P0 drops 1 seed into P1 (which had 0, now has 1).
      // Hand is empty. Next pit is P2 (which has 0).
      // Capture occurs! P12 has 2 seeds captured by Player 1.
      // Board seeds initially: P0=1, P12=2 -> total 3.
      // P1 captures P1 (1 seed) and P12 (2 seeds) -> 3 seeds captured.
      // Board seeds becomes 0 < 4 -> round ends automatically.
      const state = createInitialGame("PLAYER_1");
      for (let i = 0; i < 14; i++) {
        state.pits[i].seeds = 0;
      }
      state.pits[0].seeds = 1;
      state.pits[12].seeds = 2; // opposite of P1
      state.players.player1.storage = 32;
      state.players.player2.storage = 35; // 1 + 2 + 32 + 35 = 70

      const result = playTurn(state, 0);
      expect(result.success).toBe(true);
      if (!result.success) throw new Error("Turn failed");
      expect(result.data.roundEnded).toBe(true);
      expect(result.data.roundSettlement).toBeDefined();
      expect(state.phase).toBe("ROUND_SETTLEMENT");
      expect(verifySeedConservation(state)).toBe(true);
    });

    it("triggers round ending and settlement via ChannemaneGame", () => {
      const state = createInitialGame("PLAYER_1");
      for (let i = 0; i < 14; i++) {
        state.pits[i].seeds = 0;
      }
      state.pits[0].seeds = 1;
      state.pits[12].seeds = 2;
      state.players.player1.storage = 32;
      state.players.player2.storage = 35;

      const game = new ChannemaneGame("PLAYER_1", state);

      const turnResult = game.selectPit(0);
      expect(turnResult.success).toBe(true);
      if (!turnResult.success) throw new Error("Turn failed");
      expect(turnResult.data.roundEnded).toBe(true);
      expect(game.isRoundOver()).toBe(true);
      expect(verifySeedConservation(game.getState())).toBe(true);
    });
  });

  describe("Player-Count-Specific Round-End Thresholds (2P–6P)", () => {
    const createBoardWithSeeds = (
      playerCount: 2 | 3 | 4 | 5 | 6,
      boardSeeds: number,
      seedsInHand: number = 0
    ): GameState => {
      const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", playerCount);
      for (const pit of state.pits) {
        pit.seeds = 0;
        pit.status = "OPEN";
        pit.bonusAvailable = false;
      }
      for (let i = 0; i < boardSeeds; i++) {
        state.pits[i % state.pits.length]!.seeds += 1;
      }
      state.seedsInHand = seedsInHand;
      assignConservedStorages(state);
      return state;
    };

    const assignConservedStorages = (state: GameState): void => {
      const totalExpected =
        state.playerCount === 6
          ? 120
          : state.playerCount === 5
          ? 100
          : state.playerCount === 4
          ? 80
          : state.playerCount === 3
          ? 75
          : 70;
      const remaining = totalExpected - getTotalBoardSeeds(state) - (state.seedsInHand ?? 0);
      const keys = Object.keys(state.players) as Array<keyof typeof state.players>;
      const activeKeys = keys.filter((k) => Boolean(state.players[k]));
      const perPlayer = Math.floor(remaining / activeKeys.length);
      const extra = remaining - perPlayer * activeKeys.length;
      activeKeys.forEach((key, idx) => {
        const entry = state.players[key];
        if (entry) {
          entry.storage = perPlayer + (idx === 0 ? extra : 0);
          entry.roundCaptured = entry.storage;
        }
      });
    };

    it("resolves mode-specific thresholds via getRoundEndThreshold across 2P–6P", () => {
      expect(getRoundEndThreshold(createBoardWithSeeds(2, 10))).toBe(4);
      expect(getRoundEndThreshold(createBoardWithSeeds(3, 10))).toBe(4);
      expect(getRoundEndThreshold(createBoardWithSeeds(4, 10))).toBe(4);
      expect(getRoundEndThreshold(createBoardWithSeeds(5, 10))).toBe(5);
      expect(getRoundEndThreshold(createBoardWithSeeds(6, 10))).toBe(6);

      const disqualified5P = createBoardWithSeeds(5, 10);
      disqualified5P.disqualifiedPlayers = ["PLAYER_3", "PLAYER_4", "PLAYER_5"];
      expect(getRoundEndThreshold(disqualified5P)).toBe(5);

      const disqualified6P = createBoardWithSeeds(6, 10);
      disqualified6P.disqualifiedPlayers = ["PLAYER_2", "PLAYER_4", "PLAYER_5", "PLAYER_6"];
      expect(getRoundEndThreshold(disqualified6P)).toBe(6);
    });

    it("enforces < 4 threshold strictly for 2, 3, and 4 players (continues at 4, ends at 3 and 0)", () => {
      for (const playerCount of [2, 3, 4] as const) {
        const atFour = createBoardWithSeeds(playerCount, 4);
        expect(shouldEndRound(atFour)).toBe(false);
        expect(getRoundEndReason(atFour)).toBeNull();

        const atThree = createBoardWithSeeds(playerCount, 3);
        expect(shouldEndRound(atThree)).toBe(true);
        expect(getRoundEndReason(atThree)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");

        const atZero = createBoardWithSeeds(playerCount, 0);
        expect(shouldEndRound(atZero)).toBe(true);
        expect(getRoundEndReason(atZero)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");

        const inHandProtected = createBoardWithSeeds(playerCount, 3, 2);
        expect(shouldEndRound(inHandProtected)).toBe(false);
        expect(getRoundEndReason(inHandProtected)).toBeNull();
      }
    });

    it("enforces < 5 threshold strictly for 5-player matches (continues at 6 and 5, ends at 4, 3, and 0)", () => {
      expect(shouldEndRound(createBoardWithSeeds(5, 6))).toBe(false);
      expect(getRoundEndReason(createBoardWithSeeds(5, 6))).toBeNull();

      expect(shouldEndRound(createBoardWithSeeds(5, 5))).toBe(false);
      expect(getRoundEndReason(createBoardWithSeeds(5, 5))).toBeNull();

      for (const count of [4, 3, 0]) {
        const below = createBoardWithSeeds(5, count);
        expect(shouldEndRound(below)).toBe(true);
        expect(getRoundEndReason(below)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
      }

      const inHandProtected = createBoardWithSeeds(5, 4, 1);
      expect(shouldEndRound(inHandProtected)).toBe(false);
      expect(getRoundEndReason(inHandProtected)).toBeNull();
    });

    it("enforces < 6 threshold strictly for 6-player matches (continues at 7 and 6, ends at 5, 4, 3, and 0)", () => {
      expect(shouldEndRound(createBoardWithSeeds(6, 7))).toBe(false);
      expect(getRoundEndReason(createBoardWithSeeds(6, 7))).toBeNull();

      expect(shouldEndRound(createBoardWithSeeds(6, 6))).toBe(false);
      expect(getRoundEndReason(createBoardWithSeeds(6, 6))).toBeNull();

      for (const count of [5, 4, 3, 0]) {
        const below = createBoardWithSeeds(6, count);
        expect(shouldEndRound(below)).toBe(true);
        expect(getRoundEndReason(below)).toBe("BELOW_PLAYER_COUNT_BOARD_SEED_THRESHOLD");
      }

      const inHandProtected = createBoardWithSeeds(6, 5, 2);
      expect(shouldEndRound(inHandProtected)).toBe(false);
      expect(getRoundEndReason(inHandProtected)).toBeNull();
    });

    it("uses original match playerCount rather than remaining active players after disqualification", () => {
      const fivePWithElims = createBoardWithSeeds(5, 4);
      fivePWithElims.disqualifiedPlayers = ["PLAYER_4", "PLAYER_5"];
      expect(shouldEndRound(fivePWithElims)).toBe(true);

      const fivePBoundary = createBoardWithSeeds(5, 5);
      fivePBoundary.disqualifiedPlayers = ["PLAYER_3", "PLAYER_4", "PLAYER_5"];
      expect(shouldEndRound(fivePBoundary)).toBe(false);

      const sixPWithElims = createBoardWithSeeds(6, 5);
      sixPWithElims.disqualifiedPlayers = ["PLAYER_3", "PLAYER_4", "PLAYER_5", "PLAYER_6"];
      expect(shouldEndRound(sixPWithElims)).toBe(true);

      const sixPBoundary = createBoardWithSeeds(6, 6);
      sixPBoundary.disqualifiedPlayers = ["PLAYER_3", "PLAYER_4", "PLAYER_5", "PLAYER_6"];
      expect(shouldEndRound(sixPBoundary)).toBe(false);
    });

    it("triggers 5P round settlement via playTurn and ChannemaneGame when board drops from 5 to 4, while continuing from 6 to 5", () => {
      // Pit 0 (1) -> Pit 1 (0->1), Pit 2 empty -> captures Pit 3 (1).
      // Other seeds on Pit 10: 3 -> starts at 5, drops to 4 (< 5, ends round).
      const build5PCaptureState = (otherPitSeeds: number): GameState => {
        const state = createBoardWithSeeds(5, 0);
        state.pits[0]!.seeds = 1;
        state.pits[3]!.seeds = 1;
        state.pits[10]!.seeds = otherPitSeeds;
        assignConservedStorages(state);
        return state;
      };

      const endState = build5PCaptureState(3);
      const endTurn = playTurn(endState, 0);
      expect(endTurn.success).toBe(true);
      if (!endTurn.success) throw new Error("5P endTurn failed");
      expect(endTurn.data.captureResult.capturedSeeds).toBe(1);
      expect(endTurn.data.roundEnded).toBe(true);
      expect(endTurn.data.roundSettlement).toBeDefined();
      expect(endState.phase).toBe("ROUND_SETTLEMENT");
      expect(verifySeedConservation(endState)).toBe(true);

      const simEndState = build5PCaptureState(3);
      const simGame = new ChannemaneGame("PLAYER_1", simEndState);
      const simRes = simGame.selectPit(0);
      expect(simRes.success).toBe(true);
      if (!simRes.success) throw new Error("5P ChannemaneGame turn failed");
      expect(simRes.data.roundEnded).toBe(true);
      expect(simGame.isRoundOver()).toBe(true);
      expect(verifySeedConservation(simGame.getState())).toBe(true);

      // Contrast: starts at 6, capture leaves 5 (>= 5, continues round).
      const continueState = build5PCaptureState(4);
      const contTurn = playTurn(continueState, 0);
      expect(contTurn.success).toBe(true);
      if (!contTurn.success) throw new Error("5P contTurn failed");
      expect(contTurn.data.roundEnded).toBe(false);
      expect(getTotalBoardSeeds(continueState)).toBe(5);
      expect(continueState.phase).toBe("PLAYING");
      expect(verifySeedConservation(continueState)).toBe(true);
    });

    it("triggers 6P round settlement via playTurn and ChannemaneGame when board drops from 6 to 5, while continuing from 7 to 6", () => {
      const build6PCaptureState = (otherPitSeeds: number): GameState => {
        const state = createBoardWithSeeds(6, 0);
        state.pits[0]!.seeds = 1;
        state.pits[3]!.seeds = 1;
        state.pits[12]!.seeds = otherPitSeeds;
        assignConservedStorages(state);
        return state;
      };

      const endState = build6PCaptureState(4);
      const endTurn = playTurn(endState, 0);
      expect(endTurn.success).toBe(true);
      if (!endTurn.success) throw new Error("6P endTurn failed");
      expect(endTurn.data.captureResult.capturedSeeds).toBe(1);
      expect(endTurn.data.roundEnded).toBe(true);
      expect(endTurn.data.roundSettlement).toBeDefined();
      expect(endState.phase).toBe("ROUND_SETTLEMENT");
      expect(verifySeedConservation(endState)).toBe(true);

      const simEndState = build6PCaptureState(4);
      const simGame = new ChannemaneGame("PLAYER_1", simEndState);
      const simRes = simGame.selectPit(0);
      expect(simRes.success).toBe(true);
      if (!simRes.success) throw new Error("6P ChannemaneGame turn failed");
      expect(simRes.data.roundEnded).toBe(true);
      expect(simGame.isRoundOver()).toBe(true);
      expect(verifySeedConservation(simGame.getState())).toBe(true);

      // Contrast: starts at 7, capture leaves 6 (>= 6, continues round).
      const continueState = build6PCaptureState(5);
      const contTurn = playTurn(continueState, 0);
      expect(contTurn.success).toBe(true);
      if (!contTurn.success) throw new Error("6P contTurn failed");
      expect(contTurn.data.roundEnded).toBe(false);
      expect(getTotalBoardSeeds(continueState)).toBe(6);
      expect(continueState.phase).toBe("PLAYING");
      expect(verifySeedConservation(continueState)).toBe(true);
    });

    it("evaluates 5P and 6P round-end thresholds accurately after claimBonus", () => {
      // 5P: 8 -> 4 (< 5) ends round; 9 -> 5 (>= 5) continues
      const state5End = createBoardWithSeeds(5, 0);
      state5End.pits[0]!.seeds = 4;
      state5End.pits[0]!.bonusAvailable = true;
      state5End.pits[5]!.seeds = 4;
      assignConservedStorages(state5End);
      const bonus5End = claimBonus(state5End, 0);
      expect(bonus5End.success).toBe(true);
      if (!bonus5End.success) throw new Error("5P claimBonus failed");
      expect(bonus5End.data.roundEnded).toBe(true);
      expect(state5End.phase).toBe("ROUND_SETTLEMENT");
      expect(verifySeedConservation(state5End)).toBe(true);

      const state5Cont = createBoardWithSeeds(5, 0);
      state5Cont.pits[0]!.seeds = 4;
      state5Cont.pits[0]!.bonusAvailable = true;
      state5Cont.pits[5]!.seeds = 5;
      assignConservedStorages(state5Cont);
      const bonus5Cont = claimBonus(state5Cont, 0);
      expect(bonus5Cont.success).toBe(true);
      if (!bonus5Cont.success) throw new Error("5P claimBonus cont failed");
      expect(bonus5Cont.data.roundEnded).toBe(false);
      expect(state5Cont.phase).toBe("PLAYING");

      // 6P: 9 -> 5 (< 6) ends round; 10 -> 6 (>= 6) continues
      const state6End = createBoardWithSeeds(6, 0);
      state6End.pits[0]!.seeds = 4;
      state6End.pits[0]!.bonusAvailable = true;
      state6End.pits[6]!.seeds = 5;
      assignConservedStorages(state6End);
      const bonus6End = claimBonus(state6End, 0);
      expect(bonus6End.success).toBe(true);
      if (!bonus6End.success) throw new Error("6P claimBonus failed");
      expect(bonus6End.data.roundEnded).toBe(true);
      expect(state6End.phase).toBe("ROUND_SETTLEMENT");
      expect(verifySeedConservation(state6End)).toBe(true);

      const state6Cont = createBoardWithSeeds(6, 0);
      state6Cont.pits[0]!.seeds = 4;
      state6Cont.pits[0]!.bonusAvailable = true;
      state6Cont.pits[6]!.seeds = 6;
      assignConservedStorages(state6Cont);
      const bonus6Cont = claimBonus(state6Cont, 0);
      expect(bonus6Cont.success).toBe(true);
      if (!bonus6Cont.success) throw new Error("6P claimBonus cont failed");
      expect(bonus6Cont.data.roundEnded).toBe(false);
      expect(state6Cont.phase).toBe("PLAYING");
    });
  });
});
