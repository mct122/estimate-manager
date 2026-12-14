'use client'

import { animate } from 'motion/mini'
import { easeOut, stagger } from 'motion'

// ============================================================
// Motion for the moment an AI draft lands: rows fade up one after another
// and the totals count up. Short (everything settles within 300 ms), only
// opacity/transform (no layout shift), and skipped entirely when the user
// asks the OS for reduced motion: the final state is shown at once.
// ============================================================

/** Seconds each row takes to fade in. */
export const ROW_DURATION = 0.18
/** Upper bound for the delay of the last row, so 30 rows still finish within 300 ms. */
export const MAX_STAGGER = 0.12
/** Seconds the totals take to count up. */
export const COUNT_DURATION = 0.3

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Delay between two rows: 35 ms, less when there are many rows. */
export function staggerStep(rowCount: number): number {
  return rowCount <= 1 ? 0 : Math.min(0.035, MAX_STAGGER / (rowCount - 1))
}

/** Fade the drafted rows up in order. Returns false when nothing was animated. */
export function revealRows(rows: Element[]): boolean {
  if (rows.length === 0 || prefersReducedMotion() || typeof Element.prototype.animate !== 'function') {
    return false
  }
  animate(
    rows,
    { opacity: [0, 1], transform: ['translateY(6px)', 'translateY(0)'] },
    { duration: ROW_DURATION, delay: stagger(staggerStep(rows.length)), ease: 'easeOut' },
  )
  return true
}

/**
 * Calls onFrame with progress 0..1 (eased) over COUNT_DURATION, then 1.
 * With reduced motion it calls onFrame(1) once. Returns a cancel function.
 */
export function countUp(onFrame: (progress: number) => void): () => void {
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    onFrame(1)
    return () => {}
  }
  // Start from zero in the same frame, so the final totals never flash first.
  onFrame(0)
  let frame = 0
  let start: number | null = null
  const tick = (now: number) => {
    start ??= now
    const t = Math.min(1, (now - start) / (COUNT_DURATION * 1000))
    onFrame(t >= 1 ? 1 : easeOut(t))
    if (t < 1) frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(frame)
}
