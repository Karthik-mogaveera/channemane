/**
 * Compact Hamburger Game Menu Component
 * Positioned beside the Board-View Selector at the bottom-center of the screen.
 * Opens an accessible dropdown containing: Sound, Rules, New Game, and Exit.
 */

import React, { useState, useRef, useEffect, useCallback } from "react";

export interface GameMenuProps {
  isMuted: boolean;
  onToggleAudio: () => void;
  onOpenRules: () => void;
  onRequestNewGame: () => void;
  onRequestExit: () => void;
}

export const GameMenu: React.FC<GameMenuProps> = ({
  isMuted,
  onToggleAudio,
  onOpenRules,
  onRequestNewGame,
  onRequestExit,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  // Close when clicking/tapping outside the menu container
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };

    document.addEventListener("mousedown", handlePointerDownOutside);
    document.addEventListener("touchstart", handlePointerDownOutside);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDownOutside);
      document.removeEventListener("touchstart", handlePointerDownOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closeMenu]);

  // Focus first item when opened via keyboard
  useEffect(() => {
    if (isOpen) {
      const id = requestAnimationFrame(() => {
        itemRefs.current[0]?.focus();
      });
      return () => cancelAnimationFrame(id);
    }
  }, [isOpen]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    if (items.length === 0) return;

    const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = items[(activeIdx + 1) % items.length];
      next?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = items[(activeIdx - 1 + items.length) % items.length];
      prev?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="game-menu-container" data-testid="game-menu-container">
      <button
        ref={triggerRef}
        type="button"
        className={`game-menu-trigger${isOpen ? " is-open" : ""}`}
        aria-label="Open game menu"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls="game-menu-dropdown"
        data-testid="game-menu-btn"
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <svg
          className="hamburger-svg"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          aria-hidden="true"
          focusable="false"
        >
          <line x1="4" y1="6.5" x2="20" y2="6.5" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <line x1="4" y1="17.5" x2="20" y2="17.5" />
        </svg>
      </button>

      {isOpen && (
        <div
          id="game-menu-dropdown"
          role="menu"
          aria-label="Game options"
          className="game-menu-dropdown"
          data-testid="game-menu-dropdown"
          onKeyDown={handleMenuKeyDown}
        >
          <button
            ref={(el) => {
              itemRefs.current[0] = el;
            }}
            type="button"
            role="menuitem"
            className="game-menu-item"
            data-testid="menu-item-sound"
            aria-label={isMuted ? "Sound: Muted, activate to unmute" : "Sound: On, activate to mute"}
            onClick={() => {
              onToggleAudio();
              closeMenu();
            }}
          >
            <span className="game-menu-item-left">
              <span aria-hidden="true">{isMuted ? "🔇" : "🔊"}</span>
              <span>Sound</span>
            </span>
            <span
              className={`game-menu-sound-state ${isMuted ? "is-muted" : "is-on"}`}
              data-testid="menu-sound-state"
            >
              {isMuted ? "Off" : "On"}
            </span>
          </button>

          <button
            ref={(el) => {
              itemRefs.current[1] = el;
            }}
            type="button"
            role="menuitem"
            className="game-menu-item"
            data-testid="menu-item-rules"
            onClick={() => {
              closeMenu();
              onOpenRules();
            }}
          >
            <span className="game-menu-item-left">
              <span aria-hidden="true">📜</span>
              <span>Rules</span>
            </span>
          </button>

          <button
            ref={(el) => {
              itemRefs.current[2] = el;
            }}
            type="button"
            role="menuitem"
            className="game-menu-item"
            data-testid="menu-item-new-game"
            onClick={() => {
              closeMenu();
              onRequestNewGame();
            }}
          >
            <span className="game-menu-item-left">
              <span aria-hidden="true">🔄</span>
              <span>New Game</span>
            </span>
          </button>

          <button
            ref={(el) => {
              itemRefs.current[3] = el;
            }}
            type="button"
            role="menuitem"
            className="game-menu-item game-menu-item-exit"
            data-testid="menu-item-exit"
            onClick={() => {
              closeMenu();
              onRequestExit();
            }}
          >
            <span className="game-menu-item-left">
              <span aria-hidden="true">🏠</span>
              <span>Exit</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
