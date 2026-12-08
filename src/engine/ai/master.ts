/**
 * Master AI Decision Engine for Channemane
 * Elite-level AI opponent featuring:
 * - Hybrid system: Tractable endgame detection + exact solver under strict computational limits.
 * - Deep minimax search with alpha-beta pruning.
 * - Iterative deepening with adaptive search budget up to depth 8.
 * - 5-Tier position evaluator calibrated for Master difficulty with aggressive bonus denial and settlement foresight.
 * - Selective tactical search extensions up to 2 plies on unstable tactical positions.
 * - Move ordering incorporating TT best moves, capture evaluations, and bonus control.
 * - Transposition table caching with full state keys.
 * - Deterministic, elite move selection (variationProbability = 0.0 by default).
 * - Complete turn simulation on cloned states without mutating live state.
 */

import { getPlayerSideSeeds } from "../board";
import { getSelectablePits } from "../selection";
import { getClaimableBonusPits } from "../bonus";
import { shouldEndRound } from "../roundEnd";
import { calculateOpenPairs } from "../roundSetup";
import { isMatchOver } from "../matchEnd";
import {
  BONUS_THRESHOLD,
  INITIAL_SEEDS_PER_PIT,
} from "../constants";
import type { GameState, Player } from "../types";
import type {
  AISearchStatus,
  MasterEvaluationWeights,
  MasterSearchConfig,
  MasterSearchDiagnostics,
  TTEntry,
} from "./types";
import { getOrderedCandidateMoves } from "./expert";
import {
  isEndgameTractable,
  solveEndgame,
  DEFAULT_ENDGAME_CONFIG,
} from "./endgameSolver";
import {
  analyzeDirectCaptureThreats,
  getComprehensiveGameStateKey,
  getLegalStartingPits,
  getPlayerStateRecord,
  getTwoPlayerOpponent,
  MAX_TT_ENTRIES,
  setBoundedTTEntry,
  simulateTurnWithBonuses,
} from "./shared";

export const DEFAULT_MASTER_WEIGHTS: MasterEvaluationWeights = {
  matchWin: 1_000_000,
  roundWin: 25_000,
  openPairsWeight: 1_200,
  storageWeight: 120,
  boardSeedWeight: 20,
  mobilityWeight: 35,
  captureSeedWeight: 60,
  bonusWeight: 150,
  opponentBonusPenalty: 180,
  threeSeedBonusSetupWeight: 45,
  opponentThreeSeedThreatPenalty: 60,
  defenseWeight: 30,
  endgameSeedAdvantage: 50,
};

export const DEFAULT_MASTER_CONFIG: Required<MasterSearchConfig> = {
  maxDepth: 10,
  maxTimeMs: 500,
  adaptiveTime: true,
  minDepth: 1,
  weights: DEFAULT_MASTER_WEIGHTS,
  tieThreshold: 10,
  variationProbability: 0.0,
  rng: Math.random,
  useTranspositionTable: true,
  allowTacticalExtensions: true,
  maxExtensions: 2,
  enableEndgameSolver: true,
  endgameConfig: DEFAULT_ENDGAME_CONFIG,
};

/**
 * 5-Tier Position Evaluator for Master AI
 * Evaluates:
 * 1. Match Outcome (Forced win/loss above any temporary advantage)
 * 2. Round Outcome (Settlement consequences, next round pit pairs, survival margin)
 * 3. Storage Advantage & Seed Conservation
 * 4. Tactical Opportunities (Captures, bonus ownership, aggressive bonus denial, 3-seed threats)
 * 5. Positional Quality (Mobility, pit protection, seed vulnerability, future options)
 */
export function evaluateMasterPosition(
  state: GameState,
  player: Player,
  weights: MasterEvaluationWeights = DEFAULT_MASTER_WEIGHTS,
  depth: number = 0
): number {
  const opponent: Player = getTwoPlayerOpponent(player);
  const pRecord = getPlayerStateRecord(state, player);
  const oRecord = getPlayerStateRecord(state, opponent);
  const playerBoardSeeds = getPlayerSideSeeds(state, player);
  const oppBoardSeeds = getPlayerSideSeeds(state, opponent);
  const totalBoardSeeds = playerBoardSeeds + oppBoardSeeds;

  const pStorage = pRecord?.storage ?? 0;
  const oStorage = oRecord?.storage ?? 0;

  // Tier 1: Match Outcome (Highest Priority)
  if (state.phase === "MATCH_END" || (state.phase === "ROUND_SETTLEMENT" && isMatchOver(state))) {
    if (state.winner === player) {
      return weights.matchWin - depth;
    }
    if (state.winner === opponent) {
      return -weights.matchWin + depth;
    }
    if (pStorage >= 5 && oStorage < 5) {
      return weights.matchWin - depth;
    }
    if (oStorage >= 5 && pStorage < 5) {
      return -weights.matchWin + depth;
    }
    return 0;
  }

  // During PLAYING phase: Check for immediate round-settlement or mathematically guaranteed match win/loss
  if (shouldEndRound(state)) {
    const finalP = pStorage + playerBoardSeeds;
    const finalO = oStorage + oppBoardSeeds;
    if (finalP < 5 && finalO >= 5) {
      return -weights.matchWin + depth;
    }
    if (finalO < 5 && finalP >= 5) {
      return weights.matchWin - depth;
    }
    if (finalP < 5 && finalO < 5) {
      return 0;
    }
  }
  if (oStorage + totalBoardSeeds < 5 && pStorage >= 5) {
    return weights.matchWin - depth;
  }
  if (pStorage + totalBoardSeeds < 5 && oStorage >= 5) {
    return -weights.matchWin + depth;
  }

  // Tier 2: Round Outcome (Settlement & Next Round Preparation)
  if (state.phase === "ROUND_SETTLEMENT") {
    if (pStorage < 5 && oStorage >= 5) {
      return -weights.matchWin + depth;
    }
    if (oStorage < 5 && pStorage >= 5) {
      return weights.matchWin - depth;
    }
    if (pStorage < 5 && oStorage < 5) {
      return 0;
    }

    let roundScore = 0;
    if (pStorage > oStorage) {
      roundScore += weights.roundWin;
    } else if (oStorage > pStorage) {
      roundScore -= weights.roundWin;
    }

    const openPairs = calculateOpenPairs(
      state.players.player1.storage,
      state.players.player2.storage
    );
    const pPairs = Math.min(Math.floor(pStorage / INITIAL_SEEDS_PER_PIT), 7);
    const oPairs = Math.min(Math.floor(oStorage / INITIAL_SEEDS_PER_PIT), 7);
    const pReserve = Math.max(0, pStorage - openPairs * INITIAL_SEEDS_PER_PIT);
    const oReserve = Math.max(0, oStorage - openPairs * INITIAL_SEEDS_PER_PIT);

    roundScore += (pPairs - oPairs) * weights.openPairsWeight;
    roundScore += (pStorage - oStorage) * weights.storageWeight;
    roundScore += (pReserve - oReserve) * 25;
    return roundScore - depth;
  }

  // Tier 3: Storage Advantage, Next-Round Pit Pairs Capacity, & Disqualification Margin
  const storageScore = (pStorage - oStorage) * weights.storageWeight;
  let boardSeedScore = (playerBoardSeeds - oppBoardSeeds) * weights.boardSeedWeight;

  if (totalBoardSeeds <= 14) {
    boardSeedScore += (playerBoardSeeds - oppBoardSeeds) * weights.endgameSeedAdvantage;
  }

  // Survival margin & pit-pair progression awareness while in round
  let survivalAndPairScore = 0;
  const pCapPairs = Math.min(Math.floor(pStorage / INITIAL_SEEDS_PER_PIT), 7);
  const oCapPairs = Math.min(Math.floor(oStorage / INITIAL_SEEDS_PER_PIT), 7);
  survivalAndPairScore += (pCapPairs - oCapPairs) * 40;

  if (totalBoardSeeds <= 20) {
    if (pStorage < 5) {
      survivalAndPairScore -= (5 - pStorage) * 240;
    }
    if (oStorage < 5) {
      survivalAndPairScore += (5 - oStorage) * 240;
    }
  }

  // Tier 4: Tactical Opportunities, Exact Capture Geometry & Bonus Control
  const playerBonuses = getClaimableBonusPits(state, player).length;
  const oppBonuses = getClaimableBonusPits(state, opponent).length;
  const bonusScore =
    playerBonuses * (weights.bonusWeight + 4 * weights.storageWeight) -
    oppBonuses * (weights.opponentBonusPenalty + 4 * weights.storageWeight);

  let threeSeedBonusSetups = 0;
  let oppThreeSeedThreats = 0;
  let protectedSeeds = 0;
  let ownActivePits = 0;
  let oppActivePits = 0;

  for (let i = 0; i < state.pits.length; i++) {
    const pit = state.pits[i];
    if (pit.status !== "OPEN" || pit.seeds <= 0) continue;

    if (pit.owner === player) {
      ownActivePits++;
      if (pit.seeds === BONUS_THRESHOLD - 1) {
        threeSeedBonusSetups++;
      }
      if (pit.seeds >= 4 && !pit.bonusAvailable) {
        protectedSeeds += 1;
      }
    } else if (pit.owner === opponent) {
      oppActivePits++;
      if (pit.seeds === BONUS_THRESHOLD - 1) {
        oppThreeSeedThreats++;
      }
    }
  }

  // Exact zero-clone capture geometry: measure active immediate capture threats and our exposed stacks
  const directThreats = analyzeDirectCaptureThreats(state);
  let bestActiveThreat = 0;
  let totalOppThreat = 0;
  let totalOwnThreat = 0;

  for (const threat of directThreats) {
    if (threat.attackerOwner === player) {
      totalOwnThreat += threat.targetSeeds;
      if (state.currentPlayer === player && threat.targetSeeds > bestActiveThreat) {
        bestActiveThreat = threat.targetSeeds;
      }
    } else if (threat.attackerOwner === opponent) {
      totalOppThreat += threat.targetSeeds;
      if (state.currentPlayer === opponent && threat.targetSeeds > bestActiveThreat) {
        bestActiveThreat = threat.targetSeeds;
      }
    }
  }

  // Bounding static capture-threat weights strictly below actual execution gain avoids
  // preferring an unrealized capture setup over actually executing the capture.
  const threatScore =
    (state.currentPlayer === player
      ? Math.min(bestActiveThreat * 65, 650)
      : -Math.min(bestActiveThreat * 75, 750)) +
    Math.min(totalOwnThreat, 20) * 12 -
    Math.min(totalOppThreat, 20) * 18;

  const tacticalScore =
    threeSeedBonusSetups * weights.threeSeedBonusSetupWeight -
    oppThreeSeedThreats * weights.opponentThreeSeedThreatPenalty +
    threatScore;

  // Tier 5: Positional Quality (Mobility, Starvation Tempo, & Defense)
  const activeSideMoves = state.currentPlayer === player ? ownActivePits : oppActivePits;
  const mobilityScore =
    (state.currentPlayer === player ? 1 : -1) *
    activeSideMoves *
    weights.mobilityWeight;

  // Tempo bonus when compressing opponent down to 0 or 1 active pits (starvation / auto-pass)
  let tempoScore = 0;
  if (oppActivePits <= 1) {
    tempoScore += oppActivePits === 0 ? weights.mobilityWeight * 3 : Math.round(weights.mobilityWeight * 1.5);
  }
  if (ownActivePits <= 1) {
    tempoScore -= ownActivePits === 0 ? weights.mobilityWeight * 3 : Math.round(weights.mobilityWeight * 1.5);
  }

  const defenseScore = protectedSeeds * weights.defenseWeight;

  return (
    storageScore +
    survivalAndPairScore +
    boardSeedScore +
    bonusScore +
    tacticalScore +
    mobilityScore +
    tempoScore +
    defenseScore
  );
}

const MAX_KILLER_PLIES = 40;

interface MasterSearchContext {
  deadline: number;
  allowInterrupt: boolean;
  interrupted: boolean;
  nodesEvaluated: number;
  ttHits: number;
  tt: Map<string, TTEntry>;
  killers: number[][];
  history: Record<string, number[]>;
  weights: MasterEvaluationWeights;
  allowTacticalExtensions: boolean;
  maxExtensions: number;
  useTT: boolean;
}

function masterScoreToTT(score: number, ply: number, matchWinScore: number): number {
  const mateThreshold = matchWinScore - 10_000;
  if (score >= mateThreshold) return score + ply;
  if (score <= -mateThreshold) return score - ply;
  return score;
}

function masterScoreFromTT(score: number, ply: number, matchWinScore: number): number {
  const mateThreshold = matchWinScore - 10_000;
  if (score >= mateThreshold) return score - ply;
  if (score <= -mateThreshold) return score + ply;
  return score;
}

function recordKillerMove(context: MasterSearchContext, ply: number, pitId: number): void {
  if (ply < 0 || ply >= MAX_KILLER_PLIES) return;
  const slot = context.killers[ply];
  if (!slot) {
    context.killers[ply] = [pitId];
    return;
  }
  if (slot[0] !== pitId) {
    slot[1] = slot[0];
    slot[0] = pitId;
  }
}

function recordHistoryMove(
  context: MasterSearchContext,
  player: Player,
  pitId: number,
  depth: number
): void {
  if (!context.history[player]) {
    context.history[player] = new Array(24).fill(0);
  }
  context.history[player][pitId] = Math.min(
    250_000,
    (context.history[player][pitId] ?? 0) + depth * depth * 16
  );
}

/**
 * Interior move ordering for Master minimax nodes:
 * TT move -> Direct immediate captures -> Killer moves -> History heuristic + seed count.
 */
function getMasterCandidateMoves(
  state: GameState,
  player: Player,
  ply: number,
  ttBestMove: number | null,
  context: MasterSearchContext
): number[] {
  const legalPits = getLegalStartingPits(state, player);

  if (legalPits.length <= 1) {
    return legalPits;
  }

  const directThreats = analyzeDirectCaptureThreats(state);
  const directCaptureMap = new Map<number, number>();
  for (const t of directThreats) {
    if (t.attackerOwner === player) {
      const prev = directCaptureMap.get(t.attackerPitId) ?? 0;
      if (t.targetSeeds > prev) {
        directCaptureMap.set(t.attackerPitId, t.targetSeeds);
      }
    }
  }

  const killersAtPly = context.killers[ply] ?? [];
  const historyTable = context.history[player];

  return legalPits.sort((a, b) => {
    const scoreA =
      (a === ttBestMove ? 10_000_000 : 0) +
      ((directCaptureMap.get(a) ?? 0) > 0 ? 2_000_000 + (directCaptureMap.get(a) ?? 0) * 1_000 : 0) +
      (killersAtPly[0] === a ? 1_000_000 : killersAtPly[1] === a ? 800_000 : 0) +
      (historyTable?.[a] ?? 0) +
      state.pits[a].seeds;

    const scoreB =
      (b === ttBestMove ? 10_000_000 : 0) +
      ((directCaptureMap.get(b) ?? 0) > 0 ? 2_000_000 + (directCaptureMap.get(b) ?? 0) * 1_000 : 0) +
      (killersAtPly[0] === b ? 1_000_000 : killersAtPly[1] === b ? 800_000 : 0) +
      (historyTable?.[b] ?? 0) +
      state.pits[b].seeds;

    return scoreB - scoreA;
  });
}

/**
 * Master Principal Variation Search (PVS) with Alpha-Beta pruning,
 * corrected TT bounds, killer/history ordering, and tactical capture/bonus extensions.
 */
function masterMinimax(
  state: GameState,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  originalPlayer: Player,
  context: MasterSearchContext,
  extensionsLeft: number,
  wasTactical: boolean
): number {
  context.nodesEvaluated++;

  // Frequent time check
  if (context.allowInterrupt && (context.nodesEvaluated & 15) === 0) {
    if (Date.now() >= context.deadline) {
      context.interrupted = true;
      return 0;
    }
  }

  const stateKey = context.useTT ? getComprehensiveGameStateKey(state) : null;
  let ttBestMove: number | null = null;

  if (stateKey && context.useTT) {
    const entry = context.tt.get(stateKey);
    if (entry) {
      ttBestMove = entry.bestMove;
      if (entry.depth >= depth) {
        context.ttHits++;
        const cachedScore = masterScoreFromTT(entry.score, ply, context.weights.matchWin);
        if (entry.type === "EXACT") {
          return cachedScore;
        }
        if (entry.type === "LOWERBOUND") {
          alpha = Math.max(alpha, cachedScore);
        } else if (entry.type === "UPPERBOUND") {
          beta = Math.min(beta, cachedScore);
        }
        if (alpha >= beta) {
          return cachedScore;
        }
      }
    }
  }

  // Terminal state check
  if (state.phase === "MATCH_END" || (state.phase === "ROUND_SETTLEMENT" && isMatchOver(state))) {
    return evaluateMasterPosition(state, originalPlayer, context.weights, ply);
  }
  if (state.phase === "ROUND_SETTLEMENT") {
    return evaluateMasterPosition(state, originalPlayer, context.weights, ply);
  }

  // Depth horizon check with selective tactical quiescence/extensions
  if (depth <= 0) {
    if (context.allowTacticalExtensions && extensionsLeft > 0) {
      const activePits = getSelectablePits(state);
      const totalBoardSeeds =
        getPlayerSideSeeds(state, "PLAYER_1") + getPlayerSideSeeds(state, "PLAYER_2");
      const hasImmediateLargeThreat =
        !wasTactical &&
        analyzeDirectCaptureThreats(state).some(
          (t) => t.attackerOwner === state.currentPlayer && t.targetSeeds >= 5
        );

      const isTacticallyUnstable =
        wasTactical ||
        hasImmediateLargeThreat ||
        activePits.length <= 3 ||
        totalBoardSeeds <= 16 ||
        getClaimableBonusPits(state, "PLAYER_1").length > 0 ||
        getClaimableBonusPits(state, "PLAYER_2").length > 0;

      if (isTacticallyUnstable) {
        return masterMinimax(
          state,
          1,
          ply,
          alpha,
          beta,
          originalPlayer,
          context,
          extensionsLeft - 1,
          false
        );
      }
    }
    return evaluateMasterPosition(state, originalPlayer, context.weights, ply);
  }

  const currentPlayer = state.currentPlayer;
  const isMaximizing = currentPlayer === originalPlayer;
  const candidateMoves = getMasterCandidateMoves(
    state,
    currentPlayer,
    ply,
    ttBestMove,
    context
  );

  if (candidateMoves.length === 0) {
    return evaluateMasterPosition(state, originalPlayer, context.weights, ply);
  }

  const originalAlpha = alpha;
  const originalBeta = beta;
  let bestScore = isMaximizing ? -Infinity : Infinity;
  let bestMove: number | null = candidateMoves[0];

  for (let moveIdx = 0; moveIdx < candidateMoves.length; moveIdx++) {
    const pitId = candidateMoves[moveIdx];
    const outcome = simulateTurnWithBonuses(state, pitId, originalPlayer);
    if (!outcome) {
      continue;
    }

    const childTactical = outcome.capturedSeeds >= 3 || outcome.bonusesClaimed > 0;
    let score: number;

    // Principal Variation Search (PVS) for deeper non-PV siblings
    if (moveIdx === 0 || depth <= 1) {
      score = masterMinimax(
        outcome.state,
        depth - 1,
        ply + 1,
        alpha,
        beta,
        originalPlayer,
        context,
        extensionsLeft,
        childTactical
      );
    } else if (isMaximizing) {
      score = masterMinimax(
        outcome.state,
        depth - 1,
        ply + 1,
        alpha,
        alpha + 1,
        originalPlayer,
        context,
        extensionsLeft,
        childTactical
      );
      if (!context.interrupted && score > alpha && score < beta) {
        score = masterMinimax(
          outcome.state,
          depth - 1,
          ply + 1,
          alpha,
          beta,
          originalPlayer,
          context,
          extensionsLeft,
          childTactical
        );
      }
    } else {
      score = masterMinimax(
        outcome.state,
        depth - 1,
        ply + 1,
        beta - 1,
        beta,
        originalPlayer,
        context,
        extensionsLeft,
        childTactical
      );
      if (!context.interrupted && score < beta && score > alpha) {
        score = masterMinimax(
          outcome.state,
          depth - 1,
          ply + 1,
          alpha,
          beta,
          originalPlayer,
          context,
          extensionsLeft,
          childTactical
        );
      }
    }

    if (context.interrupted) {
      return 0;
    }

    if (isMaximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMove = pitId;
      }
      alpha = Math.max(alpha, bestScore);
      if (alpha >= beta) {
        recordKillerMove(context, ply, pitId);
        recordHistoryMove(context, currentPlayer, pitId, depth);
        break; // Beta cutoff
      }
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMove = pitId;
      }
      beta = Math.min(beta, bestScore);
      if (beta <= alpha) {
        recordKillerMove(context, ply, pitId);
        recordHistoryMove(context, currentPlayer, pitId, depth);
        break; // Alpha cutoff
      }
    }
  }

  // Store in bounded Transposition Table with accurate original alpha/beta bounds
  if (stateKey && context.useTT && !context.interrupted) {
    let type: "EXACT" | "LOWERBOUND" | "UPPERBOUND" = "EXACT";
    if (bestScore <= originalAlpha) {
      type = "UPPERBOUND";
    } else if (bestScore >= originalBeta) {
      type = "LOWERBOUND";
    }
    setBoundedTTEntry(
      context.tt,
      stateKey,
      {
        depth,
        score: masterScoreToTT(bestScore, ply, context.weights.matchWin),
        type,
        bestMove,
      },
      MAX_TT_ENTRIES
    );
  }

  return bestScore;
}

/**
 * Calculates adaptive time budget for Master AI proportionally to base budget and tactical complexity.
 */
function calculateMasterAdaptiveBudget(
  legalMovesCount: number,
  totalBoardSeeds: number,
  baseMaxTimeMs: number
): number {
  if (legalMovesCount <= 1 || baseMaxTimeMs <= 0) {
    return 0;
  }
  if (legalMovesCount === 2) {
    return Math.min(baseMaxTimeMs, Math.max(120, Math.round(baseMaxTimeMs * 0.45)));
  }
  // Endgame or sharp tactical positions: allocate full budget
  if (totalBoardSeeds <= 20) {
    return baseMaxTimeMs;
  }
  return Math.max(1, Math.round(baseMaxTimeMs * 0.9));
}

/**
 * Selects the optimal move for Master AI.
 *
 * Orchestration flow:
 * 1. Hybrid Endgame Check: If endgame is tractable, execute exact solve.
 *    If solve succeeds, return exact result immediately.
 * 2. Iterative Deepening Minimax:
 *    - Deepens up to maxDepth (default: 8) within adaptive time budget.
 *    - Always commits fully completed iterations only.
 *    - Uses Master evaluation weights and 2-ply selective tactical extensions.
 *    - Deterministic tie-breaking by default.
 */
export function selectMasterMove(
  state: GameState,
  player: Player = state.currentPlayer,
  config: MasterSearchConfig = {}
): { pitId: number | null; diagnostics: MasterSearchDiagnostics } {
  const startTime = Date.now();

  if (state.phase !== "PLAYING" || state.currentPlayer !== player) {
    return {
      pitId: null,
      diagnostics: {
        bestMove: null,
        bestScore: 0,
        completedDepth: 0,
        nodesEvaluated: 0,
        ttHits: 0,
        ttEntries: 0,
        timeSpentMs: 0,
        iterationHistory: [],
        endgameSolved: false,
        searchStatus: "TERMINAL",
        interrupted: false,
        usedFallback: false,
      },
    };
  }

  const legalPits = getLegalStartingPits(state, player);

  if (legalPits.length === 0) {
    return {
      pitId: null,
      diagnostics: {
        bestMove: null,
        bestScore: 0,
        completedDepth: 0,
        nodesEvaluated: 0,
        ttHits: 0,
        ttEntries: 0,
        timeSpentMs: Date.now() - startTime,
        iterationHistory: [],
        endgameSolved: false,
        searchStatus: "NO_LEGAL_MOVES",
        interrupted: false,
        usedFallback: false,
      },
    };
  }

  if (legalPits.length === 1) {
    return {
      pitId: legalPits[0],
      diagnostics: {
        bestMove: legalPits[0],
        bestScore: 0,
        completedDepth: 1,
        nodesEvaluated: 1,
        ttHits: 0,
        ttEntries: 0,
        timeSpentMs: Date.now() - startTime,
        iterationHistory: [
          {
            depth: 1,
            bestMove: legalPits[0],
            score: 0,
            nodes: 1,
            timeMs: Date.now() - startTime,
          },
        ],
        endgameSolved: false,
        searchStatus: "SINGLE_LEGAL_MOVE",
        interrupted: false,
        usedFallback: false,
      },
    };
  }

  const mergedWeights: MasterEvaluationWeights = {
    ...DEFAULT_MASTER_WEIGHTS,
    ...(config.weights ?? {}),
  };
  const maxDepth = config.maxDepth ?? DEFAULT_MASTER_CONFIG.maxDepth;
  const baseMaxTimeMs = config.maxTimeMs ?? DEFAULT_MASTER_CONFIG.maxTimeMs;
  const adaptive = config.adaptiveTime ?? DEFAULT_MASTER_CONFIG.adaptiveTime;
  const minDepth = config.minDepth ?? DEFAULT_MASTER_CONFIG.minDepth;
  const tieThreshold = config.tieThreshold ?? DEFAULT_MASTER_CONFIG.tieThreshold;
  const variationProbability =
    config.variationProbability ?? DEFAULT_MASTER_CONFIG.variationProbability;
  const rng = config.rng ?? DEFAULT_MASTER_CONFIG.rng;
  const useTT = config.useTranspositionTable ?? DEFAULT_MASTER_CONFIG.useTranspositionTable;
  const allowTacticalExtensions =
    config.allowTacticalExtensions ?? DEFAULT_MASTER_CONFIG.allowTacticalExtensions;
  const maxExtensions = config.maxExtensions ?? DEFAULT_MASTER_CONFIG.maxExtensions;

  const totalBoardSeeds =
    getPlayerSideSeeds(state, "PLAYER_1") + getPlayerSideSeeds(state, "PLAYER_2");
  const budgetMs = adaptive
    ? calculateMasterAdaptiveBudget(legalPits.length, totalBoardSeeds, baseMaxTimeMs)
    : baseMaxTimeMs;
  const deadline = startTime + budgetMs;

  // --- Step 1: Hybrid Exact Endgame Solving ---
  const enableEndgameSolver = config.enableEndgameSolver ?? DEFAULT_MASTER_CONFIG.enableEndgameSolver;
  const rawEndgameConfig = config.endgameConfig ?? DEFAULT_MASTER_CONFIG.endgameConfig;

  if (enableEndgameSolver && isEndgameTractable(state, rawEndgameConfig) && budgetMs > 0) {
    const cappedSolverTimeMs = Math.min(
      rawEndgameConfig.maxTimeMs ?? DEFAULT_ENDGAME_CONFIG.maxTimeMs,
      Math.max(1, deadline - Date.now())
    );
    const endgameResult = solveEndgame(state, player, {
      ...rawEndgameConfig,
      maxTimeMs: cappedSolverTimeMs,
    });
    if (endgameResult && endgameResult.bestMove !== null && endgameResult.isExact) {
      return {
        pitId: endgameResult.bestMove,
        diagnostics: {
          bestMove: endgameResult.bestMove,
          bestScore: endgameResult.score,
          completedDepth: 99,
          nodesEvaluated: endgameResult.nodesExplored,
          ttHits: 0,
          ttEntries: 0,
          timeSpentMs: Date.now() - startTime,
          iterationHistory: [
            {
              depth: 99,
              bestMove: endgameResult.bestMove,
              score: endgameResult.score,
              nodes: endgameResult.nodesExplored,
              timeMs: Date.now() - startTime,
            },
          ],
          endgameSolved: true,
          endgameResult,
          searchStatus: "EXACT_ENDGAME",
          interrupted: false,
          usedFallback: false,
        },
      };
    }
    // Fall through cleanly to iterative bounded search when aborted or out of exact limits.
  }

  // --- Step 2: Iterative Deepening PVS Search ---
  const context: MasterSearchContext = {
    deadline,
    allowInterrupt: false,
    interrupted: false,
    nodesEvaluated: 0,
    ttHits: 0,
    tt: new Map<string, TTEntry>(),
    killers: [],
    history: {
      PLAYER_1: new Array(24).fill(0),
      PLAYER_2: new Array(24).fill(0),
    },
    weights: mergedWeights,
    allowTacticalExtensions,
    maxExtensions,
    useTT,
  };

  let bestCompletedScore = -Infinity;
  let completedDepth = 0;
  let interrupted = false;
  const iterationHistory: MasterSearchDiagnostics["iterationHistory"] = [];
  let rootCandidates: Array<{ pitId: number; score: number }> = [];

  const initialOrderedMoves = getOrderedCandidateMoves(state, player, null);
  let bestCompletedMove: number = initialOrderedMoves[0] ?? legalPits[0];

  // Iterative Deepening Loop
  for (let currentDepth = 1; currentDepth <= maxDepth; currentDepth++) {
    if (currentDepth > 1 && Date.now() >= deadline) {
      interrupted = true;
      break;
    }

    const iterStartTime = Date.now();
    context.allowInterrupt = currentDepth > 1;
    context.interrupted = false;

    let iterBestMove: number | null = null;
    let iterBestScore = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;
    const currentIterCandidates: Array<{ pitId: number; score: number }> = [];

    const orderedMoves =
      currentDepth === 1 || rootCandidates.length === 0
        ? initialOrderedMoves
        : [...rootCandidates]
            .sort((a, b) => b.score - a.score)
            .map((c) => c.pitId);

    for (let rootIdx = 0; rootIdx < orderedMoves.length; rootIdx++) {
      if (context.allowInterrupt && Date.now() >= deadline) {
        context.interrupted = true;
        break;
      }

      const pitId = orderedMoves[rootIdx];
      const outcome = simulateTurnWithBonuses(state, pitId, player);
      if (!outcome) continue;

      const rootTactical = outcome.capturedSeeds >= 3 || outcome.bonusesClaimed > 0;
      let score: number;

      if (rootIdx === 0 || currentDepth <= 2) {
        score = masterMinimax(
          outcome.state,
          currentDepth - 1,
          1,
          alpha,
          beta,
          player,
          context,
          maxExtensions,
          rootTactical
        );
      } else {
        score = masterMinimax(
          outcome.state,
          currentDepth - 1,
          1,
          alpha,
          alpha + 1,
          player,
          context,
          maxExtensions,
          rootTactical
        );
        if (!context.interrupted && score > alpha) {
          score = masterMinimax(
            outcome.state,
            currentDepth - 1,
            1,
            alpha,
            beta,
            player,
            context,
            maxExtensions,
            rootTactical
          );
        }
      }

      if (context.interrupted) {
        break;
      }

      currentIterCandidates.push({ pitId, score });

      if (score > iterBestScore) {
        iterBestScore = score;
        iterBestMove = pitId;
      }
      alpha = Math.max(alpha, iterBestScore);
    }

    if (context.interrupted) {
      interrupted = true;
      break;
    }

    if (iterBestMove !== null) {
      bestCompletedMove = iterBestMove;
      bestCompletedScore = iterBestScore;
      completedDepth = currentDepth;
      rootCandidates = currentIterCandidates;

      if (useTT) {
        const rootKey = getComprehensiveGameStateKey(state);
        setBoundedTTEntry(
          context.tt,
          rootKey,
          {
            depth: currentDepth,
            score: masterScoreToTT(iterBestScore, 0, mergedWeights.matchWin),
            type: "EXACT",
            bestMove: iterBestMove,
          },
          MAX_TT_ENTRIES
        );
      }

      iterationHistory.push({
        depth: currentDepth,
        bestMove: iterBestMove,
        score: iterBestScore,
        nodes: context.nodesEvaluated,
        timeMs: Date.now() - iterStartTime,
      });
    }

    // Stop early on proven forced match win / loss
    if (Math.abs(bestCompletedScore) >= mergedWeights.matchWin - 10_000) {
      break;
    }

    if (currentDepth < maxDepth && currentDepth >= minDepth && Date.now() >= deadline) {
      interrupted = true;
      break;
    }
  }

  // Tie variation (0.0 by default in Master)
  let finalMove = bestCompletedMove;
  let variedFromTopMove = false;

  if (rootCandidates.length > 1 && variationProbability > 0) {
    const topScore = bestCompletedScore;
    const tiedMoves = rootCandidates.filter(
      (c) => topScore - c.score <= tieThreshold
    );

    if (tiedMoves.length > 1) {
      const roll = rng();
      if (roll < variationProbability) {
        const pickIdx = Math.floor(rng() * tiedMoves.length);
        const chosen = tiedMoves[Math.min(pickIdx, tiedMoves.length - 1)];
        if (chosen.pitId !== bestCompletedMove) {
          finalMove = chosen.pitId;
          variedFromTopMove = true;
        }
      }
    }
  }

  const timeSpentMs = Date.now() - startTime;
  const usedFallback = completedDepth === 0;
  const searchStatus: AISearchStatus = interrupted ? "INTERRUPTED" : "COMPLETED";

  return {
    pitId: finalMove,
    diagnostics: {
      bestMove: finalMove,
      bestScore: completedDepth > 0 ? bestCompletedScore : 0,
      completedDepth,
      nodesEvaluated: context.nodesEvaluated,
      ttHits: context.ttHits,
      ttEntries: context.tt.size,
      timeSpentMs,
      iterationHistory,
      variedFromTopMove,
      endgameSolved: false,
      searchStatus,
      interrupted,
      usedFallback,
    },
  };
}
