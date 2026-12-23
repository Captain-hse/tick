import type { AIRequest, AIResponse, CellValue, Difficulty, Player } from '../types';
import { computeBestMove, computeEval } from './search';

interface PendingRequest {
  resolve: (res: AIResponse) => void;
  reject: (err: Error) => void;
}

export class AIClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private disposed = false;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  constructor() {
    this.initWorker();
  }

  private initWorker(): void {
    if (this.disposed || this.workerFailed || typeof Worker === 'undefined') {
      return;
    }

    try {
      const worker = new Worker(new URL('./ai.worker.ts', import.meta.url), {
        type: 'module',
      });

      worker.onmessage = (event: MessageEvent<AIResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        entry.resolve(res);
      };

      worker.onerror = (err: ErrorEvent) => {
        // Fallback to in-thread execution if worker fails to load
        this.workerFailed = true;
        worker.terminate();
        if (this.worker === worker) {
          this.worker = null;
        }
        const error = new Error(err.message || 'AI worker error');
        for (const entry of this.pending.values()) {
          entry.reject(error);
        }
        this.pending.clear();
      };

      this.worker = worker;
    } catch {
      this.workerFailed = true;
      this.worker = null;
    }
  }

  private runInThread(req: AIRequest): Promise<AIResponse> {
    return new Promise<AIResponse>((resolve, reject) => {
      if (this.disposed) {
        reject(new Error('AIClient has been disposed'));
        return;
      }

      this.pending.set(req.id, { resolve, reject });

      // Run asynchronously on next microtask so cancelPending() can cancel before completion
      Promise.resolve().then(() => {
        const entry = this.pending.get(req.id);
        if (!entry) return;

        try {
          let response: AIResponse;
          if (req.type === 'eval') {
            const res = computeEval(req.board, req.player);
            response = {
              id: req.id,
              type: 'eval',
              bestMove: null,
              evalScore: res.evalScore,
              depth: res.depth,
            };
          } else {
            const difficulty = req.type === 'hint' ? 'grandmaster' : req.difficulty;
            const res = computeBestMove(req.board, req.player, difficulty);
            response = {
              id: req.id,
              type: req.type,
              bestMove: res.bestMove,
              evalScore: res.evalScore,
              depth: res.depth,
              isForcedWin: res.isForcedWin,
            };
          }

          if (this.pending.has(req.id)) {
            this.pending.delete(req.id);
            entry.resolve(response);
          }
        } catch (err) {
          if (this.pending.has(req.id)) {
            this.pending.delete(req.id);
            entry.reject(err instanceof Error ? err : new Error(String(err)));
          }
        }
      });
    });
  }

  private sendRequest(
    type: AIRequest['type'],
    board: CellValue[][],
    player: Player,
    difficulty: Difficulty,
  ): Promise<AIResponse> {
    if (this.disposed) {
      return Promise.reject(new Error('AIClient has been disposed'));
    }

    const req: AIRequest = {
      id: this.nextId++,
      type,
      board: board.map((row) => [...row]),
      player,
      difficulty,
    };

    if (!this.worker) {
      return this.runInThread(req);
    }

    return new Promise<AIResponse>((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      this.worker!.postMessage(req);
    });
  }

  getBestMove(
    board: CellValue[][],
    player: Player,
    difficulty: Difficulty,
  ): Promise<AIResponse> {
    return this.sendRequest('move', board, player, difficulty);
  }

  getHint(board: CellValue[][], player: Player): Promise<AIResponse> {
    return this.sendRequest('hint', board, player, 'grandmaster');
  }

  evaluatePosition(board: CellValue[][], nextPlayer: Player): Promise<AIResponse> {
    return this.sendRequest('eval', board, nextPlayer, 'amateur');
  }

  cancelPending(): void {
    const cancelErr = new Error('AI request cancelled');
    for (const entry of this.pending.values()) {
      entry.reject(cancelErr);
    }
    this.pending.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.cancelPending();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
