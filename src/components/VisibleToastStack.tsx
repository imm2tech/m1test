import React from 'react';
import { VISIBLE_TOAST_STACK_CLASS } from '../lib/visibleToastPolicy';

/**
 * Viewport-fixed notification stack. Because it is `fixed`, notices remain
 * visible after scrolling to the bottom of a long page or exam question;
 * the student never has to scroll back to the top to discover them.
 */
export const VisibleToastStack: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className={VISIBLE_TOAST_STACK_CLASS} aria-live="polite" aria-label="การแจ้งเตือน">
    {children}
  </div>
);
