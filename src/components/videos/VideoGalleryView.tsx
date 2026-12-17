import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Layers,
  Play,
  VolumeX,
  X,
} from 'lucide-react';
import { EPISODE_VIDEO_CLIPS, EpisodeVideoClip, VideoFormat } from '../../data/episodeVideos';
import './videos.css';

type FormatFilter = 'all' | VideoFormat;

interface VideoGalleryViewProps {
  open: boolean;
  onReturnHome: () => void;
  onEnterMap: () => void;
}

export const VideoGalleryView: React.FC<VideoGalleryViewProps> = ({
  open,
  onReturnHome,
  onEnterMap,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<FormatFilter>('all');
  const [activeClipId, setActiveClipId] = useState<string | null>(null);

  const visibleClips = useMemo(() => {
    if (filter === 'all') return EPISODE_VIDEO_CLIPS;
    return EPISODE_VIDEO_CLIPS.filter((clip) => clip.format === filter);
  }, [filter]);

  const activeIndex = useMemo(
    () => (activeClipId ? visibleClips.findIndex((c) => c.id === activeClipId) : -1),
    [activeClipId, visibleClips]
  );

  const activeClip: EpisodeVideoClip | null =
    activeIndex >= 0 ? visibleClips[activeIndex] : null;

  const counts = useMemo(() => {
    const horizontal = EPISODE_VIDEO_CLIPS.filter((c) => c.format === 'horizontal').length;
    const vertical = EPISODE_VIDEO_CLIPS.filter((c) => c.format === 'vertical').length;
    return {
      all: EPISODE_VIDEO_CLIPS.length,
      horizontal,
      vertical,
    };
  }, []);

  // Scroll to top and focus container when the Videos space opens.
  useEffect(() => {
    if (open) {
      containerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
      containerRef.current?.focus({ preventScroll: true });
    } else {
      setActiveClipId(null);
    }
  }, [open]);

  // Autoplay the selected video clip when opening or stepping through clips.
  useEffect(() => {
    if (!activeClip) return;
    closeBtnRef.current?.focus({ preventScroll: true });
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = 0;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Ignore browser autoplay restrictions; native controls remain ready.
      });
    }
  }, [activeClip]);

  // Keyboard navigation while the video player is open.
  useEffect(() => {
    if (!open || !activeClip) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setActiveClipId(null);
      } else if (e.key === 'ArrowRight' && visibleClips.length > 1) {
        e.preventDefault();
        const next = (activeIndex + 1) % visibleClips.length;
        setActiveClipId(visibleClips[next].id);
      } else if (e.key === 'ArrowLeft' && visibleClips.length > 1) {
        e.preventDefault();
        const prev = (activeIndex - 1 + visibleClips.length) % visibleClips.length;
        setActiveClipId(visibleClips[prev].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, activeClip, activeIndex, visibleClips]);

  const handleStep = (delta: number) => {
    if (visibleClips.length <= 1 || activeIndex < 0) return;
    const nextIdx = (activeIndex + delta + visibleClips.length) % visibleClips.length;
    setActiveClipId(visibleClips[nextIdx].id);
  };

  if (!open) return null;

  return (
    <div
      ref={containerRef}
      className="videos-view"
      tabIndex={-1}
      lang="es-MX"
      aria-label="Videos del Episodio 1 para revisión y edición"
    >
      <header className="videos-header">
        <button
          type="button"
          className="videos-brand"
          onClick={onReturnHome}
          aria-label="Volver al inicio de Caty Erhard"
        >
          <img
            className="ce-logo"
            src={`${import.meta.env.BASE_URL}assets/brand/caty-logo-on-light.png`}
            alt="Caty Erhard"
            width={87}
            height={38}
          />
        </button>

        <nav className="videos-nav" aria-label="Navegación entre secciones del sitio">
          <button type="button" className="videos-nav-btn" onClick={onReturnHome}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Inicio</span>
          </button>
          <button
            type="button"
            className="videos-nav-btn"
            onClick={onEnterMap}
          >
            <Layers size={16} aria-hidden="true" />
            <span>Mapa 3D</span>
          </button>
          <span className="videos-nav-btn videos-nav-active" aria-current="page">
            <Film size={16} aria-hidden="true" />
            <span>Videos</span>
          </span>
        </nav>
      </header>

      <div className="videos-shell">
        <section className="videos-intro" aria-labelledby="videos-page-title">
          <p className="videos-eyebrow">Episodio 1 · Material para edición</p>
          <h1 id="videos-page-title" className="videos-title">
            Videos de las zonas de San Pedro
          </h1>
          <p className="videos-lead">
            Aquí puedes ver los {EPISODE_VIDEO_CLIPS.length} clips listos para editarse en el
            Episodio 1: el mapa general de las 15 zonas, los acercamientos de las zonas 1, 2 y 3,
            y las pantallas de cierre en formato horizontal y vertical. Toca cualquier tarjeta para
            reproducir el video aquí mismo.
          </p>
          <div className="videos-silent-note" role="note">
            <VolumeX size={18} aria-hidden="true" />
            <span>
              Estos clips son gráficos animados sin audio, listos para acompañar tu narración en la
              edición final.
            </span>
          </div>
        </section>

        <div className="videos-toolbar" role="group" aria-label="Filtrar videos por formato">
          <button
            type="button"
            className="videos-filter-btn"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Todos ({counts.all})
          </button>
          <button
            type="button"
            className="videos-filter-btn"
            aria-pressed={filter === 'horizontal'}
            onClick={() => setFilter('horizontal')}
          >
            Horizontal · YouTube ({counts.horizontal})
          </button>
          <button
            type="button"
            className="videos-filter-btn"
            aria-pressed={filter === 'vertical'}
            onClick={() => setFilter('vertical')}
          >
            Vertical · Reels y Shorts ({counts.vertical})
          </button>
        </div>

        <ul className="videos-grid" aria-label="Lista de clips del Episodio 1">
          {visibleClips.map((clip) => (
            <li key={clip.id} className="video-card" data-format={clip.format}>
              <button
                type="button"
                className="video-card-poster-btn"
                onClick={() => setActiveClipId(clip.id)}
                aria-label={`Reproducir ${clip.title}`}
              >
                <div className="video-card-thumb" data-format={clip.format}>
                  <img
                    src={clip.thumbnailUrl}
                    alt={`Vista previa de ${clip.title}`}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="video-play-badge" aria-hidden="true">
                    <Play size={18} fill="currentColor" />
                  </span>
                </div>
              </button>

              <div className="video-card-body">
                <div className="video-card-meta-row">
                  <span className="video-card-order">{clip.orderLabel}</span>
                  <span className="video-card-pill">{clip.formatLabel}</span>
                  <span className="video-card-duration">{clip.durationLabel}</span>
                </div>
                <h2 className="video-card-title">{clip.title}</h2>
                <p className="video-card-desc">{clip.description}</p>
                <div className="video-card-actions">
                  <button
                    type="button"
                    className="video-action-play"
                    onClick={() => setActiveClipId(clip.id)}
                  >
                    <Play size={15} fill="currentColor" aria-hidden="true" />
                    <span>Ver video</span>
                  </button>
                  <a
                    className="video-action-download"
                    href={clip.videoUrl}
                    download={clip.downloadName}
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>Descargar</span>
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <footer className="videos-footer">
          <p className="videos-footer-credit">Caty Erhard · Asesora inmobiliaria certificada</p>
          <p className="videos-footer-note">
            Las 15 zonas y las 38 calles son una clasificación propia de Caty Erhard. La división
            oficial del municipio comprende 6 sectores (K1–K6).
          </p>
        </footer>
      </div>

      {activeClip && (
        <div
          className="video-player-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-player-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveClipId(null);
          }}
        >
          <div className="video-player-modal" data-format={activeClip.format}>
            <div className="video-player-head">
              <div className="video-player-heading">
                <p className="video-player-meta">
                  {activeClip.orderLabel} · {activeClip.formatLabel} · {activeClip.durationLabel}
                </p>
                <h2 id="video-player-title" className="video-player-title">
                  {activeClip.title}
                </h2>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                className="video-player-close"
                onClick={() => setActiveClipId(null)}
                aria-label="Cerrar reproductor"
              >
                <X size={20} aria-hidden="true" />
                <span>Cerrar</span>
              </button>
            </div>

            <div className="video-player-stage" data-format={activeClip.format}>
              <video
                ref={videoRef}
                key={activeClip.id}
                src={activeClip.videoUrl}
                poster={activeClip.thumbnailUrl}
                controls
                playsInline
                muted
                preload="metadata"
              />
            </div>

            <div className="video-player-foot">
              <p className="video-player-desc">{activeClip.description}</p>
              <div className="video-player-controls">
                <div className="video-player-stepper">
                  <button
                    type="button"
                    className="video-step-btn"
                    onClick={() => handleStep(-1)}
                    disabled={visibleClips.length <= 1}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                    <span>Anterior</span>
                  </button>
                  <span className="video-step-count">
                    {activeIndex + 1} de {visibleClips.length}
                  </span>
                  <button
                    type="button"
                    className="video-step-btn"
                    onClick={() => handleStep(1)}
                    disabled={visibleClips.length <= 1}
                  >
                    <span>Siguiente</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>

                <a
                  className="video-player-download"
                  href={activeClip.videoUrl}
                  download={activeClip.downloadName}
                >
                  <Download size={16} aria-hidden="true" />
                  <span>Descargar video</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
