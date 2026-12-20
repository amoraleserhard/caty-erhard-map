import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Expand,
  Film,
  Image as ImageIcon,
  Images,
  MessageCircle,
  MoveHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { HERO_TOWERS, Language, PropertyListing, CuratedHouseListing } from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import type { RoomMedia } from '../../data/omnyaShowcase';
import { whatsapp } from './LeadConversionBlocks';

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
  reducedMotion: boolean;
  panHint: string;
  children: React.ReactNode;
}

const ImmersiveRoomPanStage: React.FC<ImmersiveRoomPanStageProps> = ({
  src,
  alt,
  videoUrl,
  videoStartSec = 0,
  showVideo,
  onVideoError,
  zoomed,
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

      if (imgRef.current) {
        const img = imgRef.current;
        const stage = stageRef.current!;
        const scale = zoomed ? 1.55 : 1.05;
        const dx = Math.max(0, (img.clientWidth * scale - stage.clientWidth) / 2);
        const dy = Math.max(0, (img.clientHeight * scale - stage.clientHeight) / 2);
        img.style.transform = `translate3d(calc(-50% - ${p.curX * dx}px), calc(-50% - ${p.curY * dy}px), 0) scale(${scale})`;
      }
      if (trackThumbRef.current) {
        const pct = ((p.curX + 1) * 50).toFixed(1);
        trackThumbRef.current.style.left = `${pct}%`;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [showVideo, zoomed, reducedMotion, src]);

  const handleKeyPan = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (showVideo || event.target !== event.currentTarget) return;
    const directions: Record<string, number[]> = {
      ArrowRight: [.25, 0], ArrowLeft: [-.25, 0], ArrowDown: [0, .25], ArrowUp: [0, -.25],
    };
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const p = panRef.current;
    p.userDragged = true;
    p.targetX = Math.max(-1, Math.min(1, p.targetX + delta[0]));
    p.targetY = Math.max(-1, Math.min(1, p.targetY + delta[1]));
  };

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
      tabIndex={showVideo ? -1 : 0}
      aria-label={panHint}
      onKeyDown={handleKeyPan}
      className="showcase-modal-stage"
      data-media={showVideo ? 'video' : 'photo'}
      data-zoomed={zoomed}
      data-dragging={draggingUi}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <img
        ref={imgRef}
        key={src}
        src={src}
        alt={alt}
        onLoad={event => {
          const img = event.currentTarget;
          img.dataset.portrait = String(img.naturalWidth < img.naturalHeight);
        }}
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

export interface RoomWalkthroughModalProps {
  activeRoomId: string | null;
  listing: PropertyListing | CuratedHouseListing;
  rooms: RoomMedia[];
  returnLabel: string;
  lang: Language;
  reducedMotion: boolean;
  onSelectRoom: (roomId: string) => void;
  onClose: () => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
}

export const RoomWalkthroughModal: React.FC<RoomWalkthroughModalProps> = ({
  activeRoomId,
  listing,
  lang,
  reducedMotion,
  rooms,
  returnLabel,
  onSelectRoom,
  onClose,
  onOpenLightbox,
}) => {
  const copy = landingT(lang);
  const ui = t(lang);
  const modalRef = useRef<HTMLDialogElement | null>(null);
  const modalHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const activeRoomIndex = useMemo(
    () => (activeRoomId ? rooms.findIndex((r) => r.id === activeRoomId) : -1),
    [activeRoomId, rooms]
  );
  const activeRoom: RoomMedia | null =
    activeRoomIndex >= 0 ? rooms[activeRoomIndex] : null;
  const nextRoom: RoomMedia | null =
    activeRoomIndex >= 0 ? rooms[(activeRoomIndex + 1) % rooms.length] : null;

  const [roomMediaKind, setRoomMediaKind] = useState<'video' | 'photo'>('photo');
  const [roomVideoFailed, setRoomVideoFailed] = useState(false);
  const [photoVariantIdx, setPhotoVariantIdx] = useState(0);
  const [photoZoomed, setPhotoZoomed] = useState(false);

  useEffect(() => {
    if (!activeRoom) return;
    setPhotoVariantIdx(0);
    setPhotoZoomed(false);
    setRoomVideoFailed(false);
    setRoomMediaKind('photo');
  }, [activeRoom]);

  const activeRoomPhotos = useMemo(() => {
    if (!activeRoom) return [];
    return [
      { url: activeRoom.photoUrl, caption: activeRoom.photoCaption },
      ...(activeRoom.extraPhotos ?? []),
    ];
  }, [activeRoom]);

  const activePhoto = activeRoomPhotos[photoVariantIdx] ?? activeRoomPhotos[0] ?? null;

  const resolvedLightboxIndex = useMemo(() => {
    if (!activePhoto) return 0;
    const idx = listing.photos.indexOf(activePhoto.url);
    return idx >= 0 ? idx : 0;
  }, [listing, activePhoto]);

  // Native dialogs keep the underlying map (or listing dialog) inert. A
  // nested lightbox gets the next Escape exclusively, then restores focus here.
  const open = Boolean(activeRoom);
  useEffect(() => {
    const dialog = modalRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    modalHeadingRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [open]);

  // A change of room may remove the focused media control. Keep keyboard
  // navigation in this dialog without taking focus from a nested lightbox.
  useEffect(() => {
    if (modalRef.current?.open && document.activeElement === document.body) {
      modalHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [activeRoomId]);

  if (!activeRoom || !activePhoto || typeof document === 'undefined') return null;

  const title = 'towerId' in listing ? HERO_TOWERS[listing.towerId].name : listing.title[lang];
  const visitHref = whatsapp(ui.whatsappPrefill(title, listing.ebId));
  const fullGalleryLabel = copy.showcaseFullGallery.replace(
    '{count}',
    String(listing.photos.length)
  );

  const effectiveShowVideo = Boolean(
    activeRoom.videoUrl &&
      photoVariantIdx === 0 &&
      roomMediaKind === 'video' &&
      !roomVideoFailed
  );

  const provenanceLabel = (room: RoomMedia) => {
    if (photoVariantIdx ? room.extraPhotos?.[photoVariantIdx-1]?.conceptual : room.provenance === 'prototype') {
      return lang === 'es' ? 'Prototipo conceptual' : 'Conceptual prototype';
    }
    if (effectiveShowVideo) {
      return lang === 'es'
        ? 'Recorrido animado · fotos reales'
        : 'Animated from real photos';
    }
    return copy.showcaseRealPhotoBadge;
  };

  const handleStep = (delta: number) => {
    const nextIdx = (activeRoomIndex + delta + rooms.length) % rooms.length;
    onSelectRoom(rooms[nextIdx].id);
  };

  return createPortal(
    <dialog
      ref={modalRef}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onKeyDown={e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          handleStep(e.key === 'ArrowRight' ? 1 : -1);
        }
      }}
      className="showcase-modal-backdrop"
      aria-labelledby="showcase-modal-title"
      data-room-card={activeRoom.badge}
    >
      <article className="showcase-modal">
        <ImmersiveRoomPanStage
          key={activeRoom.id}
          src={assetUrl(activePhoto.url)}
          alt={activePhoto.caption[lang]}
          videoUrl={photoVariantIdx === 0 ? activeRoom.videoUrl : undefined}
          videoStartSec={activeRoom.videoStartSec}
          showVideo={effectiveShowVideo}
          onVideoError={() => setRoomVideoFailed(true)}
          zoomed={photoZoomed}
          reducedMotion={reducedMotion}
          panHint={copy.showcaseDragPanHint}
        >
          <div className="showcase-modal-top">
            <div className="showcase-modal-badges">
              <button
                type="button"
                className="showcase-modal-back"
                onClick={onClose}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{returnLabel}</span>
              </button>
              <span className="showcase-real-badge">{provenanceLabel(activeRoom)}</span>
              <span className="showcase-modal-step">
                {activeRoom.badge} / {String(rooms.length).padStart(2, '0')}
              </span>
            </div>

            <div className="showcase-modal-controls">
              {activeRoom.videoUrl && photoVariantIdx === 0 && !roomVideoFailed && (
                <button
                  type="button"
                  className="omnya-media-toggle"
                  onClick={() => setRoomMediaKind(effectiveShowVideo ? 'photo' : 'video')}
                  aria-pressed={!effectiveShowVideo}
                  aria-label={
                    effectiveShowVideo
                      ? lang === 'es'
                        ? 'Cambiar a fotografía interactiva'
                        : 'Switch to interactive photo view'
                      : lang === 'es'
                        ? 'Reproducir recorrido animado'
                        : 'Play animated walkthrough'
                  }
                  title={
                    effectiveShowVideo
                      ? lang === 'es'
                        ? 'Explorar fotografía'
                        : 'Pan photo'
                      : lang === 'es'
                        ? 'Ver recorrido'
                        : 'Watch walkthrough'
                  }
                >
                  {effectiveShowVideo ? <ImageIcon size={18} /> : <Film size={18} />}
                </button>
              )}
              {!effectiveShowVideo && (
                <button
                  type="button"
                  onClick={() => setPhotoZoomed((z) => !z)}
                  aria-pressed={photoZoomed}
                  aria-label={photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto}
                  title={photoZoomed ? copy.showcaseZoomPhotoReset : copy.showcaseZoomPhoto}
                >
                  {photoZoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
                </button>
              )}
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
                onClick={onClose}
                aria-label={copy.showcaseCloseRoom}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <button
            type="button"
            className="showcase-modal-arrow showcase-modal-prev"
            onClick={() => handleStep(-1)}
            aria-label={copy.showcasePrevSpace}
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            className="showcase-modal-arrow showcase-modal-next showcase-modal-next-pill"
            onClick={() => handleStep(1)}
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

          <footer className="showcase-modal-footer">
            <div className="showcase-modal-copy">
              <span className="showcase-modal-eyebrow">
                {title} · {listing.ebId} · {activeRoom.badge}
              </span>
              <h3 id="showcase-modal-title" ref={modalHeadingRef} tabIndex={-1}>
                {activeRoom.label[lang]}
              </h3>
              <p>{activeRoom.description[lang]}</p>
              <small>{activePhoto.caption[lang]}</small>

              {activeRoomPhotos.length > 1 && (
                <div className="showcase-modal-thumbs" role="group" aria-label={ui.tabGallery}>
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
              <div className="showcase-modal-chain" role="group" aria-label={copy.showcaseRoomsAria}>
                {rooms.map((room) => {
                  const isCur = room.id === activeRoom.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      aria-pressed={isCur}
                      onClick={() => onSelectRoom(room.id)}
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
                    onOpenLightbox?.(listing.photos, resolvedLightboxIndex, listing.title[lang])
                  }
                >
                  <Images size={16} aria-hidden="true" />
                  <span>{listing.id === 'punto-central-430-venta' ? ui.tabGallery : fullGalleryLabel}</span>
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
    </dialog>,
    document.body
  );
};
