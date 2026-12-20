import { describe, it, expect } from "vitest";
import {
  ChannemaneGame,
  createInitialGame,
  cloneGameState,
  verifySeedConservation,
  getTotalSeeds,
  getPlayerStorage,
  playTurn,
  sowFromPit,
  claimBonus,
  executeRoundSettlement,
  setupNextRound,
  checkAndHandleMatchEnd,
  getSelectablePits,
  getClaimableBonusPits,
  isPlayer,
  type GameState,
  type Player,
} from "../../src/engine";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertBoardIntegrity(state: GameState): void {
  expect(verifySeedConservation(state)).toBe(true);
  expect(state.seedsInHand).toBe(0);
  for (const pit of state.pits) {
    expect(pit.seeds).toBeGreaterThanOrEqual(0);
    if (pit.status === "CLOSED") {
      expect(pit.seeds).toBe(0);
      expect(pit.bonusAvailable).toBe(false);
    }
  }
  const allPlayers: Player[] = [
    "PLAYER_1",
    "PLAYER_2",
    "PLAYER_3",
    "PLAYER_4",
    "PLAYER_5",
    "PLAYER_6",
  ];
  const count = state.playerCount ?? 2;
  for (let i = 0; i < count; i++) {
    expect(getPlayerStorage(state, allPlayers[i])).toBeGreaterThanOrEqual(0);
  }
}

describe("Stage 1 Core Engine Stability & 2P–6P Invariants", () => {
  it("halts cyclic continuous sowing before scooping at MAX_SCOOPS without leaving seeds in hand", () => {
    // 3 open pits [1, 2, 1] = 4 seeds (>= 4 threshold in 2P/3P) form an infinite continuous-sowing cycle
    const atomicState = createInitialGame("PLAYER_1");
    for (let i = 0; i < atomicState.pits.length; i++) {
      atomicState.pits[i].seeds = 0;
      if (i > 2) atomicState.pits[i].status = "CLOSED";
    }
    atomicState.pits[0].seeds = 1;
    atomicState.pits[1].seeds = 2;
    atomicState.pits[2].seeds = 1;
    atomicState.players.player1.storage = 33;
    atomicState.players.player2.storage = 33;

    const sowRes = sowFromPit(atomicState, 0);
    expect(sowRes.success).toBe(true);
    expect(atomicState.seedsInHand).toBe(0);
    expect(verifySeedConservation(atomicState)).toBe(true);

    // ChannemaneGame.selectPit also terminates safely without hanging or stranding hand seeds
    const sim = new ChannemaneGame("PLAYER_1", createInitialGame("PLAYER_1"));
    const setupState = sim.getState();
    for (let i = 0; i < setupState.pits.length; i++) {
      setupState.pits[i].seeds = 0;
      if (i > 2) setupState.pits[i].status = "CLOSED";
    }
    setupState.pits[0].seeds = 1;
    setupState.pits[1].seeds = 2;
    setupState.pits[2].seeds = 1;
    setupState.players.player1.storage = 33;
    setupState.players.player2.storage = 33;

    const boundedSim = new ChannemaneGame("PLAYER_1", setupState);
    const turnRes = boundedSim.selectPit(0);
    expect(turnRes.success).toBe(true);
    const afterState = boundedSim.getState();
    expect(afterState.seedsInHand).toBe(0);
    expect(verifySeedConservation(afterState)).toBe(true);
  });

  it("auto-passes across multiple empty opponents on claimBonus in 4P–6P and refuses mid-turn player switch", () => {
    // 4-player mode: P1 claims its final 4 seeds in a bonus pit; P2 & P3 have 0 seeds; P4 has seeds
    const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 4);
    for (const pit of state.pits) pit.seeds = 0;
    state.pits[0].seeds = 4;
    state.pits[0].bonusAvailable = true;
    state.pits[12].seeds = 5; // Belongs to PLAYER_4
    state.players.player1.storage = 71;

    const bonusRes = claimBonus(state, 0, "PLAYER_1");
    expect(bonusRes.success).toBe(true);
    if (bonusRes.success) {
      expect(bonusRes.data.roundEnded).toBe(false);
    }
    expect(state.currentPlayer).toBe("PLAYER_4");
    expect(state.players.player1.storage).toBe(75);
    expect(verifySeedConservation(state)).toBe(true);

    // Mid-sowing bonus claim must NEVER switch currentPlayer before turn finishes
    const midSowState = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 3);
    for (const pit of midSowState.pits) pit.seeds = 0;
    midSowState.pits[0].seeds = 4;
    midSowState.pits[0].bonusAvailable = true;
    midSowState.pits[5].seeds = 5; // Belongs to PLAYER_2
    midSowState.turnPhase = "SOWING";
    midSowState.seedsInHand = 1;
    midSowState.players.player1.storage = 65;

    const midRes = claimBonus(midSowState, 0, "PLAYER_1");
    expect(midRes.success).toBe(true);
    expect(midSowState.currentPlayer).toBe("PLAYER_1");
  });

  it("emits exact CAPTURE newStorageTotal for PLAYER_5 and PLAYER_6 and maintains finalized state parity", () => {
    for (const playerCount of [5, 6] as const) {
      const targetPlayer: Player = playerCount === 5 ? "PLAYER_5" : "PLAYER_6";
      const capturePitOwnerStart = playerCount === 5 ? 16 : 20;
      const state = createInitialGame(targetPlayer, "local", null, "PLAYER_2", playerCount);
      for (const pit of state.pits) pit.seeds = 0;

      // Put 1 seed in P(start), 0 in P(start+1), 0 in P(start+2), 7 in P(start+3) -> 1 drop into +1, capture +3
      state.pits[capturePitOwnerStart].seeds = 1;
      const capturePit = capturePitOwnerStart + 3;
      state.pits[capturePit].seeds = 7;
      // Put seeds elsewhere so round does not end immediately (5P threshold 5, 6P threshold 6)
      state.pits[0].seeds = 8;
      if (targetPlayer === "PLAYER_5" && state.players.player5) {
        state.players.player5.storage = playerCount === 5 ? 84 : 104;
      } else if (targetPlayer === "PLAYER_6" && state.players.player6) {
        state.players.player6.storage = 104;
      }
      // Adjust p1 storage for exact conservation
      if (playerCount === 5) {
        state.players.player1.storage = 100 - 1 - 7 - 8 - (state.players.player5?.storage ?? 0);
      } else {
        state.players.player1.storage = 120 - 1 - 7 - 8 - (state.players.player6?.storage ?? 0);
      }

      const atomicState = cloneGameState(state);
      const atomicRes = playTurn(atomicState, capturePitOwnerStart);
      expect(atomicRes.success).toBe(true);

      const game = new ChannemaneGame(targetPlayer, state);
      const startRes = game.startTurn(capturePitOwnerStart);
      expect(startRes.success).toBe(true);
      const stepRes = game.stepTurn();
      expect(stepRes.success).toBe(true);
      const capPrompt = game.stepTurn();
      expect(capPrompt.success).toBe(true);
      if (capPrompt.success) {
        expect(capPrompt.data.type).toBe("WAITING_FOR_CAPTURE");
      }
      const capConfirm = game.confirmCapture(capturePit);
      expect(capConfirm.success).toBe(true);

      const lastTurn = game.getLastTurnResult();
      expect(lastTurn).not.toBeNull();
      const captureEvent = lastTurn?.animationEvents?.find((e) => e.type === "CAPTURE");
      const expectedStorage = playerCount === 5 ? 84 + 7 : 104 + 7;
      expect(captureEvent).toBeDefined();
      if (captureEvent && captureEvent.type === "CAPTURE") {
        expect(captureEvent.capturingPlayer).toBe(targetPlayer);
        expect(captureEvent.newStorageTotal).toBe(expectedStorage);
      }

      const simAfter = game.getState();
      expect(simAfter.selectedPit).toBe(atomicState.selectedPit);
      expect(simAfter.lastPit).toBe(atomicState.lastPit);
      expect(simAfter.turnPhase).toBe(atomicState.turnPhase);
      expect(simAfter.currentPlayer).toBe(atomicState.currentPlayer);
    }
  });

  it("clones preSettlementState inside getLastTurnResult and rejects post-MATCH_END setupNextRound", () => {
    const state = createInitialGame("PLAYER_1");
    for (const pit of state.pits) pit.seeds = 0;
    state.pits[0].seeds = 1;
    state.pits[1].seeds = 0;
    state.pits[2].seeds = 0;
    state.pits[3].seeds = 2; // Captured -> remaining board seeds = 0 < 4 -> settles!
    state.players.player1.storage = 65;
    state.players.player2.storage = 2;

    const sim = new ChannemaneGame("PLAYER_1", state);
    const turnRes = sim.selectPit(0);
    expect(turnRes.success).toBe(true);
    expect(sim.getState().phase).toBe("MATCH_END");

    const fromLastTurn = sim.getLastTurnResult()?.roundSettlement?.preSettlementState;
    expect(fromLastTurn).toBeDefined();
    if (fromLastTurn) {
      fromLastTurn.players.player1.storage = 999;
    }
    expect(sim.getPreSettlementState()?.players.player1.storage).toBe(67);

    const postMatchState = sim.getState();
    const illegalSetup = setupNextRound(postMatchState);
    expect(illegalSetup.success).toBe(false);
    expect(postMatchState.phase).toBe("MATCH_END");
  });

  it("preserves verifySeedConservation across 3P simultaneous match-end, 3P recovery -> match-end, and 4P/5P/6P final eliminations", () => {
    // 1. 3P simultaneous disqualification (75 seeds total preserved on direct MATCH_END)
    const state3Sim = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 3);
    for (const p of state3Sim.pits) p.seeds = 0;
    state3Sim.players.player1.storage = 3;
    state3Sim.players.player2.storage = 2;
    state3Sim.players.player3!.storage = 70;
    state3Sim.phase = "ROUND_SETTLEMENT";
    const res3Sim = setupNextRound(state3Sim);
    expect(res3Sim.success).toBe(true);
    expect(state3Sim.phase).toBe("MATCH_END");
    expect(getTotalSeeds(state3Sim)).toBe(75);
    expect(verifySeedConservation(state3Sim)).toBe(true);

    // 2. 3P single disqualification -> 50-seed recovery -> final match end preserves conservation
    const state3Rec = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 3);
    for (const p of state3Rec.pits) p.seeds = 0;
    state3Rec.players.player1.storage = 3;
    state3Rec.players.player2.storage = 40;
    state3Rec.players.player3!.storage = 32;
    state3Rec.phase = "ROUND_SETTLEMENT";
    expect(setupNextRound(state3Rec).success).toBe(true);
    expect(state3Rec.removedSeeds).toBe(25);
    expect(getTotalSeeds(state3Rec)).toBe(50);
    expect(verifySeedConservation(state3Rec)).toBe(true);

    for (const p of state3Rec.pits) p.seeds = 0;
    state3Rec.players.player2.storage = 4;
    state3Rec.players.player3!.storage = 46;
    state3Rec.phase = "ROUND_SETTLEMENT";
    expect(setupNextRound(state3Rec).success).toBe(true);
    expect(state3Rec.phase).toBe("MATCH_END");
    expect(verifySeedConservation(state3Rec)).toBe(true);

    // 3. 4P / 5P / 6P final elimination via setupNextRound keeps total + removedSeeds exact
    const state4Final = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 4);
    state4Final.disqualifiedPlayers = ["PLAYER_2", "PLAYER_4"];
    state4Final.removedSeeds = 40;
    for (const p of state4Final.pits) p.seeds = 0;
    state4Final.players.player1.storage = 2;
    state4Final.players.player3!.storage = 38;
    state4Final.phase = "ROUND_SETTLEMENT";
    expect(setupNextRound(state4Final).success).toBe(true);
    expect(state4Final.phase).toBe("MATCH_END");
    expect(verifySeedConservation(state4Final)).toBe(true);

    const state6Final = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 6);
    state6Final.disqualifiedPlayers = ["PLAYER_2", "PLAYER_3", "PLAYER_4", "PLAYER_5"];
    state6Final.removedSeeds = 80;
    for (const p of state6Final.pits) p.seeds = 0;
    state6Final.players.player1.storage = 37;
    state6Final.players.player6!.storage = 3;
    state6Final.phase = "ROUND_SETTLEMENT";
    expect(setupNextRound(state6Final).success).toBe(true);
    expect(state6Final.phase).toBe("MATCH_END");
    expect(state6Final.winner).toBe("PLAYER_1");
    expect(verifySeedConservation(state6Final)).toBe(true);
  });

  it("supports PLAYER_5 and PLAYER_6 in isPlayer type guard and resets 2P tie round starter cleanly", () => {
    expect(isPlayer("PLAYER_5")).toBe(false);
    expect(isPlayer("PLAYER_5", false, false, true, false)).toBe(true);
    expect(isPlayer("PLAYER_6", false, false, false, true)).toBe(true);

    const tieState = createInitialGame("PLAYER_2", "local", null, "PLAYER_2", 2);
    for (const pit of tieState.pits) pit.seeds = 0;
    tieState.players.player1.storage = 35;
    tieState.players.player2.storage = 35;
    tieState.roundWinner = null;
    tieState.currentPlayer = "PLAYER_1";
    tieState.phase = "ROUND_SETTLEMENT";
    expect(setupNextRound(tieState).success).toBe(true);
    expect(tieState.currentPlayer).toBe("PLAYER_2");
  });

  it("fuzzes deterministic full multi-round games across 2P, 3P, 4P, 5P, and 6P keeping all invariants intact", { timeout: 20000 }, () => {
    const rng = mulberry32(20261220);

    for (const playerCount of [2, 3, 4, 5, 6] as const) {
      for (let matchIdx = 0; matchIdx < 2; matchIdx++) {
        const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", playerCount);
        let guard = 0;

        while (state.phase !== "MATCH_END" && guard++ < 400) {
          assertBoardIntegrity(state);

          // Periodically assert invalid move rejection does not mutate state
          if (guard % 20 === 1) {
            const snapshotBeforeInvalid = JSON.stringify(state);
            const badRes = playTurn(state, 999);
            expect(badRes.success).toBe(false);
            expect(JSON.stringify(state)).toBe(snapshotBeforeInvalid);
          }

          if (state.phase === "ROUND_SETTLEMENT") {
            const matchRes = checkAndHandleMatchEnd(state);
            if (!matchRes.isMatchEnd) {
              const nextRes = setupNextRound(state);
              expect(nextRes.success).toBe(true);
            }
            continue;
          }

          const bonusPits = getClaimableBonusPits(state);
          if (bonusPits.length > 0 && rng() < 0.35) {
            const bPit = bonusPits[Math.floor(rng() * bonusPits.length)];
            const bRes = claimBonus(state, bPit, state.pits[bPit].owner);
            expect(bRes.success).toBe(true);
            assertBoardIntegrity(state);
            continue;
          }

          const legalPits = getSelectablePits(state);
          if (legalPits.length === 0) {
            const settled = executeRoundSettlement(state);
            expect(settled.success).toBe(true);
            assertBoardIntegrity(state);
            continue;
          }

          const chosenPit = legalPits[Math.floor(rng() * legalPits.length)];
          const res = playTurn(state, chosenPit);
          expect(res.success).toBe(true);
          assertBoardIntegrity(state);
        }

        assertBoardIntegrity(state);
      }
    }
  });
});
