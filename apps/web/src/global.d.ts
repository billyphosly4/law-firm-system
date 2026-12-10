import type { LexFlowBridge } from '@lexflow/shared';

declare global {
  interface Window {
    /** Injected by apps/desktop/src/preload — absent in a plain browser. */
    lexflow?: LexFlowBridge;
  }
}

export {};
