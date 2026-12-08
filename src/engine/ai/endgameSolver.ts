/**
 * Hybrid Exact Endgame Solver for Channemane
 * Strictly adheres to specification:
 * - Detects tractable endgames using board seeds, active pit count, and branching complexity.
 * - Explores legal continuations using authoritative Channemane game engine (playTurn).
 * - Exact scoring for match termination and round settlement.
 * - Cycle detection and state memoization.
 * - Strict computation and memory limits (max nodes, max time).
 * - Never claims exactness for incomplete solves: gracefully returns null to fall back to bounded search.
 * - Operates purely on cloned states without mutating live state.
 */

import { getPlayerSideSeeds } from "../board";
import { isMatchOver } from "../matchEnd";
import { calculateOpenPairs } from "../roundSetup";
import { INITIAL_SEEDS_PER_PIT } from "../constants";
import type { GameState, Player } from "../types";
import type { EndgameSolverConfig, EndgameSolverResult, TTNodeType } from "./types";
import {
  getComprehensiveGameStateKey,
  getLegalStartingPits,
  getPlayerStateRecord,
  getTwoPlayerOpponent,
  MAX_TT_ENTRIES,
  setBoundedTTEntry,
  simulateTurnWithBonuses,
} from "./shared";

const MAX_EXACT_PLY = 18;
const WIN_THRESHOLD = 900_000;

export const DEFAULT_ENDGAME_CONFIG: Required<EndgameSolverConfig> = {
  maxNodes: 12_000,
  maxTimeMs: 250,
  maxBoardSeeds: 14,
  maxActivePits: 6,
};

/**
 * Evaluates whether a game position is sufficiently small and tractable for exact solving.
 * Does not rely solely on a fixed seed threshold; evaluates pit distribution and branching factor.
 */
export function isEndgameTractable(
  state: GameState,
  config: EndgameSolverConfig = {}
): boolean {
  if (state.phase !== "PLAYING") {
    return false;
  }

  const maxBoardSeeds = config.maxBoardSeeds ?? DEFAULT_ENDGAME_CONFIG.maxBoardSeeds;
  const maxActivePits = config.maxActivePits ?? DEFAULT_ENDGAME_CONFIG.maxActivePits;

  const p1Seeds = getPlayerSideSeeds(state, "PLAYER_1");
  const p2Seeds = getPlayerSideSeeds(state, "PLAYER_2");
  const totalSeeds = p1Seeds + p2Seeds;

  if (totalSeeds > maxBoardSeeds) {
    return false;
  }

  const p1ActivePits = state.pits.slice(0, 7).filter(
    (p) => p.status === "OPEN" && p.seeds > 0
  ).length;
  const p2ActivePits = state.pits.slice(7, 14).filter(
    (p) => p.status === "OPEN" && p.seeds > 0
  ).length;
  const totalActivePits = p1ActivePits + p2ActivePits;

  if (totalActivePits > maxActivePits) {
    return false;
  }

  // Very small seed counts (<= 4) are always tractable (round settlement imminent)
  if (totalSeeds <= 4) {
    return true;
  }

  // Up to 6 seeds with at most 3 active pits
  if (totalSeeds <= 6 && totalActivePits <= 3) {
    return true;
  }

  // Up to 8 seeds when one side has at most 1 active pit and total active pits <= 3
  if (totalSeeds <= 8 && (p1ActivePits <= 1 || p2ActivePits <= 1) && totalActivePits <= 3) {
    return true;
  }

  return false;
}

/**
 * Calculates exact terminal score from the perspective of originalPlayer.
 */
function evaluateTerminalScore(
  state: GameState,
  originalPlayer: Player,
  ply: number
): number {
  const opponent: Player = getTwoPlayerOpponent(originalPlayer);
  const pRecord = getPlayerStateRecord(state, originalPlayer);
  const oRecord = getPlayerStateRecord(state, opponent);
  const pStorage = pRecord?.storage ?? 0;
  const oStorage = oRecord?.storage ?? 0;

  // Tier 1: Match termination
  if (state.phase === "MATCH_END" || (state.phase === "ROUND_SETTLEMENT" && isMatchOver(state))) {
    if (state.winner === originalPlayer) {
      return 1_000_000 - ply;
    }
    if (state.winner === opponent) {
      return -1_000_000 + ply;
    }
    if (pStorage >= 5 && oStorage < 5) {
      return 1_000_000 - ply;
    }
    if (oStorage >= 5 && pStorage < 5) {
      return -1_000_000 + ply;
    }
    return 0; // Draw
  }

  // Tier 2: Round Settlement
  if (state.phase === "ROUND_SETTLEMENT") {
    // Check if next round eliminates a player
    if (pStorage < 5 && oStorage >= 5) {
      return -1_000_000 + ply;
    }
    if (oStorage < 5 && pStorage >= 5) {
      return 1_000_000 - ply;
    }
    if (pStorage < 5 && oStorage < 5) {
      return 0;
    }

    let score = 0;
    if (pStorage > oStorage) {
      score += 25_000;
    } else if (oStorage > pStorage) {
      score -= 25_000;
    }

    const openPairs = calculateOpenPairs(
      state.players.player1.storage,
      state.players.player2.storage
    );
    const pPairs = Math.min(Math.floor(pStorage / INITIAL_SEEDS_PER_PIT), 7);
    const oPairs = Math.min(Math.floor(oStorage / INITIAL_SEEDS_PER_PIT), 7);
    const pReserve = Math.max(0, pStorage - openPairs * INITIAL_SEEDS_PER_PIT);
    const oReserve = Math.max(0, oStorage - openPairs * INITIAL_SEEDS_PER_PIT);

    score += (pPairs - oPairs) * 1_200;
    score += (pStorage - oStorage) * 100;
    score += (pReserve - oReserve) * 20;

    return score - ply; // Prefer faster settlement advantage
  }

  // Fallback for legalMoves === 0 deadlock in PLAYING phase
  return (pStorage - oStorage) * 100;
}

function solverScoreToTT(score: number, ply: number): number {
  if (score >= WIN_THRESHOLD) return score + ply;
  if (score <= -WIN_THRESHOLD) return score - ply;
  return score;
}

function solverScoreFromTT(score: number, ply: number): number {
  if (score >= WIN_THRESHOLD) return score - ply;
  if (score <= -WIN_THRESHOLD) return score + ply;
  return score;
}

interface SolverMemoEntry {
  score: number;
  type: TTNodeType;
  bestMove: number | null;
}

interface SolverContext {
  deadline: number;
  maxNodes: number;
  nodesExplored: number;
  aborted: boolean;
  memo: Map<string, SolverMemoEntry>;
  ancestorKeys: Set<string>;
  originalPlayer: Player;
}

interface ExactNodeResult {
  score: number;
  sawCycle: boolean;
}

/**
 * Recursive exact minimax search with cycle protection, true alpha-beta bounds,
 * live-consistent bonus claims, and strict exactness verification.
 */
function exactMinimax(
  state: GameState,
  ply: number,
  alpha: number,
  beta: number,
  context: SolverContext
): ExactNodeResult {
  context.nodesExplored++;

  // Frequent resource checks
  if ((context.nodesExplored & 15) === 0) {
    if (context.nodesExplored >= context.maxNodes || Date.now() >= context.deadline) {
      context.aborted = true;
      return { score: 0, sawCycle: false };
    }
  }

  // Terminal state evaluation
  if (state.phase === "MATCH_END" || state.phase === "ROUND_SETTLEMENT") {
    return {
      score: evaluateTerminalScore(state, context.originalPlayer, ply),
      sawCycle: false,
    };
  }

  // Hard exactness boundary: if a branch exceeds MAX_EXACT_PLY without settling,
  // abort cleanly instead of misreporting a heuristic estimate as exact.
  if (ply >= MAX_EXACT_PLY) {
    context.aborted = true;
    return { score: 0, sawCycle: false };
  }

  const stateKey = getComprehensiveGameStateKey(state);

  // Cycle detection: if this state is already on the current path, return draw (0)
  // and signal sawCycle so ancestor-dependent scores are not memoized globally.
  if (context.ancestorKeys.has(stateKey)) {
    return { score: 0, sawCycle: true };
  }

  const originalAlpha = alpha;
  const originalBeta = beta;
  let ttBestMove: number | null = null;

  // Bounded Memoization lookup with window validation
  const memoEntry = context.memo.get(stateKey);
  if (memoEntry !== undefined) {
    ttBestMove = memoEntry.bestMove;
    const cachedScore = solverScoreFromTT(memoEntry.score, ply);
    if (memoEntry.type === "EXACT") {
      return { score: cachedScore, sawCycle: false };
    }
    if (memoEntry.type === "LOWERBOUND") {
      alpha = Math.max(alpha, cachedScore);
    } else if (memoEntry.type === "UPPERBOUND") {
      beta = Math.min(beta, cachedScore);
    }
    if (alpha >= beta) {
      return { score: cachedScore, sawCycle: false };
    }
  }

  const currentPlayer = state.currentPlayer;
  const isMaximizing = currentPlayer === context.originalPlayer;
  const legalMoves = getLegalStartingPits(state, currentPlayer);

  if (legalMoves.length === 0) {
    return {
      score: evaluateTerminalScore(state, context.originalPlayer, ply),
      sawCycle: false,
    };
  }

  // Sort candidate moves: memo best move first, then seed count descending
  legalMoves.sort((a, b) => {
    if (a === ttBestMove) return -1;
    if (b === ttBestMove) return 1;
    return state.pits[b].seeds - state.pits[a].seeds;
  });

  context.ancestorKeys.add(stateKey);

  let bestScore = isMaximizing ? -Infinity : Infinity;
  let bestMove: number | null = legalMoves[0];
  let subtreeSawCycle = false;

  for (const pitId of legalMoves) {
    const outcome = simulateTurnWithBonuses(state, pitId, context.originalPlayer);
    if (!outcome) {
      continue;
    }

    const childRes = exactMinimax(
      outcome.state,
      ply + 1,
      alpha,
      beta,
      context
    );

    if (context.aborted) {
      context.ancestorKeys.delete(stateKey);
      return { score: 0, sawCycle: false };
    }

    if (childRes.sawCycle) {
      subtreeSawCycle = true;
    }

    const score = childRes.score;

    if (isMaximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMove = pitId;
      }
      alpha = Math.max(alpha, bestScore);
      if (alpha >= beta) {
        break; // Beta cutoff
      }
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMove = pitId;
      }
      beta = Math.min(beta, bestScore);
      if (beta <= alpha) {
        break; // Alpha cutoff
      }
    }
  }

  context.ancestorKeys.delete(stateKey);

  if (!context.aborted && !subtreeSawCycle) {
    let type: TTNodeType = "EXACT";
    if (bestScore <= originalAlpha) {
      type = "UPPERBOUND";
    } else if (bestScore >= originalBeta) {
      type = "LOWERBOUND";
    }
    setBoundedTTEntry(
      context.memo,
      stateKey,
      {
        score: solverScoreToTT(bestScore, ply),
        type,
        bestMove,
      },
      MAX_TT_ENTRIES
    );
  }

  return { score: bestScore, sawCycle: subtreeSawCycle };
}

/**
 * Attempts an exact solve of the game position.
 * Returns EndgameSolverResult if exact solving completed within resource limits,
 * or null if aborted due to complexity/time limits (signaling safe fallback to bounded search).
 */
export function solveEndgame(
  state: GameState,
  player: Player = state.currentPlayer,
  config: EndgameSolverConfig = {}
): EndgameSolverResult | null {
  const startTime = Date.now();

  if (state.phase !== "PLAYING" || state.currentPlayer !== player) {
    return null;
  }

  const legalMoves = getLegalStartingPits(state, player);

  if (legalMoves.length === 0) {
    return null;
  }

  if (legalMoves.length === 1) {
    return {
      bestMove: legalMoves[0],
      score: 0,
      isExact: true,
      nodesExplored: 1,
      timeSpentMs: Date.now() - startTime,
    };
  }

  const maxNodes = config.maxNodes ?? DEFAULT_ENDGAME_CONFIG.maxNodes;
  const maxTimeMs = config.maxTimeMs ?? DEFAULT_ENDGAME_CONFIG.maxTimeMs;

  if (maxNodes <= 1 || maxTimeMs <= 0) {
    return null;
  }

  const deadline = startTime + maxTimeMs;

  const context: SolverContext = {
    deadline,
    maxNodes,
    nodesExplored: 0,
    aborted: false,
    memo: new Map<string, SolverMemoEntry>(),
    ancestorKeys: new Set<string>(),
    originalPlayer: player,
  };

  // Root tactical ordering for faster alpha-beta pruning
  const rootOrdered = legalMoves
    .map((pitId) => {
      const outcome = simulateTurnWithBonuses(state, pitId, player);
      if (!outcome) return null;
      let priority = outcome.capturedSeeds * 200;
      if (outcome.matchEnded && outcome.matchWinner === player) priority += 50_000;
      if (outcome.roundEnded && outcome.roundWinner === player) priority += 20_000;
      return { pitId, outcome, priority };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.priority - a.priority);

  let bestMove: number | null = null;
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  // Root exploration
  for (const item of rootOrdered) {
    if (context.nodesExplored >= context.maxNodes || Date.now() >= context.deadline) {
      return null;
    }

    const childRes = exactMinimax(item.outcome.state, 1, alpha, beta, context);

    if (context.aborted) {
      return null; // Graceful fallback
    }

    if (childRes.score > bestScore) {
      bestScore = childRes.score;
      bestMove = item.pitId;
    }
    alpha = Math.max(alpha, bestScore);
  }

  if (context.aborted || bestMove === null) {
    return null;
  }

  let provenOutcome: "WIN" | "LOSS" | "DRAW" | "SETTLEMENT" = "SETTLEMENT";
  if (bestScore >= WIN_THRESHOLD) {
    provenOutcome = "WIN";
  } else if (bestScore <= -WIN_THRESHOLD) {
    provenOutcome = "LOSS";
  } else if (bestScore === 0) {
    provenOutcome = "DRAW";
  }

  return {
    bestMove,
    score: bestScore,
    isExact: true,
    nodesExplored: context.nodesExplored,
    timeSpentMs: Date.now() - startTime,
    provenOutcome,
  };
}
