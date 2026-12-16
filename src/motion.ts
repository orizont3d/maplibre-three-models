// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The visitor asked for less motion (WCAG 2.3.3, prefers-reduced-motion). False outside a browser (tests).
/** Whether the visitor's system asks for less motion (prefers-reduced-motion: reduce). False outside a browser. */
export function systemReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
