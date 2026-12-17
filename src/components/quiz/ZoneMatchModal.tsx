import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Map, X } from 'lucide-react';
import { Language, LISTINGS } from '../../data/listings';
import { listings } from '../../data/ametriaSanPedroListings.json';
import { mapCredit } from '../hud/ZoneExplorerPanel';
import { Zone, zones } from '../../data/sanPedroZones';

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
const webhook = import.meta.env.VITE_LEAD_WEBHOOK_URL?.trim();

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
  lang: Language;
  onClose: () => void;
  onViewZone: (zone: Zone, name: string) => void;
}

// Keep the saved profile and webhook values in Spanish in either language.
const englishOptions: Record<string, string> = {
  [intents[0]]: 'Buy a house',
  [intents[1]]: 'Buy an apartment',
  [intents[2]]: 'Rent',
  [intents[3]]: 'Sell my property',
  [intents[4]]: 'Explore neighborhoods and investments',
  [lifestyles[0].label]: 'Modern and walkable',
  [lifestyles[1].label]: 'Quiet mountain surroundings',
  [lifestyles[2].label]: 'Family-friendly, near schools',
  [lifestyles[3].label]: 'Easy access and long-term value',
  [timelines[0]]: 'Within the next 3 months',
  [timelines[1]]: 'Later this year',
  [timelines[2]]: 'Just exploring San Pedro',
  [situations[0]]: 'I own the house or apartment',
  [situations[1]]: 'Inheritance or shared ownership',
  [situations[2]]: 'I’m just considering my options',
};

export function ZoneMatchModal({ lang, onClose, onViewZone }: QuizProps) {
  const es = lang === 'es';
  const labelFor = (value: string) => es ? value : englishOptions[value];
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
  const heading = (es ? [
    '¿Qué te trae hoy a San Pedro?',
    seller ? 'Cuéntame de tu propiedad' : '¿Qué ambiente va mejor contigo?',
    '¿En qué momento estás?',
    'Tu zona recomendada',
  ] : [
    'What brings you to San Pedro?',
    seller ? 'Tell me about your property' : 'What surroundings suit you best?',
    'When are you planning to move?',
    'Your recommended zone',
  ])[step - 1];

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
    } catch {
      // The recommendation still works when storage is disabled.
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
          <button type="button" key={label(option)}
            onClick={() => { choose(option); setStep(step + 1); }}>
            {labelFor(label(option))} <ChevronRight size={20} aria-hidden="true" />
          </button>
        ))}
      </div>
    );
  }

  return (
    <dialog ref={dialog} className="zone-quiz" aria-labelledby="quiz-heading" onCancel={onClose}>
      <header className="z-10">
        {step > 1 && <button type="button" onClick={() => setStep(step - 1)} aria-label={es ? 'Volver al paso anterior' : 'Previous step'}><ArrowLeft /></button>}
        <img className="ce-logo" src={import.meta.env.BASE_URL + 'assets/brand/caty-logo-on-light.png'} alt="Caty Erhard" />
        <span>{es ? `Paso ${step} de 4` : `Step ${step} of 4`}</span>
        <button type="button" onClick={onClose} aria-label={es ? 'Cerrar' : 'Close'}><X /></button>
      </header>
      <h2 id="quiz-heading" ref={title} tabIndex={-1}>{heading}</h2>
      {step === 1 && choices(intents, value => value, setIntent)}
      {step === 2 && !seller && choices(lifestyles, value => value.label, setLifestyle)}
      {step === 2 && seller && (
        <form onSubmit={event => { event.preventDefault(); setStep(3); }}>
          <label>{es ? '¿En qué zona está la propiedad?' : 'Where is the property?'}
            <select required value={sellerZone?.zone ?? ''} onChange={e => setSellerZone(zones.find(z => z.zone === Number(e.target.value)))}>
              <option value="">{es ? 'Elige tu zona' : 'Choose a zone'}</option>
              {zones.map(z => <option key={z.zone} value={z.zone}>{z.zone} · {z.shortName}</option>)}
            </select>
          </label>
          <label>{es ? '¿Cuál es tu situación?' : 'What is your situation?'}
            <select required value={situation} onChange={e => setSituation(e.target.value)}>
              <option value="">{es ? 'Elige una opción' : 'Choose an option'}</option>
              {situations.map(value => <option key={value} value={value}>{labelFor(value)}</option>)}
            </select>
          </label>
          <label>
            <span className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0"
                checked={interested} onChange={e => setInterested(e.target.checked)} />
              {es ? 'Me interesa mostrar mi casa en 3D (opcional)' : 'I’m interested in showing my home in 3D (optional)'}
            </span>
          </label>
          <p className="mt-2 text-sm">{es ? 'Solo se mostrará a compradores calificados si firmas una autorización de privacidad. Marcar esta casilla no autoriza la publicación.' : 'Only qualified buyers will see it after you sign a privacy release. Checking this box does not authorize publication.'}</p>
          <div className="quiz-actions"><button type="submit">{es ? 'Continuar' : 'Continue'} <ChevronRight size={18} /></button></div>
        </form>
      )}
      {step === 3 && choices(timelines, value => value, setTimeline)}
      {step === 4 && (
        <form onSubmit={submit}>
          <section className="quiz-result">
            <strong>{es ? 'Zona' : 'Zone'} {primary.zone} · {primary.shortName}</strong>
            <p className="my-1 text-sm">{es
              ? `${count} ${count === 1 ? 'propiedad' : 'propiedades'} de AMETRÍA en esta zona para tu búsqueda`
              : `${count} matching AMETRÍA ${count === 1 ? 'property' : 'properties'} in this zone`}</p>
            <p className="text-sm">{es ? 'También puedes explorar la zona' : 'You can also explore zone'} {alternative.zone} · {alternative.shortName}</p>
          </section>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <label>{es ? 'Nombre' : 'Name'}
              <input name="name" autoComplete="name" type="text" required pattern=".*\S.*"
                value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} />
            </label>
            <label>{es ? 'Correo electrónico' : 'Email'}
              <input name="email" autoComplete="email" type="email" required pattern=".+@.+\..+"
                title={es ? 'Escribe un correo completo, por ejemplo, nombre@correo.mx' : 'Enter a full email address, such as name@example.com'}
                value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })} />
            </label>
          </div>
          <p className="mt-2 text-sm">{es ? 'Recibirás la guía de las 15 zonas y oportunidades relevantes de Caty Erhard. Cero spam.' : 'Caty Erhard will send you the guide to all 15 zones and relevant opportunities. No spam.'}</p>
          <label>{es ? 'WhatsApp (opcional)' : 'WhatsApp (optional)'}
            <input name="phone" autoComplete="tel" type="tel"
              value={contact.phone} onChange={e => setContact({ ...contact, phone: e.target.value })} />
          </label>
          <div className="quiz-actions"><button type="submit"><Map size={20} /> {es ? 'Entrar a mi zona en el Mapa 3D' : 'View my zone on the 3D map'}</button></div>
        </form>
      )}
      {((seller && step === 2) || step === 4) && <footer>{mapCredit(lang)}</footer>}
    </dialog>
  );
}
