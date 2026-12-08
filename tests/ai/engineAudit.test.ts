/**
 * Deep Engine Integrity & Algorithmic Soundness Audit Tests
 *
 * Verifies:
 * 1. Complete TT state serialization uniqueness (hand seeds, lastPit, selectedPit, roundWins, winner, playerCount).
 * 2. Minimax alpha-beta TT bound consistency (fixed MIN-node originalBeta bound comparison).
 * 3. Strict non-commit of partial/interrupted iterations (never corrupts completedDepth or bestMove).
 * 4. Endgame solver exactness guarantee (returns null instead of fake isExact:true on ply/node cap).
 * 5. Live-consistent bonus claiming symmetry in lookahead (AI vs Opponent bonus effects).
 * 6. Beginner AI handling of negative-only moves & deterministic RNG.
 */

import { describe, it, expect } from "vitest";
import { createInitialGame, cloneGameState } from "../../src/engine/board";
import {
  getComprehensiveGameStateKey,
  MAX_TT_ENTRIES,
  setBoundedTTEntry,
  simulateTurnWithBonuses,
} from "../../src/engine/ai/shared";
import { selectExpertMove } from "../../src/engine/ai/expert";
import { selectMasterMove, evaluateMasterPosition } from "../../src/engine/ai/master";
import { solveEndgame } from "../../src/engine/ai/endgameSolver";
import { selectBeginnerMove } from "../../src/engine/ai/beginner";

describe("AI Engine Algorithmic Integrity Audit", () => {
  describe("1. Comprehensive State Key Uniqueness & Bounded TT", () => {
    it("distinguishes states differing only in seedsInHand, selectedPit, lastPit, roundWins, or winner", () => {
      const base = createInitialGame("PLAYER_1", "ai", "master", "PLAYER_2");
      const baseKey = getComprehensiveGameStateKey(base);

      const sHand = cloneGameState(base);
      sHand.seedsInHand = 2;
      expect(getComprehensiveGameStateKey(sHand)).not.toBe(baseKey);

      const sSelected = cloneGameState(base);
      sSelected.selectedPit = 3;
      expect(getComprehensiveGameStateKey(sSelected)).not.toBe(baseKey);

      const sLast = cloneGameState(base);
      sLast.lastPit = 9;
      expect(getComprehensiveGameStateKey(sLast)).not.toBe(baseKey);

      const sWins = cloneGameState(base);
      sWins.players.player2.roundWins = 1;
      expect(getComprehensiveGameStateKey(sWins)).not.toBe(baseKey);

      const sWinner = cloneGameState(base);
      sWinner.winner = "PLAYER_2";
      expect(getComprehensiveGameStateKey(sWinner)).not.toBe(baseKey);
    });

    it("enforces bounded TT eviction without unbounded memory growth", () => {
      const map = new Map<string, number>();
      for (let i = 0; i < 150; i++) {
        setBoundedTTEntry(map, `k_${i}`, i, 100);
      }
      expect(map.size).toBe(100);
      expect(map.has("k_0")).toBe(false);
      expect(map.has("k_149")).toBe(true);
      expect(MAX_TT_ENTRIES).toBe(50_000);
    });
  });

  describe("2. Alpha-Beta MIN-Node TT Bound Soundness", () => {
    it("Master search with TT enabled matches exact search score without TT on complex tactical depth 3", () => {
      const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
      state.pits[0].seeds = 3;
      state.pits[2].seeds = 0;
      state.pits[3].seeds = 7;
      state.pits[6].seeds = 2;
      state.pits[7].seeds = 4;
      state.pits[8].seeds = 1;
      state.pits[10].seeds = 6;
      state.pits[12].seeds = 2;
      state.players.player1.storage = 20;
      state.players.player2.storage = 22;

      const withTT = selectMasterMove(state, "PLAYER_2", {
        maxDepth: 3,
        maxTimeMs: 1000,
        adaptiveTime: false,
        useTranspositionTable: true,
        allowTacticalExtensions: false,
        enableEndgameSolver: false,
      });

      const withoutTT = selectMasterMove(state, "PLAYER_2", {
        maxDepth: 3,
        maxTimeMs: 1000,
        adaptiveTime: false,
        useTranspositionTable: false,
        allowTacticalExtensions: false,
        enableEndgameSolver: false,
      });

      expect(withTT.pitId).toBe(withoutTT.pitId);
      expect(withTT.diagnostics.bestScore).toBe(withoutTT.diagnostics.bestScore);
    });

    it("Expert search with TT enabled matches exact depth 3 score without TT", () => {
      const state = createInitialGame("PLAYER_2", "ai", "expert", "PLAYER_2");
      state.pits[1].seeds = 0;
      state.pits[2].seeds = 6;
      state.pits[7].seeds = 3;
      state.pits[11].seeds = 2;
      state.players.player1.storage = 25;
      state.players.player2.storage = 25;

      const withTT = selectExpertMove(state, "PLAYER_2", {
        maxDepth: 3,
        maxTimeMs: 1000,
        adaptiveTime: false,
        useTranspositionTable: true,
        allowTacticalExtensions: false,
        variationProbability: 0,
      });

      const withoutTT = selectExpertMove(state, "PLAYER_2", {
        maxDepth: 3,
        maxTimeMs: 1000,
        adaptiveTime: false,
        useTranspositionTable: false,
        allowTacticalExtensions: false,
        variationProbability: 0,
      });

      expect(withTT.pitId).toBe(withoutTT.pitId);
      expect(withTT.diagnostics.bestScore).toBe(withoutTT.diagnostics.bestScore);
    });
  });

  describe("3. Interruption Safety & Exact Solver Honesty", () => {
    it("Master never commits an interrupted depth and marks interrupted diagnostics accurately", () => {
      const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");

      const result = selectMasterMove(state, "PLAYER_2", {
        maxDepth: 8,
        maxTimeMs: 2,
        adaptiveTime: false,
        enableEndgameSolver: false,
      });

      expect(result.pitId).toBeGreaterThanOrEqual(7);
      expect(result.pitId).toBeLessThanOrEqual(13);
      expect(result.diagnostics.completedDepth).toBeGreaterThanOrEqual(1);
      expect(result.diagnostics.interrupted).toBe(true);
      expect(result.diagnostics.searchStatus).toBe("INTERRUPTED");
      expect(result.diagnostics.iterationHistory.length).toBe(
        result.diagnostics.completedDepth
      );
      const lastCompleted =
        result.diagnostics.iterationHistory[
          result.diagnostics.iterationHistory.length - 1
        ];
      expect(result.pitId).toBe(lastCompleted.bestMove);
    });

    it("solveEndgame aborts cleanly (returns null) when hit by node budget and NEVER returns false isExact:true", () => {
      const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
      for (let i = 0; i < 14; i++) state.pits[i].seeds = 0;
      state.pits[7].seeds = 1;
      state.pits[8].seeds = 1;
      state.pits[10].seeds = 1;
      state.pits[1].seeds = 1;
      state.players.player1.storage = 33;
      state.players.player2.storage = 33;

      // Tiny node budget forces cutoff before full exact verification
      const capped = solveEndgame(state, "PLAYER_2", { maxNodes: 2 });
      expect(capped).toBeNull();

      // Master still falls back seamlessly to bounded search and produces a legal move
      const fallbackResult = selectMasterMove(state, "PLAYER_2", {
        maxTimeMs: 100,
        endgameConfig: { maxNodes: 2 },
      });
      expect(fallbackResult.pitId).not.toBeNull();
      expect(fallbackResult.diagnostics.endgameSolved).toBe(false);
    });
  });

  describe("4. Live Bonus Policy Consistency", () => {
    it("simulateTurnWithBonuses claims AI bonuses identically to live gameplay and transitions settlement cleanly", () => {
      const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
      for (let i = 0; i < 14; i++) state.pits[i].seeds = 0;
      state.players.player1.storage = 32;
      state.players.player2.storage = 32;
      // Total seeds = 32 + 32 + 1 + 3 + 2 = 70 (full conserved board)
      state.pits[7].seeds = 1;
      state.pits[8].seeds = 3;
      state.pits[11].seeds = 2;

      const sim = simulateTurnWithBonuses(state, 7, "PLAYER_2");
      expect(sim).not.toBeNull();
      expect(sim!.bonusesClaimed).toBe(1);
      expect(sim!.roundEnded).toBe(true);
      expect(sim!.roundWinner).toBe("PLAYER_2");
      expect(sim!.state.players.player2.storage).toBe(38);
    });

    it("Master evaluation rewards a winning endgame settlement with exact 70-seed boundary awareness", () => {
      const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
      for (let i = 0; i < 14; i++) state.pits[i].seeds = 0;
      state.players.player1.storage = 65;
      state.players.player2.storage = 4;
      state.pits[1].seeds = 1; // 65 + 4 + 1 = 70

      const lossEval = evaluateMasterPosition(state, "PLAYER_2");
      expect(lossEval).toBeLessThan(-900_000);
    });
  });

  describe("5. Beginner AI Boundary & Least-Bad Move Handling", () => {
    it("chooses the least-bad legal pit when all moves score negative (creating opponent bonuses)", () => {
      const state = createInitialGame("PLAYER_2", "ai", "beginner", "PLAYER_2");
      for (let i = 0; i < 14; i++) state.pits[i].seeds = 0;
      // Pit 13 (1 seed -> hits pit 0 which has 3 seeds => creates 1 opponent bonus, score = -5)
      // Pit 12 (2 seeds -> drops 1 in 13 and 1 in 0 (3->4) => wait also 1, let's make pit 11 hit BOTH 0 and 1 if 3 seeds)
      state.pits[13].seeds = 1; // hits pit 0 -> -5
      state.pits[12].seeds = 3; // drops 13, 0(4!), 1(4!) -> creates TWO opponent bonuses -> -10!
      state.pits[0].seeds = 3;
      state.pits[1].seeds = 3;
      state.players.player1.storage = 30;
      state.players.player2.storage = 30;

      const pick = selectBeginnerMove(state, "PLAYER_2", { rng: () => 0 });
      expect(pick).toBe(13);
    });
  });
});
