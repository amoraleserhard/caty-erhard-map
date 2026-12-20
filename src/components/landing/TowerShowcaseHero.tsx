import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Layers,
  Map as MapIcon,
  MessageCircle,
} from 'lucide-react';
import { HERO_TOWERS, Language, LISTINGS } from '../../data/listings';
import { landingT } from '../../data/i18n';
import {
  OMNYA_ASSETS,
  SHOWCASE_ROOMS,
  ShowcaseFloorBand,
  ShowcaseRoomStop,
  TOWER_FLOOR_BANDS,
} from '../../data/omnyaShowcase';
import { whatsapp } from './LeadConversionBlocks';
import { RoomWalkthroughModal } from './RoomWalkthroughModal';
import type { LandingMapTarget } from './CatyLandingPage';

export type ShowcaseMode = 'tower' | 'cutaway';

interface TowerShowcaseHeroProps {
  lang: Language;
  open: boolean;
  onEnterMap: (target?: LandingMapTarget) => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
  onSceneReady?: () => void;
}

const assetUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

export const TowerShowcaseHero: React.FC<TowerShowcaseHeroProps> = ({
  lang,
  open,
  onEnterMap,
  onOpenLightbox,
  onSceneReady,
}) => {
  const copy = landingT(lang);
  const listing = useMemo(
    () => LISTINGS.find((item) => item.id === 'torre-arbol-penthouse'),
    []
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const mediaBoxRef = useRef<HTMLDivElement | null>(null);
  const lastRoomTriggerRef = useRef<HTMLElement | null>(null);
  const readyFiredRef = useRef(false);

  const [heroLoaded, setHeroLoaded] = useState(false);
  const [mode, setMode] = useState<ShowcaseMode>('tower');
  const [roofLifted, setRoofLifted] = useState(false);
  const [hoveredFloorId, setHoveredFloorId] = useState<string | null>(null);
  const [tappedFloorId, setTappedFloorId] = useState<string | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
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
    if (!open) {
      setActiveRoomId(null);
      setHoveredRoomId(null);
      setHoveredFloorId(null);
      setTappedFloorId(null);
    }
  }, [open]);

  // Choreograph the literal roof-lift reveal whenever entering Cutaway mode
  useEffect(() => {
    if (mode !== 'cutaway') {
      setRoofLifted(false);
      return;
    }
    if (reducedMotion) {
      setRoofLifted(true);
      return;
    }
    setRoofLifted(false);
    const timer = window.setTimeout(() => setRoofLifted(true), 240);
    return () => window.clearTimeout(timer);
  }, [mode, reducedMotion]);

  // Subtle mouse parallax on desktop hero & cutaway plates (zero React re-renders)
  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isCompact || reducedMotion || activeRoomId !== null || !mediaBoxRef.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;
      mediaBoxRef.current.style.setProperty('--px', `${(-nx * 1.1).toFixed(2)}%`);
      mediaBoxRef.current.style.setProperty('--py', `${(-ny * 0.85).toFixed(2)}%`);
    },
    [isCompact, reducedMotion, activeRoomId]
  );

  const handleStagePointerLeave = useCallback(() => {
    setHoveredFloorId(null);
    if (mediaBoxRef.current) {
      mediaBoxRef.current.style.setProperty('--px', '0%');
      mediaBoxRef.current.style.setProperty('--py', '0%');
    }
  }, []);

  const handleHeroImageReady = useCallback(() => {
    setHeroLoaded(true);
    if (!readyFiredRef.current) {
      readyFiredRef.current = true;
      onSceneReady?.();
    }
  }, [onSceneReady]);

  // Fallback readiness in case cached image loaded before React attached onLoad
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!readyFiredRef.current) {
        setHeroLoaded(true);
        readyFiredRef.current = true;
        onSceneReady?.();
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [onSceneReady]);

  const hoveredRoom: ShowcaseRoomStop | null = useMemo(
    () => (hoveredRoomId ? SHOWCASE_ROOMS.find((r) => r.id === hoveredRoomId) ?? null : null),
    [hoveredRoomId]
  );

  const activeFloor: ShowcaseFloorBand = useMemo(() => {
    const targetId = hoveredFloorId ?? tappedFloorId ?? 'ph-36';
    return TOWER_FLOOR_BANDS.find((f) => f.id === targetId) ?? TOWER_FLOOR_BANDS[0];
  }, [hoveredFloorId, tappedFloorId]);

  const handleSwitchMode = useCallback((nextMode: ShowcaseMode) => {
    const activeEl = document.activeElement;
    const focusFromOverlay =
      activeEl instanceof HTMLElement && Boolean(activeEl.closest('.omnya-interactive-layer'));
    setMode(nextMode);
    setActiveRoomId(null);
    setHoveredRoomId(null);
    setHoveredFloorId(null);
    setTappedFloorId(null);
    if (focusFromOverlay) {
      requestAnimationFrame(() => {
        stageRef.current
          ?.closest('.showcase-stage')
          ?.querySelector<HTMLButtonElement>(`[data-showcase-tab="${nextMode}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  }, []);

  const handleOpenRoom = useCallback((roomId: string) => {
    if (document.activeElement instanceof HTMLElement) {
      lastRoomTriggerRef.current = document.activeElement;
    }
    setMode('cutaway');
    setHoveredRoomId(null);
    setActiveRoomId(roomId);
  }, []);

  const handleCloseRoom = useCallback(() => {
    setActiveRoomId(null);
    requestAnimationFrame(() => lastRoomTriggerRef.current?.focus({ preventScroll: true }));
  }, []);

  const handleFloorActivate = useCallback(
    (floor: ShowcaseFloorBand, fromCard = false) => {
      if (isCompact && !fromCard && tappedFloorId !== floor.id) {
        setTappedFloorId(floor.id);
        return;
      }
      if (floor.action.kind === 'room') {
        handleOpenRoom(floor.action.roomId);
      } else {
        handleSwitchMode('cutaway');
      }
    },
    [isCompact, tappedFloorId, handleOpenRoom, handleSwitchMode]
  );

  if (!listing) return null;

  const towerMeta = HERO_TOWERS['torre-arbol'];
  const visitHref = whatsapp(copy.showcaseVisitPrefill);
  const areaRounded = Math.round(listing.totalAreaM2);

  return (
    <section className="showcase-hero-section" aria-label={copy.showcaseAria}>
      <div
        className="showcase-stage"
        data-mode={mode}
        data-roof-open={mode === 'cutaway' && roofLifted}
        data-scene-ready={heroLoaded}
        data-modal-open={activeRoomId !== null}
      >
        {/* Top Floating Architectural Bar */}
        <div className="showcase-top-bar">
          <div className="showcase-brand-chip">
            <strong>TORRE ÁRBOL</strong>
            <span>
              {copy.showcaseStatDistrict} · {towerMeta.levels}{' '}
              {lang === 'es' ? 'niveles' : 'floors'}
            </span>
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
              onClick={() => onEnterMap({ preset: 'overview' })}
            >
              <MapIcon aria-hidden="true" />
              <span>{copy.showcaseTabMap}</span>
            </button>
          </div>

          <div className="showcase-top-right">
            {mode === 'cutaway' && (
              <button
                type="button"
                className="omnya-roof-toggle"
                aria-pressed={roofLifted}
                onClick={() => setRoofLifted((v) => !v)}
              >
                <Layers size={15} aria-hidden="true" />
                <span>
                  {roofLifted
                    ? lang === 'es'
                      ? 'Cerrar techo'
                      : 'Close roof'
                    : lang === 'es'
                      ? 'Levantar techo'
                      : 'Lift roof'}
                </span>
              </button>
            )}
            <a className="showcase-tab-visit" href={visitHref} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" />
              <span>{copy.showcaseTabVisit}</span>
            </a>
          </div>
        </div>

        {/* Full-Bleed Interactive Photorealistic Stage */}
        <div
          ref={stageRef}
          className="showcase-viewport omnya-viewport"
          onPointerMove={handleStagePointerMove}
          onPointerLeave={handleStagePointerLeave}
        >
          <div ref={mediaBoxRef} className="omnya-media-box" data-mode={mode}>
            {/* LAYER A: Photorealistic Golden-Hour Torre Árbol Exterior + Interactive Floor Selector */}
            <div className="omnya-layer omnya-layer-tower" data-active={mode === 'tower'}>
              <img
                src={assetUrl(OMNYA_ASSETS.heroPlate)}
                alt={
                  lang === 'es'
                    ? 'Torre Árbol en Arboleda, San Pedro Garza García frente a la Sierra Madre'
                    : 'Torre Árbol in Arboleda, San Pedro Garza García overlooking the Sierra Madre'
                }
                className="omnya-plate-img"
                fetchPriority="high"
                decoding="async"
                onLoad={handleHeroImageReady}
              />

              {mode === 'tower' && (
                <svg
                  className="omnya-floors-svg omnya-interactive-layer"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  role="group"
                  aria-label={
                    lang === 'es'
                      ? 'Selector interactivo de niveles de Torre Árbol'
                      : 'Interactive Torre Árbol floor selector'
                  }
                >
                  <defs>
                    <linearGradient id="omnya-floor-glow" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#F7E7CE" stopOpacity="0.62" />
                      <stop offset="52%" stopColor="#FFF6E5" stopOpacity="0.72" />
                      <stop offset="100%" stopColor="#E6D9C6" stopOpacity="0.48" />
                    </linearGradient>
                    <linearGradient id="omnya-ph-idle" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#F7E7CE" stopOpacity="0.28" />
                      <stop offset="52%" stopColor="#FFF6E5" stopOpacity="0.38" />
                      <stop offset="100%" stopColor="#E6D9C6" stopOpacity="0.22" />
                    </linearGradient>
                  </defs>
                  {TOWER_FLOOR_BANDS.map((floor) => {
                    const isLit =
                      hoveredFloorId === floor.id ||
                      tappedFloorId === floor.id ||
                      (!hoveredFloorId && !tappedFloorId && floor.featured);
                    const isFeaturedIdle =
                      !hoveredFloorId && !tappedFloorId && Boolean(floor.featured);
                    return (
                      <polygon
                        key={floor.id}
                        points={floor.polygon}
                        className="omnya-floor-poly"
                        data-lit={isLit}
                        data-idle-featured={isFeaturedIdle}
                        tabIndex={0}
                        role="button"
                        aria-label={`${floor.levelLabel[lang]} · ${floor.title[lang]} · ${floor.areaLabel}`}
                        onPointerEnter={() => setHoveredFloorId(floor.id)}
                        onMouseEnter={() => setHoveredFloorId(floor.id)}
                        onFocus={() => setHoveredFloorId(floor.id)}
                        onBlur={() => setHoveredFloorId(null)}
                        onClick={() => handleFloorActivate(floor)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleFloorActivate(floor, true);
                          }
                        }}
                      />
                    );
                  })}
                </svg>
              )}

              {mode === 'tower' && !isCompact && (
                <button
                  type="button"
                  className="omnya-floor-card omnya-interactive-layer"
                  style={{
                    left: `${activeFloor.anchor[0]}%`,
                    top: `${activeFloor.anchor[1]}%`,
                  }}
                  onClick={() => handleFloorActivate(activeFloor, true)}
                >
                  <span className="omnya-floor-card-top">
                    <span className="omnya-floor-dot" aria-hidden="true" />
                    <span>{activeFloor.levelLabel[lang]}</span>
                    <strong>{activeFloor.areaLabel}</strong>
                  </span>
                  <span className="omnya-floor-card-title">{activeFloor.title[lang]}</span>
                  <span className="omnya-floor-card-sub">{activeFloor.subtitle[lang]}</span>
                  <span className="omnya-floor-card-cta">
                    {activeFloor.status[lang]}
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </button>
              )}
            </div>

            {/* LAYER B: Photorealistic 687 m² Dollhouse Cutaway + Pixel-Locked Lifting Travertine Roof Cap */}
            <div className="omnya-layer omnya-layer-cutaway" data-active={mode === 'cutaway'}>
              <img
                src={assetUrl(OMNYA_ASSETS.cutawayOpenPlate)}
                alt={
                  lang === 'es'
                    ? 'Maqueta arquitectónica abierta del Penthouse 687 m² en Torre Árbol sobre San Pedro'
                    : 'Open architectural cutaway of the 687 m² Torre Árbol Penthouse overlooking San Pedro'
                }
                className="omnya-plate-img"
                decoding="async"
              />

              <img
                src={assetUrl(OMNYA_ASSETS.roofCapPlate)}
                alt=""
                aria-hidden="true"
                className="omnya-roof-cap"
                data-lifted={roofLifted}
                decoding="async"
              />

              {mode === 'cutaway' && (
                <div
                  className="omnya-pins-overlay omnya-interactive-layer"
                  data-visible={roofLifted}
                >
                  {SHOWCASE_ROOMS.map((room, idx) => {
                    const isHovered = hoveredRoomId === room.id;
                    const isFeatured = hoveredRoomId ? isHovered : idx === 1;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        className="showcase-circle-pin omnya-pin"
                        data-pin={room.badge}
                        data-room-badge={room.badge}
                        data-active={activeRoomId === room.id}
                        tabIndex={roofLifted ? 0 : -1}
                        aria-hidden={!roofLifted}
                        aria-label={`${room.badge} · ${room.label[lang]}`}
                        style={{
                          left: `${room.pin[0]}%`,
                          top: `${room.pin[1]}%`,
                        }}
                        onPointerEnter={() => setHoveredRoomId(room.id)}
                        onPointerLeave={() => setHoveredRoomId(null)}
                        onFocus={() => setHoveredRoomId(room.id)}
                        onBlur={() => setHoveredRoomId(null)}
                        onClick={() => handleOpenRoom(room.id)}
                      >
                        {!reducedMotion && isFeatured && (
                          <>
                            <span className="showcase-pin-ring" aria-hidden="true" />
                            <span
                              className="showcase-pin-ring showcase-pin-ring-b"
                              aria-hidden="true"
                            />
                          </>
                        )}
                        <span className="showcase-pin-core">{room.badge}</span>
                      </button>
                    );
                  })}

                  {hoveredRoom && !isCompact && (
                    <div
                      className="showcase-hover-card omnya-hover-card"
                      style={{
                        left: `${Math.min(72, hoveredRoom.pin[0] + 4)}%`,
                        top: `${Math.min(70, Math.max(18, hoveredRoom.pin[1] - 8))}%`,
                      }}
                      role="presentation"
                    >
                      <div className="showcase-hover-thumb">
                        <img src={assetUrl(hoveredRoom.photoUrl)} alt="" loading="eager" />
                        <span className="showcase-hover-badge">
                          {hoveredRoom.provenance === 'prototype'
                            ? lang === 'es'
                              ? 'Prototipo'
                              : 'Prototype'
                            : hoveredRoom.videoUrl
                              ? lang === 'es'
                                ? 'Animado · fotos reales'
                                : 'Animated · real photos'
                              : copy.showcaseRealPhotoBadge}
                        </span>
                      </div>
                      <div className="showcase-hover-meta">
                        <strong>
                          {hoveredRoom.badge} · {hoveredRoom.label[lang]}
                        </strong>
                        <span>
                          {hoveredRoom.videoUrl
                            ? lang === 'es'
                              ? 'Clic para entrar al recorrido en video'
                              : 'Click to enter architectural film'
                            : copy.showcaseClickToOpen}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {!reducedMotion && (
            <div className="showcase-clouds" data-revealed={heroLoaded} aria-hidden="true">
              <div className="showcase-cloud showcase-cloud-a" />
              <div className="showcase-cloud showcase-cloud-b" />
              <div className="showcase-cloud showcase-cloud-c" />
            </div>
          )}

          <div
            className="showcase-hero-scrim"
            data-visible={mode === 'tower'}
            aria-hidden="true"
          />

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

          {mode === 'tower' && isCompact && (
            <button
              type="button"
              className="omnya-mobile-floor-pill"
              onClick={() => handleFloorActivate(activeFloor, true)}
            >
              <span className="omnya-floor-dot" aria-hidden="true" />
              <span>
                {activeFloor.levelLabel[lang]} · <strong>{activeFloor.areaLabel}</strong>
              </span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {mode === 'tower' && !isCompact && (
            <button
              type="button"
              className="showcase-azimuth-pill"
              onClick={() => handleSwitchMode('cutaway')}
            >
              <Layers size={16} aria-hidden="true" />
              <span className="showcase-azimuth-deg">N36 · PH</span>
              <span className="showcase-azimuth-sep" aria-hidden="true">
                ·
              </span>
              <span className="showcase-azimuth-sector">
                {lang === 'es'
                  ? 'Elige un nivel en la torre'
                  : 'Choose a floor on the tower'}
              </span>
            </button>
          )}

          {mode === 'cutaway' && (
            <div className="showcase-cutaway-bar">
              <div
                className="showcase-room-strip"
                role="group"
                aria-label={copy.showcaseRoomsAria}
              >
                {SHOWCASE_ROOMS.map((room) => {
                  const active = activeRoomId === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      data-room-chip={room.badge}
                      aria-pressed={active}
                      onClick={() => handleOpenRoom(room.id)}
                    >
                      <span className="showcase-chip-num">{room.badge}</span>
                      <span>{room.shortLabel[lang]}</span>
                    </button>
                  );
                })}
              </div>
              <span className="showcase-cutaway-note">{copy.showcaseDisclaimer}</span>
            </div>
          )}
        </div>

        <RoomWalkthroughModal
          activeRoomId={activeRoomId}
          listing={listing}
          lang={lang}
          isCompact={isCompact}
          reducedMotion={reducedMotion}
          inertSelector=".landing"
          onSelectRoom={setActiveRoomId}
          onClose={handleCloseRoom}
          onOpenLightbox={onOpenLightbox}
        />
      </div>
    </section>
  );
};
