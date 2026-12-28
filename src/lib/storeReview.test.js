import { describe, expect, it, vi } from 'vitest';
import {
  MIN_STRUCTURES_VIEWED,
  REVIEW_COOLDOWN_DAYS,
  REVIEW_COOLDOWN_MS,
  STORE_REVIEW_STORAGE_KEY,
  getReviewPlatform,
  handleRateAppButtonClick,
  hasMeaningfulUsage,
  isNaturalReviewMoment,
  isStoreReviewAvailable,
  isWithinCooldown,
  readReviewState,
  recordCompletedToolTask,
  recordStructureViewed,
  shouldTriggerAutomaticReview,
  triggerAutomaticReview,
} from './storeReview';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

function createCapacitorMock(native) {
  return {
    isNativePlatform: () => native,
  };
}

function createDocMock(hidden = false) {
  return {
    hidden,
    visibilityState: hidden ? 'hidden' : 'visible',
  };
}

function createWindowsBridgeMock({ openResult = true, respond = true } = {}) {
  const listeners = new Set();
  const posted = [];
  const webview = {
    addEventListener: vi.fn((event, fn) => {
      if (event === 'message') listeners.add(fn);
    }),
    removeEventListener: vi.fn((event, fn) => {
      if (event === 'message') listeners.delete(fn);
    }),
    postMessage: vi.fn((msg) => {
      posted.push(msg);
      if (respond && msg?.t === 'rpa-store-listing') {
        const event = {
          data: { t: 'rpa-store-listing-result', opened: openResult },
        };
        for (const fn of [...listeners]) {
          fn(event);
        }
      }
    }),
  };
  return {
    win: {
      __AURA_WINDOWS__: true,
      chrome: { webview },
    },
    webview,
    posted,
  };
}

describe('storeReview platform detection', () => {
  it('treats standard browser without native bridges as web with no review availability', () => {
    const env = { capacitor: createCapacitorMock(false), win: {} };
    expect(getReviewPlatform(env)).toBe('web');
    expect(isStoreReviewAvailable(env)).toBe(false);
  });

  it('detects Android Capacitor native platform', () => {
    const env = { capacitor: createCapacitorMock(true), win: {} };
    expect(getReviewPlatform(env)).toBe('capacitor');
    expect(isStoreReviewAvailable(env)).toBe(true);
  });

  it('detects Windows WebView2 bridge', () => {
    const { win } = createWindowsBridgeMock();
    const env = { capacitor: createCapacitorMock(false), win };
    expect(getReviewPlatform(env)).toBe('windows');
    expect(isStoreReviewAvailable(env)).toBe(true);
  });

  it('requires both __AURA_WINDOWS__ and chrome.webview.postMessage for Windows bridge', () => {
    expect(
      isStoreReviewAvailable({
        capacitor: createCapacitorMock(false),
        win: { __AURA_WINDOWS__: true },
      })
    ).toBe(false);
    expect(
      isStoreReviewAvailable({
        capacitor: createCapacitorMock(false),
        win: { chrome: { webview: { postMessage: () => {} } } },
      })
    ).toBe(false);
  });
});

describe('storeReview timing and placement', () => {
  const nativeEnv = {
    capacitor: createCapacitorMock(true),
    win: {},
    doc: createDocMock(false),
  };

  it('never triggers at app start even when meaningful usage is already stored', () => {
    const storage = createMemoryStorage();
    recordStructureViewed('P00533:AlphaFold', { storage });
    recordStructureViewed('P04637:AlphaFold', { storage });
    const state = readReviewState(storage);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: null,
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(false);
  });

  it('never triggers while a structure is open or being manipulated', () => {
    const storage = createMemoryStorage();
    recordStructureViewed('P00533:AlphaFold', { storage });
    recordStructureViewed('P04637:AlphaFold', { storage });
    const state = readReviewState(storage);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(false);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(false);
  });

  it('never triggers while a modal is open or while the document is hidden', () => {
    const storage = createMemoryStorage();
    recordCompletedToolTask('blast', { storage });
    const state = readReviewState(storage);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'blast',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: true,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(false);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'blast',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        capacitor: createCapacitorMock(true),
        win: {},
        doc: createDocMock(true),
      })
    ).toBe(false);
  });

  it('requires at least 2 distinct structures viewed or 1 completed tool task', () => {
    const storage = createMemoryStorage();
    expect(MIN_STRUCTURES_VIEWED).toBe(2);

    recordStructureViewed('P00533:AlphaFold', { storage });
    recordStructureViewed('P00533:AlphaFold', { storage });
    expect(hasMeaningfulUsage(readReviewState(storage))).toBe(false);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state: readReviewState(storage),
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(false);

    recordStructureViewed('P04637:AlphaFold', { storage });
    expect(hasMeaningfulUsage(readReviewState(storage))).toBe(true);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state: readReviewState(storage),
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(true);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'library',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state: readReviewState(storage),
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(true);
  });

  it('triggers after completing a meaningful tool task and returning to dashboard or library', () => {
    const storage = createMemoryStorage();
    recordCompletedToolTask('blast', { storage });
    const state = readReviewState(storage);

    expect(hasMeaningfulUsage(state)).toBe(true);
    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'blast',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(true);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'editor',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        nextContext: {
          activeView: 'library',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(true);
  });

  it('triggers after closing a completed alignment result back to dashboard', () => {
    const storage = createMemoryStorage();
    recordCompletedToolTask('alignment', { storage });
    const state = readReviewState(storage);

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: true,
          hasAlignmentResult: true,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
          hasOpenModal: false,
          hasAlignmentResult: false,
        },
        state,
        now: 1_700_000_000_000,
        ...nativeEnv,
      })
    ).toBe(true);
  });

  it('does not treat opening settings or contact as an automatic review moment', () => {
    expect(
      isNaturalReviewMoment(
        { activeView: 'dashboard', hasSelectedItem: true, showComparison: false },
        { activeView: 'settings', hasSelectedItem: false, showComparison: false }
      )
    ).toBe(false);
    expect(
      isNaturalReviewMoment(
        { activeView: 'blast', hasSelectedItem: false, showComparison: false },
        { activeView: 'contact', hasSelectedItem: false, showComparison: false }
      )
    ).toBe(false);
  });

  it('never triggers on web builds even after meaningful usage and natural transitions', async () => {
    const storage = createMemoryStorage();
    recordStructureViewed('P00533:AlphaFold', { storage });
    recordStructureViewed('P04637:AlphaFold', { storage });
    const plugin = { requestReview: vi.fn(), openStoreListing: vi.fn() };
    const webEnv = {
      capacitor: createCapacitorMock(false),
      win: {},
      plugin,
      doc: createDocMock(false),
    };

    expect(
      shouldTriggerAutomaticReview({
        prevContext: {
          activeView: 'dashboard',
          hasSelectedItem: true,
          showComparison: false,
        },
        nextContext: {
          activeView: 'dashboard',
          hasSelectedItem: false,
          showComparison: false,
        },
        state: readReviewState(storage),
        now: 1_700_000_000_000,
        ...webEnv,
      })
    ).toBe(false);

    const result = await triggerAutomaticReview({
      storage,
      now: 1_700_000_000_000,
      ...webEnv,
    });
    expect(result).toEqual({ triggered: false, requested: false });
    expect(plugin.requestReview).not.toHaveBeenCalled();
  });
});

describe('storeReview 90-day cooldown limit', () => {
  const day0 = Date.UTC(2026, 0, 1, 12, 0, 0);

  it('enforces a strict 90-day wait after a successful automatic review request', async () => {
    expect(REVIEW_COOLDOWN_DAYS).toBe(90);
    expect(REVIEW_COOLDOWN_MS).toBe(90 * 24 * 60 * 60 * 1000);

    const storage = createMemoryStorage();
    recordStructureViewed('P00533:AlphaFold', { storage });
    recordStructureViewed('P04637:AlphaFold', { storage });

    const plugin = {
      requestReview: vi.fn().mockResolvedValue({ requested: true }),
    };
    const env = {
      capacitor: createCapacitorMock(true),
      win: {},
      plugin,
      doc: createDocMock(false),
    };

    const first = await triggerAutomaticReview({ storage, now: day0, ...env });
    expect(first).toEqual({ triggered: true, requested: true });
    expect(plugin.requestReview).toHaveBeenCalledTimes(1);
    expect(readReviewState(storage).lastPromptedAt).toBe(day0);

    const justBefore90Days = day0 + REVIEW_COOLDOWN_MS - 1;
    expect(isWithinCooldown(readReviewState(storage), justBefore90Days)).toBe(true);
    const second = await triggerAutomaticReview({
      storage,
      now: justBefore90Days,
      ...env,
    });
    expect(second).toEqual({ triggered: false, requested: false });
    expect(plugin.requestReview).toHaveBeenCalledTimes(1);

    const at90Days = day0 + REVIEW_COOLDOWN_MS;
    expect(isWithinCooldown(readReviewState(storage), at90Days)).toBe(false);
    const third = await triggerAutomaticReview({
      storage,
      now: at90Days,
      ...env,
    });
    expect(third).toEqual({ triggered: true, requested: true });
    expect(plugin.requestReview).toHaveBeenCalledTimes(2);
    expect(readReviewState(storage).lastPromptedAt).toBe(at90Days);
  });

  it('does not burn the 90-day cooldown when Android native requestReview returns false, undefined, or throws', async () => {
    const storage = createMemoryStorage();
    recordCompletedToolTask('blast', { storage });

    const failed = await triggerAutomaticReview({
      storage,
      now: day0,
      capacitor: createCapacitorMock(true),
      win: {},
      doc: createDocMock(false),
      plugin: { requestReview: vi.fn().mockResolvedValue({ requested: false }) },
    });
    expect(failed).toEqual({ triggered: false, requested: false });
    expect(readReviewState(storage).lastPromptedAt).toBeNull();

    const empty = await triggerAutomaticReview({
      storage,
      now: day0 + 1000,
      capacitor: createCapacitorMock(true),
      win: {},
      doc: createDocMock(false),
      plugin: { requestReview: vi.fn().mockResolvedValue(undefined) },
    });
    expect(empty).toEqual({ triggered: false, requested: false });
    expect(readReviewState(storage).lastPromptedAt).toBeNull();

    const threw = await triggerAutomaticReview({
      storage,
      now: day0 + 2000,
      capacitor: createCapacitorMock(true),
      win: {},
      doc: createDocMock(false),
      plugin: { requestReview: vi.fn().mockRejectedValue(new Error('Play unavailable')) },
    });
    expect(threw).toEqual({ triggered: false, requested: false });
    expect(readReviewState(storage).lastPromptedAt).toBeNull();
  });

  it('posts rpa-review over the Windows WebView2 bridge and records the 90-day date', async () => {
    const storage = createMemoryStorage();
    recordCompletedToolTask('crispr', { storage });
    const { win, posted } = createWindowsBridgeMock();

    const result = await triggerAutomaticReview({
      storage,
      now: day0,
      capacitor: createCapacitorMock(false),
      win,
      doc: createDocMock(false),
    });
    expect(result).toEqual({ triggered: true, requested: true });
    expect(posted).toEqual([{ t: 'rpa-review' }]);
    expect(readReviewState(storage).lastPromptedAt).toBe(day0);
  });
});

describe('storeReview button wait rule', () => {
  const day0 = Date.UTC(2026, 3, 10, 9, 0, 0);

  it('starts the 90-day wait on Android when the store page opens', async () => {
    const storage = createMemoryStorage();
    const plugin = {
      openStoreListing: vi.fn().mockResolvedValue({ opened: true }),
    };

    const res = await handleRateAppButtonClick({
      storage,
      now: day0,
      capacitor: createCapacitorMock(true),
      win: {},
      plugin,
    });
    expect(res).toEqual({ opened: true, available: true });
    expect(readReviewState(storage).lastPromptedAt).toBe(day0);
  });

  it('does not start the 90-day wait on Android when opening the store page fails', async () => {
    const storage = createMemoryStorage();
    const plugin = {
      openStoreListing: vi.fn().mockResolvedValue({ opened: false }),
    };

    const res = await handleRateAppButtonClick({
      storage,
      now: day0,
      capacitor: createCapacitorMock(true),
      win: {},
      plugin,
    });
    expect(res).toEqual({ opened: false, available: true });
    expect(readReviewState(storage).lastPromptedAt).toBeNull();
  });

  it('starts the 90-day wait on Windows only when rpa-store-listing-result reports opened=true', async () => {
    const storageOk = createMemoryStorage();
    const okHost = createWindowsBridgeMock({ openResult: true });
    const resOk = await handleRateAppButtonClick({
      storage: storageOk,
      now: day0,
      capacitor: createCapacitorMock(false),
      win: okHost.win,
    });
    expect(resOk).toEqual({ opened: true, available: true });
    expect(okHost.posted).toEqual([{ t: 'rpa-store-listing' }]);
    expect(readReviewState(storageOk).lastPromptedAt).toBe(day0);

    const storageFail = createMemoryStorage();
    const failHost = createWindowsBridgeMock({ openResult: false });
    const resFail = await handleRateAppButtonClick({
      storage: storageFail,
      now: day0,
      capacitor: createCapacitorMock(false),
      win: failHost.win,
    });
    expect(resFail).toEqual({ opened: false, available: true });
    expect(readReviewState(storageFail).lastPromptedAt).toBeNull();
  });

  it('handles Windows bridge timeout without starting the 90-day wait', async () => {
    const storage = createMemoryStorage();
    const silentHost = createWindowsBridgeMock({ respond: false });
    const res = await handleRateAppButtonClick({
      storage,
      now: day0,
      capacitor: createCapacitorMock(false),
      win: silentHost.win,
      timeoutMs: 10,
    });
    expect(res).toEqual({ opened: false, available: true });
    expect(readReviewState(storage).lastPromptedAt).toBeNull();
    expect(silentHost.webview.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('handles corrupt localStorage gracefully', () => {
    const storage = createMemoryStorage();
    storage.setItem(STORE_REVIEW_STORAGE_KEY, '{bad-json');
    expect(readReviewState(storage)).toEqual({
      structuresViewed: [],
      completedToolTasks: 0,
      lastPromptedAt: null,
    });
  });
});
