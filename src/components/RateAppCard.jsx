import { useState } from 'react';
import {
  RATE_BUTTON_LABEL,
  RATE_BUTTON_NOTE,
  RATE_OPEN_FAILURE_MESSAGE,
  handleRateAppButtonClick,
  isStoreReviewAvailable,
} from '../lib/storeReview';

export default function RateAppCard({ reviewEnv } = {}) {
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);

  if (!isStoreReviewAvailable(reviewEnv)) {
    return null;
  }

  const handleClick = async () => {
    if (opening) return;
    setOpening(true);
    setOpenFailed(false);
    try {
      const result = await handleRateAppButtonClick({
        ...reviewEnv,
        now:
          typeof reviewEnv?.now === 'function'
            ? reviewEnv.now()
            : reviewEnv?.now ?? Date.now(),
      });
      if (!result.opened) {
        setOpenFailed(true);
      }
    } catch {
      setOpenFailed(true);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="glass-card settings-card rate-app-card">
      <h3>Feedback</h3>
      <div className="rate-app-actions">
        <button
          type="button"
          className="rate-app-btn"
          onClick={handleClick}
          disabled={opening}
        >
          {RATE_BUTTON_LABEL}
        </button>
        <p className="rate-app-note">{RATE_BUTTON_NOTE}</p>
        {openFailed && (
          <p className="rate-app-error" role="alert">
            {RATE_OPEN_FAILURE_MESSAGE}
          </p>
        )}
      </div>
    </div>
  );
}
