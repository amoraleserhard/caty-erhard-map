import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Link2, Map, X } from 'lucide-react';
import { HERO_TOWERS, TowerId } from '../../data/listings';
import { cityCredit, CityFocus, Landmark, landmarks, Zone, zoneAvenues, zones } from '../../data/sanPedroZones';

interface PanelProps {
  focus: CityFocus | null;
  onFocusCity: (focus: CityFocus) => void;
  onReset: () => void;
  onTower: (tower: TowerId) => void;
  onLandmark: (landmark: Landmark) => void;
  mobile: boolean;
  onOpenQuiz: () => void;
}

function ShareZone({ zone }: { zone: Zone }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = `${window.location.origin}/?view=map&zone=${zone.zone}`;
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return (
    <>
      <button type="button" className="zone-share" onClick={copy}>
        {status === 'copied' ? <Check size={18} /> : <Link2 size={18} />}
        <span aria-live="polite">{status === 'copied' ? 'Enlace copiado' : 'Copiar enlace de esta zona'}</span>
      </button>
      {status === 'manual' && (
        <label className="zone-manual" role="status">
          Copia el enlace manualmente
          <input readOnly value={url} onFocus={event => event.target.select()} />
        </label>
      )}
    </>
  );
}

export function ZoneFacts({ zone }: { zone: Zone }) {
  // Later episodes have draft notes in the summary. Show only their confirmed highlights.
  return (
    <>
      <p>{zone.summary.includes('pendiente') ? zone.highlights.join(' · ') : zone.summary}</p>
      <p><strong>Avenidas principales</strong> · {zoneAvenues(zone).map(({ label }) => label).join(' · ')}</p>
    </>
  );
}

export function ZoneExplorerPanel({ focus, onFocusCity, onReset, onTower, onLandmark, mobile, onOpenQuiz }: PanelProps) {
  const [open, setOpen] = useState(!!focus);
  const [listing, setListing] = useState(!focus);
  // A quiz result can refocus the current zone while its details are collapsed.
  useEffect(() => {
    if (focus && !focus.avenue && !focus.landmark) {
      setOpen(true);
      setListing(false);
    }
  }, [focus]);
  const zone = focus?.zone;
  const landmark = focus?.landmark;
  const localLandmarks = landmarks.filter(l => l.zone === zone?.zone);
  const showList = listing || !zone;
  const quizLink = (
    <button type="button" className="zone-quiz-link" aria-haspopup="dialog" onClick={onOpenQuiz}>
      ¿Qué zona va contigo? <ChevronRight size={18} />
    </button>
  );

  if (mobile && zone) {
    return (
      <aside className="zone-mobile" lang="es-MX" aria-label="Detalle de la zona">
        <h2>Zona {zone.zone} · {zone.shortName}</h2>
        <ZoneFacts zone={zone} />
        <p>Abre este enlace en una computadora para explorar la zona en el mapa 3D.</p>
        <ShareZone zone={zone} />
        {quizLink}
        <footer>{cityCredit}</footer>
      </aside>
    );
  }

  return (
    <aside className="zone-panel" lang="es-MX" aria-label="Explorar San Pedro" data-open={open}>
      <button type="button" className="zone-panel-toggle" aria-expanded={open}
        aria-controls="zone-panel-content" onClick={() => setOpen(!open)}>
        <Map size={19} aria-hidden="true" />
        {open || !zone ? 'Explorar 15 zonas' : `Zona ${zone.zone} · Ver detalles`}
        {open ? <X size={18} /> : <ChevronRight size={18} />}
      </button>
      <div id="zone-panel-content" hidden={!open}>
        <button type="button" className="zone-reset" onClick={() => { setOpen(false); onReset(); }}>Todo San Pedro (15 zonas)</button>
        {showList ? (
          <ol>
            {zones.map(z => (
              <li key={z.zone}>
                <button type="button" aria-pressed={zone === z} onClick={() => {
                  setListing(false);
                  onFocusCity({ zone: z });
                }}>
                  <b>{z.zone}</b>{z.shortName}
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <div className="zone-detail">
            <button type="button" className="zone-back" onClick={() => setListing(true)}>
              <ChevronLeft size={16} /> Todas las zonas
            </button>
            <h2><small>Zona {String(zone.zone).padStart(2, '0')}</small>{zone.name}</h2>
            <ShareZone zone={zone} />
            {landmark && (
              <article>
                <h3>{landmark.name}</h3>
                <p>{landmark.note}</p>
                <button type="button" onClick={() => onFocusCity({ zone })}>Volver a la zona</button>
              </article>
            )}
            {zone.zone === 3 && (
              <section>
                <h3>Propiedades en la zona</h3>
                {Object.values(HERO_TOWERS).map(({ id, name }) => (
                  <button type="button" key={id} onClick={() => onTower(id)}>{name}<ArrowUpRight size={17} /></button>
                ))}
              </section>
            )}
            <p>{zone.summary}</p>
            <ul>{zone.highlights.map(item => <li key={item}>{item}</li>)}</ul>
            <section>
              <h3>Avenidas principales</h3>
              {zoneAvenues(zone).map(({ avenue, label }) => (
                <button type="button" key={avenue.number} aria-pressed={focus?.avenue === avenue}
                  onClick={() => onFocusCity(focus?.avenue === avenue ? { zone } : { zone, avenue })}>
                  {label}<ChevronRight size={16} />
                </button>
              ))}
            </section>
            {localLandmarks.length > 0 && (
              <section>
                <h3>Hitos</h3>
                {localLandmarks.map(l => (
                  <button type="button" key={l.id} aria-pressed={landmark === l} onClick={() => onLandmark(l)}>
                    {l.name}<ChevronRight size={16} />
                  </button>
                ))}
              </section>
            )}
          </div>
        )}
        <footer>{quizLink}{cityCredit}</footer>
      </div>
    </aside>
  );
}
