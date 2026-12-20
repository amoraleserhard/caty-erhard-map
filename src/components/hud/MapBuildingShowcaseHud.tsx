import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  FileText,
  Layers,
  MessageCircle,
  Moon,
  Orbit,
  Sun,
  Sunset,
} from 'lucide-react';
import { HERO_TOWERS, Language, LISTINGS, TimeOfDay } from '../../data/listings';
import { landingT } from '../../data/i18n';
import {
  MapBuildingMode,
  MapBuildingShowcaseState,
  SHOWCASE_ROOMS,
  ShowcaseFloorBand,
  TOWER_FLOOR_BANDS,
} from '../../data/omnyaShowcase';
import { whatsapp } from '../landing/LeadConversionBlocks';
import { RoomWalkthroughModal } from '../landing/RoomWalkthroughModal';

export interface MapBuildingShowcaseHudProps {
  showcase: MapBuildingShowcaseState;
  lang: Language;
  priceLabel?: string;
  timeOfDay: TimeOfDay;
  hoveredFloorId: string | null;
  hoveredRoomId: string | null;
  activeRoomId: string | null;
  reducedMotion: boolean;
  onChangeMode: (mode: MapBuildingMode) => void;
  onToggleRoof: () => void;
  onChangeTimeOfDay: (mode: TimeOfDay) => void;
  onActivateFloor: (band: ShowcaseFloorBand) => void;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoom: (roomId: string) => void;
  onCloseRoom: () => void;
  onOpenDetails: () => void;
  onBackToMap: () => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
}

export const MapBuildingShowcaseHud: React.FC<MapBuildingShowcaseHudProps> = ({
  showcase,
  lang,
  priceLabel,
  timeOfDay,
  hoveredFloorId,
  hoveredRoomId,
  activeRoomId,
  reducedMotion,
  onChangeMode,
  onToggleRoof,
  onChangeTimeOfDay,
  onActivateFloor,
  onHoverRoom,
  onSelectRoom,
  onCloseRoom,
  onOpenDetails,
  onBackToMap,
  onOpenLightbox,
}) => {
  const copy = landingT(lang);
  const listing = useMemo(
    () => LISTINGS.find((item) => item.id === 'torre-arbol-penthouse'),
    []
  );
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastRoomTriggerRef = useRef<HTMLElement | null>(null);

  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsCompact(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Move keyboard focus cleanly into the building HUD on open and restore safely on close
  useEffect(() => {
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      backBtnRef.current?.focus({ preventScroll: true });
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
  }, []);

  // Escape exits back to the 3D city map when no room modal or native dialog is open
  useEffect(() => {
    if (activeRoomId !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      event.preventDefault();
      onBackToMap();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRoomId, onBackToMap]);

  const activeFloor: ShowcaseFloorBand = useMemo(() => {
    const targetId = hoveredFloorId ?? 'ph-36';
    return TOWER_FLOOR_BANDS.find((f) => f.id === targetId) ?? TOWER_FLOOR_BANDS[0];
  }, [hoveredFloorId]);

  if (!listing) return null;

  const towerMeta = HERO_TOWERS['torre-arbol'];
  const visitHref = whatsapp(copy.showcaseVisitPrefill);
  const areaRounded = Math.round(listing.totalAreaM2);

  const handleOpenRoomWithReturn = (roomId: string) => {
    if (document.activeElement instanceof HTMLElement) {
      lastRoomTriggerRef.current = document.activeElement;
    }
    onSelectRoom(roomId);
  };

  const handleCloseRoomWithReturn = () => {
    const closingRoom = SHOWCASE_ROOMS.find((r) => r.id === activeRoomId);
    const trigger = lastRoomTriggerRef.current;
    lastRoomTriggerRef.current = null;
    onCloseRoom();
    requestAnimationFrame(() => {
      if (trigger?.isConnected) {
        trigger.focus({ preventScroll: true });
        return;
      }
      if (closingRoom) {
        const chip = document.querySelector<HTMLElement>(
          `.map-building-hud [data-room-chip="${closingRoom.badge}"]`
        );
        chip?.focus({ preventScroll: true });
      }
    });
  };

  const lightingOptions: { id: TimeOfDay; label: string; icon: React.ReactNode }[] = [
    { id: 'day', label: lang === 'es' ? 'Día' : 'Day', icon: <Sun size={15} aria-hidden="true" /> },
    {
      id: 'golden',
      label: lang === 'es' ? 'Atardecer' : 'Sunset',
      icon: <Sunset size={15} aria-hidden="true" />,
    },
    { id: 'evening', label: lang === 'es' ? 'Noche' : 'Night', icon: <Moon size={15} aria-hidden="true" /> },
  ];

  return (
    <>
      <section
        className="map-building-hud"
        data-mode={showcase.mode}
        aria-label={
          lang === 'es'
            ? 'Explorador 3D interactivo de Torre Árbol en el mapa de San Pedro'
            : 'Interactive 3D Torre Árbol explorer inside the San Pedro map'
        }
        onKeyDown={(event) => {
          if (event.code === 'Space' && event.target instanceof HTMLButtonElement) {
            event.stopPropagation();
          }
        }}
      >
        {/* Floating Top Navigation Bar over the live 3D San Pedro map */}
        <div className="showcase-top-bar map-building-top-bar">
          <button
            ref={backBtnRef}
            type="button"
            className="omnya-map-back-btn"
            onClick={onBackToMap}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{lang === 'es' ? 'Volver al Mapa 3D' : 'Back to 3D Map'}</span>
          </button>

          <div className="showcase-tabs">
            <div className="showcase-mode-group" role="group" aria-label={copy.showcaseModeAria}>
              <button
                type="button"
                aria-pressed={showcase.mode === 'tower'}
                data-building-tab="tower"
                onClick={() => onChangeMode('tower')}
              >
                <Building2 aria-hidden="true" />
                <span>{copy.showcaseTabTower}</span>
              </button>
              <button
                type="button"
                aria-pressed={showcase.mode === 'cutaway'}
                data-building-tab="cutaway"
                onClick={() => onChangeMode('cutaway')}
              >
                <Layers aria-hidden="true" />
                <span>{lang === 'es' ? 'Penthouse 3D' : '3D Penthouse'}</span>
              </button>
            </div>
            <button
              type="button"
              data-building-tab="details"
              onClick={onOpenDetails}
            >
              <FileText aria-hidden="true" />
              <span>{lang === 'es' ? 'Ficha y precios' : 'Pricing & specs'}</span>
            </button>
          </div>

          <div className="showcase-top-right">
            {showcase.mode === 'cutaway' && (
              <button
                type="button"
                className="omnya-roof-toggle"
                aria-pressed={showcase.roofLifted}
                onClick={onToggleRoof}
              >
                <Layers size={15} aria-hidden="true" />
                <span>
                  {showcase.roofLifted
                    ? lang === 'es'
                      ? 'Cerrar techo'
                      : 'Close roof'
                    : lang === 'es'
                      ? 'Levantar techo'
                      : 'Lift roof'}
                </span>
              </button>
            )}

            <div
              className="map-building-light-switch"
              role="group"
              aria-label={lang === 'es' ? 'Iluminación 3D' : '3D lighting'}
            >
              {lightingOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={timeOfDay === opt.id}
                  aria-label={opt.label}
                  title={opt.label}
                  onClick={() => onChangeTimeOfDay(opt.id)}
                >
                  {opt.icon}
                </button>
              ))}
            </div>

            <a className="showcase-tab-visit" href={visitHref} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" />
              <span>{copy.showcaseTabVisit}</span>
            </a>
          </div>
        </div>

        {/* Bottom Architectural Panel in Exterior 3D Tower Mode */}
        {showcase.mode === 'tower' && (
          <div className="map-building-bottom-row">
            <div className="map-building-info-card">
              <p className="showcase-kicker">
                {copy.showcaseStatDistrict.toUpperCase()} · {listing.ebId}
              </p>
              <h2>Torre Árbol</h2>
              {priceLabel && <p className="map-building-price">{priceLabel}</p>}
              <p className="map-building-lead">
                {lang === 'es'
                  ? 'Gira alrededor de la torre real en el mapa 3D, toca un nivel o levanta el techo del penthouse.'
                  : 'Orbit the live 3D tower on the map, pick a floor band, or lift the penthouse roof.'}
              </p>

              <div className="map-building-cta-row">
                <button
                  type="button"
                  className="showcase-explore-btn"
                  onClick={() => onChangeMode('cutaway')}
                >
                  <span>{lang === 'es' ? 'Ver penthouse 3D' : 'Open 3D penthouse'}</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
                <div className="map-building-mini-stats">
                  <span>
                    <strong>{towerMeta.levels}</strong> {lang === 'es' ? 'niveles' : 'floors'}
                  </span>
                  <span>
                    <strong>{areaRounded} m²</strong> PH
                  </span>
                  <span>
                    <strong>{listing.bedrooms}</strong> {lang === 'es' ? 'rec.' : 'beds'}
                  </span>
                </div>
              </div>
            </div>

            <div className="map-building-floor-dock">
              <button
                type="button"
                className="map-building-floor-card"
                onClick={() => onActivateFloor(activeFloor)}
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

              {!isCompact && (
                <div className="map-building-orbit-cue" aria-hidden="true">
                  <Orbit size={15} />
                  <span>
                    {lang === 'es'
                      ? 'Arrastra para girar 360° · Rueda para acercar'
                      : 'Drag to orbit 360° · Scroll to zoom'}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bottom Numbered Room Strip in Live 3D Penthouse Cutaway Mode */}
        {showcase.mode === 'cutaway' && (
          <div className="showcase-cutaway-bar map-building-cutaway-bar">
            <div className="showcase-room-strip" role="group" aria-label={copy.showcaseRoomsAria}>
              {SHOWCASE_ROOMS.map((room) => {
                const active = activeRoomId === room.id || hoveredRoomId === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    data-room-chip={room.badge}
                    aria-pressed={active}
                    onPointerEnter={() => onHoverRoom(room.id)}
                    onPointerLeave={() => onHoverRoom(null)}
                    onClick={() => handleOpenRoomWithReturn(room.id)}
                  >
                    <span className="showcase-chip-num">{room.badge}</span>
                    <span>{room.shortLabel[lang]}</span>
                  </button>
                );
              })}
            </div>
            <span className="showcase-cutaway-note">
              {lang === 'es'
                ? 'Maqueta 3D sobre Torre Árbol · Toca 01–07 para entrar al recorrido interior'
                : '3D cutaway perched on Torre Árbol · Tap 01–07 to enter interior walkthroughs'}
            </span>
          </div>
        )}
      </section>

      {/* Full-bleed Omnya room walkthrough modal over the live 3D map */}
      <RoomWalkthroughModal
        activeRoomId={activeRoomId}
        listing={listing}
        lang={lang}
        isCompact={isCompact}
        reducedMotion={reducedMotion}
        inertSelector=".map-scene, .map-building-hud"
        onSelectRoom={onSelectRoom}
        onClose={handleCloseRoomWithReturn}
        onOpenLightbox={onOpenLightbox}
      />
    </>
  );
};
