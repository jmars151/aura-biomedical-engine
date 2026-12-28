import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import appCss from '../App.css?raw';
import RateAppCard from './RateAppCard';
import { persistUser } from '../auth/session';
import {
  AUTOMATIC_REVIEW_DELAY_MS,
  RATE_BUTTON_LABEL,
  RATE_BUTTON_NOTE,
  RATE_OPEN_FAILURE_MESSAGE,
  STORE_REVIEW_STORAGE_KEY,
  readReviewState,
} from '../lib/storeReview';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

describe('RateAppCard', () => {
  it('renders nothing on web builds', () => {
    const { container } = render(
      <RateAppCard
        reviewEnv={{
          capacitor: { isNativePlatform: () => false },
          win: {},
        }}
      />
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('button', { name: RATE_BUTTON_LABEL })).not.toBeInTheDocument();
    expect(screen.queryByText(RATE_BUTTON_NOTE)).not.toBeInTheDocument();
  });

  it('renders the Rate this app button and note with no custom question or dashes on native Android', () => {
    const { container } = render(
      <RateAppCard
        reviewEnv={{
          capacitor: { isNativePlatform: () => true },
          win: {},
          plugin: { openStoreListing: vi.fn().mockResolvedValue({ opened: true }) },
        }}
      />
    );

    const button = screen.getByRole('button', { name: RATE_BUTTON_LABEL });
    expect(button).toBeInTheDocument();
    expect(button).toHaveClass('rate-app-btn');
    expect(screen.getByText(RATE_BUTTON_NOTE)).toBeInTheDocument();

    const text = container.textContent;
    expect(text.toLowerCase()).not.toMatch(/enjoying|do you like|love this app|5 stars|five stars|reward/);
    expect(text).not.toContain('?');
    expect(text).not.toMatch(/[\u2014\u2013]/);
  });

  it('starts the 90-day wait when the store page opens and shows no error', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorage();
    const now = Date.UTC(2026, 5, 1, 10, 0, 0);
    const openStoreListing = vi.fn().mockResolvedValue({ opened: true });

    render(
      <RateAppCard
        reviewEnv={{
          storage,
          now: () => now,
          capacitor: { isNativePlatform: () => true },
          win: {},
          plugin: { openStoreListing },
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: RATE_BUTTON_LABEL }));

    await waitFor(() => {
      expect(openStoreListing).toHaveBeenCalledTimes(1);
    });
    expect(readReviewState(storage).lastPromptedAt).toBe(now);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the friendly failure message with no raw URL and does not start the wait when store open fails', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorage();
    const openStoreListing = vi.fn().mockResolvedValue({ opened: false });

    render(
      <RateAppCard
        reviewEnv={{
          storage,
          now: () => Date.UTC(2026, 5, 1, 10, 0, 0),
          capacitor: { isNativePlatform: () => true },
          win: {},
          plugin: { openStoreListing },
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: RATE_BUTTON_LABEL }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(RATE_OPEN_FAILURE_MESSAGE);
    expect(alert.textContent).not.toMatch(/https?:\/\/|market:\/\/|ms-windows-store:\/\//i);
    expect(alert.textContent).not.toMatch(/[\u2014\u2013]/);
    expect(readReviewState(storage).lastPromptedAt).toBeNull();
  });

  it('renders and opens the Microsoft Store listing through the Windows WebView2 bridge', async () => {
    const user = userEvent.setup();
    const storage = createMemoryStorage();
    const now = Date.UTC(2026, 5, 2, 12, 0, 0);
    const listeners = new Set();
    const postMessage = vi.fn((msg) => {
      if (msg?.t === 'rpa-store-listing') {
        for (const fn of [...listeners]) {
          fn({ data: { t: 'rpa-store-listing-result', opened: true } });
        }
      }
    });
    const win = {
      __AURA_WINDOWS__: true,
      chrome: {
        webview: {
          addEventListener: (e, fn) => {
            if (e === 'message') listeners.add(fn);
          },
          removeEventListener: (e, fn) => {
            if (e === 'message') listeners.delete(fn);
          },
          postMessage,
        },
      },
    };

    render(
      <RateAppCard
        reviewEnv={{
          storage,
          now: () => now,
          capacitor: { isNativePlatform: () => false },
          win,
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: RATE_BUTTON_LABEL }));

    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith({ t: 'rpa-store-listing' });
    });
    expect(readReviewState(storage).lastPromptedAt).toBe(now);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('meets size, font, safe-area, phone full-width, light mode, and 4K styling rules in App.css', () => {
    const rateSection = appCss.slice(appCss.indexOf('/* Native store ratings section in Settings */'));
    expect(rateSection).toContain('min-height: 56px;');
    expect(rateSection).toContain('font-size: 18px;');
    expect(rateSection).toContain('env(safe-area-inset-bottom');
    expect(rateSection).toContain('max-width: 100%;');
    expect(rateSection).toContain('body:not(.dark-theme) .rate-app-btn');
    expect(rateSection).toContain('@media (min-width: 3200px)');
  });
});

describe('App settings and timing integration for ratings', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    persistUser({
      email: 'guest@aura.local',
      name: 'Guest Researcher',
      role: 'Guest Access',
      avatarSeed: 'Guest',
      isGoogle: false,
    });
    window.location.hash = '';
    delete window.__AURA_WINDOWS__;
    delete window.chrome;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [], studies: [], resultList: { result: [] }, molecules: [] }),
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete window.__AURA_WINDOWS__;
    delete window.chrome;
    vi.restoreAllMocks();
  });

  it('shows no rating UI in Settings on web builds', async () => {
    const user = userEvent.setup();
    const { default: App } = await import('../App');
    render(<App />);

    await user.click(await screen.findByText('Settings'));

    expect(await screen.findByText('System Settings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: RATE_BUTTON_LABEL })).not.toBeInTheDocument();
    expect(screen.queryByText(RATE_BUTTON_NOTE)).not.toBeInTheDocument();
  });

  it('shows the Rate this app button in Settings on Windows and does not prompt at app start', async () => {
    const user = userEvent.setup();
    const postMessage = vi.fn();
    window.__AURA_WINDOWS__ = true;
    window.chrome = {
      webview: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        postMessage,
      },
    };
    localStorage.setItem(
      STORE_REVIEW_STORAGE_KEY,
      JSON.stringify({
        structuresViewed: ['P00533:AlphaFold', 'P04637:AlphaFold'],
        completedToolTasks: 0,
        lastPromptedAt: null,
      })
    );

    const { default: App } = await import('../App');
    render(<App />);

    await new Promise((resolve) => setTimeout(resolve, AUTOMATIC_REVIEW_DELAY_MS + 100));
    expect(postMessage).not.toHaveBeenCalled();

    await user.click(await screen.findByText('Settings'));
    expect(await screen.findByText('System Settings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: RATE_BUTTON_LABEL })).toBeInTheDocument();
    expect(screen.getByText(RATE_BUTTON_NOTE)).toBeInTheDocument();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('requests the native store sheet after leaving a completed tool view to the dashboard', async () => {
    const user = userEvent.setup();
    const postMessage = vi.fn();
    window.__AURA_WINDOWS__ = true;
    window.chrome = {
      webview: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        postMessage,
      },
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    const { default: App } = await import('../App');
    render(<App />);

    expect(postMessage).not.toHaveBeenCalled();

    await user.click(await screen.findByText('CRISPR Designer'));
    const copyButtons = document.querySelectorAll('.copy-oligo-btn');
    expect(copyButtons.length).toBeGreaterThan(0);
    await user.click(copyButtons[0]);
    expect(postMessage).not.toHaveBeenCalled();

    await user.click(screen.getByText('Dashboard'));

    await waitFor(
      () => {
        expect(postMessage).toHaveBeenCalledWith({ t: 'rpa-review' });
      },
      { timeout: 2000 }
    );
    expect(readReviewState(localStorage).lastPromptedAt).toEqual(expect.any(Number));
  });

  it('never requests while viewing a structure, and requests only after leaving back to dashboard', async () => {
    const user = userEvent.setup();
    const postMessage = vi.fn();
    window.__AURA_WINDOWS__ = true;
    window.chrome = {
      webview: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        postMessage,
      },
    };
    localStorage.setItem(
      STORE_REVIEW_STORAGE_KEY,
      JSON.stringify({
        structuresViewed: ['P00533:AlphaFold', 'P04637:AlphaFold'],
        completedToolTasks: 0,
        lastPromptedAt: null,
      })
    );
    window.location.hash = '#detail/drug/CHEMBL25/Aspirin';

    const { default: App } = await import('../App');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Aspirin' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, AUTOMATIC_REVIEW_DELAY_MS + 100));
    expect(postMessage).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /back/i }));

    await waitFor(
      () => {
        expect(postMessage).toHaveBeenCalledWith({ t: 'rpa-review' });
      },
      { timeout: 2000 }
    );
    expect(readReviewState(localStorage).lastPromptedAt).toEqual(expect.any(Number));
  });
});
