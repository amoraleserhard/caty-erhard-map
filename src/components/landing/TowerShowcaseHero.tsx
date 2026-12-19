import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Expand,
  Images,
  Layers,
  Map as MapIcon,
  MessageCircle,
  Minus,
  Plus,
  Rotate3d,
  Sun,
  Sunset,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { HERO_TOWERS, Language, LISTINGS } from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import { getTour3DForListing, Tour3DPhotoRef } from '../../data/penthouseTour3d';
import { whatsapp } from './LeadConversionBlocks';
import type { LandingMapTarget } from './CatyLandingPage';
import type {
  HoveredPinInfo,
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
  onSceneReady?: () => void;
}

const assetUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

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
  onSceneReady,
}) => {
  const copy = landingT(lang);
  const ui = t(lang);
  const config = getTour3DForListing('torre-arbol-penthouse');
  const listing = useMemo(
    () => LISTINGS.find((item) => item.id === 'torre-arbol-penthouse'),
    []
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const modalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastRoomTriggerRef = useRef<HTMLElement | null>(null);
  const azimuthDegRef = useRef<HTMLSpanElement | null>(null);
  const azimuthLabelRef = useRef<HTMLSpanElement | null>(null);
  const lastDegRef = useRef<number>(0);
  const hasInteractedRef = useRef<boolean>(false);

  const [webglFailed, setWebglFailed] = useState(() => !isWebGLAvailable());
  const [sceneLoaded, setSceneLoaded] = useState(false);
  const [mode, setMode] = useState<ShowcaseMode>('tower');
  const [activeRoomIdx, setActiveRoomIdx] = useState<number | null>(null);
  const [hoveredPin, setHoveredPin] = useState<HoveredPinInfo | null>(null);
  const [crownHovered, setCrownHovered] = useState(false);
  const [photoVariantIdx, setPhotoVariantIdx] = useState(0);
  const [photoZoomed, setPhotoZoomed] = useState(false);
  const [cameraNonce, setCameraNonce] = useState(0);
  const [zoomRequest, setZoomRequest] = useState<ShowcaseZoomRequest | null>(null);
  const [lightingMode, setLightingMode] = useState<ShowcaseLightingMode>('sunset');
  const [hasInteracted, setHasInteracted] = useState(false);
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

  useEffect(() => {
    if (!open) {
      setSceneLoaded(false);
      setActiveRoomIdx(null);
      setHoveredPin(null);
    }
  }, [open]);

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
    () => numberedRooms.find((r) => r.stopIdx === activeRoomIdx) ?? null,
    [numberedRooms, activeRoomIdx]
  );

  const hoveredRoomEntry = useMemo(
    () => (hoveredPin ? numberedRooms.find((r) => r.stopIdx === hoveredPin.stopIdx) ?? null : null),
    [numberedRooms, hoveredPin]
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

  const handleCloseRoom = useCallback(() => {
    setActiveRoomIdx(null);
    setPhotoZoomed(false);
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
      setActiveRoomIdx(numberedRooms[nextOrder].stopIdx);
      setPhotoVariantIdx(0);
      setPhotoZoomed(false);
    },
    [numberedRooms, activeRoomEntry]
  );

  // Modal accessibility: inert background .landing, lock scroll, focus heading, Escape/Arrows/Tab trap.
  useEffect(() => {
    setPhotoVariantIdx(0);
    setPhotoZoomed(false);
    if (activeRoomIdx === null) return;

    const landingEl = document.querySelector<HTMLElement>('.landing');
    const wasInert = landingEl?.hasAttribute('inert') ?? false;
    const prevOverflow = landingEl?.style.overflowY ?? '';
    if (landingEl) {
      landingEl.setAttribute('inert', '');
      landingEl.style.overflowY = 'hidden';
    }

    const frame = requestAnimationFrame(() => {
      modalHeadingRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

      if (event.key === 'Escape') {
        event.preventDefault();
        handleCloseRoom();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleStepRoom(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleStepRoom(-1);
      } else if (event.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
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

    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      if (landingEl) {
        if (!wasInert) landingEl.removeAttribute('inert');
        landingEl.style.overflowY = prevOverflow;
      }
    };
  }, [activeRoomIdx, handleCloseRoom, handleStepRoom]);

  const handleSwitchMode = useCallback((nextMode: ShowcaseMode) => {
    setMode(nextMode);
    setActiveRoomIdx(null);
    setHoveredPin(null);
    setCrownHovered(false);
    setCameraNonce((n) => n + 1);
  }, []);

  const handleSelectRoom = useCallback((stopIdx: number) => {
    if (document.activeElement instanceof HTMLElement) {
      lastRoomTriggerRef.current = document.activeElement;
    }
    setMode('cutaway');
    setHoveredPin(null);
    setActiveRoomIdx(stopIdx);
  }, []);

  const handleZoom = useCallback((factor: number) => {
    hasInteractedRef.current = true;
    setHasInteracted(true);
    setZoomRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, factor }));
  }, []);

  const handleResetView = useCallback(() => {
    setCameraNonce((n) => n + 1);
  }, []);

  const syncAzimuthDom = useCallback(
    (deg: number) => {
      if (azimuthDegRef.current) {
        azimuthDegRef.current.textContent = `${String(deg).padStart(3, '0')}°`;
      }
      if (azimuthLabelRef.current) {
        if (!hasInteractedRef.current) {
          azimuthLabelRef.current.textContent = copy.showcaseDragHint;
          return;
        }
        const sector =
          deg < 45 || deg >= 315
            ? copy.showcaseAngleFront
            : deg < 135
              ? copy.showcaseAngleEast
              : deg < 225
                ? copy.showcaseAngleBack
                : copy.showcaseAngleWest;
        azimuthLabelRef.current.textContent = sector;
      }
    },
    [
      copy.showcaseAngleBack,
      copy.showcaseAngleEast,
      copy.showcaseAngleFront,
      copy.showcaseAngleWest,
      copy.showcaseDragHint,
    ]
  );

  const handleAzimuthUpdate = useCallback(
    (deg: number) => {
      lastDegRef.current = deg;
      syncAzimuthDom(deg);
    },
    [syncAzimuthDom]
  );

  useEffect(() => {
    if (mode === 'tower' && sceneLoaded && !webglFailed) {
      syncAzimuthDom(lastDegRef.current);
    }
  }, [mode, sceneLoaded, webglFailed, hasInteracted, syncAzimuthDom]);

  const handleUserInteract = useCallback(() => {
    hasInteractedRef.current = true;
    setHasInteracted(true);
    syncAzimuthDom(lastDegRef.current);
  }, [syncAzimuthDom]);

  const handleSceneLoaded = useCallback(() => {
    setSceneLoaded(true);
    onSceneReady?.();
  }, [onSceneReady]);

  const handleWebGLFailure = useCallback(() => {
    setWebglFailed(true);
  }, []);

  // Compute viewport-aware position for the hover mini-preview card beside the hovered 3D pin
  // (placed above early return to satisfy Rules of Hooks).
  const hoverCardStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!hoveredPin || activeRoomIdx !== null) return undefined;
    const cardW = 248;
    const cardH = 196;
    const preferRight = hoveredPin.x + 28 + cardW < hoveredPin.containerW - 14;
    const left = preferRight
      ? hoveredPin.x + 28
      : Math.max(14, hoveredPin.x - 28 - cardW);
    const top = Math.min(
      Math.max(76, hoveredPin.y - cardH * 0.45),
      Math.max(76, hoveredPin.containerH - cardH - 86)
    );
    return {
      transform: `translate3d(${left.toFixed(0)}px, ${top.toFixed(0)}px, 0)`,
    };
  }, [hoveredPin, activeRoomIdx]);

  if (!config || !listing) return null;

  const towerMeta = HERO_TOWERS['torre-arbol'];
  const visitHref = whatsapp(copy.showcaseVisitPrefill);
  const paused = !open || !inViewport || docHidden || activeRoomIdx !== null;
  const areaRounded = Math.round(listing.totalAreaM2);
  const posterAlt = config.stops[0]?.photo.caption[lang] ?? copy.showcaseBadge;
  const fullGalleryLabel = copy.showcaseFullGallery.replace(
    '{count}',
    String(listing.photos.length)
  );

  // 100% real-photo non-WebGL fallback (zero AI video)
  const fallbackShowcase = (
    <div className="showcase-fallback" data-testid="showcase-fallback">
      <div className="showcase-fallback-hero">
        <img
          src={assetUrl('/assets/listings/torre-arbol-penthouse/03.webp')}
          alt={posterAlt}
          className="showcase-kenburns"
        />
        <span className="showcase-real-badge">{copy.showcaseRealPhotoBadge}</span>
      </div>
      <p className="showcase-fallback-note">{copy.showcaseFallbackNote}</p>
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
    <section className="showcase-hero-section" aria-label={copy.showcaseAria}>
      <div
        className="showcase-stage"
        data-mode={mode}
        data-roof-open={mode === 'cutaway'}
        data-scene-ready={sceneLoaded}
        data-modal-open={activeRoomIdx !== null}
        data-fallback={webglFailed}
      >
        {/* Top Floating Architectural Header Bar (restraint matching omnyalab reference) */}
        <div className="showcase-top-bar">
          <div className="showcase-brand-chip">
            <strong>TORRE ÁRBOL</strong>
            <span>{copy.showcaseStatDistrict} · {towerMeta.levels} {lang === 'es' ? 'niveles' : 'floors'}</span>
          </div>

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
          </div>

          <div className="showcase-top-right">
            {!webglFailed && (
              <div className="showcase-tools">
                <button
                  type="button"
                  onClick={() => setLightingMode((m) => (m === 'sunset' ? 'day' : 'sunset'))}
                  aria-label={lightingMode === 'sunset' ? copy.showcaseLightDay : copy.showcaseLightSunset}
                  title={lightingMode === 'sunset' ? copy.showcaseLightDay : copy.showcaseLightSunset}
                >
                  {lightingMode === 'sunset' ? <Sun size={16} /> : <Sunset size={16} />}
                </button>
                <button
                  type="button"
                  onClick={() => handleZoom(0.84)}
                  aria-label={copy.showcaseZoomIn}
                  title={copy.showcaseZoomIn}
                >
                  <Plus size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => handleZoom(1.18)}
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
        </div>

        <div ref={stageRef} className="showcase-viewport">
          {/* Fast-LCP architectural poster before WebGL settles */}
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

          {/* Live 3D Architectural Stage */}
          {!webglFailed ? (
            open && (
              <ShowcaseErrorBoundary onError={handleWebGLFailure} fallback={fallbackShowcase}>
                <Suspense fallback={null}>
                  <TowerShowcaseScene
                    config={config}
                    lang={lang}
                    mode={mode}
                    activeRoomIdx={activeRoomIdx}
                    hoveredRoomIdx={hoveredPin?.stopIdx ?? null}
                    cameraNonce={cameraNonce}
                    zoomRequest={zoomRequest}
                    lightingMode={lightingMode}
                    reducedMotion={reducedMotion}
                    paused={paused}
                    isCompact={isCompact}
                    crownHovered={crownHovered}
                    onCrownHover={setCrownHovered}
                    onCrownClick={() => handleSwitchMode('cutaway')}
                    onSelectRoom={handleSelectRoom}
                    onHoverRoom={setHoveredPin}
                    onAzimuthUpdate={handleAzimuthUpdate}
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

          {/* 3-Layer Parallax Cloud-Parting Entrance Reveal (skipped under reduced-motion) */}
          {!webglFailed && !reducedMotion && (
            <div className="showcase-clouds" data-revealed={sceneLoaded} aria-hidden="true">
              <div className="showcase-cloud showcase-cloud-a" />
              <div className="showcase-cloud showcase-cloud-b" />
              <div className="showcase-cloud showcase-cloud-c" />
            </div>
          )}

          {/* Soft Left-Bottom Scrim for Caty's Identity Readability in Exterior Mode */}
          {!webglFailed && (
            <div className="showcase-hero-scrim" data-visible={mode === 'tower'} aria-hidden="true" />
          )}

          {/* Caty Erhard Lead Editorial Identity & Verified Stats (fades smoothly in Cutaway mode) */}
          <div className="showcase-identity" data-visible={mode === 'tower'}>
            <p className="showcase-kicker">{copy.heroEyebrow}</p>
            <h1>Caty Erhard</h1>
            <p className="showcase-generation">{copy.generation}</p>
            <p className="showcase-since">{copy.advisorSince}</p>
            <p className="showcase-promise">{copy.heroPromise}</p>

            <div className="showcase-hero-footer">
              <button
                type="button"
                className="showcase-explore-btn"
                onClick={() => handleSwitchMode('cutaway')}
              >
                <span>{copy.showcaseExplorePenthouse}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>

              <div className="showcase-hero-stats">
                <div>
                  <strong>{towerMeta.levels}</strong>
                  <span>{lang === 'es' ? 'Niveles' : 'Floors'}</span>
                </div>
                <div>
                  <strong>{areaRounded} m²</strong>
                  <span>Penthouse</span>
                </div>
                <div>
                  <strong>{listing.bedrooms}</strong>
                  <span>{lang === 'es' ? 'Recámaras' : 'Bedrooms'}</span>
                </div>
              </div>
            </div>
            <p className="showcase-micro-disclaimer">{copy.showcaseDisclaimer}</p>
          </div>

          {/* Interactive Penthouse Crown Hover Tooltip (pointer-events: none; click crown directly) */}
          {!webglFailed && mode === 'tower' && crownHovered && (
            <div className="showcase-crown-callout" aria-hidden="true">
              <span className="showcase-crown-eyebrow">{copy.showcaseCrownEyebrow}</span>
              <strong>{areaRounded} m² · {listing.bedrooms} {lang === 'es' ? 'recámaras' : 'bedrooms'}</strong>
              <span className="showcase-crown-cta">
                {copy.showcaseCrownAction} <ArrowRight size={14} aria-hidden="true" />
              </span>
            </div>
          )}

          {/* Live 360° Azimuth Rotation Pill (bottom-right, exterior mode; DOM-managed text) */}
          {!webglFailed && sceneLoaded && mode === 'tower' && (
            <button
              type="button"
              className="showcase-azimuth-pill"
              onClick={handleResetView}
              aria-label={copy.showcaseResetAngleAria}
              title={copy.showcaseResetAngleAria}
            >
              <Rotate3d size={16} aria-hidden="true" />
              <span ref={azimuthDegRef} className="showcase-azimuth-deg" />
              <span className="showcase-azimuth-sep" aria-hidden="true">·</span>
              <span ref={azimuthLabelRef} className="showcase-azimuth-sector" />
            </button>
          )}

          {/* Hover Mini-Preview Tooltip Card Beside Numbered 01–07 Pin (Cutaway Mode) */}
          {!webglFailed && mode === 'cutaway' && hoveredRoomEntry && hoverCardStyle && (
            <div
              className="showcase-hover-card"
              style={hoverCardStyle}
              role="presentation"
            >
              <div className="showcase-hover-thumb">
                <img
                  src={assetUrl(hoveredRoomEntry.stop.photo.url)}
                  alt=""
                  loading="eager"
                />
                <span className="showcase-hover-badge">{copy.showcaseRealPhotoBadge}</span>
              </div>
              <div className="showcase-hover-meta">
                <strong>
                  {hoveredRoomEntry.badge} · {hoveredRoomEntry.stop.label[lang]}
                </strong>
                <span>{copy.showcaseClickToOpen}</span>
              </div>
            </div>
          )}

          {/* Compact Accessible Numbered Room Strip (Cutaway Mode) */}
          {!webglFailed && mode === 'cutaway' && (
            <div className="showcase-cutaway-bar">
              <div
                className="showcase-room-strip"
                role="group"
                aria-label={copy.showcaseRoomsAria}
              >
                {numberedRooms.map((entry) => {
                  const active = activeRoomIdx === entry.stopIdx;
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
              <span className="showcase-cutaway-note">{copy.showcaseDisclaimer}</span>
            </div>
          )}
        </div>

        {/* Dramatic Centered Cinematic Real-Photo Room Viewer Modal (fixed portal + inert background) */}
        {activeRoomEntry &&
          activePhoto &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="showcase-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="showcase-modal-title"
              data-room-card={activeRoomEntry.badge}
              onClick={(event) => {
                if (event.target === event.currentTarget) handleCloseRoom();
              }}
            >
              <article ref={modalRef} className="showcase-modal">
                <div className="showcase-modal-stage" data-zoomed={photoZoomed}>
                  <img
                    key={activePhoto.url}
                    src={assetUrl(activePhoto.url)}
                    alt={activePhoto.caption[lang]}
                    className={photoZoomed ? 'showcase-modal-img-zoomed' : 'showcase-kenburns'}
                    loading="eager"
                  />

                  <div className="showcase-modal-top">
                    <div className="showcase-modal-badges">
                      <span className="showcase-real-badge">{copy.showcaseRealPhotoBadge}</span>
                      <span className="showcase-modal-step">
                        {activeRoomEntry.badge} / {String(numberedRooms.length).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="showcase-modal-controls">
                      <button
                        type="button"
                        onClick={() => setPhotoZoomed((z) => !z)}
                        aria-pressed={photoZoomed}
                        aria-label={photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto}
                        title={photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto}
                      >
                        {photoZoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLightbox?.(listing.photos, resolvedLightboxIndex, listing.title[lang])
                        }
                        aria-label={copy.showcaseOpenLightbox}
                        title={copy.showcaseOpenLightbox}
                      >
                        <Expand size={18} />
                      </button>
                      <button
                        type="button"
                        className="showcase-modal-close"
                        onClick={handleCloseRoom}
                        aria-label={copy.showcaseCloseRoom}
                      >
                        <X size={20} />
                      </button>
                    </div>
                  </div>

                  {/* Prev / Next Space Chevrons over the Stage */}
                  <button
                    type="button"
                    className="showcase-modal-arrow showcase-modal-prev"
                    onClick={() => handleStepRoom(-1)}
                    aria-label={copy.showcasePrevSpace}
                  >
                    <ChevronLeft size={22} />
                  </button>
                  <button
                    type="button"
                    className="showcase-modal-arrow showcase-modal-next"
                    onClick={() => handleStepRoom(1)}
                    aria-label={copy.showcaseNextSpace}
                  >
                    <ChevronRight size={22} />
                  </button>

                  {activeRoomPhotos.length > 1 && (
                    <div className="showcase-modal-thumbs" role="group" aria-label={ui.tabGallery}>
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

                <footer className="showcase-modal-footer">
                  <div className="showcase-modal-copy">
                    <span className="showcase-modal-eyebrow">
                      TORRE ÁRBOL · {listing.ebId} · {activeRoomEntry.badge}
                    </span>
                    <h3 id="showcase-modal-title" ref={modalHeadingRef} tabIndex={-1}>
                      {activeRoomEntry.stop.label[lang]}
                    </h3>
                    <p>{activeRoomEntry.stop.description[lang]}</p>
                    <small>{activePhoto.caption[lang]}</small>
                  </div>

                  <div className="showcase-modal-actions">
                    <button
                      type="button"
                      className="showcase-modal-gallery-btn"
                      onClick={() =>
                        onOpenLightbox?.(listing.photos, resolvedLightboxIndex, listing.title[lang])
                      }
                    >
                      <Images size={16} aria-hidden="true" />
                      <span>{fullGalleryLabel}</span>
                    </button>
                    <a
                      className="showcase-modal-visit-btn"
                      href={visitHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MessageCircle size={16} aria-hidden="true" />
                      <span>{copy.showcaseTabVisit}</span>
                    </a>
                  </div>
                </footer>
              </article>
            </div>,
            document.body
          )}
      </div>
    </section>
  );
};
