export type VisibleToastKind =
  | 'success'
  | 'info'
  | 'reminder'
  | 'warning'
  | 'error'
  | 'action'
  | 'curfew'
  | 'update';

/**
 * Non-actionable notices disappear by themselves. Anything the student may
 * need to act on stays until it is fixed or explicitly dismissed.
 */
export function visibleToastAutoDismissMs(kind: VisibleToastKind): number | null {
  if (kind === 'success') return 10_000;
  if (kind === 'info') return 12_000;
  return null;
}

export function visibleToastRequiresAction(kind: VisibleToastKind): boolean {
  return visibleToastAutoDismissMs(kind) === null;
}

/**
 * Fixed to the viewport (not the document), below the app header and away
 * from the centre of the question. The container itself never intercepts
 * taps; only an individual toast card does.
 */
export const VISIBLE_TOAST_STACK_CLASS =
  'pointer-events-none fixed right-3 top-16 z-[120] flex max-h-[calc(100dvh-5rem)] w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2 overflow-y-auto pb-1 print:hidden sm:right-4 [&>*]:pointer-events-auto';

export const VISIBLE_TOAST_CARD_CLASS = 'shadow-xl backdrop-blur-md';
