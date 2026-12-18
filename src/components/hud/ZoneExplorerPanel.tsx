import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, ClipboardCheck, Link2, Map, Play, X } from 'lucide-react';
import { HERO_TOWERS, Language, TowerId } from '../../data/listings';
import { landingT } from '../../data/i18n';
import { CityFocus, Landmark, landmarks, Zone, zoneAvenues, zones } from '../../data/sanPedroZones';
import {
  countVerifiedTalkingPoints,
  getZoneStreetSequence,
  getZoneTalkingPoints,
  TALKING_POINT_CATEGORIES,
} from '../../data/zoneTalkingPoints';

interface PanelProps {
  focus: CityFocus | null;
  onFocusCity: (focus: CityFocus) => void;
  open: boolean;
  onToggle: () => void;
  onTower: (tower: TowerId) => void;
  onLandmark: (landmark: Landmark) => void;
  lang: Language;
  onOpenQuiz: () => void;
  onStartReveal?: (zone: Zone, initialStep?: number) => void;
}

export function mapCredit(lang: Language) {
  const copy = landingT(lang);
  return `Caty Erhard · ${copy.advisor} · ${copy.credit}`;
}

function ShareZone({ zone, lang }: { zone: Zone; lang: Language }) {
  const es = lang === 'es';
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = new URL(`?view=map&zone=${zone.zone}`, window.location.href);
  if (!es) url.searchParams.set('lang', lang);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return (
    <>
      <button type="button" className="zone-share" onClick={copy}>
        {status === 'copied' ? <Check size={18} /> : <Link2 size={18} />}
        <span aria-live="polite">{status === 'copied' ? (es ? 'Enlace copiado' : 'Link copied') : (es ? 'Copiar enlace de esta zona' : 'Copy link to this zone')}</span>
      </button>
      {status === 'manual' && (
        <label className="zone-manual" role="status">
          {es ? 'Copia el enlace manualmente' : 'Copy the link manually'}
          <input readOnly value={url.href} onFocus={event => event.target.select()} />
        </label>
      )}
    </>
  );
}

const englishSummaries: Record<number, string> = {
  1: 'The eastern gateway to San Pedro has homes on compact lots, gated communities and apartments near hospitals, schools, offices, shopping centers and Parque Rufino Tamayo.',
  2: 'This wooded area at the foot of the mountain surrounds Club Campestre de Monterrey. It includes San Patricio, Antiguo Camino San Agustín, Colorines, San Agustín Campestre, Jardines de San Agustín, Las Calzadas and El Renacimiento.',
  3: 'A walkable area between Vasconcelos, Alfonso Reyes, Roberto Garza Sada, Ricardo Margáin and Gómez Morín. It includes Arboleda, Punto Central, Montebello and gated communities in Vereda Alta.',
};

// Proper names stay in Spanish. Later zones list streets only.
const englishHighlights: Record<number, string[]> = {
  1: ['Parque Rufino Tamayo', 'San Pedro’s only Costco, on the Monterrey border', 'Offices including Torre KOI and Torre Banorte', 'Quinta Real, Fiesta Americana and Safi hotels'],
  2: ['Club Campestre de Monterrey', 'Tree-lined medians in San Patricio and Parque de los Hoyos', 'Offices along Av. Ricardo Margáin', 'Large lots and underground utilities in Las Calzadas'],
  3: ['Arboleda and Parque de Arboleda', 'Punto Central and JW Marriott', 'Restaurants and groceries along Gómez Morín (HEB City Market)', 'Gated communities with large homes in Vereda Alta'],
  5: ['Parque Los Olivos on Jerónimo Siller, next to Nuestra Señora Reina de los Ángeles', 'Parque El Caído on Av. Alfonso Reyes'],
};

const englishLandmarks: Record<string, string> = {
  arboleda: 'A walkable development with Parque de Arboleda. Cássea, Dahlia, Magnolia, Uvah, El Árbol, La Nube and Aérea are in the private clubhouse section. Luna and Roble 700 are across the street. Dana is separate, above the shopping area.',
  'punto-central': 'A mixed-use development next to Arboleda that includes Torre Ventum.',
  'jw-marriott': 'A hotel on Av. Ricardo Margáin beside Arboleda.',
  'club-campestre': 'A private golf club in the heart of Zone 2, opposite San Patricio.',
  'parque-rufino-tamayo': 'A park surrounded by offices and towers in Valle Oriente.',
  'fashion-drive': 'Shops and restaurants in central Valle Oriente.',
  'torre-koi': 'A landmark office and apartment tower in Valle Oriente.',
  'hospital-angeles-vo': 'A hospital in Valle Oriente.',
  'egade-tec': 'The EGADE Business School campus in Valle Oriente.',
  'limite-walmart-costco': 'The approximate San Pedro–Monterrey boundary between Costco and Walmart. The precise location is unconfirmed.',
  'punto-valle': 'Shopping and dining along Río Missouri in Zone 6.',
  'hospital-zambrano': 'A hospital on Av. Batallón de San Patricio in Valle Oriente.',
  'club-alpino-chipinque': 'A sports and social club in the mountains of Chipinque and Valle de San Ángel.',
  'parque-los-olivos': 'On Av. Jerónimo Siller next to Nuestra Señora Reina de los Ángeles church.',
  'parque-el-caido': 'A neighborhood park on Av. Alfonso Reyes in Zone 5.',
  'hotel-chipinque': 'A mountain hotel on the Chipinque plateau overlooking San Pedro.',
  'tunel-loma-larga': 'A road tunnel connecting Valle Oriente with Monterrey.',
  'palacio-de-hierro': 'A shopping center on Av. José Vasconcelos and Av. Gómez Morín.',
  'parque-el-capitan': 'A linear park with a lake and family areas in Fuentes del Valle.',
  'puente-atirantado': 'A cable-stayed bridge across the Río Santa Catarina by Humberto Lobo.',
  'parque-bosques': 'A wooded park with courts, an amphitheater and walking paths in Bosques del Valle.',
  'plaza-juarez-casco': 'The historic center of San Pedro Garza García.',
  'parque-clouthier': 'A linear park for sports and recreation in San Pedro Poniente.',
  'udem-campus': 'The university campus includes CRGS, Estoa, Rectoría and Biblioteca Central.',
  'consulado-eeuu': 'Consular offices on Prolongación Alfonso Reyes in Valle Poniente.',
};

export function ZoneExplorerPanel({ focus, onFocusCity, open, onToggle, onTower, onLandmark, lang, onOpenQuiz, onStartReveal }: PanelProps) {
  const es = lang === 'es';
  const copy = landingT(lang);
  const [listing, setListing] = useState(!focus);
  // A quiz result can refocus the current zone while its details are collapsed.
  useEffect(() => {
    if (focus && !focus.avenue && !focus.landmark) {
      setListing(false);
    }
  }, [focus]);
  const zone = focus?.zone;
  const landmark = focus?.landmark;
  const crossing = focus?.crossing;
  const highlights = !zone ? [] : es ? zone.highlights :
    englishHighlights[zone.zone] ?? zone.highlights.map(text => text.replace(' y ', ' and '));
  const localLandmarks = landmarks.filter(l => l.zone === zone?.zone);
  const showList = listing || !zone;
  const selectedZone = zone && !showList ? zone : null;
  const title = selectedZone
    ? `${copy.zone} ${selectedZone.zone} · ${selectedZone.shortName.split(' / ')[0]}`
    : `${es ? 'Zonas' : 'Zones'} (${zones.length})`;
  const quizLink = (
    <button type="button" className="zone-quiz-link" aria-haspopup="dialog" onClick={onOpenQuiz}>
      {copy.openQuiz} <ChevronRight size={18} />
    </button>
  );

  return (
    <aside className="zone-panel" aria-label={es ? 'Explorar San Pedro' : 'Explore San Pedro'} data-open={open}>
      <button type="button" className="zone-panel-toggle" id="zone-toggle" aria-expanded={open}
        aria-controls="zone-panel-content" onClick={onToggle} title={title} aria-label={title}>
        <Map size={19} aria-hidden="true" />
        <span className={selectedZone ? 'zone-full-title' : undefined}>{title}</span>
        {selectedZone && <span className="zone-number">{copy.zone} {selectedZone.zone}</span>}
        {open ? <X size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
      </button>
      <div id="zone-panel-content" hidden={!open}>
        {showList ? (
          <ol>
            {zones.map(z => (
              <li key={z.zone}>
                <button type="button" aria-pressed={zone === z} onClick={() => {
                  setListing(false);
                  onFocusCity({ zone: z });
                }}>
                  <b style={{ backgroundColor: z.fillColor, borderColor: z.borderColor, color: '#F7F3EC' }}>{z.zone}</b>{z.shortName}
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <div className="zone-detail">
            <button type="button" className="zone-back" onClick={() => setListing(true)}>
              <ChevronLeft size={16} /> {es ? 'Todas las zonas' : 'All zones'}
            </button>
            <h2><small>{copy.zone} {String(zone.zone).padStart(2, '0')}</small>{zone.name}</h2>
            <ShareZone zone={zone} lang={lang} />
            {onStartReveal && (
              <div className="zone-reveal-launch">
                <button
                  type="button"
                  className="zone-reveal-start-btn"
                  onClick={() => onStartReveal(zone, -1)}
                >
                  <Play size={16} aria-hidden="true" />
                  <span>{es ? 'Presentar zona paso a paso' : 'Step-by-step zone presentation'}</span>
                </button>
                <p className="zone-reveal-launch-hint">
                  {es
                    ? 'Cada calle aparece junto con su letrero en orden del guion, y al final los datos de la zona.'
                    : 'Each street appears together with its label in script order, followed by the zone talking points.'}
                </p>
              </div>
            )}
            {crossing && (
              <article>
                <h3>{crossing.name}</h3>
                <p><strong>{es ? crossing.streetsLabel : crossing.streetsLabelEn}</strong></p>
                <p>{es ? crossing.noteEs : crossing.noteEn}</p>
                <button type="button" onClick={() => onFocusCity({ zone })}>{es ? 'Volver a la zona' : 'Back to zone'}</button>
              </article>
            )}
            {landmark && (
              <article>
                <h3>{landmark.name}</h3>
                <p>{es ? landmark.note : englishLandmarks[landmark.id]}</p>
                <button type="button" onClick={() => onFocusCity({ zone })}>{es ? 'Volver a la zona' : 'Back to zone'}</button>
              </article>
            )}
            {zone.zone === 3 && (
              <section>
                <h3>{es ? 'Propiedades en la zona' : 'Properties in this zone'}</h3>
                {Object.values(HERO_TOWERS).map(({ id, name }) => (
                  <button type="button" key={id} onClick={() => onTower(id)}>{name}<ArrowUpRight size={17} /></button>
                ))}
              </section>
            )}
            {!zone.summary.includes('pendiente') && <p>{es ? zone.summary : englishSummaries[zone.zone]}</p>}
            <ul>{highlights.map(item => <li key={item}>{item}</li>)}</ul>
            <section>
              <h3>{es ? 'Calles principales' : 'Main streets'}</h3>
              {zoneAvenues(zone).map(({ avenue, label }) => (
                <button type="button" key={avenue.number} aria-pressed={focus?.avenue === avenue}
                  onClick={() => onFocusCity(focus?.avenue === avenue ? { zone } : { zone, avenue })}>
                  {label}<ChevronRight size={16} />
                </button>
              ))}
            </section>
            {localLandmarks.length > 0 && (
              <section>
                <h3>{es ? 'Colegios y lugares' : 'Schools and places'}</h3>
                {localLandmarks.map(l => (
                  <button type="button" key={l.id} aria-pressed={landmark === l} onClick={() => onLandmark(l)}>
                    {l.name}<ChevronRight size={16} />
                  </button>
                ))}
              </section>
            )}
            {(() => {
              const slots = getZoneTalkingPoints(zone.zone);
              const { verified, total } = countVerifiedTalkingPoints(zone.zone);
              const streetCount = getZoneStreetSequence(zone).length;
              return (
                <section className="zone-talking-points-section" aria-label={es ? 'Datos de la zona por verificar' : 'Zone talking points pending verification'}>
                  <div className="zone-tp-head">
                    <h3>{es ? 'Datos de la zona' : 'Zone talking points'}</h3>
                    <span className="zone-tp-count">
                      <ClipboardCheck size={14} aria-hidden="true" />
                      {verified === total
                        ? (es ? 'Verificados' : 'Verified')
                        : (es ? `Por verificar (${verified}/${total})` : `Pending (${verified}/${total})`)}
                    </span>
                  </div>
                  <p className="zone-tp-note">
                    {es
                      ? 'Se completan únicamente con datos confirmados por Caty Erhard.'
                      : 'Filled only with facts verified by Caty Erhard.'}
                  </p>
                  <ul className="zone-tp-list">
                    {TALKING_POINT_CATEGORIES.map((category) => {
                      const slot = slots[category.id];
                      const isVerified = slot.status === 'verified' && slot.items.length > 0;
                      return (
                        <li key={category.id} data-status={slot.status}>
                          <strong>{es ? category.labelEs : category.labelEn}</strong>
                          <span>
                            {isVerified
                              ? slot.items.join(' · ')
                              : (es ? 'Por verificar con Caty' : 'Pending Caty verification')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {onStartReveal && (
                    <button
                      type="button"
                      className="zone-tp-open-btn"
                      onClick={() => onStartReveal(zone, streetCount)}
                    >
                      {es ? 'Abrir tarjetas de datos de la zona' : 'Open zone talking-point cards'}
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  )}
                </section>
              );
            })()}
          </div>
        )}
        <footer>{quizLink}{mapCredit(lang)}</footer>
      </div>
    </aside>
  );
}
