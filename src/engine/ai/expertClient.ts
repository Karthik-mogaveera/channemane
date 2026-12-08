/**
 * Client coordinator for Expert & Master AI decision requests.
 * Transparently manages Web Worker dispatch with synchronous fallback for test/node environments,
 * cancellation token tracking, and invalidation of obsolete searches.
 */

import { selectExpertMove } from "./expert";
import { selectMasterMove } from "./master";
import type { GameState, Player } from "../types";
import type {
  ExpertSearchConfig,
  ExpertSearchDiagnostics,
  MasterSearchConfig,
  MasterSearchDiagnostics,
} from "./types";
import type {
  WorkerAIRequest,
  WorkerAIResponse,
} from "./expertWorker";

export type AIResponsePayload =
  | { pitId: number | null; diagnostics: ExpertSearchDiagnostics }
  | { pitId: number | null; diagnostics: MasterSearchDiagnostics };

type ExpectedWorkerResponseType = "EXPERT_MOVE_RESULT" | "MASTER_MOVE_RESULT";

class ExpertAIClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private activeRequestId = 0;
  private expectedResponseType: ExpectedWorkerResponseType | null = null;
  private pendingResolver: ((result: any) => void) | null = null;
  private pendingRejecter: ((reason?: unknown) => void) | null = null;
  private pendingFallback: (() => AIResponsePayload) | null = null;

  constructor() {
    this.initWorker();
  }

  private clearPendingState(): void {
    this.expectedResponseType = null;
    this.pendingResolver = null;
    this.pendingRejecter = null;
    this.pendingFallback = null;
  }

  private initWorker(): void {
    if (
      typeof window === "undefined" ||
      typeof Worker === "undefined" ||
      typeof window.Worker !== "function"
    ) {
      this.workerFailed = true;
      return;
    }

    try {
      this.worker = new Worker(
        new URL("./expertWorker.ts", import.meta.url),
        { type: "module" }
      );

      this.worker.onmessage = (event: MessageEvent<WorkerAIResponse>) => {
        const data = event.data;
        if (!data) return;

        // Drop responses for canceled or superseded requests
        if (data.requestId !== this.activeRequestId) {
          return;
        }

        if (data.type === "AI_SEARCH_ERROR") {
          const rejecter = this.pendingRejecter;
          this.clearPendingState();
          rejecter?.(new Error(data.error));
          return;
        }

        if (this.expectedResponseType && data.type !== this.expectedResponseType) {
          const rejecter = this.pendingRejecter;
          this.clearPendingState();
          rejecter?.(
            new Error(
              `Mismatched AI worker response type: expected ${this.expectedResponseType}, got ${data.type}`
            )
          );
          return;
        }

        if (this.pendingResolver) {
          const resolver = this.pendingResolver;
          this.clearPendingState();
          resolver({
            pitId: data.pitId,
            diagnostics: data.diagnostics,
          });
        }
      };

      this.worker.onerror = () => {
        this.workerFailed = true;
        this.worker = null;

        if (this.pendingResolver && this.pendingFallback) {
          const resolver = this.pendingResolver;
          const fallback = this.pendingFallback;
          this.clearPendingState();
          try {
            resolver(fallback());
          } catch (err) {
            this.pendingRejecter?.(err);
          }
        } else if (this.pendingRejecter) {
          const rejecter = this.pendingRejecter;
          this.clearPendingState();
          rejecter(new Error("AI worker failed"));
        }
      };
    } catch {
      this.workerFailed = true;
      this.worker = null;
    }
  }

  /**
   * Dispatches an Expert AI search request.
   * Uses Web Worker if available, otherwise executes synchronously.
   */
  public requestDecision(
    state: GameState,
    player: Player,
    config?: ExpertSearchConfig
  ): Promise<{ pitId: number | null; diagnostics: ExpertSearchDiagnostics }> {
    this.cancelPendingSearch();

    this.activeRequestId++;
    const currentId = this.activeRequestId;

    if (this.worker && !this.workerFailed) {
      return new Promise((resolve, reject) => {
        this.expectedResponseType = "EXPERT_MOVE_RESULT";
        this.pendingResolver = resolve;
        this.pendingRejecter = reject;
        this.pendingFallback = () => selectExpertMove(state, player, config);

        const request: WorkerAIRequest = {
          type: "EVALUATE_EXPERT_MOVE",
          requestId: currentId,
          state,
          player,
          config,
        };

        this.worker?.postMessage(request);
      });
    }

    // Synchronous execution fallback (e.g. Node, Vitest JSDOM)
    return new Promise((resolve, reject) => {
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      const result = selectExpertMove(state, player, config);
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      resolve(result);
    });
  }

  /**
   * Dispatches a Master AI search request.
   * Uses Web Worker if available, otherwise executes synchronously.
   */
  public requestMasterDecision(
    state: GameState,
    player: Player,
    config?: MasterSearchConfig
  ): Promise<{ pitId: number | null; diagnostics: MasterSearchDiagnostics }> {
    this.cancelPendingSearch();

    this.activeRequestId++;
    const currentId = this.activeRequestId;

    if (this.worker && !this.workerFailed) {
      return new Promise((resolve, reject) => {
        this.expectedResponseType = "MASTER_MOVE_RESULT";
        this.pendingResolver = resolve;
        this.pendingRejecter = reject;
        this.pendingFallback = () => selectMasterMove(state, player, config);

        const request: WorkerAIRequest = {
          type: "EVALUATE_MASTER_MOVE",
          requestId: currentId,
          state,
          player,
          config,
        };

        this.worker?.postMessage(request);
      });
    }

    // Synchronous execution fallback (e.g. Node, Vitest JSDOM)
    return new Promise((resolve, reject) => {
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      const result = selectMasterMove(state, player, config);
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      resolve(result);
    });
  }

  /**
   * Cancels any pending in-flight search request and invalidates previous callbacks.
   */
  public cancelPendingSearch(): void {
    this.activeRequestId++;
    if (this.pendingRejecter) {
      const rejecter = this.pendingRejecter;
      this.clearPendingState();
      rejecter(new Error("Search canceled"));
    } else {
      this.clearPendingState();
    }
  }

  /**
   * Terminates the worker.
   */
  public terminate(): void {
    this.cancelPendingSearch();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

// Global client singleton
export const expertAIClient = new ExpertAIClient();
