/**
 * Exclusive AI Difficulty Dispatch, Worker Routing & Cancellation Tests
 *
 * Verifies with function spies that:
 * 1. Beginner dispatches exclusively to selectBeginnerMove (never Expert/Master).
 * 2. Expert dispatches exclusively to expertAIClient.requestDecision -> selectExpertMove.
 * 3. Master dispatches exclusively to expertAIClient.requestMasterDecision -> selectMasterMove.
 * 4. Exclusivity holds for both Human-first and AI-first openings and across restarts / switches.
 * 5. Rapid difficulty/mode switches cancel stale AI decisions and prevent stale callbacks.
 * 6. ExpertAIClient validates Web Worker response types and recovers cleanly on worker error.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  selectBeginnerSpy: vi.fn(),
  selectExpertSpy: vi.fn(),
  selectMasterSpy: vi.fn(),
  realBeginner: null as any,
  realExpert: null as any,
  realMaster: null as any,
}));

vi.mock("../../src/engine/ai/beginner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/ai/beginner")>();
  mocks.realBeginner = actual.selectBeginnerMove;
  mocks.selectBeginnerSpy.mockImplementation(actual.selectBeginnerMove);
  return {
    ...actual,
    selectBeginnerMove: mocks.selectBeginnerSpy,
  };
});

vi.mock("../../src/engine/ai/expert", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/ai/expert")>();
  mocks.realExpert = actual.selectExpertMove;
  mocks.selectExpertSpy.mockImplementation(actual.selectExpertMove);
  return {
    ...actual,
    selectExpertMove: mocks.selectExpertSpy,
  };
});

vi.mock("../../src/engine/ai/master", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/ai/master")>();
  mocks.realMaster = actual.selectMasterMove;
  mocks.selectMasterSpy.mockImplementation(actual.selectMasterMove);
  return {
    ...actual,
    selectMasterMove: mocks.selectMasterSpy,
  };
});

vi.mock("../../src/three/Board3D", async () => {
  const { Board3DTestDouble } = await import("./helpers/board3dTestDouble");
  return { Board3D: Board3DTestDouble };
});

import { App } from "../../src/App";
import { createInitialGame } from "../../src/engine/board";
import { expertAIClient } from "../../src/engine/ai/expertClient";

describe("AI Difficulty Exclusive Dispatch & Worker Safety", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
    if (mocks.realBeginner) mocks.selectBeginnerSpy.mockImplementation(mocks.realBeginner);
    if (mocks.realExpert) mocks.selectExpertSpy.mockImplementation(mocks.realExpert);
    if (mocks.realMaster) mocks.selectMasterSpy.mockImplementation(mocks.realMaster);
    mocks.selectBeginnerSpy.mockClear();
    mocks.selectExpertSpy.mockClear();
    mocks.selectMasterSpy.mockClear();
  });

  afterEach(() => {
    expertAIClient.cancelPendingSearch();
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advanceAITurnTimers() {
    // Phase 1: Clear 800ms turn-start notification popup
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    // Phase 2: Fire scheduled AI thinking timer (300ms / 500ms) + async promise resolution
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    // Phase 3: Flush microtasks
    await act(async () => {
      await Promise.resolve();
    });
  }

  async function launchDifficultyFromMenu(
    difficulty: "beginner" | "expert" | "master",
    firstPlayer: "player" | "ai"
  ) {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("menu-btn-ai"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`difficulty-btn-${difficulty}`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`first-player-${firstPlayer}-btn`));
    });
    expect(screen.getByTestId("game-screen-layout")).toHaveAttribute(
      "data-ai-difficulty",
      difficulty
    );
  }

  it("Beginner AI-first dispatches ONLY to selectBeginnerMove once per turn and never Expert/Master", async () => {
    const expertClientSpy = vi.spyOn(expertAIClient, "requestDecision");
    const masterClientSpy = vi.spyOn(expertAIClient, "requestMasterDecision");

    await launchDifficultyFromMenu("beginner", "ai");
    await advanceAITurnTimers();

    expect(mocks.selectBeginnerSpy).toHaveBeenCalledTimes(1);
    expect(expertClientSpy).not.toHaveBeenCalled();
    expect(masterClientSpy).not.toHaveBeenCalled();
    expect(mocks.selectExpertSpy).not.toHaveBeenCalled();
    expect(mocks.selectMasterSpy).not.toHaveBeenCalled();
  });

  it("Expert AI-first dispatches ONLY to requestDecision -> selectExpertMove and never Beginner/Master", async () => {
    const expertClientSpy = vi.spyOn(expertAIClient, "requestDecision");
    const masterClientSpy = vi.spyOn(expertAIClient, "requestMasterDecision");

    const state = createInitialGame("PLAYER_2", "ai", "expert", "PLAYER_2");
    render(
      <App
        initialScreen="GAME"
        initialGameMode="ai"
        initialDifficulty="expert"
        initialGameState={state}
        initialAnimationSettings={{ enabled: false }}
      />
    );

    await advanceAITurnTimers();

    expect(expertClientSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectExpertSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectBeginnerSpy).not.toHaveBeenCalled();
    expect(masterClientSpy).not.toHaveBeenCalled();
    expect(mocks.selectMasterSpy).not.toHaveBeenCalled();
  });

  it("Master AI-first dispatches ONLY to requestMasterDecision -> selectMasterMove and never Beginner/Expert", async () => {
    const expertClientSpy = vi.spyOn(expertAIClient, "requestDecision");
    const masterClientSpy = vi.spyOn(expertAIClient, "requestMasterDecision");

    const state = createInitialGame("PLAYER_2", "ai", "master", "PLAYER_2");
    render(
      <App
        initialScreen="GAME"
        initialGameMode="ai"
        initialDifficulty="master"
        initialGameState={state}
        initialAnimationSettings={{ enabled: false }}
      />
    );

    await advanceAITurnTimers();

    expect(masterClientSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectMasterSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectBeginnerSpy).not.toHaveBeenCalled();
    expect(expertClientSpy).not.toHaveBeenCalled();
    expect(mocks.selectExpertSpy).not.toHaveBeenCalled();
  });

  it("Human-first Master game stays silent on Human turn, then triggers ONLY Master after Human move finishes", async () => {
    const expertClientSpy = vi.spyOn(expertAIClient, "requestDecision");
    const masterClientSpy = vi.spyOn(expertAIClient, "requestMasterDecision");

    const state = createInitialGame("PLAYER_1", "ai", "master", "PLAYER_2");
    state.pits[0].seeds = 1;
    state.pits[1].seeds = 0;
    state.pits[2].seeds = 0;
    state.pits[3].seeds = 0;

    render(
      <App
        initialScreen="GAME"
        initialGameMode="ai"
        initialDifficulty="master"
        initialGameState={state}
        initialAnimationSettings={{ enabled: false }}
      />
    );

    // Clear human turn notification: AI must NOT run during Human turn
    await advanceAITurnTimers();
    expect(masterClientSpy).not.toHaveBeenCalled();

    // Human plays pit 0 -> turn switches to PLAYER_2
    await act(async () => {
      fireEvent.click(screen.getByTestId("pit-0"));
    });

    await advanceAITurnTimers();

    expect(masterClientSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectMasterSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectBeginnerSpy).not.toHaveBeenCalled();
    expect(expertClientSpy).not.toHaveBeenCalled();
    expect(mocks.selectExpertSpy).not.toHaveBeenCalled();
  });

  it("Cancels stale Expert async search cleanly when exiting to menu and switching to Master", async () => {
    let resolveDeferred!: (val: { pitId: number | null; diagnostics: any }) => void;

    const expertReqSpy = vi
      .spyOn(expertAIClient, "requestDecision")
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveDeferred = resolve;
          })
      );
    const masterReqSpy = vi.spyOn(expertAIClient, "requestMasterDecision");

    await launchDifficultyFromMenu("expert", "ai");
    await advanceAITurnTimers();

    expect(expertReqSpy).toHaveBeenCalledTimes(1);

    // Exit to Main Menu BEFORE deferred Expert promise settles
    await act(async () => {
      fireEvent.click(screen.getByTestId("game-menu-btn"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("menu-item-exit"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-exit-confirm"));
    });

    // Resolving stale Expert promise after exiting must be ignored safely
    await act(async () => {
      resolveDeferred?.({
        pitId: 7,
        diagnostics: {
          bestMove: 7,
          bestScore: 100,
          completedDepth: 2,
          nodesEvaluated: 10,
          ttHits: 0,
          ttEntries: 1,
          timeSpentMs: 1,
          iterationHistory: [],
        },
      });
      await Promise.resolve();
    });

    // Start a fresh Master game -> routes strictly to Master with zero stale Expert interference
    await act(async () => {
      fireEvent.click(screen.getByTestId("menu-btn-ai"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("difficulty-btn-master"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("first-player-ai-btn"));
    });

    await advanceAITurnTimers();

    expect(masterReqSpy).toHaveBeenCalledTimes(1);
    expect(mocks.selectMasterSpy).toHaveBeenCalledTimes(1);
    expect(expertReqSpy).toHaveBeenCalledTimes(1);
  });

  it("ExpertAIClient enforces worker response-type matching, drops stale IDs, and recovers on worker error", async () => {
    const mockWorkerInstances: Array<{
      postMessage: ReturnType<typeof vi.fn>;
      terminate: ReturnType<typeof vi.fn>;
      onmessage: ((ev: MessageEvent<any>) => void) | null;
      onerror: ((ev: any) => void) | null;
    }> = [];

    class MockWorker {
      public postMessage = vi.fn();
      public terminate = vi.fn();
      public onmessage: ((ev: MessageEvent<any>) => void) | null = null;
      public onerror: ((ev: any) => void) | null = null;
      constructor() {
        mockWorkerInstances.push(this);
      }
    }

    const originalWorker = window.Worker;
    (window as any).Worker = MockWorker;
    vi.resetModules();

    try {
      const { expertAIClient: workerClient } = await import(
        "../../src/engine/ai/expertClient"
      );
      expect(mockWorkerInstances.length).toBe(1);
      const mockWorker = mockWorkerInstances[0];
      const state = createInitialGame("PLAYER_2", "ai", "expert", "PLAYER_2");

      // 1. Mismatched response type must reject instead of resolving Expert as Master
      const mismatchedPromise = workerClient.requestDecision(state, "PLAYER_2", {
        maxDepth: 2,
        maxTimeMs: 50,
      });
      const req1Id = mockWorker.postMessage.mock.calls[0][0].requestId;
      mockWorker.onmessage?.({
        data: {
          type: "MASTER_MOVE_RESULT",
          requestId: req1Id,
          pitId: 7,
          diagnostics: {
            bestMove: 7,
            bestScore: 0,
            completedDepth: 1,
            nodesEvaluated: 1,
            ttHits: 0,
            ttEntries: 0,
            timeSpentMs: 1,
            iterationHistory: [],
            endgameSolved: false,
          },
        },
      } as any);
      await expect(mismatchedPromise).rejects.toThrow(/Mismatched AI worker response type/);

      // 2. Stale requestId must be ignored cleanly
      const validPromise = workerClient.requestMasterDecision(state, "PLAYER_2", {
        maxDepth: 2,
        maxTimeMs: 50,
      });
      const req2 = mockWorker.postMessage.mock.calls[1][0];
      expect(req2.type).toBe("EVALUATE_MASTER_MOVE");

      mockWorker.onmessage?.({
        data: {
          type: "MASTER_MOVE_RESULT",
          requestId: req1Id,
          pitId: 8,
          diagnostics: {},
        },
      } as any);

      // 3. Worker error settles active request via matching synchronous Master fallback
      mockWorker.onerror?.(new Event("error"));
      const fallbackResult = await validPromise;
      expect(fallbackResult.pitId).toBeGreaterThanOrEqual(7);
      expect(fallbackResult.pitId).toBeLessThanOrEqual(13);
    } finally {
      (window as any).Worker = originalWorker;
      vi.resetModules();
    }
  });
});
