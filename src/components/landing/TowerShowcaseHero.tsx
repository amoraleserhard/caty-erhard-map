import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Expand,
  FileText,
  Film,
  Image as ImageIcon,
  Images,
  Layers,
  Map as MapIcon,
  MessageCircle,
  MoveHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { HERO_TOWERS, Language, LISTINGS } from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import {
  OMNYA_ASSETS,
  SHOWCASE_ROOMS,
  ShowcaseFloorBand,
  ShowcaseRoomStop,
  TOWER_FLOOR_BANDS,
} from '../../data/omnyaShowcase';
import { whatsapp } from './LeadConversionBlocks';
import type { LandingMapTarget } from './CatyLandingPage';

export type ShowcaseMode = 'tower' | 'cutaway';

interface TowerShowcaseHeroProps {
  lang: Language;
  open: boolean;
  variant?: 'landing' | 'map-overlay';
  priceLabel?: string;
  onEnterMap: (target?: LandingMapTarget) => void;
  onBackToMap?: () => void;
  onOpenDetails?: () => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
  onSceneReady?: () => void;
}

const assetUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

interface ImmersiveRoomPanStageProps {
  src: string;
  alt: string;
  videoUrl?: string;
  videoStartSec?: number;
  showVideo: boolean;
  onVideoError: () => void;
  zoomed: boolean;
  isCompact: boolean;
  reducedMotion: boolean;
  panHint: string;
  children: React.ReactNode;
}

// Omnya-inspired full-bleed cinema video + drag-to-look panoramic photo stage.
// Video rooms auto-play smooth architectural MP4 glides; photo/pan mode gives 60fps damped drag-to-pan.
const ImmersiveRoomPanStage: React.FC<ImmersiveRoomPanStageProps> = ({
  src,
  alt,
  videoUrl,
  videoStartSec = 0,
  showVideo,
  onVideoError,
  zoomed,
  isCompact,
  reducedMotion,
  panHint,
  children,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackThumbRef = useRef<HTMLSpanElement | null>(null);
  const panRef = useRef({
    targetX: 0,
    targetY: 0,
    curX: 0,
    curY: 0,
    dragging: false,
    userDragged: false,
    pointerId: -1,
    lastClientX: 0,
    lastClientY: 0,
  });
  const [draggingUi, setDraggingUi] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);

  useEffect(() => {
    const p = panRef.current;
    p.targetX = 0;
    p.targetY = 0;
    p.curX = 0;
    p.curY = 0;
    p.userDragged = false;
  }, [src, videoUrl, showVideo]);

  // Seek cleanly to videoStartSec (e.g. second half of kitchen→Sierra panorama clip for Living Room)
  useEffect(() => {
    if (!showVideo || !videoRef.current) return;
    const vid = videoRef.current;
    const applyStart = () => {
      if (videoStartSec > 0 && Number.isFinite(vid.duration) && videoStartSec < vid.duration) {
        try {
          vid.currentTime = videoStartSec;
        } catch {
          // ignore seek error before metadata ready
        }
      }
      vid.play().catch(() => {});
    };
    const handleEnded = () => {
      try {
        vid.currentTime = videoStartSec > 0 ? videoStartSec : 0;
      } catch {
        // ignore seek error
      }
      vid.play().catch(() => {});
    };
    vid.addEventListener('ended', handleEnded);
    if (vid.readyState >= 1) {
      applyStart();
    } else {
      vid.addEventListener('loadedmetadata', applyStart, { once: true });
    }
    return () => {
      vid.removeEventListener('ended', handleEnded);
      vid.removeEventListener('loadedmetadata', applyStart);
    };
  }, [showVideo, videoUrl, videoStartSec]);

  // 60fps damped panoramic pan loop (active only in photo/pan mode)
  useEffect(() => {
    if (showVideo) return;
    let raf = 0;
    let lastTs = performance.now();
    const startTs = lastTs;

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const p = panRef.current;

      if (!p.dragging && !p.userDragged && !reducedMotion) {
        const elapsed = (now - startTs) / 1000;
        p.targetX = Math.sin(elapsed * 0.24) * 0.55;
        p.targetY = Math.cos(elapsed * 0.17) * 0.16;
      }

      const k = reducedMotion ? 1 : 1 - Math.exp(-9.5 * dt);
      p.curX += (p.targetX - p.curX) * k;
      p.curY += (p.targetY - p.curY) * k;

      const scale = zoomed ? 1.44 : isCompact ? 1.32 : 1.16;
      const maxPctX = zoomed ? 14 : isCompact ? 11.5 : 6.4;
      const maxPctY = zoomed ? 10 : isCompact ? 4.2 : 3.2;
      const tx = -p.curX * maxPctX;
      const ty = -p.curY * maxPctY;

      if (imgRef.current) {
        imgRef.current.style.transform = `translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0) scale(${scale})`;
      }
      if (trackThumbRef.current) {
        const pct = ((p.curX + 1) * 50).toFixed(1);
        trackThumbRef.current.style.left = `${pct}%`;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [showVideo, zoomed, isCompact, reducedMotion]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (showVideo) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    const p = panRef.current;
    p.dragging = true;
    p.userDragged = true;
    p.pointerId = e.pointerId;
    p.lastClientX = e.clientX;
    p.lastClientY = e.clientY;
    setDraggingUi(true);
    setHintDismissed(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (showVideo) return;
    const p = panRef.current;
    if (!p.dragging || p.pointerId !== e.pointerId) return;
    const rect = stageRef.current?.getBoundingClientRect();
    const w = Math.max(rect?.width ?? window.innerWidth, 320);
    const h = Math.max(rect?.height ?? window.innerHeight, 320);
    const dx = e.clientX - p.lastClientX;
    const dy = e.clientY - p.lastClientY;
    p.lastClientX = e.clientX;
    p.lastClientY = e.clientY;
    const sensitivity = zoomed ? 2.1 : 2.6;
    p.targetX = Math.max(-1, Math.min(1, p.targetX - (dx / w) * sensitivity));
    p.targetY = Math.max(-1, Math.min(1, p.targetY - (dy / h) * (sensitivity * 0.65)));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p.dragging || p.pointerId !== e.pointerId) return;
    p.dragging = false;
    p.pointerId = -1;
    setDraggingUi(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      ref={stageRef}
      className="showcase-modal-stage"
      data-media={showVideo ? 'video' : 'photo'}
      data-zoomed={zoomed}
      data-dragging={draggingUi}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* Keep real high-res image mounted underneath as instant poster / pan surface */}
      <img
        ref={imgRef}
        key={src}
        src={src}
        alt={alt}
        className="showcase-pan-img"
        draggable={false}
        loading="eager"
      />

      {showVideo && videoUrl && (
        <video
          ref={videoRef}
          key={`${videoUrl}#${videoStartSec}`}
          src={assetUrl(videoUrl)}
          poster={src}
          className="showcase-room-video"
          autoPlay
          muted
          playsInline
          preload="auto"
          onError={onVideoError}
        />
      )}

      <div className="showcase-modal-vignette" aria-hidden="true" />

      {/* Panoramic drag-to-look cue when in photo pan mode */}
      {!showVideo && (
        <div className="showcase-pan-cue" data-dismissed={hintDismissed} aria-hidden="true">
          <span className="showcase-pan-cue-text">
            <MoveHorizontal size={15} />
            {panHint}
          </span>
          <span className="showcase-pan-track">
            <span ref={trackThumbRef} className="showcase-pan-thumb" />
          </span>
        </div>
      )}

      {children}
    </div>
  );
};

export const TowerShowcaseHero: React.FC<TowerShowcaseHeroProps> = ({
  lang,
  open,
  variant = 'landing',
  priceLabel,
  onEnterMap,
  onBackToMap,
  onOpenDetails,
  onOpenLightbox,
  onSceneReady,
}) => {
  const isMapOverlay = variant === 'map-overlay';
  const copy = landingT(lang);
  const ui = t(lang);
  const listing = useMemo(
    () => LISTINGS.find((item) => item.id === 'torre-arbol-penthouse'),
    []
  );

  const overlaySectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mediaBoxRef = useRef<HTMLDivElement | null>(null);
  const backToMapBtnRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const modalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastRoomTriggerRef = useRef<HTMLElement | null>(null);
  const readyFiredRef = useRef(false);

  const [heroLoaded, setHeroLoaded] = useState(false);
  const [mode, setMode] = useState<ShowcaseMode>('tower');
  const [roofLifted, setRoofLifted] = useState(false);
  const [hoveredFloorId, setHoveredFloorId] = useState<string | null>(null);
  const [tappedFloorId, setTappedFloorId] = useState<string | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomMediaKind, setRoomMediaKind] = useState<'video' | 'photo'>('video');
  const [roomVideoFailed, setRoomVideoFailed] = useState(false);
  const [photoVariantIdx, setPhotoVariantIdx] = useState(0);
  const [photoZoomed, setPhotoZoomed] = useState(false);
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

  // Subtle Omnya-style mouse parallax on desktop hero & cutaway plates (zero React re-renders)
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

  const activeRoomIndex = useMemo(
    () => (activeRoomId ? SHOWCASE_ROOMS.findIndex((r) => r.id === activeRoomId) : -1),
    [activeRoomId]
  );
  const activeRoom: ShowcaseRoomStop | null =
    activeRoomIndex >= 0 ? SHOWCASE_ROOMS[activeRoomIndex] : null;
  const nextRoom: ShowcaseRoomStop | null =
    activeRoomIndex >= 0 ? SHOWCASE_ROOMS[(activeRoomIndex + 1) % SHOWCASE_ROOMS.length] : null;

  const hoveredRoom: ShowcaseRoomStop | null = useMemo(
    () => (hoveredRoomId ? SHOWCASE_ROOMS.find((r) => r.id === hoveredRoomId) ?? null : null),
    [hoveredRoomId]
  );

  const activeFloor: ShowcaseFloorBand = useMemo(() => {
    const targetId = hoveredFloorId ?? tappedFloorId ?? 'ph-36';
    return TOWER_FLOOR_BANDS.find((f) => f.id === targetId) ?? TOWER_FLOOR_BANDS[0];
  }, [hoveredFloorId, tappedFloorId]);

  const activeRoomPhotos = useMemo(() => {
    if (!activeRoom) return [];
    return [
      { url: activeRoom.photoUrl, caption: activeRoom.photoCaption },
      ...(activeRoom.extraPhotos ?? []),
    ];
  }, [activeRoom]);

  const activePhoto = activeRoomPhotos[photoVariantIdx] ?? activeRoomPhotos[0] ?? null;

  const resolvedLightboxIndex = useMemo(() => {
    if (!listing || !activePhoto) return 0;
    const idx = listing.photos.indexOf(activePhoto.url);
    return idx >= 0 ? idx : 0;
  }, [listing, activePhoto]);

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
    const target = SHOWCASE_ROOMS.find((r) => r.id === roomId);
    setMode('cutaway');
    setHoveredRoomId(null);
    setActiveRoomId(roomId);
    setPhotoVariantIdx(0);
    setPhotoZoomed(false);
    setRoomVideoFailed(false);
    setRoomMediaKind(target?.videoUrl ? 'video' : 'photo');
  }, []);

  const handleCloseRoom = useCallback(() => {
    setActiveRoomId(null);
    setPhotoZoomed(false);
    requestAnimationFrame(() => lastRoomTriggerRef.current?.focus({ preventScroll: true }));
  }, []);

  const handleStepRoom = useCallback(
    (delta: number) => {
      if (SHOWCASE_ROOMS.length === 0) return;
      const nextIdx =
        activeRoomIndex < 0
          ? 0
          : (activeRoomIndex + delta + SHOWCASE_ROOMS.length) % SHOWCASE_ROOMS.length;
      const target = SHOWCASE_ROOMS[nextIdx];
      setActiveRoomId(target.id);
      setPhotoVariantIdx(0);
      setPhotoZoomed(false);
      setRoomVideoFailed(false);
      setRoomMediaKind(target.videoUrl ? 'video' : 'photo');
    },
    [activeRoomIndex]
  );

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

  // Focus management for full-screen map overlay: move focus inside on mount, restore cleanly on unmount
  useEffect(() => {
    if (!isMapOverlay || !open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      backToMapBtnRef.current?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (
        prevFocus &&
        prevFocus.isConnected &&
        prevFocus !== document.body &&
        prevFocus.tagName !== 'CANVAS'
      ) {
        prevFocus.focus({ preventScroll: true });
        return;
      }
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const fallback =
          document.querySelector<HTMLElement>('button[aria-label^="Torre Árbol"]') ??
          document.getElementById('zone-toggle');
        fallback?.focus({ preventScroll: true });
      });
    };
  }, [isMapOverlay, open]);

  // Escape & Tab trap for full-screen map overlay when no room modal or lightbox is open
  useEffect(() => {
    if (!isMapOverlay || !open || activeRoomId !== null || !onBackToMap) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

      if (event.key === 'Escape') {
        event.preventDefault();
        onBackToMap();
      } else if (event.key === 'Tab' && overlaySectionRef.current) {
        const focusables = Array.from(
          overlaySectionRef.current.querySelectorAll<HTMLElement>(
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
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMapOverlay, open, activeRoomId, onBackToMap]);

  // Modal accessibility: inert background (.landing or .omnya-map-overlay), lock scroll, focus heading, Escape/Arrows/Tab trap.
  useEffect(() => {
    if (!activeRoomId) return;

    const bgEl = isMapOverlay
      ? document.querySelector<HTMLElement>('.omnya-map-overlay')
      : document.querySelector<HTMLElement>('.landing');
    const wasInert = bgEl?.hasAttribute('inert') ?? false;
    const prevOverflow = bgEl?.style.overflowY ?? '';
    if (bgEl) {
      bgEl.setAttribute('inert', '');
      bgEl.style.overflowY = 'hidden';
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
      if (bgEl) {
        if (!wasInert) bgEl.removeAttribute('inert');
        bgEl.style.overflowY = prevOverflow;
      }
    };
  }, [activeRoomId, isMapOverlay, handleCloseRoom, handleStepRoom]);

  if (!listing) return null;

  const towerMeta = HERO_TOWERS['torre-arbol'];
  const visitHref = whatsapp(copy.showcaseVisitPrefill);
  const areaRounded = Math.round(listing.totalAreaM2);
  const fullGalleryLabel = copy.showcaseFullGallery.replace(
    '{count}',
    String(listing.photos.length)
  );

  const effectiveShowVideo = Boolean(
    activeRoom?.videoUrl &&
      photoVariantIdx === 0 &&
      roomMediaKind === 'video' &&
      !roomVideoFailed &&
      !reducedMotion
  );

  const provenanceLabel = (room: ShowcaseRoomStop) => {
    if (photoVariantIdx > 0) {
      return copy.showcaseRealPhotoBadge;
    }
    if (room.provenance === 'prototype') {
      return lang === 'es' ? 'Prototipo conceptual' : 'Conceptual prototype';
    }
    if (effectiveShowVideo) {
      return lang === 'es'
        ? 'Recorrido animado · fotos reales'
        : 'Animated from real photos';
    }
    return copy.showcaseRealPhotoBadge;
  };

  return (
    <section
      ref={overlaySectionRef}
      className={isMapOverlay ? 'showcase-hero-section omnya-map-overlay' : 'showcase-hero-section'}
      role={isMapOverlay ? 'dialog' : undefined}
      aria-modal={isMapOverlay ? true : undefined}
      aria-label={copy.showcaseAria}
    >
      <div
        className="showcase-stage"
        data-mode={mode}
        data-variant={variant}
        data-roof-open={mode === 'cutaway' && roofLifted}
        data-scene-ready={heroLoaded}
        data-modal-open={activeRoomId !== null}
      >
        {/* Top Floating Architectural Bar */}
        <div className="showcase-top-bar">
          {isMapOverlay && onBackToMap ? (
            <button
              ref={backToMapBtnRef}
              type="button"
              className="omnya-map-back-btn"
              onClick={onBackToMap}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{lang === 'es' ? 'Volver al Mapa 3D' : 'Back to 3D Map'}</span>
            </button>
          ) : (
            <div className="showcase-brand-chip">
              <strong>TORRE ÁRBOL</strong>
              <span>
                {copy.showcaseStatDistrict} · {towerMeta.levels}{' '}
                {lang === 'es' ? 'niveles' : 'floors'}
              </span>
            </div>
          )}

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
            {isMapOverlay && onOpenDetails ? (
              <button
                type="button"
                data-showcase-tab="details"
                onClick={onOpenDetails}
              >
                <FileText aria-hidden="true" />
                <span>{lang === 'es' ? 'Ficha y precios' : 'Pricing & specs'}</span>
              </button>
            ) : (
              <button
                type="button"
                data-showcase-tab="map"
                onClick={() => onEnterMap({ preset: 'overview' })}
              >
                <MapIcon aria-hidden="true" />
                <span>{copy.showcaseTabMap}</span>
              </button>
            )}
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

        {/* Full-Bleed Omnya-Style Interactive Photorealistic Stage */}
        <div
          ref={stageRef}
          className="showcase-viewport omnya-viewport"
          onPointerMove={handleStagePointerMove}
          onPointerLeave={handleStagePointerLeave}
        >
          {/* Pixel-locked 16:9 cover frame: plates, roof cap, floor polygons, and 01–07 pins never drift */}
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

              {/* Exact 2-face perspective interactive glass floor bands (Omnya Choose-Your-Floor engine) */}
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

              {/* Floating Architectural Floor Card anchored cleanly beside the active glass band (desktop) */}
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

              {/* Pixel-locked alpha-extracted roof slab that physically lifts up into the sky */}
              <img
                src={assetUrl(OMNYA_ASSETS.roofCapPlate)}
                alt=""
                aria-hidden="true"
                className="omnya-roof-cap"
                data-lifted={roofLifted}
                decoding="async"
              />

              {/* Minimal circular numbered 01–07 sonar hotspots locked to exact rooms on the cutaway */}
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

                  {/* Hover Mini-Preview Tooltip Card beside the hovered pin (desktop) */}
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

          {/* 3-Layer Parallax Cloud-Parting Entrance Reveal (skipped under reduced-motion) */}
          {!reducedMotion && (
            <div className="showcase-clouds" data-revealed={heroLoaded} aria-hidden="true">
              <div className="showcase-cloud showcase-cloud-a" />
              <div className="showcase-cloud showcase-cloud-b" />
              <div className="showcase-cloud showcase-cloud-c" />
            </div>
          )}

          {/* Soft Left-Bottom Atmospheric Scrim for Caty's Identity Readability in Exterior Mode */}
          <div
            className="showcase-hero-scrim"
            data-visible={mode === 'tower'}
            aria-hidden="true"
          />

          {/* Editorial Identity (landing) OR Pure Architectural Building Header (3D map overlay) */}
          <div className="showcase-identity" data-visible={mode === 'tower'}>
            {isMapOverlay ? (
              <>
                <p className="showcase-kicker">
                  {copy.showcaseStatDistrict.toUpperCase()} · {listing.ebId}
                </p>
                <h1>Torre Árbol</h1>
                {priceLabel && <p className="showcase-generation">{priceLabel}</p>}
                <p className="showcase-promise">
                  {lang === 'es'
                    ? 'Elige un nivel en la fachada o levanta el techo del penthouse para recorrer cada espacio.'
                    : 'Choose a floor on the facade or lift the penthouse roof to explore each space.'}
                </p>
              </>
            ) : (
              <>
                <p className="showcase-kicker">{copy.heroEyebrow}</p>
                <h1>Caty Erhard</h1>
                <p className="showcase-generation">{copy.generation}</p>
                <p className="showcase-since">{copy.advisorSince}</p>
                <p className="showcase-promise">{copy.heroPromise}</p>
              </>
            )}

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

          {/* Mobile Selected Floor Pill (compact screens) */}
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

          {/* Desktop Bottom-Right Interactive Floor Cue Pill */}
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

          {/* Compact Accessible Numbered Room Strip (Cutaway Mode) */}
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

        {/* Omnya-Style Full-Bleed Architectural Video & Drag-to-Look Panoramic Room Walk */}
        {activeRoom &&
          activePhoto &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="showcase-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="showcase-modal-title"
              data-room-card={activeRoom.badge}
            >
              <article ref={modalRef} className="showcase-modal">
                <ImmersiveRoomPanStage
                  src={assetUrl(activePhoto.url)}
                  alt={activePhoto.caption[lang]}
                  videoUrl={photoVariantIdx === 0 ? activeRoom.videoUrl : undefined}
                  videoStartSec={activeRoom.videoStartSec}
                  showVideo={effectiveShowVideo}
                  onVideoError={() => setRoomVideoFailed(true)}
                  zoomed={photoZoomed}
                  isCompact={isCompact}
                  reducedMotion={reducedMotion}
                  panHint={copy.showcaseDragPanHint}
                >
                  {/* Floating Glass Header Bar */}
                  <div className="showcase-modal-top">
                    <div className="showcase-modal-badges">
                      <button
                        type="button"
                        className="showcase-modal-back"
                        onClick={handleCloseRoom}
                      >
                        <ArrowLeft size={16} aria-hidden="true" />
                        <span>{copy.showcaseBackToCutaway}</span>
                      </button>
                      <span className="showcase-real-badge">{provenanceLabel(activeRoom)}</span>
                      <span className="showcase-modal-step">
                        {activeRoom.badge} / {String(SHOWCASE_ROOMS.length).padStart(2, '0')}
                      </span>
                    </div>

                    <div className="showcase-modal-controls">
                      {activeRoom.videoUrl && photoVariantIdx === 0 && !reducedMotion && !roomVideoFailed && (
                        <button
                          type="button"
                          className="omnya-media-toggle"
                          onClick={() =>
                            setRoomMediaKind((k) => (k === 'video' ? 'photo' : 'video'))
                          }
                          aria-pressed={!effectiveShowVideo}
                          aria-label={
                            effectiveShowVideo
                              ? lang === 'es'
                                ? 'Cambiar a fotografía interactiva 180°'
                                : 'Switch to interactive photo view'
                              : lang === 'es'
                                ? 'Reproducir recorrido animado'
                                : 'Play animated walkthrough'
                          }
                          title={
                            effectiveShowVideo
                              ? lang === 'es'
                                ? 'Explorar foto 180°'
                                : 'Pan photo'
                              : lang === 'es'
                                ? 'Ver recorrido'
                                : 'Watch walkthrough'
                          }
                        >
                          {effectiveShowVideo ? (
                            <ImageIcon size={18} />
                          ) : (
                            <Film size={18} />
                          )}
                        </button>
                      )}
                      {!effectiveShowVideo && (
                        <button
                          type="button"
                          onClick={() => setPhotoZoomed((z) => !z)}
                          aria-pressed={photoZoomed}
                          aria-label={
                            photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto
                          }
                          title={
                            photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto
                          }
                        >
                          {photoZoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLightbox?.(
                            listing.photos,
                            resolvedLightboxIndex,
                            listing.title[lang]
                          )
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

                  {/* Prev Chevron & Directional Next-Room Flow Pill */}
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
                    className="showcase-modal-arrow showcase-modal-next showcase-modal-next-pill"
                    onClick={() => handleStepRoom(1)}
                    aria-label={
                      nextRoom
                        ? `${copy.showcaseNextRoomPrefix} · ${nextRoom.badge} · ${nextRoom.shortLabel[lang]}`
                        : copy.showcaseNextSpace
                    }
                  >
                    {nextRoom && (
                      <span className="showcase-next-label">
                        <small>{copy.showcaseNextRoomPrefix}</small>
                        <strong>
                          {nextRoom.badge} · {nextRoom.shortLabel[lang]}
                        </strong>
                      </span>
                    )}
                    <ChevronRight size={22} aria-hidden="true" />
                  </button>

                  {/* Bottom Floating Architectural Editorial Bar */}
                  <footer className="showcase-modal-footer">
                    <div className="showcase-modal-copy">
                      <span className="showcase-modal-eyebrow">
                        TORRE ÁRBOL · {listing.ebId} · {activeRoom.badge}
                      </span>
                      <h3 id="showcase-modal-title" ref={modalHeadingRef} tabIndex={-1}>
                        {activeRoom.label[lang]}
                      </h3>
                      <p>{activeRoom.description[lang]}</p>
                      <small>{activePhoto.caption[lang]}</small>

                      {activeRoomPhotos.length > 1 && (
                        <div
                          className="showcase-modal-thumbs"
                          role="group"
                          aria-label={ui.tabGallery}
                        >
                          {activeRoomPhotos.map((photoRef, i) => (
                            <button
                              key={photoRef.url}
                              type="button"
                              aria-pressed={i === photoVariantIdx}
                              onClick={() => {
                                setPhotoVariantIdx(i);
                                if (i > 0) setRoomMediaKind('photo');
                              }}
                              aria-label={photoRef.caption[lang]}
                            >
                              <img src={assetUrl(photoRef.url)} alt="" loading="lazy" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="showcase-modal-right">
                      <div
                        className="showcase-modal-chain"
                        role="group"
                        aria-label={copy.showcaseRoomsAria}
                      >
                        {SHOWCASE_ROOMS.map((room) => {
                          const isCur = room.id === activeRoom.id;
                          return (
                            <button
                              key={room.id}
                              type="button"
                              aria-pressed={isCur}
                              onClick={() => {
                                setActiveRoomId(room.id);
                                setPhotoVariantIdx(0);
                                setPhotoZoomed(false);
                                setRoomVideoFailed(false);
                                setRoomMediaKind(room.videoUrl ? 'video' : 'photo');
                              }}
                              title={`${room.badge} · ${room.label[lang]}`}
                            >
                              <span>{room.badge}</span>
                              <small>{room.shortLabel[lang]}</small>
                            </button>
                          );
                        })}
                      </div>

                      <div className="showcase-modal-actions">
                        <button
                          type="button"
                          className="showcase-modal-gallery-btn"
                          onClick={() =>
                            onOpenLightbox?.(
                              listing.photos,
                              resolvedLightboxIndex,
                              listing.title[lang]
                            )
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
                    </div>
                  </footer>
                </ImmersiveRoomPanStage>
              </article>
            </div>,
            document.body
          )}
      </div>
    </section>
  );
};
