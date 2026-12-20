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

  private sanitizeWorkerConfig<T extends { rng?: unknown }>(config?: T): T | undefined {
    if (!config) return undefined;
    // Functions (such as injectable PRNG callbacks) cannot be structured-cloned via postMessage.
    const clone: Record<string, unknown> = { ...config };
    if ("rng" in clone) {
      delete clone.rng;
    }
    return clone as T;
  }

  private recoverWithFallback(fallbackErrorPrefix: string): void {
    this.workerFailed = true;
    this.worker = null;

    if (this.pendingResolver && this.pendingFallback) {
      const resolver = this.pendingResolver;
      const rejecter = this.pendingRejecter;
      const fallback = this.pendingFallback;
      this.clearPendingState();
      try {
        resolver(fallback());
      } catch (err) {
        rejecter?.(err);
      }
    } else if (this.pendingRejecter) {
      const rejecter = this.pendingRejecter;
      this.clearPendingState();
      rejecter(new Error(fallbackErrorPrefix));
    }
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
        this.recoverWithFallback("AI worker failed");
      };

      this.worker.onmessageerror = () => {
        this.recoverWithFallback("AI worker message deserialization failed");
      };
    } catch {
      this.workerFailed = true;
      this.worker = null;
    }
  }

  private dispatchSearch<TResult extends AIResponsePayload>(
    requestType: WorkerAIRequest["type"],
    expectedResponseType: ExpectedWorkerResponseType,
    state: GameState,
    player: Player,
    config: ExpertSearchConfig | MasterSearchConfig | undefined,
    fallback: () => TResult
  ): Promise<TResult> {
    this.cancelPendingSearch();

    this.activeRequestId++;
    const currentId = this.activeRequestId;

    if (this.worker && !this.workerFailed) {
      return new Promise((resolve, reject) => {
        this.expectedResponseType = expectedResponseType;
        this.pendingResolver = resolve;
        this.pendingRejecter = reject;
        this.pendingFallback = fallback;

        const safeConfig = this.sanitizeWorkerConfig(config);
        const request: WorkerAIRequest =
          requestType === "EVALUATE_EXPERT_MOVE"
            ? {
                type: "EVALUATE_EXPERT_MOVE",
                requestId: currentId,
                state,
                player,
                config: safeConfig as ExpertSearchConfig | undefined,
              }
            : {
                type: "EVALUATE_MASTER_MOVE",
                requestId: currentId,
                state,
                player,
                config: safeConfig as MasterSearchConfig | undefined,
              };

        try {
          this.worker?.postMessage(request);
        } catch (err) {
          this.clearPendingState();
          try {
            resolve(fallback());
          } catch (fallbackErr) {
            reject(fallbackErr instanceof Error ? fallbackErr : err);
          }
        }
      });
    }

    // Synchronous execution fallback (e.g. Node, Vitest JSDOM)
    return new Promise((resolve, reject) => {
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      const result = fallback();
      if (currentId !== this.activeRequestId) {
        reject(new Error("Search canceled"));
        return;
      }
      resolve(result);
    });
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
    return this.dispatchSearch(
      "EVALUATE_EXPERT_MOVE",
      "EXPERT_MOVE_RESULT",
      state,
      player,
      config,
      () => selectExpertMove(state, player, config)
    );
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
    return this.dispatchSearch(
      "EVALUATE_MASTER_MOVE",
      "MASTER_MOVE_RESULT",
      state,
      player,
      config,
      () => selectMasterMove(state, player, config)
    );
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
