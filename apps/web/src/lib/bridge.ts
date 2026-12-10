import type { LexFlowBridge } from '@lexflow/shared';

/**
 * Returns the preload bridge when running inside Electron, or null in a plain
 * browser (where the UI still works as a static web client).
 */
export function getDesktopBridge(): LexFlowBridge | null {
  if (typeof window === 'undefined') return null;
  return window.lexflow?.platform === 'desktop' ? window.lexflow : null;
}

export function isDesktop(): boolean {
  return getDesktopBridge() !== null;
}
