import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativePlatform } from '../auth/googleAuth';

export const STORE_REVIEW_STORAGE_KEY = 'aura_store_review_v1';
export const REVIEW_COOLDOWN_DAYS = 90;
export const REVIEW_COOLDOWN_MS = REVIEW_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
export const MIN_STRUCTURES_VIEWED = 2;
export const MIN_COMPLETED_TOOL_TASKS = 1;
export const AUTOMATIC_REVIEW_DELAY_MS = 600;
export const WINDOWS_LISTING_TIMEOUT_MS = 4000;

export const RATE_BUTTON_LABEL = 'Rate this app';
export const RATE_BUTTON_NOTE =
  'Opens the store page, where you can leave an honest rating.';
export const RATE_OPEN_FAILURE_MESSAGE =
  'Could not open the store page on this device. You can find AURA Biomedical in the store by searching for its name.';

const MAX_TRACKED_STRUCTURES = 50;
const TOOL_VIEWS = new Set(['blast', 'editor', 'crispr', 'patents', 'trials']);

const defaultStoreReviewPlugin = registerPlugin('StoreReview');

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function getDefaultWindow() {
  return typeof window !== 'undefined' ? window : globalThis.window ?? null;
}

function getDefaultDocument() {
  return typeof document !== 'undefined' ? document : globalThis.document ?? null;
}

export function isDocumentHidden(doc = getDefaultDocument()) {
  if (!doc) return false;
  return doc.hidden === true || doc.visibilityState === 'hidden';
}

export function hasWindowsReviewBridge(win = getDefaultWindow()) {
  try {
    return Boolean(
      win &&
        win.__AURA_WINDOWS__ &&
        typeof win.chrome?.webview?.postMessage === 'function'
    );
  } catch {
    return false;
  }
}

export function getReviewPlatform({
  capacitor = Capacitor,
  win = getDefaultWindow(),
} = {}) {
  if (isNativePlatform(capacitor)) {
    return 'capacitor';
  }
  if (hasWindowsReviewBridge(win)) {
    return 'windows';
  }
  return 'web';
}

export function isStoreReviewAvailable(env = {}) {
  return getReviewPlatform(env) !== 'web';
}

export function createEmptyReviewState() {
  return {
    structuresViewed: [],
    completedToolTasks: 0,
    lastPromptedAt: null,
  };
}

export function readReviewState(storage = getDefaultStorage()) {
  if (!storage) {
    return createEmptyReviewState();
  }
  try {
    const raw = storage.getItem(STORE_REVIEW_STORAGE_KEY);
    if (!raw) {
      return createEmptyReviewState();
    }
    const parsed = JSON.parse(raw);
    const structuresViewed = Array.isArray(parsed?.structuresViewed)
      ? parsed.structuresViewed
          .filter((item) => typeof item === 'string' && item.trim().length > 0)
          .slice(0, MAX_TRACKED_STRUCTURES)
      : [];
    const completedToolTasks =
      typeof parsed?.completedToolTasks === 'number' &&
      Number.isFinite(parsed.completedToolTasks) &&
      parsed.completedToolTasks >= 0
        ? Math.floor(parsed.completedToolTasks)
        : 0;
    const lastPromptedAt =
      typeof parsed?.lastPromptedAt === 'number' &&
      Number.isFinite(parsed.lastPromptedAt)
        ? parsed.lastPromptedAt
        : null;
    return {
      structuresViewed,
      completedToolTasks,
      lastPromptedAt,
    };
  } catch {
    return createEmptyReviewState();
  }
}

export function writeReviewState(state, storage = getDefaultStorage()) {
  if (!storage) return state;
  try {
    storage.setItem(STORE_REVIEW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private mode failures.
  }
  return state;
}

export function recordStructureViewed(
  structureKey,
  { storage = getDefaultStorage() } = {}
) {
  const key = typeof structureKey === 'string' ? structureKey.trim() : '';
  const state = readReviewState(storage);
  if (!key) {
    return state;
  }
  if (state.structuresViewed.includes(key)) {
    return state;
  }
  const next = {
    ...state,
    structuresViewed: [...state.structuresViewed, key].slice(
      -MAX_TRACKED_STRUCTURES
    ),
  };
  return writeReviewState(next, storage);
}

export function recordCompletedToolTask(
  taskName,
  { storage = getDefaultStorage() } = {}
) {
  const state = readReviewState(storage);
  if (!taskName || typeof taskName !== 'string') {
    return state;
  }
  const next = {
    ...state,
    completedToolTasks: state.completedToolTasks + 1,
  };
  return writeReviewState(next, storage);
}

export function hasMeaningfulUsage(state) {
  if (!state) return false;
  const structuresCount = Array.isArray(state.structuresViewed)
    ? state.structuresViewed.length
    : 0;
  const tasksCount =
    typeof state.completedToolTasks === 'number' ? state.completedToolTasks : 0;
  return (
    structuresCount >= MIN_STRUCTURES_VIEWED ||
    tasksCount >= MIN_COMPLETED_TOOL_TASKS
  );
}

export function isWithinCooldown(state, now = Date.now()) {
  if (
    typeof state?.lastPromptedAt !== 'number' ||
    !Number.isFinite(state.lastPromptedAt)
  ) {
    return false;
  }
  return now - state.lastPromptedAt < REVIEW_COOLDOWN_MS;
}

export function recordPromptDate(
  now = Date.now(),
  { storage = getDefaultStorage() } = {}
) {
  const state = readReviewState(storage);
  const next = {
    ...state,
    lastPromptedAt: now,
  };
  return writeReviewState(next, storage);
}

export function isNaturalReviewMoment(prevContext, nextContext) {
  if (!prevContext || !nextContext) {
    return false;
  }
  // Never while viewing or manipulating a structure, comparing targets,
  // showing a modal, or navigating to settings/contact.
  if (
    nextContext.hasSelectedItem ||
    nextContext.showComparison ||
    nextContext.hasOpenModal ||
    (nextContext.activeView !== 'dashboard' &&
      nextContext.activeView !== 'library')
  ) {
    return false;
  }

  const leftStructureView =
    Boolean(prevContext.hasSelectedItem) && !nextContext.hasSelectedItem;
  if (leftStructureView) {
    return true;
  }

  const leftToolView =
    (TOOL_VIEWS.has(prevContext.activeView) &&
      prevContext.activeView !== nextContext.activeView) ||
    (Boolean(prevContext.showComparison) && !nextContext.showComparison);
  if (leftToolView) {
    return true;
  }

  const leftAlignmentResult =
    Boolean(prevContext.hasAlignmentResult) && !nextContext.hasAlignmentResult;
  if (leftAlignmentResult) {
    return true;
  }

  return false;
}

export function shouldTriggerAutomaticReview({
  prevContext,
  nextContext,
  state,
  now = Date.now(),
  capacitor = Capacitor,
  win = getDefaultWindow(),
  doc = getDefaultDocument(),
} = {}) {
  if (!isStoreReviewAvailable({ capacitor, win })) {
    return false;
  }
  if (isDocumentHidden(doc)) {
    return false;
  }
  if (!isNaturalReviewMoment(prevContext, nextContext)) {
    return false;
  }
  if (!hasMeaningfulUsage(state)) {
    return false;
  }
  if (isWithinCooldown(state, now)) {
    return false;
  }
  return true;
}

export async function requestNativeReview({
  capacitor = Capacitor,
  win = getDefaultWindow(),
  plugin = defaultStoreReviewPlugin,
} = {}) {
  const platform = getReviewPlatform({ capacitor, win });
  if (platform === 'capacitor') {
    try {
      const res = await plugin?.requestReview?.();
      // Native resolves { requested: true } only when Play Review launched in foreground.
      return { requested: Boolean(res && res.requested === true) };
    } catch {
      return { requested: false };
    }
  }
  if (platform === 'windows') {
    try {
      win.chrome.webview.postMessage({ t: 'rpa-review' });
      return { requested: true };
    } catch {
      return { requested: false };
    }
  }
  return { requested: false };
}

export async function triggerAutomaticReview({
  storage = getDefaultStorage(),
  now = Date.now(),
  capacitor = Capacitor,
  win = getDefaultWindow(),
  plugin = defaultStoreReviewPlugin,
  doc = getDefaultDocument(),
} = {}) {
  if (!isStoreReviewAvailable({ capacitor, win }) || isDocumentHidden(doc)) {
    return { triggered: false, requested: false };
  }
  const state = readReviewState(storage);
  if (!hasMeaningfulUsage(state) || isWithinCooldown(state, now)) {
    return { triggered: false, requested: false };
  }
  const result = await requestNativeReview({ capacitor, win, plugin });
  if (result.requested) {
    recordPromptDate(now, { storage });
    return { triggered: true, requested: true };
  }
  return { triggered: false, requested: false };
}

function parseWebViewMessage(data) {
  if (!data) return null;
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }
  return typeof data === 'object' ? data : null;
}

export async function openNativeStoreListing({
  capacitor = Capacitor,
  win = getDefaultWindow(),
  plugin = defaultStoreReviewPlugin,
  timeoutMs = WINDOWS_LISTING_TIMEOUT_MS,
} = {}) {
  const platform = getReviewPlatform({ capacitor, win });
  if (platform === 'capacitor') {
    try {
      const res = await plugin?.openStoreListing?.();
      return Boolean(res && res.opened === true);
    } catch {
      return false;
    }
  }
  if (platform === 'windows') {
    const webview = win?.chrome?.webview;
    if (!webview || typeof webview.postMessage !== 'function') {
      return false;
    }
    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;

      const finish = (opened) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
        }
        try {
          webview.removeEventListener?.('message', handleMessage);
        } catch {
          // Ignore cleanup errors.
        }
        resolve(Boolean(opened));
      };

      const handleMessage = (event) => {
        const payload = parseWebViewMessage(event?.data);
        if (payload?.t === 'rpa-store-listing-result') {
          finish(Boolean(payload.opened));
        }
      };

      try {
        webview.addEventListener?.('message', handleMessage);
        timerId = setTimeout(() => finish(false), timeoutMs);
        webview.postMessage({ t: 'rpa-store-listing' });
      } catch {
        finish(false);
      }
    });
  }
  return false;
}

export async function handleRateAppButtonClick({
  storage = getDefaultStorage(),
  now = Date.now(),
  capacitor = Capacitor,
  win = getDefaultWindow(),
  plugin = defaultStoreReviewPlugin,
  timeoutMs = WINDOWS_LISTING_TIMEOUT_MS,
} = {}) {
  if (!isStoreReviewAvailable({ capacitor, win })) {
    return { opened: false, available: false };
  }
  const opened = await openNativeStoreListing({
    capacitor,
    win,
    plugin,
    timeoutMs,
  });
  if (opened) {
    recordPromptDate(now, { storage });
  }
  return { opened, available: true };
}
