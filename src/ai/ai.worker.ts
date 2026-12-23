import type { AIRequest, AIResponse } from '../types';
import { computeBestMove, computeEval } from './search';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<AIRequest>) => {
  const req = event.data;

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

  workerScope.postMessage(response);
};
