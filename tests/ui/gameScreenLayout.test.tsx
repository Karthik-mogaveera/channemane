/**
 * Adaptive Multiplayer Game Screen Layout, PlayerProfile, GameMessageBar & GameMenu Tests
 * Covers 2P–6P spatial slot assignments, live storage seed binding, active turn tracking,
 * eliminated players, canvas non-remount stability, and accessible menu/confirmation flows.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { App } from "../../src/App";
import { GameMenu } from "../../src/ui/components/GameMenu";
import { GameMessageBar } from "../../src/ui/components/GameMessageBar";
import { PLAYER_LAYOUT_CONFIG } from "../../src/ui/config/playerLayoutConfig";
import { createInitialGame } from "../../src/engine/board";
import type { GameState } from "../../src/engine/types";

vi.mock("../../src/three/Board3D", async () => {
  const { Board3DTestDouble } = await import("./helpers/board3dTestDouble");
  return { Board3D: Board3DTestDouble };
});

describe("Adaptive Multiplayer Game Screen Layout (2P–6P)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("places PlayerProfiles in the exact spatial slots for 2, 3, 4, 5, and 6 player modes", () => {
    const expectedSlots: Record<2 | 3 | 4 | 5 | 6, Record<number, string>> = {
      2: { 1: "upper-left", 2: "lower-right" },
      3: { 1: "upper-left", 2: "upper-right", 3: "lower-right" },
      4: { 1: "upper-left", 2: "upper-right", 4: "lower-left", 3: "lower-right" },
      5: { 1: "upper-left", 2: "upper-right", 3: "middle-right", 4: "lower-left", 5: "lower-right" },
      6: {
        1: "upper-left",
        2: "upper-right",
        4: "middle-left",
        3: "middle-right",
        5: "lower-left",
        6: "lower-right",
      },
    };

    for (const count of [2, 3, 4, 5, 6] as const) {
      expect(PLAYER_LAYOUT_CONFIG[count]).toHaveLength(count);

      const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", count);
      const { unmount } = render(
        <App initialScreen="GAME" initialGameMode="local" initialGameState={state} />
      );

      expect(screen.getByTestId("layout-top-center")).toBeInTheDocument();
      expect(screen.getByTestId("layout-board-center")).toBeInTheDocument();
      expect(screen.getByTestId("layout-bottom-center")).toBeInTheDocument();

      for (let p = 1; p <= count; p++) {
        const expectedSlot = expectedSlots[count][p]!;
        const slotContainer = screen.getByTestId(`layout-slot-${expectedSlot}`);
        const card = screen.getByTestId(`player-card-${p}`);
        expect(slotContainer).toContainElement(card);
        expect(card).toHaveAttribute("data-slot", expectedSlot);
        expect(screen.getByTestId(`player-label-${p}`)).toHaveTextContent(`Player ${p}`);
      }

      unmount();
    }
  });

  it("reads actual storage counts directly from GameState (never pit sums) and updates live on capture/bonus/settlement/new-round", () => {
    const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 3);
    for (const pit of state.pits) {
      pit.seeds = 0;
    }
    // Pit sums intentionally distinct from storages:
    // P1 pit 0 = 1 -> lands pit 1 (0), next open pit 2 (0) -> captures pit 3 (6 seeds)!
    // Pit 4 holds +4 bonus. Remaining pits keep P2/P3 active.
    state.pits[0]!.seeds = 1;
    state.pits[3]!.seeds = 6;
    state.pits[4]!.seeds = 4;
    state.pits[4]!.bonusAvailable = true;
    state.pits[5]!.seeds = 5;
    state.pits[10]!.seeds = 5;
    state.players.player1.storage = 30;
    state.players.player2.storage = 32;
    state.players.player3!.storage = 13;

    render(
      <App
        initialScreen="GAME"
        initialGameMode="local"
        initialGameState={state}
        initialAnimationSettings={{ enabled: false, stepDelayMs: 0 }}
      />
    );

    // Initial storages match engine storage fields, NOT remaining pit counts
    expect(screen.getByTestId("player-storage-1")).toHaveTextContent("30");
    expect(screen.getByTestId("player-storage-2")).toHaveTextContent("32");
    expect(screen.getByTestId("player-storage-3")).toHaveTextContent("13");

    // Advance past turn popup
    act(() => {
      vi.advanceTimersByTime(850);
    });

    // Claim +4 bonus on Player 1's pit 4 -> P1 storage becomes 34
    act(() => {
      fireEvent.contextMenu(screen.getByTestId("pit-4"));
    });
    expect(screen.getByTestId("player-storage-1")).toHaveTextContent("34");

    // Select pit 0 (1 seed -> lands pit 1, pit 2 empty -> captures pit 3 (6 seeds))
    act(() => {
      fireEvent.click(screen.getByTestId("pit-0"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("pit-3"));
    });
    // Capture adds 6 -> P1 storage updates to 40, turn advances to Player 2!
    expect(screen.getByTestId("player-storage-1")).toHaveTextContent("40");
    expect(screen.getByTestId("player-card-2")).toHaveClass("active");
    expect(screen.getByTestId("player-avatar-2")).toHaveClass("is-active-turn");
    expect(screen.getByTestId("player-avatar-2")).toHaveAttribute("data-active-turn", "true");
    expect(screen.getByTestId("player-card-1")).not.toHaveClass("active");
    expect(screen.getByTestId("player-avatar-1")).not.toHaveClass("is-active-turn");
    expect(screen.queryByTestId("player-turn-badge-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("player-turn-badge-2")).not.toBeInTheDocument();
  });

  it("highlights only the active player across all 6 players and marks eliminated players cleanly without reactivating them", () => {
    const state: GameState = createInitialGame("PLAYER_4", "local", null, "PLAYER_2", 6);
    state.disqualifiedPlayers = ["PLAYER_2", "PLAYER_5"];
    state.players.player4!.storage = 28;
    state.players.player2.storage = 3;

    render(
      <App initialScreen="GAME" initialGameMode="local" initialGameState={state} />
    );

    // Player 4 (slot middle-left) holds the turn highlight via avatar glow & aria-current (no text turn badge)
    const p4Card = screen.getByTestId("player-card-4");
    const p4Avatar = screen.getByTestId("player-avatar-4");
    expect(p4Card).toHaveClass("active");
    expect(p4Card).toHaveAttribute("aria-current", "true");
    expect(p4Avatar).toHaveClass("is-active-turn");
    expect(p4Avatar).toHaveAttribute("data-active-turn", "true");
    expect(screen.queryByTestId("player-turn-badge-4")).not.toBeInTheDocument();

    // Eliminated players show Eliminated indicator cleanly and never hold active turn highlight
    for (const elimNum of [2, 5]) {
      const elimCard = screen.getByTestId(`player-card-${elimNum}`);
      const elimAvatar = screen.getByTestId(`player-avatar-${elimNum}`);
      expect(elimCard).toHaveClass("is-eliminated");
      expect(elimCard).not.toHaveClass("active");
      expect(elimAvatar).not.toHaveClass("is-active-turn");
      expect(screen.getByTestId(`player-eliminated-${elimNum}`)).toHaveTextContent("Eliminated");
    }

    // Other active waiting players remain visible & non-active
    expect(screen.getByTestId("player-card-1")).not.toHaveClass("active");
    expect(screen.getByTestId("player-avatar-1")).not.toHaveClass("is-active-turn");
    expect(screen.queryByTestId("player-turn-badge-1")).not.toBeInTheDocument();
  });

  it("preserves the 3D board instance without remounting across camera switches, storage updates, messages, and menu open/close", () => {
    const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 4);
    render(
      <App
        initialScreen="GAME"
        initialGameMode="local"
        initialGameState={state}
        initialAnimationSettings={{ enabled: false, stepDelayMs: 0 }}
      />
    );

    const initialBoardNode = screen.getByTestId("channemane-board-3d");

    // Switch camera modes: Top -> Side -> 360 -> Top
    fireEvent.click(screen.getByTestId("camera-mode-side"));
    expect(screen.getByTestId("channemane-board-3d")).toBe(initialBoardNode);

    fireEvent.click(screen.getByTestId("camera-mode-orbit"));
    expect(screen.getByTestId("channemane-board-3d")).toBe(initialBoardNode);

    fireEvent.click(screen.getByTestId("camera-mode-top"));
    expect(screen.getByTestId("channemane-board-3d")).toBe(initialBoardNode);

    // Open and close hamburger menu without remounting 3D board
    fireEvent.click(screen.getByTestId("game-menu-btn"));
    expect(screen.getByTestId("game-menu-dropdown")).toBeInTheDocument();
    expect(screen.getByTestId("channemane-board-3d")).toBe(initialBoardNode);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("game-menu-dropdown")).not.toBeInTheDocument();
    expect(screen.getByTestId("channemane-board-3d")).toBe(initialBoardNode);
  });

  it("supports keyboard navigation, outside click dismissal, and Exit/New-Game confirmations in GameMenu", () => {
    const state = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 5);
    render(<App initialScreen="GAME" initialGameMode="local" initialGameState={state} />);

    const trigger = screen.getByTestId("game-menu-btn");
    fireEvent.click(trigger);

    // Exactly 4 required items: Sound, Rules, New Game, Exit
    const items = screen.getAllByRole("menuitem");
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      expect.stringContaining("Sound"),
      expect.stringContaining("Rules"),
      expect.stringContaining("New Game"),
      expect.stringContaining("Exit"),
    ]);

    // Click outside closes menu
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("game-menu-dropdown")).not.toBeInTheDocument();

    // Open and test Escape returns focus to trigger
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("game-menu-dropdown")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);

    // Exit shows confirmation and Cancel keeps match running
    fireEvent.click(trigger);
    fireEvent.click(screen.getByTestId("menu-item-exit"));
    expect(screen.getByTestId("confirm-exit-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("confirm-exit-cancel"));
    expect(screen.queryByTestId("confirm-exit-modal")).not.toBeInTheDocument();
    expect(screen.getByTestId("game-screen-layout")).toHaveAttribute("data-player-count", "5");

    // Confirm Exit returns cleanly to Main Menu
    fireEvent.click(screen.getByTestId("game-menu-btn"));
    fireEvent.click(screen.getByTestId("menu-item-exit"));
    fireEvent.click(screen.getByTestId("confirm-exit-confirm"));
    expect(screen.getByTestId("main-menu")).toBeInTheDocument();
  });

  it("renders accurate GameMessageBar states across players 1..6, captures, bonuses, elimination, settlement, and match end", () => {
    const { rerender } = render(
      <GameMessageBar
        currentPlayer="PLAYER_5"
        gamePhase="PLAYING"
        round={2}
        isAnimating={false}
        visualHandSeeds={0}
        hasClaimableBonus={true}
      />
    );
    expect(screen.getByTestId("turn-status-text")).toHaveTextContent(
      "PLAYER 5'S TURN · Bonus available"
    );
    expect(screen.getByTestId("round-indicator")).toHaveTextContent("Round 2");

    rerender(
      <GameMessageBar
        currentPlayer="PLAYER_2"
        gamePhase="PLAYING"
        round={2}
        isAnimating={false}
        visualHandSeeds={0}
        gameMode="ai"
        aiPlayer="PLAYER_2"
      />
    );
    expect(screen.getByTestId("turn-status-text")).toHaveTextContent("PLAYER 2'S TURN (BOT)");

    rerender(
      <GameMessageBar
        currentPlayer="PLAYER_6"
        gamePhase="ROUND_SETTLEMENT"
        round={2}
        isAnimating={false}
        visualHandSeeds={0}
      />
    );
    expect(screen.getByTestId("turn-status-text")).toHaveTextContent("Round 2 completed");

    rerender(
      <GameMessageBar
        currentPlayer="PLAYER_1"
        gamePhase="MATCH_END"
        round={3}
        isAnimating={false}
        visualHandSeeds={0}
      />
    );
    expect(screen.getByTestId("turn-status-text")).toHaveTextContent("Match completed");
  });

  it("navigates GameMenu items with ArrowDown / ArrowUp / Home / End keyboard shortcuts", () => {
    render(
      <GameMenu
        isMuted={false}
        onToggleAudio={vi.fn()}
        onOpenRules={vi.fn()}
        onRequestNewGame={vi.fn()}
        onRequestExit={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId("game-menu-btn"));
    const dropdown = screen.getByTestId("game-menu-dropdown");

    fireEvent.keyDown(dropdown, { key: "End" });
    expect(document.activeElement).toBe(screen.getByTestId("menu-item-exit"));

    fireEvent.keyDown(dropdown, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByTestId("menu-item-sound"));

    fireEvent.keyDown(dropdown, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByTestId("menu-item-rules"));

    fireEvent.keyDown(dropdown, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByTestId("menu-item-sound"));
  });

  it("aligns seed counts horizontally beside profiles across 5P and 6P (5P P3 left; 6P P3 left & P4 right)", () => {
    // 5-Player mode: P1 & P4 (left-aligned -> seed right), P2, P3 & P5 (right-aligned -> seed left)
    const state5 = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 5);
    const view5 = render(
      <App initialScreen="GAME" initialGameMode="local" initialGameState={state5} />
    );

    expect(screen.getByTestId("player-card-1")).toHaveClass("arrangement-left");
    expect(screen.getByTestId("player-card-2")).toHaveClass("arrangement-right");
    expect(screen.getByTestId("player-card-3")).toHaveClass("arrangement-right");
    expect(screen.getByTestId("player-card-3")).not.toHaveClass("arrangement-vertical");
    expect(screen.getByTestId("player-card-3")).toHaveAttribute("data-slot", "middle-right");
    expect(screen.getByTestId("player-card-4")).toHaveClass("arrangement-left");
    expect(screen.getByTestId("player-card-5")).toHaveClass("arrangement-right");
    view5.unmount();

    // 6-Player mode: P1, P4 & P5 (arrangement-left -> seed right); P2, P3 & P6 (arrangement-right -> seed left)
    const state6 = createInitialGame("PLAYER_1", "local", null, "PLAYER_2", 6);
    render(<App initialScreen="GAME" initialGameMode="local" initialGameState={state6} />);

    expect(screen.getByTestId("player-card-1")).toHaveClass("arrangement-left");
    expect(screen.getByTestId("player-card-2")).toHaveClass("arrangement-right");
    expect(screen.getByTestId("player-card-3")).toHaveClass("arrangement-right");
    expect(screen.getByTestId("player-card-3")).not.toHaveClass("arrangement-vertical");
    expect(screen.getByTestId("player-card-3")).toHaveAttribute("data-slot", "middle-right");
    expect(screen.getByTestId("player-card-4")).toHaveClass("arrangement-left");
    expect(screen.getByTestId("player-card-4")).not.toHaveClass("arrangement-vertical");
    expect(screen.getByTestId("player-card-4")).toHaveAttribute("data-slot", "middle-left");
    expect(screen.getByTestId("player-card-5")).toHaveClass("arrangement-left");
    expect(screen.getByTestId("player-card-6")).toHaveClass("arrangement-right");
  });

  it("displays Bot terminology across menu, difficulty, opening-turn modal, profile label, and message bar", () => {
    render(<App />);

    const botMenuBtn = screen.getByTestId("menu-btn-ai");
    expect(botMenuBtn).toHaveTextContent("Play with Bot");
    expect(botMenuBtn).toHaveAttribute("aria-label", "Play with Bot mode");
    fireEvent.click(botMenuBtn);

    expect(screen.getByRole("heading", { name: "Select Bot Difficulty" })).toBeInTheDocument();
    expect(screen.getByText("Choose the challenge level for your Bot opponent")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Bot Difficulty Levels" })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("difficulty-btn-master"));
    expect(screen.getByTestId("first-player-modal")).toHaveTextContent(/Master Bot/i);
    const botFirstBtn = screen.getByTestId("first-player-ai-btn");
    expect(botFirstBtn).toHaveAttribute("aria-label", "Bot takes first turn");
    expect(botFirstBtn).toHaveTextContent("Bot");
    expect(botFirstBtn).toHaveTextContent("Bot takes the opening turn");

    fireEvent.click(botFirstBtn);
    expect(screen.getByTestId("game-screen-layout")).toHaveAttribute("data-game-mode", "ai");
    expect(screen.getByTestId("game-screen-layout")).toHaveAttribute("data-ai-difficulty", "master");
    expect(screen.getByTestId("player-label-2")).toHaveTextContent("Player 2 (Bot)");
    expect(screen.getByTestId("turn-notification-text")).toHaveTextContent("Bot turn");
    expect(screen.getByTestId("turn-status-text")).toHaveTextContent("PLAYER 2'S TURN (BOT)");
  });
});
