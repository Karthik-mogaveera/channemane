/**
 * Curated 12-Scenario Authoritative Tactical Position Validation Suite
 *
 * Every position conserves all 70 seeds cleanly and verifies Master AI tactical
 * and strategic accuracy across Channemane scenarios.
 */

import { describe, it, expect } from "vitest";
import { createInitialGame, verifySeedConservation } from "../../src/engine/board";
import { selectMasterMove } from "../../src/engine/ai/master";
import type { GameState } from "../../src/engine/types";

function makeCustomBoard(
  p1Storage: number,
  p2Storage: number,
  pitSeeds: Record<number, number>
): GameState {
  const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
  for (let i = 0; i < 14; i++) {
    state.pits[i].seeds = pitSeeds[i] ?? 0;
  }
  state.players.player1.storage = p1Storage;
  state.players.player2.storage = p2Storage;
  if (!verifySeedConservation(state)) {
    throw new Error("Test setup must conserve 70 seeds cleanly");
  }
  return state;
}

describe("Curated Tactical Position Validation Suite (12 Archetypes)", () => {
  it("1. Immediate match-winning capture (< 5 opponent survival)", () => {
    const state = makeCustomBoard(4, 62, { 12: 1, 1: 1, 7: 2 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(12);
    expect(res.diagnostics.bestScore).toBeGreaterThanOrEqual(900_000);
  });

  it("2. Immediate round-winning capture leading to round settlement", () => {
    const state = makeCustomBoard(33, 30, { 11: 1, 0: 5, 7: 1 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(11);
  });

  it("3. Creates own tempo/structure cleanly and avoids feeding opponent 3->4 bonus", () => {
    // Pit 13 drops 1 seed into opponent pit 0 (3 -> 4, gifting P1 +4), while pit 9 avoids pit 0 and forces P1 to break their 3-seed pit!
    const state = makeCustomBoard(31, 31, { 13: 1, 0: 3, 9: 4 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).not.toBe(13);
    expect(res.pitId).toBe(9);
  });

  it("4. Own 4-seed bonus setup creation when round continues (>= 5 remaining seeds)", () => {
    const state = makeCustomBoard(30, 31, { 7: 1, 8: 3, 10: 2, 2: 3 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(7);
  });

  it("5. Expires opponent's unclaimed 4-seed bonus (4 -> 5 seeds) on contact", () => {
    // Pit 0 holds an unclaimed 4-seed P1 bonus. Playing 13 drops 1 seed into pit 0 (4->5, expiring the bonus!).
    const state = makeCustomBoard(30, 30, { 13: 1, 0: 4, 9: 3, 6: 2 });
    state.pits[0].bonusAvailable = true;
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(13);
  });

  it("6. Multi-scoop continuous sowing across opponent pit into big capture", () => {
    const state = makeCustomBoard(25, 25, { 12: 1, 0: 3, 5: 10, 6: 5, 8: 1 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(12);
  });

  it("7. Avoids greedy capture trap that exposes large 10-seed stack to counter-capture", () => {
    const state = makeCustomBoard(25, 25, { 12: 1, 1: 1, 7: 1, 9: 10, 6: 1, 3: 6 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).not.toBe(12);
    expect([7, 9]).toContain(res.pitId);
  });

  it("8. Defensively rescues exposed 9-seed stack from immediate 2-hop capture threat", () => {
    const state = makeCustomBoard(25, 25, { 9: 9, 11: 3, 5: 2, 3: 6 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(9);
  });

  it("9. Survival cutoff rescue when storage is below 5 seeds (< 5 match elimination cliff)", () => {
    const state = makeCustomBoard(60, 4, { 12: 1, 1: 2, 10: 1, 2: 2 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(12);
  });

  it("10. Starvation & auto-pass tempo exploitation (wipes opponent's last active pit)", () => {
    // Pit 12 (1) -> 13 -> captures pit 1 (2 seeds), wiping P1's only active pit and forcing auto-pass!
    const state = makeCustomBoard(30, 30, { 12: 1, 1: 2, 8: 2, 9: 3, 10: 2 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(12);
  });

  it("11. Exact tractable 4-seed endgame win verified by Hybrid Exact Endgame Solver", () => {
    const state = makeCustomBoard(34, 32, { 12: 1, 1: 2, 7: 1 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(12);
    expect(res.diagnostics.endgameSolved).toBe(true);
    expect(res.diagnostics.endgameResult?.isExact).toBe(true);
  });

  it("12. Single-legal-move instant execution fast path", () => {
    const state = makeCustomBoard(30, 30, { 10: 6, 0: 4 });
    const res = selectMasterMove(state, "PLAYER_2", { maxTimeMs: 300 });
    expect(res.pitId).toBe(10);
    expect(res.diagnostics.nodesEvaluated).toBe(1);
    expect(res.diagnostics.searchStatus).toBe("SINGLE_LEGAL_MOVE");
  });
});
