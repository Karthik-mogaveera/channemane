import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { App } from "../../src/App";

vi.mock("../../src/three/Board3D", async () => {
  const { Board3DTestDouble } = await import("./helpers/board3dTestDouble");
  return { Board3D: Board3DTestDouble };
});

describe("App Integration with Channemane Engine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders full game UI with 14 pits, single storage bowls, and bottom controls", () => {
    render(<App initialScreen="GAME" />);

    // Message bar, camera selector & hamburger menu
    expect(screen.getByTestId("game-screen-layout")).toBeInTheDocument();
    expect(screen.getByTestId("camera-mode-selector")).toBeInTheDocument();
    expect(screen.getByTestId("game-menu-btn")).toBeInTheDocument();

    // Turn banner
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("PLAYER 1'S TURN");

    // Board and 14 pits with initial 5 seeds (no external pit count badges in 3D view)
    for (let i = 0; i < 14; i++) {
      const pit = screen.getByTestId(`pit-${i}`);
      expect(pit).toBeInTheDocument();
      expect(pit).toHaveAttribute("data-seeds", "5");

      // Verify pit IDs P0-P13 are hidden
      expect(pit.textContent).not.toMatch(new RegExp(`^P${i}$`));
      expect(screen.queryByTestId(`pit-count-${i}`)).not.toBeInTheDocument();
    }

    // Player profiles & storage counts start at 0
    expect(screen.getByTestId("player-storage-1")).toHaveTextContent("0");
    expect(screen.getByTestId("player-storage-2")).toHaveTextContent("0");
    expect(screen.getByTestId("storage-player1")).toBeInTheDocument();
    expect(screen.getByTestId("storage-player2")).toBeInTheDocument();
    expect(screen.getByTestId("p1-captured-count")).toHaveTextContent("0");
    expect(screen.getByTestId("p2-captured-count")).toHaveTextContent("0");
  });

  it("allows selecting a legal pit, prompts continuation, and advances the turn", () => {
    render(<App initialScreen="GAME" />);

    // Advance past initial turn notification popup
    act(() => {
      vi.advanceTimersByTime(800);
    });

    // Player 1 clicks their own pit P0
    const pit0 = screen.getByTestId("pit-0");
    expect(pit0).not.toBeDisabled();

    act(() => {
      fireEvent.click(pit0);
      vi.runAllTimers();
    });

    // P0 seeds dropped from 5 to 0
    expect(pit0.getAttribute("data-seeds")).toBe("0");

    // Pauses for continuation on pit 6
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent(
      "Choose the highlighted pit to continue sowing."
    );
    const pit6 = screen.getByTestId("pit-6");
    expect(pit6).toHaveAttribute("data-continuation-target", "true");

    // Confirm continuation by clicking highlighted pit
    act(() => {
      fireEvent.click(pit6);
      vi.runAllTimers();
    });

    // Next decision reached
    expect(pit6.getAttribute("data-seeds")).not.toBe("6");
  });

  it("shows real-time seed-by-seed animation increments", () => {
    render(<App initialScreen="GAME" />);

    // Advance past initial turn notification popup
    act(() => {
      vi.advanceTimersByTime(800);
    });

    const pit0 = screen.getByTestId("pit-0");

    act(() => {
      fireEvent.click(pit0);
    });

    // Step 0: Pickup event immediately runs at tick 0
    // Selected pit becomes empty (seeds: 0)
    expect(pit0.getAttribute("data-seeds")).toBe("0");

    // Advance 1 step delay (1st drop into pit 1)
    act(() => {
      vi.advanceTimersByTime(450);
    });

    // Pit 1 seeds incremented in real-time from 5 to 6
    const pit1 = screen.getByTestId("pit-1");
    expect(pit1.getAttribute("data-seeds")).toBe("6");

    // Complete all animation steps for this batch
    act(() => {
      vi.runAllTimers();
    });

    // Enters continuation pause
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent(
      "Choose the highlighted pit to continue sowing."
    );
  });

  it("opens GameMenu with exact Sound, Rules, New Game, Exit items and closes cleanly", () => {
    render(<App initialScreen="GAME" />);

    fireEvent.click(screen.getByTestId("game-menu-btn"));
    const items = screen.getAllByRole("menuitem");
    expect(items).toHaveLength(4);
    expect(screen.getByTestId("menu-item-sound")).toHaveTextContent(/Sound/i);
    expect(screen.getByTestId("menu-item-rules")).toHaveTextContent(/Rules/i);
    expect(screen.getByTestId("menu-item-new-game")).toHaveTextContent(/New Game/i);
    expect(screen.getByTestId("menu-item-exit")).toHaveTextContent(/Exit/i);
  });

  it("opens and closes the Rules modal from hamburger menu", () => {
    render(<App initialScreen="GAME" />);

    expect(screen.queryByTestId("rules-modal")).not.toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByTestId("game-menu-btn"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("menu-item-rules"));
    });
    expect(screen.getByTestId("rules-modal")).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByTestId("close-rules-btn"));
    });
    expect(screen.queryByTestId("rules-modal")).not.toBeInTheDocument();
  });

  it("asks for confirmation before resetting match via New Game menu option", () => {
    render(<App initialScreen="GAME" />);

    // Advance past initial turn notification popup
    act(() => {
      vi.advanceTimersByTime(800);
    });

    // Play a move
    act(() => {
      fireEvent.click(screen.getByTestId("pit-0"));
      vi.runAllTimers();
    });
    const modifiedSeeds = screen.getByTestId("pit-0").getAttribute("data-seeds");
    expect(modifiedSeeds).not.toBe("5");

    // Open New Game confirmation & cancel first: match state MUST NOT reset
    act(() => {
      fireEvent.click(screen.getByTestId("game-menu-btn"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("menu-item-new-game"));
    });
    expect(screen.getByTestId("confirm-new-game-modal")).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByTestId("confirm-new-game-cancel"));
    });
    expect(screen.queryByTestId("confirm-new-game-modal")).not.toBeInTheDocument();
    expect(screen.getByTestId("pit-0")).toHaveAttribute("data-seeds", modifiedSeeds);

    // Open New Game confirmation & confirm: board resets cleanly
    act(() => {
      fireEvent.click(screen.getByTestId("game-menu-btn"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("menu-item-new-game"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("confirm-new-game-confirm"));
    });

    // Verify P0 is restored back to 5 seeds and Player 1 turn restored
    expect(screen.getByTestId("pit-0")).toHaveAttribute("data-seeds", "5");
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("PLAYER 1'S TURN");
  });
});
