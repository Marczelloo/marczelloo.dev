// Fullscreen for the case board: on phones the browser's toolbar takes a large
// share of a landscape screen. Safari on iPad only has the webkit-prefixed API;
// Safari on iPhone has none for pages, so there `supported()` is false.

type FsDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = () => document as FsDocument;

export const fullscreen = {
  supported: () => !!(doc().fullscreenEnabled || doc().webkitFullscreenEnabled),
  active: () => !!(doc().fullscreenElement ?? doc().webkitFullscreenElement),
  /** Needs a user gesture; failures (denied, unsupported) leave the page as it was. */
  enter() {
    const el = document.documentElement as FsElement;
    try {
      const r = el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.();
      Promise.resolve(r).catch(() => undefined);
    } catch {
      // Some browsers throw synchronously instead of rejecting.
    }
  },
  exit() {
    try {
      const r = document.exitFullscreen ? document.exitFullscreen() : doc().webkitExitFullscreen?.();
      Promise.resolve(r).catch(() => undefined);
    } catch {
      // Already left.
    }
  },
  subscribe(onChange: () => void) {
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  },
};
