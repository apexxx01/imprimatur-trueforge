// Tiny global store for the "OS" preferences. Persisted per viewer in localStorage (wrapped: storage can throw).
import { useSyncExternalStore } from 'react';

export interface OsState {
  invert: boolean;
  motion: boolean;
  tunnel: boolean;
  palette: boolean;
  help: boolean;
}

const KEY = 'imprimatur.os';
const prefersReduced = typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
let state: OsState = { invert: false, motion: !prefersReduced, tunnel: true, palette: false, help: false };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  state = { ...state, ...pick(saved), palette: false, help: false };
} catch { /* private mode: defaults */ }

function pick(o: Record<string, unknown>) {
  const out: Partial<OsState> = {};
  for (const k of ['invert', 'motion', 'tunnel'] as const) if (typeof o[k] === 'boolean') out[k] = o[k] as boolean;
  return out;
}

const subs = new Set<() => void>();
export const os = {
  get: () => state,
  set(patch: Partial<OsState>) {
    state = { ...state, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify({ invert: state.invert, motion: state.motion, tunnel: state.tunnel })); } catch { /* ignore */ }
    document.documentElement.classList.toggle('inverted', state.invert);
    document.documentElement.classList.toggle('still', !state.motion);
    subs.forEach((f) => f());
  },
  subscribe(f: () => void) { subs.add(f); return () => subs.delete(f); },
};
if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('inverted', state.invert);
  document.documentElement.classList.toggle('still', !state.motion);
}
export const useOs = () => useSyncExternalStore(os.subscribe, os.get, os.get);

/** Toast bus for confirmations ("Copied", "Receipt downloaded"). */
const toastSubs = new Set<(m: string) => void>();
export const toast = (m: string) => toastSubs.forEach((f) => f(m));
export const onToast = (f: (m: string) => void) => { toastSubs.add(f); return () => { toastSubs.delete(f); }; };

export async function copy(text: string, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(`${what} to clipboard`); }
  catch { toast('Clipboard blocked by the browser'); }
}

export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const lenis = (window as any).__lenis;
  if (lenis) lenis.scrollTo(el, { offset: -72, duration: 1.3 });
  else el.scrollIntoView({ behavior: 'smooth' });
}
