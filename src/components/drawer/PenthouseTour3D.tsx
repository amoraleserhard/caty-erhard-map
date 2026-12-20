import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Expand,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Sun,
  Sunset,
} from 'lucide-react';
import { Language, PropertyListing } from '../../data/listings';
import { t } from '../../data/i18n';
import { ListingTour3DConfig, Tour3DPhotoRef } from '../../data/penthouseTour3d';
import { WalkthroughPlayer } from './WalkthroughPlayer';
import type { Tour3DLightingMode } from './PenthouseTour3DScene';

const PenthouseTour3DScene = lazy(() =>
  import('./PenthouseTour3DScene').then((m) => ({ default: m.PenthouseTour3DScene }))
);

interface PenthouseTour3DProps {
  listing: PropertyListing;
  config: ListingTour3DConfig;
  lang: Language;
  onOpenLightbox: (photos: string[], index: number, title: string) => void;
}

const withBase = (p: string) =>
  /^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`;

let cachedWebGLSupport: boolean | null = null;

function isWebGLAvailable(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    cachedWebGLSupport = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    if (!gl) {
      cachedWebGLSupport = false;
      return false;
    }
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    cachedWebGLSupport = true;
    return true;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

interface Tour3DErrorBoundaryProps {
  onError: () => void;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface Tour3DErrorBoundaryState {
  hasError: boolean;
}

class Tour3DErrorBoundary extends React.Component<
  Tour3DErrorBoundaryProps,
  Tour3DErrorBoundaryState
> {
  constructor(props: Tour3DErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): Tour3DErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export const PenthouseTour3D: React.FC<PenthouseTour3DProps> = ({
  listing,
  config,
  lang,
  onOpenLightbox,
}) => {
  const copy = t(lang);
  const stops = config.stops;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const expandBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasExpandedRef = useRef(false);

  // One stable DOM host node moved between the inline drawer slot and document.body.
  // Keeping a constant portal target prevents React from unmounting the WebGL <Canvas>
  // or resetting the user's camera orbit when expanding/collapsing.
  const portalHost = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'tour3d-portal-host';
    return el;
  }, []);

  const [webglFailed, setWebglFailed] = useState(() => !isWebGLAvailable());
  const [sceneLoaded, setSceneLoaded] = useState(false);
  const [stopIndex, setStopIndex] = useState(0);
  const [cameraNonce, setCameraNonce] = useState(0);
  const [guidedPlaying, setGuidedPlaying] = useState(false);
  const [showHotspots, setShowHotspots] = useState(true);
  const [lightingMode, setLightingMode] = useState<Tour3DLightingMode>('sunset');
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    if (!portalHost) return;
    if (expanded && !webglFailed) {
      document.body.appendChild(portalHost);
    } else if (slotRef.current) {
      slotRef.current.appendChild(portalHost);
    }
  }, [expanded, webglFailed, portalHost]);

  useEffect(() => {
    return () => {
      portalHost?.remove();
    };
  }, [portalHost]);
  const [photoVariantIdx, setPhotoVariantIdx] = useState(0);
  const [inViewport, setInViewport] = useState(true);
  const [docHidden, setDocHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqCompact = window.matchMedia('(max-width: 767px)');
    const onMotion = () => {
      setReducedMotion(mqMotion.matches);
      if (mqMotion.matches) setGuidedPlaying(false);
    };
    const onCompact = () => setIsCompact(mqCompact.matches);
    mqMotion.addEventListener('change', onMotion);
    mqCompact.addEventListener('change', onCompact);
    return () => {
      mqMotion.removeEventListener('change', onMotion);
      mqCompact.removeEventListener('change', onCompact);
    };
  }, []);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInViewport(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, webglFailed]);

  // Expanded modal accessibility: move focus into dialog, make background chrome inert,
  // trap Tab focus, and handle Escape without colliding with an open PhotoLightbox dialog.
  useEffect(() => {
    const inertTargets = Array.from(
      document.querySelectorAll<HTMLElement>('.property-sheet, .shortlist-dock, .map-scene')
    );

    if (!expanded || webglFailed) {
      if (wasExpandedRef.current) {
        wasExpandedRef.current = false;
        expandBtnRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    wasExpandedRef.current = true;
    const prevStates = inertTargets.map((el) => ({ el, wasInert: el.hasAttribute('inert') }));
    for (const { el } of prevStates) el.setAttribute('inert', '');

    const focusTimer = window.requestAnimationFrame(() => {
      expandBtnRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      // Let a top-layer native <dialog> (e.g. PhotoLightbox) handle Escape/Tab first.
      if (document.querySelector('dialog[open]')) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden');
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      for (const { el, wasInert } of prevStates) {
        if (!wasInert) el.removeAttribute('inert');
      }
    };
  }, [expanded, webglFailed]);

  // Reset photo variant whenever the active room stop changes.
  useEffect(() => {
    setPhotoVariantIdx(0);
  }, [stopIndex]);

  // Guided auto-advance through room stops (disabled when reduced-motion or hidden).
  useEffect(() => {
    if (!guidedPlaying || reducedMotion || docHidden || !inViewport) return;
    const timer = window.setInterval(() => {
      setStopIndex((prev) => (prev + 1) % stops.length);
    }, 6400);
    return () => window.clearInterval(timer);
  }, [guidedPlaying, reducedMotion, docHidden, inViewport, stops.length]);

  const activeStop = stops[stopIndex] ?? stops[0];

  const stopPhotos = useMemo<Tour3DPhotoRef[]>(() => {
    return [activeStop.photo, ...(activeStop.extraPhotos ?? [])];
  }, [activeStop]);

  const activePhoto = stopPhotos[photoVariantIdx] ?? stopPhotos[0];

  const resolvedPhotoIndex = useMemo(() => {
    const idx = listing.photos.indexOf(activePhoto.url);
    return idx >= 0 ? idx : 0;
  }, [listing.photos, activePhoto.url]);

  const selectStop = useCallback((index: number, keepGuided = false) => {
    if (!keepGuided) setGuidedPlaying(false);
    setStopIndex(index);
    setCameraNonce((n) => n + 1);
  }, []);

  const handlePrev = () => {
    selectStop((stopIndex - 1 + stops.length) % stops.length);
  };

  const handleNext = () => {
    selectStop((stopIndex + 1) % stops.length);
  };

  const handleToggleGuided = () => {
    setGuidedPlaying((playing) => {
      const next = !playing;
      // When starting guided tour from Overview, smoothly begin stepping into the first room.
      if (next && stopIndex === 0 && stops.length > 1) {
        setStopIndex(1);
        setCameraNonce((n) => n + 1);
      }
      return next;
    });
  };

  const handleUserInteract = useCallback(() => {
    setGuidedPlaying(false);
  }, []);

  const handleSceneLoaded = useCallback(() => {
    setSceneLoaded(true);
  }, []);

  const handleWebGLFailure = useCallback(() => {
    setExpanded(false);
    setWebglFailed(true);
  }, []);

  const fallbackView = (
    <div className="tour3d-fallback">
      <p className="tour3d-fallback-note">{copy.tour3dWebglFallback}</p>
      <WalkthroughPlayer listing={listing} lang={lang} />
    </div>
  );

  if (webglFailed) {
    return fallbackView;
  }

  const paused = !inViewport || docHidden;

  const tourSection = (
    <section
      ref={dialogRef}
      className="tour3d"
      data-expanded={expanded}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      aria-label={copy.tour3dBadge}
      onClick={
        expanded
          ? (event) => {
              if (event.target === event.currentTarget) setExpanded(false);
            }
          : undefined
      }
    >
      <div className="tour3d-shell">
        <div className="tour3d-heading">
          <div>
            <span className="eyebrow">{copy.tour3dBadge}</span>
            <h3>{activeStop.label[lang]}</h3>
          </div>
          <span className="tour3d-counter" aria-live="polite">
            {String(stopIndex + 1).padStart(2, '0')} / {String(stops.length).padStart(2, '0')}
          </span>
        </div>

        <div className="tour3d-main">
          <div className="tour3d-stage" ref={stageRef}>
            {!sceneLoaded && (
              <div className="tour3d-loading" role="status">
                <span>{copy.tour3dLoading}</span>
              </div>
            )}

            <Tour3DErrorBoundary onError={handleWebGLFailure} fallback={fallbackView}>
              <Suspense fallback={null}>
                <PenthouseTour3DScene
                  config={config}
                  lang={lang}
                  activeStopIndex={stopIndex}
                  cameraNonce={cameraNonce}
                  showHotspots={showHotspots}
                  lightingMode={lightingMode}
                  reducedMotion={reducedMotion}
                  paused={paused}
                  isCompact={isCompact}
                  onSelectStop={(idx) => selectStop(idx)}
                  onUserInteract={handleUserInteract}
                  onSceneLoaded={handleSceneLoaded}
                  onWebGLFailure={handleWebGLFailure}
                />
              </Suspense>
            </Tour3DErrorBoundary>

            {/* Top-right floating quick scene controls */}
            <div className="tour3d-scene-tools">
              <button
                type="button"
                onClick={() => setLightingMode((m) => (m === 'sunset' ? 'day' : 'sunset'))}
                aria-label={lightingMode === 'sunset' ? copy.tour3dLightDay : copy.tour3dLightSunset}
                title={lightingMode === 'sunset' ? copy.tour3dLightDay : copy.tour3dLightSunset}
              >
                {lightingMode === 'sunset' ? <Sun size={14} /> : <Sunset size={14} />}
                <span>{lightingMode === 'sunset' ? copy.tour3dLightDay : copy.tour3dLightSunset}</span>
              </button>
              <button
                type="button"
                aria-pressed={showHotspots}
                onClick={() => setShowHotspots((v) => !v)}
                aria-label={showHotspots ? copy.tour3dHotspotsHide : copy.tour3dHotspotsShow}
                title={showHotspots ? copy.tour3dHotspotsHide : copy.tour3dHotspotsShow}
              >
                {showHotspots ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <button
                type="button"
                onClick={() => selectStop(0)}
                aria-label={copy.tour3dOverviewReset}
                title={copy.tour3dOverviewReset}
              >
                <Compass size={14} />
              </button>
              <button
                ref={expandBtnRef}
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? copy.tour3dCollapse : copy.tour3dExpand}
                title={expanded ? copy.tour3dCollapse : copy.tour3dExpand}
              >
                {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </div>

            {/* Bottom-center guided Recorrido bar */}
            <div className="tour3d-nav-overlay">
              <button
                type="button"
                className="tour3d-icon-btn"
                onClick={handlePrev}
                aria-label={copy.tour3dPrevRoom}
                title={copy.tour3dPrevRoom}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="tour3d-guided-btn"
                aria-pressed={guidedPlaying}
                onClick={handleToggleGuided}
                disabled={reducedMotion}
                title={guidedPlaying ? copy.tour3dGuidedPause : copy.tour3dGuidedStart}
              >
                {guidedPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{guidedPlaying ? copy.tour3dGuidedPause : copy.tour3dGuidedStart}</span>
              </button>
              <button
                type="button"
                className="tour3d-icon-btn"
                onClick={handleNext}
                aria-label={copy.tour3dNextRoom}
                title={copy.tour3dNextRoom}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="tour3d-side">
            <p className="tour3d-hint">{copy.tour3dOrbitHint}</p>

            {/* Room stop chips */}
            <div className="tour3d-rooms" role="group" aria-label={copy.tour3dRoomsAria}>
              {stops.map((stop, idx) => (
                <button
                  key={stop.id}
                  type="button"
                  aria-pressed={idx === stopIndex}
                  onClick={() => selectStop(idx)}
                >
                  {stop.shortLabel[lang]}
                </button>
              ))}
            </div>

            {/* Paired real photography card */}
            <article className="tour3d-photo-card">
              <button
                type="button"
                className="tour3d-photo-trigger"
                onClick={() => onOpenLightbox(listing.photos, resolvedPhotoIndex, listing.title[lang])}
                aria-label={`${activePhoto.conceptual ? copy.tabGallery : copy.tour3dOpenPhoto} — ${activePhoto.caption[lang]}`}
              >
                <img
                  key={activePhoto.url}
                  src={withBase(activePhoto.url)}
                  alt={activePhoto.caption[lang]}
                  loading="lazy"
                />
                <span className="tour3d-photo-badge">{activePhoto.conceptual ? (lang === 'es' ? 'Prototipo conceptual' : 'Conceptual prototype') : copy.tour3dRealPhotoBadge}</span>
                <span className="tour3d-photo-expand" aria-hidden="true">
                  <Expand size={13} />
                </span>
              </button>

              {stopPhotos.length > 1 && (
                <div className="tour3d-photo-thumbs" role="group" aria-label={copy.tabGallery}>
                  {stopPhotos.map((photoRef, i) => (
                    <button
                      key={photoRef.url}
                      type="button"
                      aria-pressed={i === photoVariantIdx}
                      onClick={() => setPhotoVariantIdx(i)}
                      aria-label={photoRef.caption[lang]}
                    >
                      <img src={withBase(photoRef.url)} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}

              <div className="tour3d-photo-body">
                <p className="tour3d-stop-desc">{activeStop.description[lang]}</p>
                <p className="tour3d-photo-caption">{activePhoto.caption[lang]}</p>
              </div>
            </article>

            <p className="tour3d-disclaimer">{copy.tour3dDisclaimer}</p>

            <footer className="tour3d-footer">
              {listing.ebId}
              <span>{listing.totalAreaM2} m²</span>
            </footer>
          </div>
        </div>
      </div>
    </section>
  );

  if (!portalHost) {
    return tourSection;
  }

  return (
    <>
      <div ref={slotRef} className="tour3d-inline-slot" />
      {createPortal(tourSection, portalHost)}
    </>
  );
};
