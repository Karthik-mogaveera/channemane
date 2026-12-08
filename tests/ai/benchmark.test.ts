/**
 * Reproducible Head-to-Head AI Strength Benchmark Suite
 *
 * Evaluates all three Channemane AI tiers cleanly under zero-bias mirrored opening books:
 * 1. Benchmark A: Expert vs Beginner (20 mirrored full-match games across 10 symmetric boards)
 * 2. Benchmark B: Master vs Beginner (20 mirrored full-match games across 10 symmetric boards)
 * 3. Benchmark C: Master vs Expert (20 mirrored full-match games, equal 120ms/turn time cap)
 * 4. Benchmark D: Master vs Expert Single-Round Middlegame Tactical Conversion (20 mirrored games, equal 120ms cap)
 * 5. Benchmark E: Production Default Config Profile (Default Master 500ms/d10 vs Default Expert 400ms/d6)
 */

import { describe, it, expect } from "vitest";
import {
  cloneGameState,
  createInitialGame,
  verifySeedConservation,
} from "../../src/engine/board";
import { ChannemaneGame } from "../../src/engine/simulation";
import { selectBeginnerMove } from "../../src/engine/ai/beginner";
import { selectExpertMove } from "../../src/engine/ai/expert";
import { selectMasterMove } from "../../src/engine/ai/master";
import type { GameState, Player } from "../../src/engine/types";

type EngineKind = "beginner" | "expert" | "master";

interface EngineMatchStats {
  decisions: number;
  totalTimeMs: number;
  maxTimeMs: number;
  totalCompletedDepth: number;
  maxCompletedDepth: number;
  totalNodes: number;
  maxNodes: number;
  interruptedSearches: number;
  fallbackMovesUsed: number;
  exactEndgameSolutions: number;
  invalidDecisions: number;
}

interface BenchmarkSummary {
  matchup: string;
  games: number;
  engineAWins: number;
  engineBWins: number;
  draws: number;
  aFirstWins: number;
  aSecondWins: number;
  pairWinsA: number;
  pairWinsB: number;
  pairTies: number;
  scoreRateA: number;
  pairScoreRateA: number;
  avgGameTurns: number;
  statsA: EngineMatchStats;
  statsB: EngineMatchStats;
  exceptions: number;
  conservationViolations: number;
}

function createEmptyStats(): EngineMatchStats {
  return {
    decisions: 0,
    totalTimeMs: 0,
    maxTimeMs: 0,
    totalCompletedDepth: 0,
    maxCompletedDepth: 0,
    totalNodes: 0,
    maxNodes: 0,
    interruptedSearches: 0,
    fallbackMovesUsed: 0,
    exactEndgameSolutions: 0,
    invalidDecisions: 0,
  };
}

function createSeededRNG(seedValue: number): () => number {
  let seed = seedValue;
  return () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
}

/**
 * Generates N mirrored, zero-bias, 70-seed symmetric starting positions
 * (board 0 = canonical [5,5,5,5,5,5,5]; boards 1..9 = varied symmetric distributions).
 */
function generateSymmetricFullBoards(count: number, seed: number): GameState[] {
  const rng = createSeededRNG(seed);
  const boards: GameState[] = [];
  boards.push(createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 2));

  for (let b = 1; b < count; b++) {
    const st = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 2);
    const side = [1, 1, 1, 1, 1, 1, 1];
    let rem = 35 - 7;
    while (rem > 0) {
      const idx = Math.floor(rng() * 7);
      if (side[idx] < 9) {
        side[idx]++;
        rem--;
      }
    }
    for (let i = 0; i < 7; i++) {
      st.pits[i].seeds = side[i];
      st.pits[i + 7].seeds = side[i];
    }
    if (!verifySeedConservation(st)) {
      throw new Error("Conservation check failed on symmetric board");
    }
    boards.push(st);
  }
  return boards;
}

/**
 * Generates N conserved, zero-bias symmetric middlegame positions (with partial storage already
 * banked symmetrically and 24-36 seeds left on board) to isolate middlegame/endgame skill
 * from opening-round snowball.
 */
function generateSymmetricMiddlegameBoards(count: number, seed: number): GameState[] {
  const rng = createSeededRNG(seed);
  const boards: GameState[] = [];

  for (let b = 0; b < count; b++) {
    const st = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 2);
    const seedsPerSide = 12 + (b % 7); // 12..18 seeds on each side (24..36 total board seeds)
    const storageEach = 35 - seedsPerSide;
    st.players.player1.storage = storageEach;
    st.players.player2.storage = storageEach;

    const side = [0, 0, 0, 0, 0, 0, 0];
    let rem = seedsPerSide;
    while (rem > 0) {
      const idx = Math.floor(rng() * 7);
      if (side[idx] < 7) {
        side[idx]++;
        rem--;
      }
    }
    for (let i = 0; i < 7; i++) {
      st.pits[i].seeds = side[i];
      st.pits[i + 7].seeds = side[i];
    }
    if (!verifySeedConservation(st)) {
      throw new Error("Conservation check failed on middlegame board");
    }
    boards.push(st);
  }
  return boards;
}

function chooseMoveForBenchmark(
  engine: EngineKind,
  state: GameState,
  player: Player,
  rng: () => number,
  maxTimeMs: number,
  stats: EngineMatchStats
): number | null {
  const t0 = Date.now();

  if (engine === "beginner") {
    const pitId = selectBeginnerMove(state, player, { rng });
    const dt = Date.now() - t0;
    stats.decisions++;
    stats.totalTimeMs += dt;
    stats.maxTimeMs = Math.max(stats.maxTimeMs, dt);
    stats.totalCompletedDepth += 1;
    stats.maxCompletedDepth = Math.max(stats.maxCompletedDepth, 1);
    stats.totalNodes += 7;
    stats.maxNodes = Math.max(stats.maxNodes, 7);
    return pitId;
  }

  if (engine === "expert") {
    const res = selectExpertMove(state, player, {
      maxDepth: 6,
      maxTimeMs,
      adaptiveTime: false,
      rng,
    });
    const dt = Date.now() - t0;
    stats.decisions++;
    stats.totalTimeMs += dt;
    stats.maxTimeMs = Math.max(stats.maxTimeMs, dt);
    stats.totalCompletedDepth += res.diagnostics.completedDepth;
    stats.maxCompletedDepth = Math.max(
      stats.maxCompletedDepth,
      res.diagnostics.completedDepth
    );
    stats.totalNodes += res.diagnostics.nodesEvaluated;
    stats.maxNodes = Math.max(stats.maxNodes, res.diagnostics.nodesEvaluated);
    if (res.diagnostics.interrupted) stats.interruptedSearches++;
    if (res.diagnostics.usedFallback) stats.fallbackMovesUsed++;
    return res.pitId;
  }

  const res = selectMasterMove(state, player, {
    maxDepth: 10,
    maxTimeMs,
    adaptiveTime: false,
    rng,
    enableEndgameSolver: true,
    endgameConfig: {
      maxNodes: 12_000,
      maxTimeMs: Math.min(maxTimeMs, 100),
      maxBoardSeeds: 14,
      maxActivePits: 6,
    },
  });
  const dt = Date.now() - t0;
  stats.decisions++;
  stats.totalTimeMs += dt;
  stats.maxTimeMs = Math.max(stats.maxTimeMs, dt);
  const effectiveDepth =
    res.diagnostics.completedDepth === 99 ? 10 : res.diagnostics.completedDepth;
  stats.totalCompletedDepth += effectiveDepth;
  stats.maxCompletedDepth = Math.max(stats.maxCompletedDepth, effectiveDepth);
  stats.totalNodes += res.diagnostics.nodesEvaluated;
  stats.maxNodes = Math.max(stats.maxNodes, res.diagnostics.nodesEvaluated);
  if (res.diagnostics.interrupted) stats.interruptedSearches++;
  if (res.diagnostics.usedFallback) stats.fallbackMovesUsed++;
  if (res.diagnostics.endgameSolved) stats.exactEndgameSolutions++;
  return res.pitId;
}

async function runMirroredMatchup(
  name: string,
  engineA: EngineKind,
  engineB: EngineKind,
  boards: GameState[],
  timeBudgetMs: number,
  singleRoundOnly: boolean = false
): Promise<BenchmarkSummary> {
  const statsA = createEmptyStats();
  const statsB = createEmptyStats();
  let engineAWins = 0;
  let engineBWins = 0;
  let draws = 0;
  let aFirstWins = 0;
  let aSecondWins = 0;
  let pairWinsA = 0;
  let pairWinsB = 0;
  let pairTies = 0;
  let totalTurns = 0;
  let exceptions = 0;
  let conservationViolations = 0;

  const totalGames = boards.length * 2;
  const maxTurnsPerMatch = 220;

  for (let idx = 0; idx < boards.length; idx++) {
    let pairDiffA = 0;
    for (let swap = 0; swap < 2; swap++) {
      const gameIdx = idx * 2 + swap;
      // PLAYER_1 always moves first on the symmetric board, so swap=0 => A plays 1st, swap=1 => A plays 2nd.
      const roleA: Player = swap === 0 ? "PLAYER_1" : "PLAYER_2";
      const rng = createSeededRNG(9000 + gameIdx * 173);
      const initial = cloneGameState(boards[idx]);
      const game = new ChannemaneGame(
        initial.currentPlayer,
        initial,
        "local",
        null,
        "PLAYER_2",
        2
      );

      let turns = 0;

      try {
        while (!game.isGameOver() && turns < maxTurnsPerMatch) {
          if (game.isRoundOver()) {
            if (singleRoundOnly) break;
            const nextRound = game.startNextRound();
            if (!nextRound.success) break;
            continue;
          }

          const bonuses = game.getClaimableBonuses();
          for (const bPit of bonuses) {
            game.claimBonus(bPit);
          }

          if (game.isRoundOver() || game.isGameOver()) {
            continue;
          }

          const legalPits = game.getSelectablePits();
          if (legalPits.length === 0) break;

          const current = game.getCurrentPlayer();
          const isA = current === roleA;
          const chosenPit = chooseMoveForBenchmark(
            isA ? engineA : engineB,
            game.getState(),
            current,
            rng,
            timeBudgetMs,
            isA ? statsA : statsB
          );

          if (chosenPit === null || !legalPits.includes(chosenPit)) {
            if (isA) statsA.invalidDecisions++;
            else statsB.invalidDecisions++;
            game.selectPit(legalPits[0]);
          } else {
            const playRes = game.selectPit(chosenPit);
            if (!playRes.success) {
              if (isA) statsA.invalidDecisions++;
              else statsB.invalidDecisions++;
              break;
            }
          }

          if (!verifySeedConservation(game.getState())) {
            conservationViolations++;
          }

          turns++;
        }
      } catch {
        exceptions++;
      }

      totalTurns += turns;
      const finalState = game.getState();
      const sA = roleA === "PLAYER_1" ? finalState.players.player1.storage : finalState.players.player2.storage;
      const sB = roleA === "PLAYER_1" ? finalState.players.player2.storage : finalState.players.player1.storage;
      pairDiffA += sA - sB;

      const winner =
        (!singleRoundOnly ? game.getWinner() : null) ??
        (finalState.players.player1.storage > finalState.players.player2.storage
          ? "PLAYER_1"
          : finalState.players.player2.storage > finalState.players.player1.storage
          ? "PLAYER_2"
          : null);

      if (winner === roleA) {
        engineAWins++;
        if (swap === 0) aFirstWins++;
        else aSecondWins++;
      } else if (winner !== null) {
        engineBWins++;
      } else {
        draws++;
      }

      // Yield a tick between games so Vitest worker RPC heartbeats stay responsive under full suite load
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (pairDiffA > 0) pairWinsA++;
    else if (pairDiffA < 0) pairWinsB++;
    else pairTies++;
  }

  const scoreRateA = (engineAWins + 0.5 * draws) / totalGames;
  const pairScoreRateA = (pairWinsA + 0.5 * pairTies) / boards.length;
  return {
    matchup: name,
    games: totalGames,
    engineAWins,
    engineBWins,
    draws,
    aFirstWins,
    aSecondWins,
    pairWinsA,
    pairWinsB,
    pairTies,
    scoreRateA,
    pairScoreRateA,
    avgGameTurns: totalTurns / totalGames,
    statsA,
    statsB,
    exceptions,
    conservationViolations,
  };
}

function logBenchmarkSummary(summary: BenchmarkSummary, labelA: string, labelB: string): void {
  const avgMsA = summary.statsA.decisions > 0 ? summary.statsA.totalTimeMs / summary.statsA.decisions : 0;
  const avgMsB = summary.statsB.decisions > 0 ? summary.statsB.totalTimeMs / summary.statsB.decisions : 0;
  const avgDepthA =
    summary.statsA.decisions > 0 ? summary.statsA.totalCompletedDepth / summary.statsA.decisions : 0;
  const avgDepthB =
    summary.statsB.decisions > 0 ? summary.statsB.totalCompletedDepth / summary.statsB.decisions : 0;
  const avgNodesA =
    summary.statsA.decisions > 0 ? summary.statsA.totalNodes / summary.statsA.decisions : 0;
  const avgNodesB =
    summary.statsB.decisions > 0 ? summary.statsB.totalNodes / summary.statsB.decisions : 0;

  console.log(`\n=== BENCHMARK REPORT: ${summary.matchup} (${summary.games} Games) ===`);
  console.log(
    `${labelA} Wins: ${summary.engineAWins} (1st: ${summary.aFirstWins}/${summary.games / 2}, 2nd: ${summary.aSecondWins}/${summary.games / 2}) | ${labelB} Wins: ${summary.engineBWins} | Draws: ${summary.draws} | ${labelA} Score: ${(summary.scoreRateA * 100).toFixed(1)}% | Paired Match Score: ${summary.pairWinsA}-${summary.pairWinsB}-${summary.pairTies} (${(summary.pairScoreRateA * 100).toFixed(1)}%)`
  );
  console.log(`Avg Game Length: ${summary.avgGameTurns.toFixed(1)} turns`);
  console.log(
    `${labelA} -> Decisions: ${summary.statsA.decisions}, Avg/Max ms: ${avgMsA.toFixed(2)}/${summary.statsA.maxTimeMs}, Avg/Max Depth: ${avgDepthA.toFixed(2)}/${summary.statsA.maxCompletedDepth}, Avg/Max Nodes: ${avgNodesA.toFixed(0)}/${summary.statsA.maxNodes}, Interrupted: ${summary.statsA.interruptedSearches}, Fallbacks: ${summary.statsA.fallbackMovesUsed}, ExactEndgames: ${summary.statsA.exactEndgameSolutions}, Invalid: ${summary.statsA.invalidDecisions}`
  );
  console.log(
    `${labelB} -> Decisions: ${summary.statsB.decisions}, Avg/Max ms: ${avgMsB.toFixed(2)}/${summary.statsB.maxTimeMs}, Avg/Max Depth: ${avgDepthB.toFixed(2)}/${summary.statsB.maxCompletedDepth}, Avg/Max Nodes: ${avgNodesB.toFixed(0)}/${summary.statsB.maxNodes}, Interrupted: ${summary.statsB.interruptedSearches}, Fallbacks: ${summary.statsB.fallbackMovesUsed}, ExactEndgames: ${summary.statsB.exactEndgameSolutions}, Invalid: ${summary.statsB.invalidDecisions}`
  );
  console.log(
    `Exceptions: ${summary.exceptions} | Seed Conservation Violations: ${summary.conservationViolations}\n`
  );
}

describe("Reproducible Head-to-Head AI Strength Benchmarks", () => {
  const symmetricFullBoards = generateSymmetricFullBoards(10, 2026);
  const symmetricMidBoards = generateSymmetricMiddlegameBoards(10, 4096);

  it("Generates conserved symmetric full-game and middlegame opening suites", () => {
    expect(symmetricFullBoards.length).toBe(10);
    expect(symmetricMidBoards.length).toBe(10);
    for (const st of [...symmetricFullBoards, ...symmetricMidBoards]) {
      expect(verifySeedConservation(st)).toBe(true);
    }
  });

  it("Benchmark A: Expert AI vs Beginner AI (20 mirrored symmetric matches)", async () => {
    const summary = await runMirroredMatchup(
      "Expert vs Beginner (Full Match)",
      "expert",
      "beginner",
      symmetricFullBoards,
      60
    );
    logBenchmarkSummary(summary, "Expert", "Beginner");

    expect(summary.exceptions).toBe(0);
    expect(summary.conservationViolations).toBe(0);
    expect(summary.statsA.invalidDecisions).toBe(0);
    expect(summary.statsB.invalidDecisions).toBe(0);
    expect(summary.scoreRateA).toBeGreaterThanOrEqual(0.80);
  }, 60_000);

  it("Benchmark B: Master AI vs Beginner AI (20 mirrored symmetric matches)", async () => {
    const summary = await runMirroredMatchup(
      "Master vs Beginner (Full Match)",
      "master",
      "beginner",
      symmetricFullBoards,
      60
    );
    logBenchmarkSummary(summary, "Master", "Beginner");

    expect(summary.exceptions).toBe(0);
    expect(summary.conservationViolations).toBe(0);
    expect(summary.statsA.invalidDecisions).toBe(0);
    expect(summary.statsB.invalidDecisions).toBe(0);
    expect(summary.scoreRateA).toBeGreaterThanOrEqual(0.85);
  }, 60_000);

  it("Benchmark C: Master AI vs Expert AI (20 mirrored symmetric full matches, equal 120ms budget)", async () => {
    const summary = await runMirroredMatchup(
      "Master vs Expert (Full Match, Equal 120ms Cap)",
      "master",
      "expert",
      symmetricFullBoards,
      120
    );
    logBenchmarkSummary(summary, "Master", "Expert");

    expect(summary.exceptions).toBe(0);
    expect(summary.conservationViolations).toBe(0);
    expect(summary.statsA.invalidDecisions).toBe(0);
    expect(summary.statsB.invalidDecisions).toBe(0);
    expect(summary.aFirstWins).toBeGreaterThanOrEqual(9);
    expect(summary.scoreRateA).toBeGreaterThanOrEqual(0.55);
    expect(summary.engineAWins).toBeGreaterThan(summary.engineBWins);
  }, 120_000);

  it("Benchmark D: Master AI vs Expert AI Single-Round Middlegame Tactical Conversion (20 mirrored games, equal 120ms budget)", async () => {
    const summary = await runMirroredMatchup(
      "Master vs Expert (Middlegame Conversion, Equal 120ms Cap)",
      "master",
      "expert",
      symmetricMidBoards,
      120,
      true
    );
    logBenchmarkSummary(summary, "Master", "Expert");

    expect(summary.exceptions).toBe(0);
    expect(summary.conservationViolations).toBe(0);
    expect(summary.statsA.invalidDecisions).toBe(0);
    expect(summary.statsB.invalidDecisions).toBe(0);
    expect(summary.engineAWins).toBeGreaterThan(summary.engineBWins);
    expect(summary.scoreRateA).toBeGreaterThanOrEqual(0.55);
    expect(summary.pairScoreRateA).toBeGreaterThanOrEqual(0.60);
  }, 90_000);

  it("Benchmark E: Production Default Config Comparison (Default Master 500ms/d10 vs Default Expert 400ms/d6)", () => {
    const samplePositions = symmetricFullBoards.slice(0, 4);
    let masterTotalDepth = 0;
    let expertTotalDepth = 0;
    let masterMaxMs = 0;
    let expertMaxMs = 0;

    for (const pos of samplePositions) {
      const mRes = selectMasterMove(pos, pos.currentPlayer);
      const eRes = selectExpertMove(pos, pos.currentPlayer, {
        variationProbability: 0,
      });

      masterTotalDepth +=
        mRes.diagnostics.completedDepth === 99 ? 10 : mRes.diagnostics.completedDepth;
      expertTotalDepth += eRes.diagnostics.completedDepth;
      masterMaxMs = Math.max(masterMaxMs, mRes.diagnostics.timeSpentMs);
      expertMaxMs = Math.max(expertMaxMs, eRes.diagnostics.timeSpentMs);
      expect(mRes.pitId).not.toBeNull();
      expect(eRes.pitId).not.toBeNull();
    }

    const avgMasterDepth = masterTotalDepth / samplePositions.length;
    const avgExpertDepth = expertTotalDepth / samplePositions.length;
    console.log(
      `\n=== DEFAULT CONFIG PROFILE (4 Symmetric Opening Positions) ===\nMaster Avg Depth: ${avgMasterDepth.toFixed(2)}, Max Time: ${masterMaxMs}ms | Expert Avg Depth: ${avgExpertDepth.toFixed(2)}, Max Time: ${expertMaxMs}ms\n`
    );

    expect(avgMasterDepth).toBeGreaterThan(avgExpertDepth);
    expect(masterMaxMs).toBeLessThan(700);
  }, 30_000);
});
