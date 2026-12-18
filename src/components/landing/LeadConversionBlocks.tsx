import { useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, MessageCircle, Plus } from 'lucide-react';
import { CATY_CONTACT, HERO_TOWERS, LISTINGS, type Language } from '../../data/listings';
import { landingT } from '../../data/i18n';
import { landmarks, zoneAvenues, zones, type Landmark, type Zone } from '../../data/sanPedroZones';
import catalog from '../../data/ametriaSanPedroListings.json';

type Localized = { lang: Language };
export const whatsapp = (message: string) =>
  `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(message)}`;

// Houses already appear in the agency feed. Towers belong to the zone of their mapped complex.
const inventory = new Map<string, number | undefined>(catalog.listings.map(item => [item.ebId || item.id, item.zoneId]));
for (const unit of LISTINGS) {
  const complex = HERO_TOWERS[unit.towerId].complex;
  const place = landmarks.find(item => item.name === complex);
  const id = unit.ebId || unit.id;
  if (!inventory.has(id)) inventory.set(id, place?.zone);
}
export const propertyCount = inventory.size;
const schools = landmarks.filter(place => place.id.startsWith('colegio-'));
const campusName = (name: string) => name
  .replace('American School Foundation of Monterrey (ASFM)', 'ASFM')
  .replace(/^American Institute of Monterrey \((AIM .+)\)$/, '$1')
  .replace(/ \(Campus (.+)\)$/, ' · $1');

export type Comparison = [number, number];
const presets: { pair: Comparison; title: string }[] = [
  { pair: [1, 3], title: 'Valle Oriente vs. Arboleda' },
  { pair: [2, 4], title: 'Campestre vs. Chipinque' },
  { pair: [7, 13], title: 'Del Valle vs. Valle Poniente' },
];
const zoneFor = (id: number) => zones.find(zone => zone.zone === id)!;
const comparisonMessage = (pair: Comparison, lang: Language) => {
  const [a, b] = pair.map(id => zoneFor(id).shortName);
  return lang === 'es'
    ? `Hola Caty, estoy entre ${a} y ${b}. ¿Me ayudas a comparar las dos zonas y ver qué propiedades hay?`
    : `Hi Caty, I’m considering ${a} and ${b}. Could we compare the two areas and see what’s available?`;
};

const profiles: Record<number, string> = {
  1: 'The eastern gateway to San Pedro has homes on compact lots, gated communities and apartments near hospitals, schools, offices, shopping centers and Parque Rufino Tamayo.',
  2: 'A wooded area at the foot of the mountain around Club Campestre de Monterrey. It includes San Patricio, Antiguo Camino San Agustín, Colorines, San Agustín Campestre, Jardines de San Agustín, Las Calzadas and El Renacimiento.',
  3: 'A walkable area between Vasconcelos, Alfonso Reyes, Roberto Garza Sada, Ricardo Margáin and Gómez Morín. It includes Arboleda, Punto Central, Montebello and gated communities in Vereda Alta.',
  5: 'Parque Los Olivos on Jerónimo Siller, next to Nuestra Señora Reina de los Ángeles, and Parque El Caído on Alfonso Reyes.',
};

function profile(zone: Zone, lang: Language) {
  // Several summaries still carry production notes. Use the published map highlights there.
  if (lang === 'en') return profiles[zone.zone] ?? zone.highlights.join(' · ').replaceAll(' y ', ' and ');
  return zone.summary.includes('pendiente') ? zone.highlights.join(' · ') : zone.summary;
}

function ZoneOptions({ lang, except }: Localized & { except?: number }) {
  return zones.map(zone => (
    <option key={zone.zone} value={zone.zone} disabled={except === zone.zone}>
      {landingT(lang).zone} {zone.zone} · {zone.shortName}
    </option>
  ));
}

function ZoneFacts({ zone, lang, onZone }: Localized & { zone: Zone; onZone: (zone: Zone) => void }) {
  const es = lang === 'es';
  const places = landmarks.filter(place => place.zone === zone.zone)
    .sort((a, b) => Number(schools.includes(b)) - Number(schools.includes(a)));
  const count = [...inventory.values()].filter(id => id === zone.zone).length;
  const placeList = (items: Landmark[]) => items.map(place => campusName(place.name)).join(' · ');
  return (
    <article className="lead-facts" aria-label={zone.shortName}>
      <div><strong className="lead-area">{zone.shortName}</strong><h4>{es ? 'Perfil de la zona' : 'Area profile'}</h4>{profile(zone, lang)}</div>
      <div><h4>{es ? 'Calles principales' : 'Main streets'}</h4>
        {zoneAvenues(zone).slice(0, 4).map(({ label }) => label).join(' · ')}
      </div>
      <div><h4>{es ? 'Colegios y lugares cercanos' : 'Nearby schools and places'}</h4>
        {placeList(places.slice(0, 3)) || (es ? 'Sin lugares marcados en el mapa.' : 'No places marked on the map.')}
        {places.length > 3 && <details>
          <summary>{es ? 'Ver más' : 'Show more'} ({places.length - 3})</summary>
          {placeList(places.slice(3))}
        </details>}
      </div>
      <div className="lead-count"><strong>{count}</strong>{es ? 'Propiedades activas aquí' : 'Active listings here'}</div>
      <button type="button" aria-label={`${es ? 'Ver en Mapa 3D' : 'View on 3D Map'} · ${zone.shortName}`} onClick={() => onZone(zone)}>
        {es ? 'Ver en Mapa 3D' : 'View on 3D Map'}<ArrowUpRight />
      </button>
    </article>
  );
}

interface ZoneToolsProps extends Localized {
  comparison?: Comparison;
  onCompare: (pair: Comparison) => void;
  onJumpToSchool: (school: Landmark) => void;
  onZone: (zone: Zone) => void;
}

export function ZoneTools({ lang, comparison = presets[0].pair, onCompare, onJumpToSchool, onZone }: ZoneToolsProps) {
  const es = lang === 'es';
  const copy = landingT(lang);
  return (
    <div className="lead-tools">
      <div className="lead-schools">
        <h3>{es ? '¿Buscas cerca de un colegio?' : 'Looking near a school?'}</h3>
        <p>{es ? 'Elige un plantel para verlo en el Mapa 3D.' : 'Pick a campus to see it on the 3D Map.'}</p>
        <div className="lead-pills">
          {schools.map(school => <button type="button" key={school.id} title={school.name}
            onClick={() => onJumpToSchool(school)}>{campusName(school.name)}<ArrowUpRight /></button>)}
        </div>
      </div>
      <div className="lead-compare">
        <h3>{es ? 'Compara 2 zonas de San Pedro' : 'Compare 2 areas in San Pedro'}</h3>
        <div className="lead-pills">
          {presets.map(({ pair, title }) => <button type="button" key={title}
            aria-pressed={pair.every((id, i) => id === comparison[i])}
            onClick={() => onCompare(pair)}>{title}</button>)}
        </div>
        <div className="lead-pair">
          {comparison.map((id, i) => (
            <label key={i}>{copy.zone} {i === 0 ? 'A' : 'B'}
              <select value={id} onChange={event => {
                const next: Comparison = [...comparison];
                next[i] = Number(event.target.value);
                onCompare(next);
              }}>
                <ZoneOptions lang={lang} except={comparison[1 - i]} />
              </select>
            </label>
          ))}
        </div>
        <div className="lead-pair" aria-live="polite">
          {comparison.map(id => <ZoneFacts key={id} zone={zoneFor(id)} lang={lang} onZone={onZone} />)}
        </div>
        <a className="landing-btn" href={whatsapp(comparisonMessage(comparison, lang))} target="_blank" rel="noreferrer">
          {es ? 'Platicar con Caty sobre ' : 'Talk to Caty about '}
          {comparison.map(id => zoneFor(id).shortName).join(' vs. ')}<ArrowRight />
        </a>
        <small>Caty Erhard · {copy.advisor} · {copy.credit}</small>
      </div>
    </div>
  );
}

export function FloatingChat({ lang, count, comparison }: Localized & { count: number; comparison?: Comparison }) {
  const copy = landingT(lang);
  const message = count
    ? lang === 'es'
      ? `Hola Caty, guardé ${count === 1 ? 'una propiedad' : count + ' propiedades'}. ¿Podemos revisar disponibilidad y agendar una visita?`
      : `Hi Caty, I saved ${count === 1 ? 'one property' : count + ' properties'}. Could we check availability and arrange a viewing?`
    : comparison ? comparisonMessage(comparison, lang) : copy.whatsappPrefill;
  return <a className="lead-chat" href={whatsapp(message)} target="_blank" rel="noreferrer">
    <MessageCircle />{copy.navChat}
  </a>;
}

type Choice = { es: string; en: string };

function Choices({ lang, label, options, value, onChange }: Localized & {
  label: string; options: Choice[]; value: number; onChange: (value: number) => void;
}) {
  return <fieldset>
    <legend>{label}</legend>
    <div className="lead-pills">
      {options.map((option, i) => <button key={option.es} type="button" aria-pressed={i === value}
        onClick={() => onChange(i)}>{option[lang]}</button>)}
    </div>
  </fieldset>;
}

function NameField({ lang, value, onChange }: Localized & { value: string; onChange: (value: string) => void }) {
  return <label>{lang === 'es' ? 'Tu nombre' : 'Your name'}
    <input autoComplete="name" required pattern=".*\S.*" maxLength={90} value={value}
      onChange={event => onChange(event.target.value)} />
  </label>;
}

function DraftNotice({ lang, message }: Localized & { message: string }) {
  const es = lang === 'es';
  return <div className="lead-notice" role="status">
    <Check />
    <div>
      {es ? 'Tu mensaje está listo. Envíalo en WhatsApp para que me llegue.' :
        'Your message is ready. Tap send in WhatsApp so I receive it.'}
      <div>
        <a href={whatsapp(message)} target="_blank" rel="noreferrer">{es ? 'Abrir WhatsApp' : 'Open WhatsApp'}</a>
        <a href={`mailto:${CATY_CONTACT.email}?body=${encodeURIComponent(message)}`}>{CATY_CONTACT.email}</a>
      </div>
    </div>
  </div>;
}

const areas = ['Valle Oriente', 'Campestre', 'Arboleda', 'Chipinque', 'Del Valle', 'Casco', 'Valle Poniente'];
const interests = [
  { es: 'Comprar casa', en: 'Buy a house' }, { es: 'Comprar depa', en: 'Buy an apartment' },
  { es: 'Terreno', en: 'Land' }, { es: 'Renta', en: 'Rent' },
];

export function BuyerAlerts({ lang }: Localized) {
  const es = lang === 'es';
  const [selected, setSelected] = useState<number[]>([]);
  const [interest, setInterest] = useState(0);
  const [name, setName] = useState('');
  const [ready, setReady] = useState(false);
  const options = [...areas, es ? 'Otra zona' : 'Another area'];
  const location = selected.map(i => options[i]).join(', ');
  const message = es
    ? `Hola Caty, soy ${name.trim()}. ¿Me avisas si surge algo antes de que se publique en portales?\nZonas de interés: ${location}\nBusco: ${interests[interest].es}`
    : `Hi Caty, I’m ${name.trim()}. Could you let me know about properties before they’re listed publicly?\nAreas: ${location}\nInterest: ${interests[interest].en}`;
  return <section className="landing-section landing-split lead-alerts">
    <div>
      <p className="landing-kicker">{es ? 'Avisos por WhatsApp' : 'WhatsApp alerts'}</p>
      <h2>{es ? 'Propiedades que no se publican en portales' : 'Properties you won’t see on listing sites'}</h2>
      <p>{es ? 'En San Pedro, muchas operaciones se cierran de forma discreta antes de salir a portales. Déjame tus zonas de interés para avisarte cuando surja algo a tu medida.' :
        'In San Pedro, some sales close privately before a property is listed. Tell me which areas interest you and I’ll let you know when something fits.'}</p>
    </div>
    <form className="lead-form" onSubmit={event => {
      event.preventDefault();
      if (!selected.length) return;
      window.open(whatsapp(message), '_blank', 'noopener,noreferrer');
      setReady(true);
    }}>
      <fieldset>
        <legend>{es ? 'Elige una o más zonas' : 'Choose one or more areas'}</legend>
        <div className="lead-pills">
          {options.map((option, i) => <button type="button" key={i} aria-pressed={selected.includes(i)}
            onClick={() => {
              setReady(false);
              setSelected(selected.includes(i) ? selected.filter(id => id !== i) : [...selected, i]);
            }}>{option}</button>)}
        </div>
      </fieldset>
      <Choices lang={lang} label={es ? '¿Qué buscas?' : 'What are you looking for?'} options={interests}
        value={interest} onChange={i => { setReady(false); setInterest(i); }} />
      <div className="lead-request">
        <NameField lang={lang} value={name} onChange={value => { setReady(false); setName(value); }} />
        <button className="landing-btn" disabled={!selected.length}>
          {es ? 'Recibir avisos por WhatsApp' : 'Get WhatsApp alerts'}<ArrowRight />
        </button>
      </div>
      {ready && <DraftNotice lang={lang} message={message} />}
    </form>
  </section>;
}

const propertyTypes = [
  { es: 'Casa', en: 'House' }, { es: 'Departamento', en: 'Apartment' }, { es: 'Terreno', en: 'Land' },
];
const timelines = [
  { es: 'En los próximos 3 meses', en: 'Within 3 months' },
  { es: 'En 3 a 6 meses', en: 'In 3 to 6 months' },
  { es: 'Solo quiero conocer el valor actual', en: 'I just want to know the current value' },
];
const privacyOptions = [
  { es: 'Venta discreta sin publicar dirección', en: 'Private sale without publishing the address' },
  { es: 'Publicación completa con recorrido 3D opcional', en: 'Full listing with an optional 3D tour' },
];

function SellerForm({ lang }: Localized) {
  const es = lang === 'es';
  const [step, setStep] = useState(1);
  const [zone, setZone] = useState('');
  const [type, setType] = useState(0);
  const [timeline, setTimeline] = useState(2);
  const [privacy, setPrivacy] = useState(0);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const answers = {
    zoneId: Number(zone), propertyType: propertyTypes[type][lang], timeline: timelines[timeline][lang],
    privacy: privacyOptions[privacy][lang], name: name.trim(), contact: contact.trim(),
  };
  const message = [
    es ? `Hola Caty, soy ${answers.name}. Me gustaría pedirte una opinión de valor y una estrategia de venta.`
      : `Hi Caty, I’m ${answers.name}. Could we discuss my property’s value and a sales strategy?`,
    `${landingT(lang).zone} ${zone} · ${zone && zoneFor(Number(zone)).shortName}`,
    `${es ? 'Tipo' : 'Type'}: ${answers.propertyType}`,
    `${es ? 'Plazo' : 'Timeline'}: ${answers.timeline}`,
    `${es ? 'Privacidad' : 'Privacy'}: ${answers.privacy}`,
    answers.contact && `${es ? 'Contacto' : 'Contact'}: ${answers.contact}`,
  ].filter(Boolean).join('\n');

  function goTo(next: number) {
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (step < 3) return goTo(step + 1);
    try {
      localStorage.setItem('ce.sellerLead.v1', JSON.stringify({ ...answers, lang, createdAt: new Date().toISOString() }));
    } catch {
      // Private browsing can disable storage. The draft still works.
    }
    window.open(whatsapp(message), '_blank', 'noopener,noreferrer');
    goTo(4);
  }

  return <form className="lead-form lead-seller-card" onSubmit={submit}>
    <h3 ref={heading} tabIndex={-1}>{es ? 'Solicita una opinión de valor y estrategia' : 'Request a valuation and sales strategy'}</h3>
    {step <= 3 && <div className="lead-progress" role="status">
      {es ? `Paso ${step} de 3` : `Step ${step} of 3`}
      {[1, 2, 3].map(n => <span key={n} data-active={n <= step} />)}
    </div>}
    {step === 1 && <>
      <label>{es ? 'Zona de tu propiedad' : 'Property area'}
        <select required value={zone} onChange={event => setZone(event.target.value)}>
          <option disabled value="">{es ? 'Elige una zona' : 'Choose an area'}</option>
          <ZoneOptions lang={lang} />
        </select>
      </label>
      <Choices lang={lang} label={es ? 'Tipo' : 'Property type'} options={propertyTypes} value={type} onChange={setType} />
    </>}
    {step === 2 && <>
      <Choices lang={lang} label={es ? '¿Cuándo piensas vender?' : 'When would you like to sell?'}
        options={timelines} value={timeline} onChange={setTimeline} />
      <Choices lang={lang} label={es ? 'Privacidad' : 'Privacy'} options={privacyOptions} value={privacy} onChange={setPrivacy} />
    </>}
    {step === 3 && <>
      <NameField lang={lang} value={name} onChange={setName} />
      <label>{es ? 'Correo o teléfono (opcional)' : 'Email or phone (optional)'}
        <input value={contact} maxLength={160} onChange={event => setContact(event.target.value)}
          pattern={String.raw`[^\s@]+@[^\s@]+\.[^\s@]+|\+?(?:[\s\(\)\.\-]*\d){7,15}`}
          title={es ? 'Escribe un correo o teléfono válido.' : 'Enter a valid email address or phone number.'} />
      </label>
      <small>{es ? 'Se guardará una copia en este dispositivo. Revisa el mensaje en WhatsApp antes de enviarlo.' :
        'A copy will be saved on this device. Review the message in WhatsApp before sending.'}</small>
    </>}
    {step === 4 && <DraftNotice lang={lang} message={message} />}
    <div className="lead-actions">
      {step > 1 && <button type="button" className="landing-text-link" onClick={() => goTo(step - 1)}>
        <ArrowLeft />{step === 4 ? (es ? 'Editar' : 'Edit') : (es ? 'Atrás' : 'Back')}
      </button>}
      {step <= 3 && <button type="submit" className="landing-btn">
        {step === 3 ? (es ? 'Enviar por WhatsApp a Caty' : 'Send to Caty via WhatsApp') : (es ? 'Continuar' : 'Continue')}
        <ArrowRight />
      </button>}
    </div>
  </form>;
}

export function SellerStrategy({ lang }: Localized) {
  const es = lang === 'es';
  const steps = es ? [
    ['Criterio real de calle y manzana', 'Casi tres décadas en San Pedro Garza García me ayudan a distinguir lo que un promedio de portal no refleja.'],
    ['Presentación cuidada y Mapa 3D opcional', 'Preparo fotografías y recorridos en video. Tu propiedad aparece en el mapa solo con tu autorización.'],
    ['Negociación directa hasta la firma', landingT(lang).sellerQuote],
  ] : [
    ['A closer look at your block', 'Nearly three decades in San Pedro Garza García help me spot differences that listing averages miss.'],
    ['Thoughtful presentation and an optional 3D Map', 'I prepare photos and video tours. Your property appears on the map only with your permission.'],
    ['Direct negotiation through closing', landingT(lang).sellerQuote],
  ];
  return <section id="vender" className="landing-section landing-split landing-seller">
    <div>
      <h2>{es ? 'Cómo acompaña Caty a propietarios desde los años 90' : 'How Caty has helped sellers since the 1990s'}</h2>
      <ol>{steps.map(([title, text], i) => <li key={title}>
        <span aria-hidden="true">0{i + 1}</span><div><h3>{title}</h3><p>{text}</p></div>
      </li>)}</ol>
    </div>
    <SellerForm lang={lang} />
  </section>;
}

export function CommonQuestions({ lang }: Localized) {
  const es = lang === 'es';
  const questions = es ? [
    ['¿Manejas propiedades en San Pedro que no aparecen en portales públicos?',
      'Sí. Dime en qué zonas buscas, qué tipo de propiedad te interesa y tu presupuesto. Te aviso si tengo una opción que coincida y permiso para compartirla.'],
    ['Si quiero vender mi casa con discreción, ¿se publica mi dirección en el Mapa 3D?',
      'No. Tú decides si tu propiedad aparece en el mapa. Podemos manejar la venta sin publicar tu dirección y acordar qué mostrar antes de una visita.'],
    ['Me mudo a Monterrey desde otra ciudad, ¿cómo me ayudas a elegir zona y colegio?',
      'Partimos de los colegios que estás considerando y de tus recorridos diarios. En el Mapa 3D vemos los accesos y las casas y depas cercanos para decidir qué zonas visitar.'],
    ['¿Por qué divides San Pedro en 15 zonas si el municipio tiene 6 sectores oficiales?',
      'El municipio reconoce 6 sectores (K1–K6). Organicé mi guía en 15 zonas y 38 calles para comparar colonias, accesos y lugares que forman parte de tu rutina.'],
    ['¿Cómo se agenda una visita privada o una opinión de valor?',
      'Escríbeme por WhatsApp con la propiedad o zona que te interesa y dos horarios que te acomoden. Si vas a vender, incluye el tipo de propiedad y el plazo que tienes en mente.'],
  ] : [
    ['Do you handle San Pedro properties that aren’t listed publicly?',
      'Yes. Tell me your preferred areas, property type and budget. I’ll let you know if I have a match I’m authorized to share.'],
    ['Will my address appear on the 3D Map if I want a private sale?',
      'No. You decide whether your property appears on the map. We can keep your address private and agree on what to share before a viewing.'],
    ['I’m moving to Monterrey. How can you help me choose an area and a school?',
      'We start with the schools you’re considering and your daily routes. On the 3D Map we look at access roads and nearby homes to decide which areas to visit.'],
    ['Why do you use 15 areas when San Pedro has 6 official sectors?',
      'The municipality recognizes 6 sectors (K1–K6). I organized my guide around 15 areas and 38 streets to help you compare neighborhoods, routes and everyday destinations.'],
    ['How do I arrange a private viewing or request a valuation?',
      'Send me the property or area and two convenient times on WhatsApp. If you’re selling, please include the property type and the timing you have in mind.'],
  ];
  return <section className="landing-section lead-faq">
    <h2>{es ? 'Preguntas frecuentes' : 'Frequently asked questions'}</h2>
    <div>{questions.map(([question, answer], i) => <details key={i}>
      <summary>{question}<Plus /></summary><p>{answer}</p>
    </details>)}</div>
  </section>;
}
