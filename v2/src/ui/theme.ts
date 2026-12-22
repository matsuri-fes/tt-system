import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type DensityMode = 'compact' | 'comfortable' | 'spacious';

export const THEME_STORAGE_KEY = 'tt-ui-theme';
export const SIDEBAR_COLLAPSED_KEY = 'tt-ui-sidebar-collapsed';
export const SIDEBAR_WIDTH_KEY = 'tt-ui-sidebar-width';
export const DENSITY_STORAGE_KEY = 'tt-ui-density';

export const SIDEBAR_DEFAULT_WIDTH = 196;
export const SIDEBAR_MIN_WIDTH = 176;
export const SIDEBAR_MAX_WIDTH = 280;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy restrictions for UI-only preferences.
  }
}

export function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(value)));
}

export function readStoredTheme(): ThemeMode {
  const raw = readStorage(THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'light';
}

export function readStoredSidebarCollapsed(): boolean {
  return readStorage(SIDEBAR_COLLAPSED_KEY) === '1';
}

export function writeStoredSidebarCollapsed(collapsed: boolean): void {
  writeStorage(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
}

export function readStoredSidebarWidth(): number {
  const raw = readStorage(SIDEBAR_WIDTH_KEY);
  if (raw === null) return SIDEBAR_DEFAULT_WIDTH;
  return clampSidebarWidth(Number(raw));
}

export function writeStoredSidebarWidth(width: number): void {
  writeStorage(SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(width)));
}

export function readStoredDensity(): DensityMode {
  const raw = readStorage(DENSITY_STORAGE_KEY);
  return raw === 'compact' || raw === 'comfortable' || raw === 'spacious' ? raw : 'compact';
}

export function writeStoredDensity(density: DensityMode): void {
  writeStorage(DENSITY_STORAGE_KEY, density);
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? getSystemTheme() : mode;
}

let pendingRafA = 0;
let pendingRafB = 0;

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);
  const root = document.documentElement;
  if (pendingRafA) window.cancelAnimationFrame(pendingRafA);
  if (pendingRafB) window.cancelAnimationFrame(pendingRafB);
  root.classList.add('t3-no-transitions');
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  // Clear transition guard after two frames to prevent color-transition flicker.
  pendingRafA = window.requestAnimationFrame(() => {
    pendingRafB = window.requestAnimationFrame(() => {
      root.classList.remove('t3-no-transitions');
      pendingRafA = 0;
      pendingRafB = 0;
    });
  });
  return resolved;
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => readStoredTheme());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(readStoredTheme()));

  useEffect(() => {
    const resolved = applyTheme(mode);
    setResolvedTheme(resolved);
    writeStorage(THEME_STORAGE_KEY, mode);
    if (mode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      setResolvedTheme(applyTheme('system'));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  const setTheme = useCallback((next: ThemeMode) => {
    setMode(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setMode(prev => (resolveTheme(prev) === 'dark' ? 'light' : 'dark'));
  }, []);

  return { mode, resolvedTheme, setTheme, toggleTheme };
}

/** Sync the DOM `inert` property reliably under React 18 TypeScript types. */
export function useInert<T extends HTMLElement>(isInert: boolean) {
  const [node, setNode] = useState<T | null>(null);
  useEffect(() => {
    if (!node) return;
    const el = node as HTMLElement & { inert: boolean };
    el.inert = isInert;
    if (isInert) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [node, isInert]);
  return setNode;
}
