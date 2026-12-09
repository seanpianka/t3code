// Preload installs desktopBridge before web code runs, so module-load detection is reliable.
export const isElectron = typeof window !== "undefined" && window.desktopBridge !== undefined;

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(display-mode: window-controls-overlay)").matches ||
      window.matchMedia("(display-mode: standalone)").matches)
  ) {
    return true;
  }
  return (
    typeof navigator !== "undefined" &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function hasDesktopAppChrome(): boolean {
  return isElectron || isStandalonePwa();
}
