import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, FileText, Images, Layers, MessageCircle, Moon, MoveHorizontal, Sun, Sunset, X } from 'lucide-react';
import { HERO_TOWERS, getListingsForTower, type Language, type TimeOfDay } from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import { SUN_TIMES, type LiveRoomControls, type MapBuildingShowcaseState } from '../../data/omnyaShowcase';
import { APARTMENTS, floorLabel, unitLabel } from '../../data/buildingShowcases';
import { formatCurrencyPrice, type Currency } from '../../utils/propertyHelpers';
import { whatsapp } from '../landing/LeadConversionBlocks';
import { RoomWalkthroughModal } from '../landing/RoomWalkthroughModal';
import './buildingShowcase.css';

type Props = {
  showcase: MapBuildingShowcaseState;
  lang: Language;
  currency: Currency;
  liveRoom: LiveRoomControls;
  hoveredFloorId: string | null;
  hoveredRoomId: string | null;
  reducedMotion: boolean;
  onChangeMode: (mode: 'tower' | 'cutaway', listingId?: string) => void;
  onToggleRoof: () => void;
  onChangeTimeOfDay: (mode: TimeOfDay) => void;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoom: (roomId: string) => void;
  onOpenDetails: () => void;
  onBackToMap: () => void;
  onOpenLightbox: (photos: string[], index: number, title: string) => void;
};

function ViewRadar({ liveRoom, lang, onLookMoved }: Pick<Props, 'liveRoom' | 'lang'> & { onLookMoved?: () => void }) {
  const counter = useRef<HTMLElement>(null);
  const cone = useRef<SVGGElement>(null);
  const path = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    let last = -1, fov = 0, startHeading: number | null = null, moved = false;
    liveRoom.onBearing = (heading, angle) => {
      if (startHeading === null) startHeading = heading;
      else if (!moved && Math.abs(heading - startHeading) > 5) {
        moved = true;
        onLookMoved?.();
      }
      const deg = Math.round(heading) % 360;
      if (deg !== last && counter.current) {
        counter.current.textContent = deg + '°';
        last = deg;
      }
      if (Math.abs(fov - angle) > .1 && path.current) {
        fov = angle;
        const x = 24 * Math.sin(angle * Math.PI / 360);
        const y = 30 - 24 * Math.cos(angle * Math.PI / 360);
        path.current.setAttribute('d', `M30 30 L${30-x} ${y} A24 24 0 0 1 ${30+x} ${y} Z`);
      }
      cone.current?.setAttribute('transform', `rotate(${heading.toFixed(1)} 30 30)`);
    };
    return () => { delete liveRoom.onBearing; };
  }, [liveRoom, onLookMoved]);
  return <div className="live-radar live-glass">
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <circle cx="30" cy="30" r="26" stroke="currentColor" opacity=".6" fill="none" />
      <circle cx="30" cy="30" r="22" stroke="currentColor" opacity=".52" strokeDasharray="1 4.76" fill="none" />
      <path d="M30 2v5m0 46v5M2 30h5m46 0h5" stroke="currentColor" />
      <g ref={cone} data-fov-cone="">
        <path ref={path} fill="#E6D9C6" fillOpacity=".64" stroke="#F7F3EC" strokeWidth=".7" />
        <path d="M27 8l3-6 3 6" fill="#F7F3EC" />
      </g>
      <circle cx="30" cy="30" r="3.25" fill="#F7F3EC" />
    </svg>
    <div><strong ref={counter} data-bearing="">0°</strong>
      <span>360° · {lang === 'es' ? 'Vista en vivo' : 'Live view'}</span></div>
  </div>;
}

function SunTime({ liveRoom, lang, onChangeTimeOfDay }: Pick<Props, 'liveRoom' | 'lang' | 'onChangeTimeOfDay'>) {
  const [value, setValue] = useState(liveRoom.minutes);
  const label = (lang === 'es' ? 'Hora del día' : 'Time of day');
  const clock = `${Math.floor(value/60) % 12 || 12}:${String(value % 60).padStart(2,'0')} ${value < 720 ? 'AM' : 'PM'}`;
  const options = [
    ['day', Sun, lang === 'es' ? 'Día' : 'Day'],
    ['golden', Sunset, lang === 'es' ? 'Atardecer' : 'Sunset'],
    ['evening', Moon, lang === 'es' ? 'Noche' : 'Night'],
  ] as const;
  const change = (minutes: number) => {
    setValue(minutes);
    liveRoom.minutes = minutes;
    onChangeTimeOfDay(minutes < 960 ? 'day' : minutes < 1215 ? 'golden' : 'evening');
  };
  return <div className="live-sun live-glass" role="group" aria-label={label}>
    {options.map(([key, Icon, title]) => <button key={key} type="button" title={title}
      aria-label={title} data-sun={key} aria-pressed={value === SUN_TIMES[key]}
      onClick={() => change(SUN_TIMES[key])}><Icon /></button>)}
    <input aria-label={label} aria-valuetext={clock} type="range" min={SUN_TIMES.day}
      max={SUN_TIMES.evening} step={5} value={value} onChange={e => change(+e.target.value)} />
    <time>{clock}</time>
  </div>;
}

export function MapBuildingShowcaseHud(props: Props) {
  const { showcase, lang, currency, liveRoom, hoveredFloorId, hoveredRoomId, reducedMotion,
    onChangeMode, onChangeTimeOfDay, onToggleRoof, onSelectRoom, onHoverRoom,
    onOpenDetails, onBackToMap, onOpenLightbox } = props;
  const { mode, listingId, towerId, roofLifted } = showcase;
  const unit = APARTMENTS[listingId];
  const { rooms, listing } = unit;
  const active = rooms.find(r => r.id === showcase.roomId);
  const tower = HERO_TOWERS[towerId];
  const units = getListingsForTower(towerId);
  const es = lang === 'es';
  const copy = landingT(lang);
  const ui = t(lang);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [fpHintDismissed, setFpHintDismissed] = useState(false);
  const [loaded, setLoaded] = useState(liveRoom.readyListing);
  const handleLookMoved = useCallback(() => setFpHintDismissed(true), []);
  const back = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  const curtain = useRef<HTMLDivElement>(null);
  const lastRoom = useRef<string | undefined>(undefined);
  const close = useCallback(() => {
    if (mode === 'first-person') onChangeMode('cutaway');
    else onBackToMap();
  }, [mode, onBackToMap, onChangeMode]);

  useLayoutEffect(() => {
    setLoaded(liveRoom.readyListing);
    liveRoom.onReady = setLoaded;
    liveRoom.onTransition = opacity => {
      if (curtain.current) curtain.current.style.opacity = String(opacity);
    };
    return () => {
      delete liveRoom.onReady;
      delete liveRoom.onTransition;
    };
  }, [liveRoom]);

  useEffect(() => {
    const before = document.activeElement;
    return () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
        if (document.activeElement === document.body) {
          const pin = document.querySelector<HTMLElement>(`[data-tower-id="${towerId}"]`);
          (pin ?? document.getElementById('zone-toggle'))?.focus({ preventScroll: true });
        }
      });
    };
  }, [towerId]);
  useEffect(() => {
    const badge = lastRoom.current;
    const root = section.current;
    const target = mode === 'cutaway' && badge
      ? root?.querySelector<HTMLElement>(`[data-room-chip="${badge}"]`)
      : root?.querySelector<HTMLElement>(`[data-building-tab="${mode}"]`);
    (target ?? back.current)?.focus({ preventScroll: true });
    if (mode !== 'first-person') {
      lastRoom.current = undefined;
      setFpHintDismissed(false);
    }
  }, [mode]);
  useEffect(() => {
    if (!active) return;
    lastRoom.current = active.badge;
    const chip = section.current?.querySelector<HTMLElement>(`[data-room-chip="${active.badge}"]`);
    chip?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (photoOpen || document.querySelector('dialog[open]') || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, photoOpen]);

  const visit = <a className="live-ivory live-visit" href={whatsapp(ui.whatsappPrefill(tower.name, listing.ebId))}
    target="_blank" rel="noreferrer"><MessageCircle />{copy.showcaseTabVisit}</a>;
  const sun = <SunTime liveRoom={liveRoom} lang={lang} onChangeTimeOfDay={onChangeTimeOfDay} />;
  const concept = es ? 'Prototipo conceptual' : 'Conceptual prototype';
  const price = (item: typeof listing) => formatCurrencyPrice(item.priceMxn, item.operation, currency, lang);
  const viewLabel = es ? 'Maqueta 3D' : '3D cutaway';
  const roomStrip = <div className="live-rooms" role="group" aria-label={copy.showcaseRoomsAria}>
    {rooms.map(room => <button key={room.id} type="button" data-room-chip={room.badge}
      aria-pressed={room.id === active?.id} data-hovered={hoveredRoomId === room.id}
      aria-label={`${room.badge} · ${room.label[lang]}`} title={room.label[lang]}
      onPointerEnter={() => onHoverRoom(room.id)} onPointerLeave={() => onHoverRoom(null)}
      onClick={() => onSelectRoom(room.id)}>
      <b>{room.badge}</b><span>{room.shortLabel[lang]}</span>
    </button>)}
  </div>;
  const photoLabel = active?.provenance === 'prototype' ? (es ? 'Ver imagen' : 'View image')
    : es ? 'Ver foto real' : 'Real photo';
  const preview = APARTMENTS[hoveredFloorId ?? ''] ?? unit;
  return <>
    <section ref={section} className="map-building-hud" data-mode={mode} data-listing={listingId}
      aria-label={`${tower.name} · ${viewLabel}`} data-loaded={loaded === listingId}>
      <div ref={curtain} className="live-curtain" aria-hidden="true" />
      {active ? <>
        <div className="live-top live-first">
          <ViewRadar liveRoom={liveRoom} lang={lang} onLookMoved={handleLookMoved} />
          {sun}
          <button type="button" ref={back} className="live-close live-glass" onClick={close}
            aria-label={copy.showcaseBackToCutaway}><span>{copy.showcaseBackToCutaway}</span><X /></button>
        </div>
        {!fpHintDismissed && (
          <div className="live-fp-hint live-glass" aria-hidden="true">
            <MoveHorizontal />
            <span>{es ? 'Arrastra para mirar 360°' : 'Drag to look 360°'}</span>
          </div>
        )}
        <div className="live-room-bar live-glass">
          <div className="live-caption" aria-live="polite">
            <small>{tower.name} · {floorLabel(unit, lang)} · {es ? 'Espacio' : 'Space'} {active.badge}</small>
            <h2>{active.label[lang]}</h2><p>{active.description[lang]}</p>
          </div>
          <div className="live-room-options">
            {roomStrip}
            <div className="live-actions">
              <span className="live-provenance">{concept}</span>
              <button type="button" className="live-photo" aria-haspopup="dialog" onClick={() => setPhotoOpen(true)}>
                <img src={import.meta.env.BASE_URL + active.photoUrl.replace(/^\//,'')} alt="" />
                <Images />{photoLabel}
              </button>
              {visit}
            </div>
          </div>
        </div>
      </> : <>
        <div className="live-top">
          <button ref={back} type="button" className="live-ivory live-back" onClick={close}>
            <ArrowLeft />{es ? 'Volver al Mapa 3D' : 'Back to 3D map'}
          </button>
          <div className="live-tabs live-glass">
            <button type="button" data-building-tab="tower" aria-pressed={mode === 'tower'}
              onClick={() => onChangeMode('tower')}><Building2 />{tower.name}</button>
            <button type="button" data-building-tab="cutaway" aria-pressed={mode === 'cutaway'}
              onClick={() => onChangeMode('cutaway')}><Layers />{viewLabel}</button>
            <button type="button" data-building-tab="details" onClick={onOpenDetails}>
              <FileText />{es ? 'Ficha y precios' : 'Details'}
            </button>
          </div>
          <div className="live-actions">{mode === 'cutaway' &&
            <button type="button" className="live-glass live-roof omnya-roof-toggle" onClick={onToggleRoof}
              aria-pressed={roofLifted}><Layers />{roofLifted ? es ? 'Cerrar techo' : 'Close roof' : es ? 'Abrir techo' : 'Lift roof'}</button>}
            {visit}
          </div>
        </div>
        {units.length > 1 && <div className="live-units live-glass" role="group" aria-label={copy.unitsLabel}>
          {units.map(item => <button key={item.id} type="button" data-unit={item.id}
            aria-pressed={item.id === listingId} onClick={() => onChangeMode(mode === 'tower' ? 'tower' : 'cutaway', item.id)}>
            {unitLabel(item,lang)}</button>)}
        </div>}
        <div className="live-bottom">
          {mode === 'tower' ? <>
            <div className="live-info live-glass">
              <small>{tower.complex} · {preview.listing.ebId}</small>
              <h2>{tower.name}</h2>
              <strong>{preview.listing.operation === 'sale' ? ui.forSale : ui.forRent} · {price(preview.listing)}</strong>
              <p>{floorLabel(preview,lang)} · {preview.listing.totalAreaM2} m² · {preview.listing.bedrooms} {es ? 'recámaras' : 'bedrooms'}</p>
              <button type="button" className="live-ivory" data-open-cutaway="" onClick={() => onChangeMode('cutaway')}>
                {es ? 'Explorar en 3D' : 'Explore in 3D'}<ArrowRight /></button>
            </div>
            <div className="live-guidance">
              <span className="live-hint live-glass"><MoveHorizontal />{es ? 'Toca el piso iluminado o arrastra para girar' : 'Tap the lit floor or drag to rotate'}</span>
              {sun}
            </div>
          </> : <>
            <div className="live-cutaway-info live-glass">
              <small>{concept} · {floorLabel(unit, lang)}</small>
              <strong>{listing.totalAreaM2} m² · {price(listing)}</strong>
              <span>{es ? 'Vista sobre la azotea' : 'Rooftop display'}</span>
            </div>
            <div className="live-guidance">
              {roofLifted && (
                <span className="live-cutaway-cue live-glass">
                  {es
                    ? `Toca un círculo 01–${String(rooms.length).padStart(2, '0')} para entrar en 360°`
                    : `Tap any 01–${String(rooms.length).padStart(2, '0')} circle for 360° view`}
                </span>
              )}
              {sun}
              {roofLifted && <div className="live-strip live-glass">{roomStrip}</div>}
            </div>
          </>}
        </div>
      </>}
      {mode !== 'tower' && loaded !== listingId && <div role="status" className="live-loading live-glass">{ui.tour3dLoading}</div>}
    </section>
    {photoOpen && active && <RoomWalkthroughModal activeRoomId={active.id} rooms={rooms}
      listing={listing} lang={lang} reducedMotion={reducedMotion} returnLabel="360° 3D"
      onClose={() => setPhotoOpen(false)} onSelectRoom={onSelectRoom} onOpenLightbox={onOpenLightbox} />}
  </>;
}
