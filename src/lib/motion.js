export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function isLowPowerDevice() {
  if (typeof navigator === 'undefined') return false;
  try {
    const cores = navigator.hardwareConcurrency;
    const memory = navigator.deviceMemory;
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const isSmallScreen = typeof window !== 'undefined' && window.innerWidth <= 480;
    if (saveData) return true;
    if (typeof memory === 'number' && memory > 0 && memory <= 4) return true;
    if (typeof cores === 'number' && cores > 0 && cores <= 4) return true;
    if (isSmallScreen && typeof cores === 'number' && cores <= 6) return true;
    return false;
  } catch {
    return false;
  }
}
