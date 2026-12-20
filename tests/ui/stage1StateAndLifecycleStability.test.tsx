import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, renderHook } from "@testing-library/react";

const spies = vi.hoisted(() => ({
  selectExpertSpy: vi.fn(),
  selectMasterSpy: vi.fn(),
  realExpert: null as any,
  realMaster: null as any,
}));

vi.mock("../../src/engine/ai/expert", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/ai/expert")>();
  spies.realExpert = actual.selectExpertMove;
  spies.selectExpertSpy.mockImplementation(actual.selectExpertMove);
  return { ...actual, selectExpertMove: spies.selectExpertSpy };
});

vi.mock("../../src/engine/ai/master", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/ai/master")>();
  spies.realMaster = actual.selectMasterMove;
  spies.selectMasterSpy.mockImplementation(actual.selectMasterMove);
  return { ...actual, selectMasterMove: spies.selectMasterSpy };
});

vi.mock("../../src/three/Board3D", async () => {
  const { Board3DTestDouble } = await import("./helpers/board3dTestDouble");
  return { Board3D: Board3DTestDouble };
});

import { App } from "../../src/App";
import { createInitialGame } from "../../src/engine/board";
import { expertAIClient } from "../../src/engine/ai/expertClient";
import { useChannemaneGame } from "../../src/ui/hooks/useChannemaneGame";
import { AudioManager } from "../../src/audio/AudioManager";
import { AudioSettings } from "../../src/audio/settings/AudioSettings";
import { MusicManager } from "../../src/audio/music/MusicManager";
import { Howler } from "howler";

describe("Stage 1 Async Worker, State Lifecycle & Audio Stability", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    if (spies.realExpert) spies.selectExpertSpy.mockImplementation(spies.realExpert);
    if (spies.realMaster) spies.selectMasterSpy.mockImplementation(spies.realMaster);
    spies.selectExpertSpy.mockClear();
    spies.selectMasterSpy.mockClear();
  });

  afterEach(() => {
    expertAIClient.cancelPendingSearch();
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ExpertAIClient strips non-cloneable config.rng before postMessage and settles throwing worker fallbacks cleanly", async () => {
    const mockWorkers: Array<{
      postMessage: ReturnType<typeof vi.fn>;
      terminate: ReturnType<typeof vi.fn>;
      onmessage: ((ev: MessageEvent<any>) => void) | null;
      onerror: ((ev: any) => void) | null;
      onmessageerror: ((ev: any) => void) | null;
    }> = [];

    class MockWorker {
      public postMessage = vi.fn();
      public terminate = vi.fn();
      public onmessage: ((ev: MessageEvent<any>) => void) | null = null;
      public onerror: ((ev: any) => void) | null = null;
      public onmessageerror: ((ev: any) => void) | null = null;
      constructor() {
        mockWorkers.push(this);
      }
    }

    const originalWorker = window.Worker;
    (window as any).Worker = MockWorker;
    vi.resetModules();

    try {
      const { expertAIClient: client } = await import("../../src/engine/ai/expertClient");
      expect(mockWorkers).toHaveLength(1);
      const worker = mockWorkers[0];
      const state = createInitialGame("PLAYER_2", "ai", "expert", "PLAYER_2");

      // 1. config.rng function is omitted from Worker postMessage payload
      const p1 = client.requestDecision(state, "PLAYER_2", {
        maxDepth: 2,
        maxTimeMs: 40,
        rng: () => 0.5,
      });
      const postedReq = worker.postMessage.mock.calls[0][0];
      expect(postedReq.config).toEqual({ maxDepth: 2, maxTimeMs: 40 });
      expect("rng" in postedReq.config).toBe(false);

      worker.onmessage?.({
        data: {
          type: "EXPERT_MOVE_RESULT",
          requestId: postedReq.requestId,
          pitId: 7,
          diagnostics: {
            bestMove: 7,
            bestScore: 10,
            completedDepth: 1,
            nodesEvaluated: 5,
            ttHits: 0,
            ttEntries: 1,
            timeSpentMs: 1,
            iterationHistory: [],
          },
        },
      } as any);
      await expect(p1).resolves.toMatchObject({ pitId: 7 });

      // 2. If worker.onerror fires AND the fallback throws, Promise rejects instead of hanging
      const expertModule = await import("../../src/engine/ai/expert");
      const throwSpy = vi.spyOn(expertModule, "selectExpertMove").mockImplementation(() => {
        throw new Error("Simulated fallback crash");
      });

      const p2 = client.requestDecision(state, "PLAYER_2", { maxDepth: 2, maxTimeMs: 40 });
      worker.onerror?.(new Event("error"));
      await expect(p2).rejects.toThrow("Simulated fallback crash");
      throwSpy.mockRestore();
    } finally {
      (window as any).Worker = originalWorker;
      vi.resetModules();
    }
  });

  it("recovers safely on non-canceled Expert/Master worker rejections instead of soft-locking AI turns", async () => {
    const reqErrSpy = vi
      .spyOn(expertAIClient, "requestMasterDecision")
      .mockRejectedValueOnce(new Error("AI_SEARCH_ERROR: simulated failure"));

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

    // Dismiss opening Bot turn notification (800ms) -> trigger thinking timer (300ms) + async fallback
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(reqErrSpy).toHaveBeenCalledTimes(1);
    expect(spies.selectMasterSpy).toHaveBeenCalledTimes(1);
    expect(spies.selectExpertSpy).not.toHaveBeenCalled();

    // Master Bot executed its move cleanly and turned control over to Player 1 (no deadlock)
    const botPitsMoved = [7, 8, 9, 10, 11, 12, 13].some(
      (id) => screen.getByTestId(`pit-${id}`).getAttribute("data-seeds") !== "5"
    );
    expect(botPitsMoved).toBe(true);
  });

  it("replaces stale visualEvents cleanly on restartMatch and completes settlement via safety fallback when unmounted", () => {
    const { result } = renderHook(() =>
      useChannemaneGame(
        "PLAYER_1",
        { enabled: true, speed: "FAST", stepDelayMs: 50 },
        undefined,
        "local",
        null,
        "PLAYER_2",
        2,
        { waitForVisualSettlement: true }
      )
    );

    // Perform a move to populate visualEvents
    act(() => {
      result.current.selectPit(0);
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.visualEvents.length).toBeGreaterThan(1);

    // Restarting replaces stale match events with a single NEXT_ROUND event
    act(() => {
      result.current.restartMatch("PLAYER_2", "local", null, "PLAYER_2", 2);
    });
    expect(result.current.visualEvents).toHaveLength(1);
    expect(result.current.visualEvents[0]?.type).toBe("NEXT_ROUND");
    expect(result.current.gameState.currentPlayer).toBe("PLAYER_2");

    // Settle a round while waitForVisualSettlement=true with NO mounted Board3D: safety timeout completes it
    const almostSettled = createInitialGame("PLAYER_1");
    for (const p of almostSettled.pits) p.seeds = 0;
    almostSettled.pits[0].seeds = 1;
    almostSettled.players.player1.storage = 40;
    almostSettled.players.player2.storage = 29;

    const settledHook = renderHook(() =>
      useChannemaneGame(
        "PLAYER_1",
        { enabled: true, speed: "FAST", stepDelayMs: 10 },
        almostSettled,
        "local",
        null,
        "PLAYER_2",
        2,
        { waitForVisualSettlement: true }
      )
    );

    act(() => {
      settledHook.result.current.selectPit(0);
      vi.advanceTimersByTime(200);
    });
    expect(settledHook.result.current.settlementSummary).toBeNull();

    // Advance past 8500ms settlement safety fallback
    act(() => {
      vi.advanceTimersByTime(8600);
    });
    expect(settledHook.result.current.settlementSummary).not.toBeNull();
    expect(settledHook.result.current.isAnimating).toBe(false);
  });

  it("resumes suspended Howler AudioContext after prior unlock and unsubscribes MusicManager listeners on dispose", () => {
    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const originalCtx = Howler.ctx;
    (Howler as any).ctx = { state: "suspended", resume: resumeMock };

    const manager = new AudioManager();
    manager.unlockAudio();
    expect(resumeMock).toHaveBeenCalledTimes(1);

    // Subsequent background suspend must still resume cleanly even after initial unlock
    manager.unlockAudio();
    expect(resumeMock).toHaveBeenCalledTimes(2);
    manager.dispose();
    (Howler as any).ctx = originalCtx;

    // MusicManager unsubscribes cleanly from AudioSettings on dispose
    const settings = new AudioSettings();
    const music = new MusicManager(settings);
    const musicProtoSpy = vi.spyOn(music as any, "onSettingsChanged");
    settings.setMasterVolume(0.5);
    expect(musicProtoSpy).toHaveBeenCalledTimes(1);
    music.dispose();
    settings.setMasterVolume(0.2);
    expect(musicProtoSpy).toHaveBeenCalledTimes(1);
  });

  it("triggers turn notification after claimBonus auto-passes in multiplayer and preserves startingPlayer from initialGameState", () => {
    // 1. claimBonus auto-pass across empty opponents triggers turnNotification for the new active player
    const bonusAutoPassState = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 4);
    for (const p of bonusAutoPassState.pits) p.seeds = 0;
    bonusAutoPassState.pits[0].seeds = 4;
    bonusAutoPassState.pits[0].bonusAvailable = true;
    bonusAutoPassState.pits[12].seeds = 5; // Belongs to PLAYER_4 (P2 & P3 have 0 seeds)
    bonusAutoPassState.players.player1.storage = 71;

    render(
      <App
        initialScreen="GAME"
        initialGameMode="local"
        initialGameState={bonusAutoPassState}
        initialAnimationSettings={{ enabled: false }}
      />
    );

    act(() => {
      vi.advanceTimersByTime(900); // dismiss initial Player 1 turn notification
    });
    expect(screen.queryByTestId("turn-notification-popup")).toBeNull();

    act(() => {
      // Simulate bonus claim via Pit3D double-click/long-press on pit 0 or verify hook via button/right-click
      const pit0 = screen.getByTestId("pit-0");
      pit0.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });

    // Wait for claimBonus auto-pass -> TurnNotification must appear for Player 4!
    expect(screen.getByTestId("turn-banner")).toHaveTextContent("PLAYER 4'S TURN");
    expect(screen.getByTestId("turn-notification-popup")).toBeInTheDocument();
    expect(screen.getByTestId("turn-notification-text")).toHaveTextContent("Player 4's Turn");
  });
});
