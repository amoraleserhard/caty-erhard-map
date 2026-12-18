import { useEffect, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  Home,
  Pause,
  Play,
  RotateCcw,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { Language } from '../../data/listings';
import {
  countVerifiedTalkingPoints,
  getZoneStreetSequence,
  getZoneTalkingPoints,
  TALKING_POINT_CATEGORIES,
  TALKING_POINTS_META,
  TalkingPointCategoryId,
  ZoneRevealState,
} from '../../data/zoneTalkingPoints';

interface ZoneRevealHUDProps {
  reveal: ZoneRevealState;
  lang: Language;
  onStep: (stepIndex: number) => void;
  onTogglePlay: () => void;
  onClose: () => void;
}

const CATEGORY_ICONS: Record<TalkingPointCategoryId, typeof GraduationCap> = {
  colegios: GraduationCap,
  centrosComerciales: ShoppingBag,
  rangoPrecios: Home,
  epocaConstruccion: Calendar,
  perfilFamilias: Users,
};

const ZONE_INTRO_MS = 1800;
const STREET_STEP_MS = 3200;

export function ZoneRevealHUD({
  reveal,
  lang,
  onStep,
  onTogglePlay,
  onClose,
}: ZoneRevealHUDProps) {
  const es = lang === 'es';
  const steps = useMemo(() => getZoneStreetSequence(reveal.zone), [reveal.zone]);
  const factsStepIndex = steps.length;
  const isZoneIntro = reveal.stepIndex < 0;
  const isFactsStep = reveal.stepIndex >= factsStepIndex;
  const activeStreet = !isZoneIntro && !isFactsStep ? steps[reveal.stepIndex] : null;
  const talkingPoints = useMemo(
    () => getZoneTalkingPoints(reveal.zone.zone),
    [reveal.zone.zone]
  );
  const { verified, total } = useMemo(
    () => countVerifiedTalkingPoints(reveal.zone.zone),
    [reveal.zone.zone]
  );

  // Auto-advance through zone outline -> Street 1 (+ label) -> ... -> Street N (+ label) -> Zone Facts.
  // Stops on the Zone Facts slide so Caty can talk through all 5 topics at her own pace.
  useEffect(() => {
    if (!reveal.playing || isFactsStep) return;
    const delay = isZoneIntro ? ZONE_INTRO_MS : STREET_STEP_MS;
    const timer = window.setTimeout(() => {
      onStep(reveal.stepIndex + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [reveal.playing, reveal.stepIndex, isZoneIntro, isFactsStep, onStep]);

  // Keyboard shortcuts for presenting cleanly on desktop.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (reveal.stepIndex < factsStepIndex) onStep(reveal.stepIndex + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (reveal.stepIndex > -1) onStep(reveal.stepIndex - 1);
      } else if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reveal.stepIndex, factsStepIndex, onStep, onTogglePlay, onClose]);

  const zoneNumber = String(reveal.zone.zone).padStart(2, '0');
  const zoneTitle = `${es ? 'Zona' : 'Zone'} ${zoneNumber} · ${reveal.zone.shortName}`;

  return (
    <div
      className="zone-reveal-overlay"
      data-stage={isFactsStep ? 'facts' : isZoneIntro ? 'intro' : 'street'}
      role="region"
      aria-label={
        es
          ? `Presentación paso a paso de ${zoneTitle}`
          : `Step-by-step presentation of ${zoneTitle}`
      }
    >
      {isFactsStep ? (
        <section
          className="zone-facts-sheet"
          aria-labelledby="zone-facts-title"
          data-testid="zone-facts-sheet"
        >
          <header className="zone-facts-head">
            <div>
              <p className="zone-facts-eyebrow">
                {zoneTitle} · {es ? 'Datos de la zona' : 'Zone talking points'}
              </p>
              <h2 id="zone-facts-title">
                {es
                  ? 'Ficha de conversación para video y guion'
                  : 'Zone talking points for video & script'}
              </h2>
            </div>
            <div className="zone-facts-head-actions">
              <span
                className="zone-facts-status-pill"
                data-verified={verified === total}
              >
                {verified === total ? (
                  <CheckCircle2 size={15} aria-hidden="true" />
                ) : (
                  <ClipboardCheck size={15} aria-hidden="true" />
                )}
                {verified === total
                  ? es
                    ? 'Verificado por Caty'
                    : 'Verified by Caty'
                  : es
                    ? `${TALKING_POINTS_META.pendingLabelEs} (${verified}/${total})`
                    : `${TALKING_POINTS_META.pendingLabelEn} (${verified}/${total})`}
              </span>
              <button
                type="button"
                className="zone-reveal-close-btn"
                onClick={onClose}
                aria-label={es ? 'Cerrar presentación' : 'Close presentation'}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </header>

          <p className="zone-facts-policy">
            {es
              ? 'Estructura lista para completarse únicamente con guiones o respuestas verificadas de Caty Erhard. Ningún colegio, precio, década ni perfil familiar se inventa.'
              : 'Structure ready to be filled solely from Caty Erhard’s verified scripts or answers. No schools, prices, decades, or family profiles are invented.'}
          </p>

          <div className="zone-facts-grid">
            {TALKING_POINT_CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category.id];
              const slot = talkingPoints[category.id];
              const isVerified = slot.status === 'verified' && slot.items.length > 0;
              return (
                <article
                  key={category.id}
                  className="zone-fact-card"
                  data-category={category.id}
                  data-status={slot.status}
                >
                  <div className="zone-fact-card-head">
                    <span className="zone-fact-icon" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <h3>{es ? category.labelEs : category.labelEn}</h3>
                    <span className="zone-fact-badge" data-verified={isVerified}>
                      {isVerified
                        ? es
                          ? 'Verificado'
                          : 'Verified'
                        : es
                          ? 'Por verificar'
                          : 'Pending'}
                    </span>
                  </div>
                  {isVerified ? (
                    <ul className="zone-fact-items">
                      {slot.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="zone-fact-empty">
                      {es ? category.promptEs : category.promptEn}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        <section
          className="zone-reveal-cue"
          aria-live="polite"
          data-testid="zone-reveal-cue"
        >
          <div className="zone-reveal-cue-top">
            <span className="zone-reveal-eyebrow">{zoneTitle}</span>
            <button
              type="button"
              className="zone-reveal-close-btn"
              onClick={onClose}
              aria-label={es ? 'Cerrar presentación' : 'Close presentation'}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>

          {isZoneIntro ? (
            <>
              <p className="zone-reveal-step-label">
                {es ? 'Paso inicial · Contorno de la zona' : 'Opening step · Zone perimeter'}
              </p>
              <h2 className="zone-reveal-heading">{reveal.zone.name}</h2>
              <p className="zone-reveal-note">
                {es
                  ? `A continuación aparece cada calle junto con su nombre (${steps.length} calles en orden del guion) y al final los datos de la zona.`
                  : `Each street reveals next together with its name (${steps.length} streets in script order), followed by the zone talking points.`}
              </p>
            </>
          ) : activeStreet ? (
            <>
              <div className="zone-reveal-step-row">
                <span className="zone-reveal-step-label">
                  {es
                    ? `Calle ${String(reveal.stepIndex + 1).padStart(2, '0')} de ${String(steps.length).padStart(2, '0')}`
                    : `Street ${String(reveal.stepIndex + 1).padStart(2, '0')} of ${String(steps.length).padStart(2, '0')}`}
                </span>
                <span className="zone-reveal-pair-tag">
                  {es ? 'Línea + letrero' : 'Line + label'}
                </span>
              </div>
              <h2 className="zone-reveal-heading">{activeStreet.displayName}</h2>
              <p className="zone-reveal-note">{activeStreet.note}</p>
              {!activeStreet.fromScript && (
                <p className="zone-reveal-script-hint">
                  {es
                    ? 'Orden base de calles (se ajustará al orden del guion de Caty para esta zona).'
                    : 'Base street order (updates automatically once Caty’s script for this zone is added).'}
                </p>
              )}
            </>
          ) : null}
        </section>
      )}

      <nav
        className="zone-reveal-dock"
        aria-label={es ? 'Controles de presentación de zona' : 'Zone presentation controls'}
      >
        <div className="zone-reveal-pills" role="list">
          <button
            type="button"
            className="zone-reveal-pill"
            aria-current={isZoneIntro ? 'step' : undefined}
            data-done={!isZoneIntro}
            onClick={() => onStep(-1)}
          >
            {es ? 'Zona' : 'Zone'}
          </button>
          {steps.map((step, idx) => (
            <button
              key={`${step.streetNumber}-${idx}`}
              type="button"
              className="zone-reveal-pill"
              aria-current={reveal.stepIndex === idx ? 'step' : undefined}
              data-done={reveal.stepIndex > idx}
              title={step.displayName}
              onClick={() => onStep(idx)}
            >
              {String(idx + 1).padStart(2, '0')}
            </button>
          ))}
          <button
            type="button"
            className="zone-reveal-pill zone-reveal-pill-facts"
            aria-current={isFactsStep ? 'step' : undefined}
            onClick={() => onStep(factsStepIndex)}
          >
            {es ? 'Datos' : 'Facts'}
          </button>
        </div>

        <div className="zone-reveal-actions">
          <button
            type="button"
            onClick={() => onStep(Math.max(-1, reveal.stepIndex - 1))}
            disabled={isZoneIntro}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span>{es ? 'Anterior' : 'Prev'}</span>
          </button>

          {isFactsStep ? (
            <button type="button" onClick={() => onStep(-1)}>
              <RotateCcw size={15} aria-hidden="true" />
              <span>{es ? 'Repetir zona' : 'Replay zone'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="zone-reveal-primary"
              aria-pressed={reveal.playing}
              onClick={onTogglePlay}
            >
              {reveal.playing ? (
                <Pause size={15} aria-hidden="true" />
              ) : (
                <Play size={15} aria-hidden="true" />
              )}
              <span>
                {reveal.playing
                  ? es
                    ? 'Pausar'
                    : 'Pause'
                  : es
                    ? 'Reproducir'
                    : 'Play'}
              </span>
            </button>
          )}

          {!isFactsStep && (
            <button
              type="button"
              onClick={() => onStep(Math.min(factsStepIndex, reveal.stepIndex + 1))}
            >
              <span>
                {reveal.stepIndex === steps.length - 1
                  ? es
                    ? 'Datos de la zona'
                    : 'Zone facts'
                  : es
                    ? 'Siguiente'
                    : 'Next'}
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}
