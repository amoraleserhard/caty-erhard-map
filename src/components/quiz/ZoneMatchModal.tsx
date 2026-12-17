import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Map, MessageCircle, X } from 'lucide-react';
import { CATY_CONTACT } from '../../data/listings';
import { cityCredit, Zone, zones } from '../../data/sanPedroZones';
import { ZoneFacts } from '../hud/ZoneExplorerPanel';

const goals = [
  'Comprar o rentar un departamento o una casa para vivir',
  'Primera compra o inversión en San Pedro',
  'Vender una propiedad en San Pedro',
] as const;

const homes = [
  { key: 'apartment', label: 'Departamento con parque y amenidades' },
  { key: 'family', label: 'Casa familiar en colonia consolidada o privada' },
  { key: 'starter', label: 'Condominio horizontal o primera casa práctica' },
] as const;

// The daily priority sets the neighborhood shortlist. Each pair is ordered
// [first choice, alternative] for the visitor's preferred type of home.
const priorities = [
  {
    label: 'Caminar a restaurantes, al súper y a la oficina',
    preference: 'Me gustaría poder caminar a restaurantes, al súper y a la oficina.',
    apartment: [3, 6], family: [6, 3], starter: [6, 3],
  },
  {
    label: 'Entorno muy arbolado, privacidad y cercanía al club de golf',
    preference: 'Busco una zona muy arbolada, con privacidad y cerca del club de golf.',
    apartment: [2, 3], family: [2, 4], starter: [2, 1],
  },
  {
    label: 'Acceso práctico a hospitales, colegios, corporativos y centros comerciales',
    preference: 'Me importa tener fácil acceso a hospitales, colegios, corporativos y centros comerciales.',
    apartment: [1, 3], family: [1, 2], starter: [1, 6],
  },
  {
    label: 'Entorno de montaña y tranquilidad',
    preference: 'Busco un lugar tranquilo cerca de la montaña.',
    apartment: [5, 4], family: [4, 5], starter: [5, 4],
  },
] as const;

const situations = [
  { label: 'Casa o departamento propio', detail: 'La propiedad es mía.' },
  { label: 'Herencia o copropietarios', detail: 'Quisiera orientación sobre una herencia o una propiedad compartida.' },
  { label: 'Solo quiero conocer opciones con calma', detail: 'Por ahora solo quiero conocer mis opciones con calma.' },
];

interface QuizProps {
  onClose: () => void;
  onViewZone: (zone: Zone) => void;
}

function ZoneActions({ zone, message, seller = false, onViewZone }: {
  zone?: Zone;
  message?: string;
  seller?: boolean;
  onViewZone: QuizProps['onViewZone'];
}) {
  return (
    <>
      <div className="quiz-actions">
        <button type="button" disabled={!zone} onClick={() => zone && onViewZone(zone)}>
          <Map size={20} aria-hidden="true" />
          {seller ? 'Ver mi zona en el Mapa 3D' : 'Ver Zona en el Mapa 3D'}
        </button>
        <a aria-disabled={!message}
          href={message ? `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(message)}` : undefined}
          target="_blank" rel="noopener noreferrer">
          <MessageCircle size={20} aria-hidden="true" /> Platicar con Caty por WhatsApp
        </a>
      </div>
      <p className="quiz-mobile-note">En tu celular verás la ficha de la zona. El mapa 3D se abre en computadora.</p>
      <div className="quiz-contact">
        <a href={CATY_CONTACT.phoneHref}>{CATY_CONTACT.phoneDisplay.replace(/^\+52 /, '')}</a>
        <a href="mailto:cerhard@ametria.mx">cerhard@ametria.mx</a>
      </div>
    </>
  );
}

const modelInterest = 'Me interesa conocer el modelo 3D con autorización de privacidad';

function SellerQuestions({ onViewZone }: Pick<QuizProps, 'onViewZone'>) {
  const [zone, setZone] = useState<Zone>();
  const [situation, setSituation] = useState('');
  const [interested, setInterested] = useState(false);
  const message = zone && situation
    ? `Hola, Caty. Estoy pensando en vender una propiedad en la zona ${zone.zone} (${zone.shortName}). ${situation} ¿Podríamos platicar sin compromiso? Muchas gracias.`
      + (interested ? `\n${modelInterest}.` : '')
    : undefined;
  return (
    <>
      <blockquote>“Pongo a todos de acuerdo y logro la venta.”</blockquote>
      <label>¿En qué zona está la propiedad?
        <select value={zone?.zone ?? ''} onChange={e => setZone(zones.find(z => z.zone === Number(e.target.value)))}>
          <option value="">Elige tu zona</option>
          {zones.map(z => <option key={z.zone} value={z.zone}>{z.zone} · {z.shortName}</option>)}
        </select>
      </label>
      <label>¿Cuál es tu situación?
        <select value={situation} onChange={e => setSituation(e.target.value)}>
          <option value="">Elige una opción</option>
          {situations.map(s => <option key={s.label} value={s.detail}>{s.label}</option>)}
        </select>
      </label>
      <article className="mt-5 rounded-lg border border-[#E6D9C6] bg-[#F7F3EC] p-4 text-[#2E2A27]">
        <h3 style={{ fontSize: '1.125rem' }}>Modelo 3D de tu propiedad (opcional y con autorización)</h3>
        <p>En el mapa mostramos la arquitectura general de cada zona para cuidar tu privacidad. Si vendes tu casa con Caty y firmas tu autorización de privacidad, podemos integrar un modelo 3D a medida de tu propiedad para compradores calificados.</p>
        <label className="cursor-pointer text-[#1F2A44]">
          <span className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#1F2A44]"
              checked={interested} onChange={event => setInterested(event.target.checked)} />
            {modelInterest}
          </span>
        </label>
      </article>
      <ZoneActions seller zone={zone} message={message} onViewZone={onViewZone} />
    </>
  );
}

export function ZoneMatchModal({ onClose, onViewZone }: QuizProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [goal, setGoal] = useState<typeof goals[number]>();
  const [priority, setPriority] = useState<typeof priorities[number]>();
  const [home, setHome] = useState<typeof homes[number]>();
  const seller = goal === goals[2];
  const heading = seller ? 'Vender en San Pedro'
    : home ? 'Te sugiero empezar por aquí'
    : priority ? '¿Qué tipo de propiedad prefieres?'
    : goal ? '¿Qué valoras más en tu día a día?'
    : '¿Qué estás buscando hoy?';

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [heading]);

  function back() {
    if (home) setHome(undefined);
    else if (priority) setPriority(undefined);
    else setGoal(undefined);
  }

  function content() {
    if (seller) return <SellerQuestions onViewZone={onViewZone} />;
    if (goal && priority && home) {
      const [primary, alternative] = priority[home.key].map(id => zones.find(z => z.zone === id)!);
      const intent = goal === goals[0]
        ? 'Quiero comprar o rentar una casa o un departamento para vivir'
        : 'Estoy considerando mi primera compra o una inversión';
      const article = home.key === 'family' ? 'una' : 'un';
      const message = [
        `Hola, Caty. ${intent} en San Pedro.`,
        priority.preference,
        `Prefiero ${article} ${home.label.toLowerCase()}.`,
        `Me sugirieron la zona ${primary.zone} (${primary.shortName}).`,
        '¿Podríamos platicar sobre las opciones que hay ahí? Gracias.',
      ].join(' ');
      return (
        <>
          <article>
            <h3>Zona {primary.zone} · {primary.shortName}</h3>
            <ZoneFacts zone={primary} />
          </article>
          <ZoneActions zone={primary} message={message} onViewZone={onViewZone} />
          <article className="quiz-alternative">
            <p>También puedes explorar</p>
            <h3>Zona {alternative.zone} · {alternative.shortName}</h3>
            <ZoneFacts zone={alternative} />
            <button type="button" onClick={() => onViewZone(alternative)}>
              Ver esta alternativa <ChevronRight size={18} aria-hidden="true" />
            </button>
          </article>
        </>
      );
    }

    const choices = !goal ? goals.map(label => ({ label, choose: () => setGoal(label) }))
      : !priority ? priorities.map(item => ({ label: item.label, choose: () => setPriority(item) }))
      : homes.map(item => ({ label: item.label, choose: () => setHome(item) }));
    return (
      <div className="quiz-choices">
        {choices.map(({ label, choose }) => (
          <button type="button" key={label} onClick={choose}>
            {label} <ChevronRight size={22} aria-hidden="true" />
          </button>
        ))}
      </div>
    );
  }

  return (
    <dialog ref={dialog} className="zone-quiz" role="dialog" aria-modal="true" lang="es-MX"
      aria-labelledby="quiz-heading" onCancel={onClose}>
      <header>
        {goal && <button type="button" onClick={back} aria-label="Volver al paso anterior"><ArrowLeft /></button>}
        <span>San Pedro · {seller ? 'Venta' : home ? 'Tus zonas' : `Paso ${priority ? 3 : goal ? 2 : 1} de 3`}</span>
        <button type="button" onClick={onClose} aria-label="Cerrar"><X /></button>
      </header>
      <h2 id="quiz-heading" ref={title} tabIndex={-1}>{heading}</h2>
      {content()}
      {(seller || home) && <footer>{cityCredit}</footer>}
    </dialog>
  );
}
