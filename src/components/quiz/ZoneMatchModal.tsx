import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Map, X } from 'lucide-react';
import { LISTINGS } from '../../data/listings';
import { listings } from '../../data/ametriaSanPedroListings.json';
import { cityCredit, Zone, zones } from '../../data/sanPedroZones';

const intents = ['Comprar casa', 'Comprar departamento', 'Rentar', 'Vender mi propiedad', 'Explorar zonas e inversión'] as const;
type Intent = typeof intents[number];
const timelines = ['Buscando en los próximos 3 meses', 'Planeando para este año', 'Solo explorando San Pedro'];
const situations = ['Casa o departamento propio', 'Herencia o copropietarios', 'Solo quiero conocer opciones con calma'];

// Each pair is ordered by fit for the visitor's daily routine and property type.
const lifestyles = [
  { label: 'Caminable y moderno', house: [7, 10], apartment: [3, 6], rent: [6, 3] },
  { label: 'Montaña y tranquilidad', house: [4, 11], apartment: [5, 2], rent: [4, 11] },
  { label: 'Familiar cerca de colegios', house: [10, 7], apartment: [2, 1], rent: [8, 6] },
  { label: 'Conectividad y plusvalía', house: [7, 12], apartment: [1, 3], rent: [1, 3] },
];

function recommend(intent: Intent, lifestyle: typeof lifestyles[number], sellerZone: Zone) {
  if (intent === 'Vender mi propiedad') {
    const [x, , z] = sellerZone.centerWorld3D;
    const distance = (zone: Zone) => Math.hypot(zone.centerWorld3D[0] - x, zone.centerWorld3D[2] - z);
    const nearby = zones.filter(zone => zone !== sellerZone).sort((a, b) => distance(a) - distance(b));
    return [sellerZone, nearby[0]];
  }
  const key = intent === 'Comprar casa' ? 'house' : intent === 'Rentar' ? 'rent' : 'apartment';
  return lifestyle[key].map(id => zones.find(zone => zone.zone === id)!);
}

function matchCount(zone: Zone, intent: Intent) {
  const apartments = intent === 'Comprar departamento';
  const houses = intent === 'Comprar casa';
  const renting = intent === 'Rentar';
  const count = listings.filter(item => {
    if (item.zoneId !== zone.zone) return false;
    if (renting) return item.operation === 'rent';
    if (houses) return item.operation === 'sale' && item.propertyType === 'Casa';
    if (apartments) return item.operation === 'sale' && ['Departamento', 'Penthouse'].includes(item.propertyType);
    return true;
  }).length;
  // Both Arboleda and Punto Central belong to zone 3 in Caty's classification.
  if (zone.zone !== 3 || houses) return count;
  return count + LISTINGS.filter(unit => renting ? unit.operation === 'rent' : !apartments || unit.operation === 'sale').length;
}

const PROFILE_KEY = 'caty_lead_profile_v1';
const UNLOCK_KEY = 'caty_quiz_unlocked_v1';
const webhook = import.meta.env.VITE_LEAD_WEBHOOK_URL?.trim();

export function isMapUnlocked() {
  try {
    return localStorage.getItem(UNLOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function loadContact() {
  const empty = { name: '', email: '', phone: '' };
  try {
    const lead = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null');
    return {
      name: typeof lead?.name === 'string' ? lead.name : '',
      email: typeof lead?.email === 'string' ? lead.email : '',
      phone: typeof lead?.phone === 'string' ? lead.phone : '',
    };
  } catch {
    return empty;
  }
}

interface QuizProps {
  gateMode?: boolean;
  mapReady?: boolean;
  onClose: () => void;
  onViewZone: (zone: Zone, name: string) => void;
}

const field = 'mt-1 block w-full rounded-lg border border-[#E6D9C6] bg-[#F7F3EC] px-3 py-2.5 font-normal text-base outline-[#1F2A44]';

export function ZoneMatchModal({ gateMode = false, mapReady = false, onClose, onViewZone }: QuizProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(1);
  const [intent, setIntent] = useState<Intent>(intents[0]);
  const [lifestyle, setLifestyle] = useState(lifestyles[0]);
  const [sellerZone, setSellerZone] = useState<Zone>();
  const [situation, setSituation] = useState('');
  const [interested, setInterested] = useState(false);
  const [timeline, setTimeline] = useState('');
  const [contact, setContact] = useState(loadContact);
  const seller = intent === 'Vender mi propiedad';
  const [primary, alternative] = recommend(intent, lifestyle, sellerZone ?? zones[0]);
  const count = matchCount(primary, intent);
  const heading = [
    '¿Qué te trae hoy a San Pedro?',
    seller ? 'Cuéntame de tu propiedad' : '¿Qué ambiente va mejor contigo?',
    '¿En qué momento estás?',
    'Tu recomendación + acceso al Mapa 3D',
  ][step - 1];

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [step]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = contact.name.trim();
    if (!name) return;
    const body = JSON.stringify({
      name, email: contact.email.trim(), phone: contact.phone.trim(), intent,
      lifestyle: seller ? situation : lifestyle.label, timeline,
      recommendedZone: primary.zone, wants3DHome: seller && interested,
      savedAt: new Date().toISOString(),
    });
    try {
      localStorage.setItem(PROFILE_KEY, body);
      localStorage.setItem(UNLOCK_KEY, '1');
    } catch {
      // Private browsing may only allow an in-memory unlock.
    }
    if (webhook) {
      void fetch(webhook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
      }).catch(() => {});
    }
    onViewZone(primary, name);
  }

  function choices<T,>(options: readonly T[], label: (value: T) => string, choose: (value: T) => void) {
    return (
      <div className="quiz-choices">
        {options.map(option => (
          <button type="button" key={label(option)} style={{ borderRadius: 32 }}
            onClick={() => { choose(option); setStep(step + 1); }}>
            {label(option)} <ChevronRight size={20} aria-hidden="true" />
          </button>
        ))}
      </div>
    );
  }

  return (
    <dialog ref={dialog} className="zone-quiz" lang="es-MX" aria-labelledby="quiz-heading" onCancel={onClose}>
      <header className="z-10">
        {step > 1 && <button type="button" onClick={() => setStep(step - 1)} aria-label="Volver al paso anterior"><ArrowLeft /></button>}
        <span>Paso {step} de 4</span>
        {gateMode && (
          <span role="status" className="hidden items-center gap-2 text-xs font-medium md:flex">
            <i className={`size-2 rounded-full ${mapReady ? 'bg-teal-700' : 'bg-[#E6D9C6]'}`} />
            {mapReady ? 'Mapa 3D listo' : 'Preparando tu Mapa 3D en segundo plano…'}
          </span>
        )}
        <button type="button" onClick={onClose} aria-label="Cerrar"><X /></button>
      </header>
      {gateMode && <p className="mt-5 text-sm font-semibold text-[#1F2A44]">Personaliza tu Mapa 3D de San Pedro</p>}
      <h2 id="quiz-heading" ref={title} tabIndex={-1}>{heading}</h2>
      {step === 1 && choices(intents, value => value, setIntent)}
      {step === 2 && !seller && choices(lifestyles, value => value.label, setLifestyle)}
      {step === 2 && seller && (
        <form onSubmit={event => { event.preventDefault(); setStep(3); }}>
          <label>¿En qué zona está la propiedad?
            <select required value={sellerZone?.zone ?? ''} onChange={e => setSellerZone(zones.find(z => z.zone === Number(e.target.value)))}>
              <option value="">Elige tu zona</option>
              {zones.map(z => <option key={z.zone} value={z.zone}>{z.zone} · {z.shortName}</option>)}
            </select>
          </label>
          <label>¿Cuál es tu situación?
            <select required value={situation} onChange={e => setSituation(e.target.value)}>
              <option value="">Elige una opción</option>
              {situations.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[#1F2A44]"
                checked={interested} onChange={e => setInterested(e.target.checked)} />
              Me interesa mostrar mi casa en 3D (opcional)
            </span>
          </label>
          <p className="mt-2 text-sm">Solo se mostrará a compradores calificados si firmas una autorización de privacidad. Marcar esta casilla no autoriza la publicación.</p>
          <div className="quiz-actions"><button type="submit">Continuar <ChevronRight size={18} /></button></div>
        </form>
      )}
      {step === 3 && choices(timelines, value => value, setTimeline)}
      {step === 4 && (
        <form onSubmit={submit}>
          <section className="rounded-xl bg-[#E6D9C6]/55 p-4 text-[#1F2A44]">
            <strong>Zona {primary.zone} · {primary.shortName}</strong>
            <p className="my-1 text-sm">{count === 1 ? '1 propiedad' : `${count} propiedades`} de AMETRÍA en esta zona para tu búsqueda</p>
            <p className="text-sm">También puedes explorar la zona {alternative.zone} · {alternative.shortName}</p>
          </section>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <label>Nombre
              <input className={field} name="name" autoComplete="name" type="text" required pattern=".*\S.*"
                value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} />
            </label>
            <label>Correo electrónico
              <input className={field} name="email" autoComplete="email" type="email" required pattern=".+@.+\..+"
                title="Escribe un correo completo, por ejemplo, nombre@correo.mx"
                value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })} />
            </label>
          </div>
          <p className="mt-2 text-sm">Recibirás la guía de las 15 zonas y oportunidades relevantes de Caty Erhard. Cero spam.</p>
          <label>WhatsApp (opcional)
            <input className={field} name="phone" autoComplete="tel" type="tel"
              value={contact.phone} onChange={e => setContact({ ...contact, phone: e.target.value })} />
          </label>
          <div className="quiz-actions"><button type="submit"><Map size={20} /> Entrar a mi zona en el Mapa 3D</button></div>
          <p className="quiz-mobile-note">En tu celular verás la ficha de la zona. El mapa 3D se abre en computadora.</p>
        </form>
      )}
      {((seller && step === 2) || step === 4) && <footer>{cityCredit}</footer>}
    </dialog>
  );
}
