import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Expand,
  Layers,
  Map as MapIcon,
  MessageCircle,
  Minus,
  Play,
  Plus,
  Rotate3d,
  Sun,
  Sunset,
  X,
} from 'lucide-react';
import { HERO_TOWERS, Language, LISTINGS, TowerId } from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import { getTour3DForListing, Tour3DPhotoRef } from '../../data/penthouseTour3d';
import { WalkthroughPlayer } from '../drawer/WalkthroughPlayer';
import { whatsapp } from './LeadConversionBlocks';
import type { LandingMapTarget } from './CatyLandingPage';
import type {
  ShowcaseLightingMode,
  ShowcaseMode,
  ShowcaseZoomRequest,
} from './TowerShowcaseScene';

const TowerShowcaseScene = lazy(() =>
  import('./TowerShowcaseScene').then((m) => ({ default: m.TowerShowcaseScene }))
);

interface TowerShowcaseHeroProps {
  lang: Language;
  open: boolean;
  onEnterMap: (target?: LandingMapTarget) => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
}

const assetUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

const OTHER_TOWERS: TowerId[] = [
  'torre-dana',
  'torre-la-nube',
  'torre-dahlia',
  'punto-central',
];

let cachedShowcaseWebGL: boolean | null = null;

function isWebGLAvailable(): boolean {
  if (cachedShowcaseWebGL !== null) return cachedShowcaseWebGL;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    cachedShowcaseWebGL = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    if (!gl) {
      cachedShowcaseWebGL = false;
      return false;
    }
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    cachedShowcaseWebGL = true;
    return true;
  } catch {
    cachedShowcaseWebGL = false;
    return false;
  }
}

interface ShowcaseErrorBoundaryProps {
  onError: () => void;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ShowcaseErrorBoundaryState {
  hasError: boolean;
}

class ShowcaseErrorBoundary extends React.Component<
  ShowcaseErrorBoundaryProps,
  ShowcaseErrorBoundaryState
> {
  constructor(props: ShowcaseErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ShowcaseErrorBoundaryState {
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

export const TowerShowcaseHero: React.FC<TowerShowcaseHeroProps> = ({
  lang,
  open,
  onEnterMap,
  onOpenLightbox,
}) => {
  const copy = landingT(lang);
  const ui = t(lang);
  const config = getTour3DForListing('torre-arbol-penthouse');
  const listing = useMemo(
    () => LISTINGS.find((item) => item.id === 'torre-arbol-penthouse'),
    []
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const walkthroughDialogRef = useRef<HTMLDialogElement | null>(null);
  const roomCardRef = useRef<HTMLElement | null>(null);
  const roomHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastRoomTriggerRef = useRef<HTMLElement | null>(null);

  const [webglFailed, setWebglFailed] = useState(() => !isWebGLAvailable());
  const [sceneLoaded, setSceneLoaded] = useState(false);
  const [mode, setMode] = useState<ShowcaseMode>('tower');
  const [selectedRoomIdx, setSelectedRoomIdx] = useState<number | null>(null);
  const [photoVariantIdx, setPhotoVariantIdx] = useState(0);
  const [cameraNonce, setCameraNonce] = useState(0);
  const [zoomRequest, setZoomRequest] = useState<ShowcaseZoomRequest | null>(null);
  const [lightingMode, setLightingMode] = useState<ShowcaseLightingMode>('sunset');
  const [hasInteracted, setHasInteracted] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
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
    const onMotion = () => setReducedMotion(mqMotion.matches);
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
  }, [open, webglFailed]);

  // Reset scene loaded flag cleanly when landing unmounts the WebGL canvas on view switch.
  useEffect(() => {
    if (!open) {
      setSceneLoaded(false);
    }
  }, [open]);

  // Reset photo variant when selected room changes, manage focus, Escape close & compact scroll.
  useEffect(() => {
    setPhotoVariantIdx(0);
    if (selectedRoomIdx === null) return;

    const frame = requestAnimationFrame(() => {
      roomHeadingRef.current?.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 900px)').matches) {
        roomCardRef.current?.scrollIntoView({
          block: 'nearest',
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      event.preventDefault();
      setSelectedRoomIdx(null);
      setCameraNonce((n) => n + 1);
      requestAnimationFrame(() => lastRoomTriggerRef.current?.focus({ preventScroll: true }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedRoomIdx, reducedMotion]);

  const numberedRooms = useMemo(() => {
    if (!config) return [];
    return config.stops
      .map((stop, stopIdx) => ({ stop, stopIdx }))
      .filter((entry) => entry.stop.showHotspot)
      .map((entry, idx) => ({
        ...entry,
        badge: String(idx + 1).padStart(2, '0'),
        order: idx,
      }));
  }, [config]);

  const activeRoomEntry = useMemo(
    () => numberedRooms.find((r) => r.stopIdx === selectedRoomIdx) ?? null,
    [numberedRooms, selectedRoomIdx]
  );

  const activeRoomPhotos = useMemo<Tour3DPhotoRef[]>(() => {
    if (!activeRoomEntry) return [];
    return [activeRoomEntry.stop.photo, ...(activeRoomEntry.stop.extraPhotos ?? [])];
  }, [activeRoomEntry]);

  const activePhoto = activeRoomPhotos[photoVariantIdx] ?? activeRoomPhotos[0] ?? null;

  const resolvedLightboxIndex = useMemo(() => {
    if (!listing || !activePhoto) return 0;
    const idx = listing.photos.indexOf(activePhoto.url);
    return idx >= 0 ? idx : 0;
  }, [listing, activePhoto]);

  const handleSwitchMode = useCallback((nextMode: ShowcaseMode) => {
    setMode(nextMode);
    setSelectedRoomIdx(null);
    setCameraNonce((n) => n + 1);
  }, []);

  const handleSelectRoom = useCallback((stopIdx: number) => {
    if (document.activeElement instanceof HTMLElement) {
      lastRoomTriggerRef.current = document.activeElement;
    }
    setMode('cutaway');
    setSelectedRoomIdx(stopIdx);
    setCameraNonce((n) => n + 1);
  }, []);

  const handleCloseRoom = useCallback(() => {
    setSelectedRoomIdx(null);
    setCameraNonce((n) => n + 1);
    requestAnimationFrame(() => lastRoomTriggerRef.current?.focus({ preventScroll: true }));
  }, []);

  const handleStepRoom = useCallback(
    (delta: number) => {
      if (numberedRooms.length === 0) return;
      const currentOrder = activeRoomEntry ? activeRoomEntry.order : -1;
      const nextOrder =
        currentOrder < 0
          ? 0
          : (currentOrder + delta + numberedRooms.length) % numberedRooms.length;
      handleSelectRoom(numberedRooms[nextOrder].stopIdx);
    },
    [numberedRooms, activeRoomEntry, handleSelectRoom]
  );

  const handleZoom = useCallback((factor: number) => {
    setHasInteracted(true);
    setZoomRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, factor }));
  }, []);

  const handleResetView = useCallback(() => {
    setCameraNonce((n) => n + 1);
  }, []);

  const handleUserInteract = useCallback(() => {
    setHasInteracted(true);
  }, []);

  const handleSceneLoaded = useCallback(() => {
    setSceneLoaded(true);
  }, []);

  const handleWebGLFailure = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const openWalkthrough = () => {
    walkthroughDialogRef.current?.showModal();
    setWalkthroughOpen(true);
  };

  if (!config || !listing) return null;

  const towerMeta = HERO_TOWERS['torre-arbol'];
  const visitHref = whatsapp(copy.showcaseVisitPrefill);
  const paused = !open || !inViewport || docHidden;
  const statLevels = `${towerMeta.levels} ${lang === 'es' ? 'niveles' : 'floors'}`;
  const statArea = `${Math.round(listing.totalAreaM2)} m²`;
  const statBeds = `${listing.bedrooms} ${lang === 'es' ? 'recámaras' : 'bedrooms'}`;
  const posterAlt = config.stops[0]?.photo.caption[lang] ?? copy.showcaseBadge;

  const fallbackShowcase = (
    <div className="showcase-fallback" data-testid="showcase-fallback">
      <p className="showcase-fallback-note">{copy.showcaseFallbackNote}</p>
      <WalkthroughPlayer listing={listing} lang={lang} />
      <div className="showcase-fallback-rooms" role="group" aria-label={copy.showcaseRoomsAria}>
        {numberedRooms.map((entry) => (
          <button
            key={entry.stop.id}
            type="button"
            onClick={() => {
              const idx = listing.photos.indexOf(entry.stop.photo.url);
              onOpenLightbox?.(listing.photos, idx >= 0 ? idx : 0, listing.title[lang]);
            }}
          >
            <span>{entry.badge}</span>
            {entry.stop.shortLabel[lang]}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <section className="showcase-wrap" aria-label={copy.showcaseAria}>
      <div
        className="showcase-stage"
        data-mode={mode}
        data-roof-open={mode === 'cutaway' || selectedRoomIdx !== null}
        data-scene-ready={sceneLoaded}
        data-has-room={Boolean(activeRoomEntry)}
        data-fallback={webglFailed}
      >
        {/* Top Floating Editorial Controls (docked above viewport on mobile for unobstructed 3D) */}
        <div className="showcase-top-bar">
          <div className="showcase-tabs">
            <div className="showcase-mode-group" role="group" aria-label={copy.showcaseModeAria}>
              <button
                type="button"
                aria-pressed={mode === 'tower'}
                data-showcase-tab="tower"
                onClick={() => handleSwitchMode('tower')}
              >
                <Building2 aria-hidden="true" />
                <span>{copy.showcaseTabTower}</span>
              </button>
              <button
                type="button"
                aria-pressed={mode === 'cutaway'}
                data-showcase-tab="cutaway"
                onClick={() => handleSwitchMode('cutaway')}
              >
                <Layers aria-hidden="true" />
                <span>{copy.showcaseTabCutaway}</span>
              </button>
            </div>
            <button
              type="button"
              data-showcase-tab="map"
              onClick={() =>
                onEnterMap({ tower: 'torre-arbol', unitId: 'torre-arbol-penthouse' })
              }
            >
              <MapIcon aria-hidden="true" />
              <span>{copy.showcaseTabMap}</span>
            </button>
            <a
              className="showcase-tab-visit"
              href={visitHref}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle aria-hidden="true" />
              <span>{copy.showcaseTabVisit}</span>
            </a>
          </div>

          {!webglFailed && (
            <div className="showcase-tools">
              <button
                type="button"
                onClick={() => setLightingMode((m) => (m === 'sunset' ? 'day' : 'sunset'))}
                aria-label={lightingMode === 'sunset' ? copy.showcaseLightDay : copy.showcaseLightSunset}
                title={lightingMode === 'sunset' ? copy.showcaseLightDay : copy.showcaseLightSunset}
              >
                {lightingMode === 'sunset' ? <Sun size={16} /> : <Sunset size={16} />}
                <span className="showcase-tool-label">
                  {lightingMode === 'sunset' ? copy.showcaseLightDay : copy.showcaseLightSunset}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleZoom(0.82)}
                aria-label={copy.showcaseZoomIn}
                title={copy.showcaseZoomIn}
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(1.22)}
                aria-label={copy.showcaseZoomOut}
                title={copy.showcaseZoomOut}
              >
                <Minus size={16} />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                aria-label={copy.showcaseResetView}
                title={copy.showcaseResetView}
              >
                <Compass size={16} />
              </button>
            </div>
          )}
        </div>

        <div ref={stageRef} className="showcase-viewport">
          {/* Crisp static architectural poster ensures fast LCP before WebGL settles */}
          <div className="showcase-poster" aria-hidden={sceneLoaded && !webglFailed}>
            <img
              src={assetUrl('/assets/listings/torre-arbol-penthouse/03.webp')}
              alt={posterAlt}
              fetchPriority="high"
              decoding="async"
            />
            {!webglFailed && !sceneLoaded && (
              <div className="showcase-loading-pill" role="status">
                <span>{copy.showcaseLoading}</span>
              </div>
            )}
          </div>

          {/* Live 3D Architectural Stage — mounts while landing page is open */}
          {!webglFailed ? (
            open && (
              <ShowcaseErrorBoundary onError={handleWebGLFailure} fallback={fallbackShowcase}>
                <Suspense fallback={null}>
                  <TowerShowcaseScene
                    config={config}
                    lang={lang}
                    mode={mode}
                    selectedRoomIdx={selectedRoomIdx}
                    cameraNonce={cameraNonce}
                    zoomRequest={zoomRequest}
                    lightingMode={lightingMode}
                    reducedMotion={reducedMotion}
                    paused={paused}
                    isCompact={isCompact}
                    onSelectRoom={handleSelectRoom}
                    onUserInteract={handleUserInteract}
                    onSceneLoaded={handleSceneLoaded}
                    onWebGLFailure={handleWebGLFailure}
                  />
                </Suspense>
              </ShowcaseErrorBoundary>
            )
          ) : (
            fallbackShowcase
          )}

          {/* Atmospheric sky/cloud veil that lifts smoothly once the 3D scene is ready */}
          {!webglFailed && (
            <div className="showcase-sky-veil" data-revealed={sceneLoaded} aria-hidden="true" />
          )}

          {/* Subtle 360° Drag Hint (fades once user spins) */}
          {!webglFailed && sceneLoaded && mode === 'tower' && !hasInteracted && (
            <div className="showcase-drag-hint" aria-hidden="true">
              <Rotate3d size={16} />
              <span>{copy.showcaseDragHint}</span>
            </div>
          )}

          {/* Cutaway Prompt & Accessible Numbered 01–07 Room Strip */}
          {!webglFailed && mode === 'cutaway' && (
            <div className="showcase-cutaway-bar">
              {!activeRoomEntry && (
                <p className="showcase-cutaway-hint">{copy.showcaseCutawayHint}</p>
              )}
              <div
                className="showcase-room-strip"
                role="group"
                aria-label={copy.showcaseRoomsAria}
              >
                {numberedRooms.map((entry) => {
                  const active = selectedRoomIdx === entry.stopIdx;
                  return (
                    <button
                      key={entry.stop.id}
                      type="button"
                      data-room-chip={entry.badge}
                      aria-pressed={active}
                      onClick={() => handleSelectRoom(entry.stopIdx)}
                    >
                      <span className="showcase-chip-num">{entry.badge}</span>
                      <span>{entry.stop.shortLabel[lang]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Editorial Floating Room Preview Card (real verified photography + Ken Burns motion) */}
        {activeRoomEntry && activePhoto && (
          <aside
            ref={roomCardRef}
            className="showcase-room-card"
            data-room-card={activeRoomEntry.badge}
            aria-label={`${activeRoomEntry.badge} · ${activeRoomEntry.stop.label[lang]}`}
          >
            <header className="showcase-room-header">
              <div>
                <span className="showcase-room-count">
                  {activeRoomEntry.badge} / {String(numberedRooms.length).padStart(2, '0')}
                </span>
                <h3 ref={roomHeadingRef} tabIndex={-1}>
                  {activeRoomEntry.stop.label[lang]}
                </h3>
              </div>
              <button
                type="button"
                className="showcase-room-close"
                onClick={handleCloseRoom}
                aria-label={copy.showcaseCloseRoom}
              >
                <X size={18} />
              </button>
            </header>

            <div className="showcase-room-media">
              <button
                type="button"
                className="showcase-room-photo-btn"
                onClick={() =>
                  onOpenLightbox?.(listing.photos, resolvedLightboxIndex, listing.title[lang])
                }
                aria-label={`${copy.showcaseOpenLightbox} — ${activePhoto.caption[lang]}`}
              >
                <img
                  key={activePhoto.url}
                  className="showcase-kenburns"
                  src={assetUrl(activePhoto.url)}
                  alt={activePhoto.caption[lang]}
                  loading="eager"
                />
                <span className="showcase-real-badge">{copy.showcaseRealPhotoBadge}</span>
                <span className="showcase-photo-zoom" aria-hidden="true">
                  <Expand size={15} />
                </span>
              </button>

              {activeRoomPhotos.length > 1 && (
                <div className="showcase-room-thumbs" role="group" aria-label={ui.tabGallery}>
                  {activeRoomPhotos.map((photoRef, i) => (
                    <button
                      key={photoRef.url}
                      type="button"
                      aria-pressed={i === photoVariantIdx}
                      onClick={() => setPhotoVariantIdx(i)}
                      aria-label={photoRef.caption[lang]}
                    >
                      <img src={assetUrl(photoRef.url)} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="showcase-room-body">
              <p className="showcase-room-desc">{activeRoomEntry.stop.description[lang]}</p>
              <p className="showcase-room-caption">{activePhoto.caption[lang]}</p>

              <div className="showcase-room-actions">
                <div className="showcase-room-nav">
                  <button
                    type="button"
                    onClick={() => handleStepRoom(-1)}
                    aria-label={copy.showcasePrevSpace}
                    title={copy.showcasePrevSpace}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className="showcase-next-btn"
                    onClick={() => handleStepRoom(1)}
                  >
                    <span>{copy.showcaseNextSpace}</span>
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div className="showcase-room-ctas">
                  <button
                    type="button"
                    className="showcase-walkthrough-btn"
                    aria-haspopup="dialog"
                    onClick={openWalkthrough}
                  >
                    <Play size={14} />
                    <span>{copy.showcasePhotoWalkthrough}</span>
                  </button>
                  <a
                    className="showcase-visit-btn"
                    href={visitHref}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle size={15} />
                    <span>{copy.showcaseTabVisit}</span>
                  </a>
                </div>
              </div>
            </div>
          </aside>
        )}

        {/* Verified Factual Architectural Stat Strip */}
        <footer className="showcase-stat-bar">
          <div className="showcase-stats">
            <strong>{statLevels}</strong>
            <span aria-hidden="true">·</span>
            <strong>{statArea}</strong>
            <span aria-hidden="true">·</span>
            <strong>{statBeds}</strong>
            <span aria-hidden="true">·</span>
            <span>{copy.showcaseStatDistrict}</span>
          </div>
          <span className="showcase-stat-note">{copy.showcaseDisclaimer}</span>
        </footer>
      </div>

      {/* Quick-Switch Pills for Caty's Other Real Towers in San Pedro */}
      <div className="showcase-towers-strip">
        <span className="showcase-towers-label">{copy.showcaseOtherTowersLabel}</span>
        <div className="showcase-towers-pills">
          {OTHER_TOWERS.map((towerId) => {
            const tower = HERO_TOWERS[towerId];
            return (
              <button
                key={towerId}
                type="button"
                onClick={() => onEnterMap({ tower: towerId })}
              >
                <span>{tower.name}</span>
                <small>{tower.levels} {lang === 'es' ? 'niveles' : 'floors'}</small>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Verified Real-Photo Walkthrough Dialog (zero AI-hallucinated interiors) */}
      <dialog
        className="landing-tour"
        ref={walkthroughDialogRef}
        aria-label={listing.title[lang]}
        onClose={() => setWalkthroughOpen(false)}
      >
        <header>
          <strong>{listing.title[lang]}</strong>
          <button
            type="button"
            aria-label={ui.close}
            onClick={() => walkthroughDialogRef.current?.close()}
          >
            <X />
          </button>
        </header>
        {walkthroughOpen && <WalkthroughPlayer listing={listing} lang={lang} />}
      </dialog>
    </section>
  );
};
