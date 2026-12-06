import { CELL_STATES, mapCell, simulatedCritical, type Critical, type Setup } from '../sim';

export interface MapRequest {
  id: number;
  setup: Setup;
  delays: number[];
  gains: number[];
  horizon: number;
}

export type MapReply =
  | { id: number; kind: 'critical'; critical: Critical }
  | {
      id: number;
      kind: 'column';
      column: number;
      /** Columns to the right that this one stands in for until they arrive. */
      span: number;
      settle: Float32Array;
      /** Index into CELL_STATES. */
      state: Uint8Array;
    }
  | { id: number; kind: 'done'; ms: number };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MapRequest>) => void) | null;
  postMessage(message: MapReply, transfer?: Transferable[]): void;
};

let current = 0;

scope.onmessage = (event) => {
  const request = event.data;
  current = request.id;
  const started = performance.now();
  scope.postMessage({
    id: request.id,
    kind: 'critical',
    critical: simulatedCritical(request.setup.plant, request.setup.dt),
  });

  // Coarse columns first and the gaps afterwards, so the picture appears at once and sharpens.
  const order: [number, number][] = [];
  for (const stride of [8, 4, 2, 1]) {
    for (let c = 0; c < request.delays.length; c += stride) {
      if (stride === 8 || c % (stride * 2) !== 0) order.push([c, stride]);
    }
  }
  let next = 0;
  const work = () => {
    // A newer request has arrived; this one is abandoned.
    if (current !== request.id) return;
    const until = performance.now() + 30;
    while (next < order.length && performance.now() < until) {
      const [column, span] = order[next++];
      const settle = new Float32Array(request.gains.length);
      const state = new Uint8Array(request.gains.length);
      request.gains.forEach((gain, row) => {
        const cell = mapCell(request.setup, request.delays[column], gain, request.horizon);
        settle[row] = cell.settle;
        state[row] = CELL_STATES.indexOf(cell.state);
      });
      scope.postMessage({ id: request.id, kind: 'column', column, span, settle, state }, [
        settle.buffer,
        state.buffer,
      ]);
    }
    if (next < order.length) setTimeout(work, 0);
    else scope.postMessage({ id: request.id, kind: 'done', ms: performance.now() - started });
  };
  work();
};
