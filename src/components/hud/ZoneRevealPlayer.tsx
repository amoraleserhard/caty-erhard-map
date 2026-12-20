import React, { useEffect, useMemo } from 'react';
import {
  Calendar,
  Camera,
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
import type { Language } from '../../data/listings';
import { Zone, zones } from '../../data/sanPedroZones';
import {
  buildZoneRevealSteps,
  CameraGuideMode,
  getZoneRevealStreets,
  phaseStartStep,
  RevealPhase,
  ZoneRevealState,
} from '../../data/zoneReveal';
import {
  countVerifiedTalkingPoints,
  getZoneTalkingPoints,
  TALKING_POINT_CATEGORIES,
  TALKING_POINTS_META,
  TalkingPointCategoryId,
} from '../../data/zoneTalkingPoints';
import { mapCredit } from './ZoneExplorerPanel';
import './zone-reveal.css';

interface ZoneRevealPlayerProps {
  reveal: ZoneRevealState;
  lang: Language;
  onUpdate: (next: ZoneRevealState) => void;
  onExit: () => void;
}

const PHASES: { id: RevealPhase; es: string; en: string }[] = [
  { id: 'overview', es: '1. 15 zonas', en: '1. 15 zones' },
  { id: 'zone', es: '2. Zona', en: '2. Zone' },
  { id: 'street', es: '3. Calles + nombres', en: '3. Streets + labels' },
  { id: 'facts', es: '4. Datos de la zona', en: '4. Zone facts' },
];

const CATEGORY_ICONS: Record<TalkingPointCategoryId, typeof GraduationCap> = {
  colegios: GraduationCap,
  centrosComerciales: ShoppingBag,
  rangoPrecios: Home,
  epocaConstruccion: Calendar,
  perfilFamilias: Users,
};

const pad = (n: number) => String(n).padStart(2, '0');

export const ZoneRevealPlayer: React.FC<ZoneRevealPlayerProps> = ({
  reveal,
  lang,
  onUpdate,
  onExit,
}) => {
  const es = lang === 'es';
  const { zone, stepIndex, playing, cameraGuide } = reveal;
  const steps = useMemo(() => buildZoneRevealSteps(zone), [zone]);
  const streets = useMemo(() => getZoneRevealStreets(zone), [zone]);
  const talkingPoints = useMemo(() => getZoneTalkingPoints(zone.zone), [zone.zone]);
  const { verified: verifiedFacts, total: totalFacts } = useMemo(
    () => countVerifiedTalkingPoints(zone.zone),
    [zone.zone],
  );
  const clampedIndex = Math.min(stepIndex, steps.length - 1);
  const step = steps[clampedIndex] ?? steps[0];
  const isLastStep = clampedIndex >= steps.length - 1;

  // Auto-advance timer when playing
  useEffect(() => {
    if (!playing) return;
    if (isLastStep) {
      onUpdate({ ...reveal, playing: false });
      return;
    }
    const timer = window.setTimeout(() => {
      onUpdate({ ...reveal, stepIndex: clampedIndex + 1 });
    }, step.durationMs);
    return () => window.clearTimeout(timer);
  }, [playing, clampedIndex, isLastStep, step.durationMs, reveal, onUpdate]);

  // Keyboard shortcuts for effortless screen-recording & live presentation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (clampedIndex < steps.length - 1) {
          onUpdate({ ...reveal, stepIndex: clampedIndex + 1, playing: false });
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (clampedIndex > 0) {
          onUpdate({ ...reveal, stepIndex: clampedIndex - 1, playing: false });
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (isLastStep) {
          onUpdate({ ...reveal, stepIndex: 0, playing: true });
        } else {
          onUpdate({ ...reveal, playing: !playing });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reveal, clampedIndex, steps.length, isLastStep, playing, onUpdate, onExit]);

  const handleSelectZone = (nextZone: Zone) => {
    onUpdate({
      ...reveal,
      zone: nextZone,
      stepIndex: 0,
      playing: false,
    });
  };

  const handleStepDelta = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(steps.length - 1, clampedIndex + delta));
    onUpdate({ ...reveal, stepIndex: nextIdx, playing: false });
  };

  const handleTogglePlay = () => {
    if (isLastStep) {
      onUpdate({ ...reveal, stepIndex: 0, playing: true });
    } else {
      onUpdate({ ...reveal, playing: !playing });
    }
  };

  const handleJumpPhase = (phase: RevealPhase) => {
    onUpdate({
      ...reveal,
      stepIndex: phaseStartStep(zone, phase),
      playing: false,
    });
  };

  const handleCycleCameraGuide = () => {
    const order: CameraGuideMode[] = ['off', '16x9', '9x16'];
    const next = order[(order.indexOf(cameraGuide) + 1) % order.length];
    onUpdate({ ...reveal, cameraGuide: next });
  };

  const headerTitle =
    step.phase === 'overview'
      ? es
        ? 'LAS 15 ZONAS DE SAN PEDRO GARZA GARCÍA'
        : 'THE 15 ZONES OF SAN PEDRO GARZA GARCÍA'
      : `${es ? 'ZONA' : 'ZONE'} ${pad(zone.zone)} · ${zone.shortName.toLocaleUpperCase('es-MX')}`;

  const phaseCaption = (() => {
    switch (step.phase) {
      case 'overview':
        return es
          ? 'Paso 1 · Municipio completo con las 15 zonas numeradas'
          : 'Step 1 · Whole municipality with all 15 numbered zones';
      case 'zone':
        return es
          ? `Paso 2 · Trazo aislado de Zona ${pad(zone.zone)}, listo para mostrar calles y nombres`
          : `Step 2 · Isolated outline of Zone ${pad(zone.zone)}, ready for streets and labels`;
      case 'street':
        return es
          ? `Paso 3 · Calle ${pad(step.revealedStreets)} de ${pad(streets.length)} (línea + letrero)`
          : `Step 3 · Street ${pad(step.revealedStreets)} of ${pad(streets.length)} (line + label)`;
      case 'facts':
        return es
          ? `Paso 4 · Datos de la zona (${verifiedFacts}/${totalFacts} verificados por Caty)`
          : `Step 4 · Zone talking points (${verifiedFacts}/${totalFacts} verified by Caty)`;
    }
  })();

  const cameraGuideLabel =
    cameraGuide === 'off'
      ? es
        ? 'Guía cámara'
        : 'Camera guide'
      : cameraGuide === '16x9'
        ? es
          ? 'Cámara 16:9'
          : 'Camera 16:9'
        : es
          ? 'Cámara 9:16'
          : 'Camera 9:16';

  return (
    <div
      className="reveal-hud"
      data-phase={step.phase}
      data-camera-guide={cameraGuide}
      role="region"
      aria-label={es ? 'Presentación paso a paso por zona' : 'Step-by-step zone reveal'}
    >
      {/* Top editorial stage header matching Caty's video & brand sheet */}
      <header className="reveal-header">
        <div className="reveal-header-brand">
          <span className="reveal-seal" aria-hidden="true">
            CE
          </span>
          <div className="reveal-header-copy">
            <h1 className="reveal-header-title">{headerTitle}</h1>
            <p className="reveal-header-subtitle">{phaseCaption}</p>
          </div>
        </div>

        <nav className="reveal-phase-tabs" aria-label={es ? 'Etapas del revelado' : 'Reveal stages'}>
          {PHASES.map(({ id, es: esLabel, en: enLabel }) => {
            const active = step.phase === id;
            return (
              <button
                key={id}
                type="button"
                className="reveal-phase-tab"
                aria-current={active ? 'step' : undefined}
                data-active={active}
                onClick={() => handleJumpPhase(id)}
              >
                {es ? esLabel : enLabel}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          className="reveal-close-btn"
          onClick={onExit}
          aria-label={es ? 'Salir de la presentación' : 'Exit presentation'}
        >
          <X size={18} aria-hidden="true" />
          <span>{es ? 'Salir' : 'Exit'}</span>
        </button>
      </header>

      {/* Stage 3 (Paired street line + immediate name label) large readable card for 40+ viewers */}
      {step.phase === 'street' && step.activeStreet && (
        <aside className="reveal-label-card" aria-live="polite" data-testid="reveal-street-card">
          <div className="reveal-label-card-top">
            <span className="reveal-label-counter">
              {es
                ? `CALLE ${pad(step.revealedStreets)} DE ${pad(streets.length)} · LÍNEA + LETRERO`
                : `STREET ${pad(step.revealedStreets)} OF ${pad(streets.length)} · LINE + LABEL`}
            </span>
            <div className="reveal-label-bars" aria-hidden="true">
              {streets.map((item, idx) => (
                <span
                  key={item.avenue.number}
                  className="reveal-label-bar"
                  data-lit={idx < step.revealedStreets}
                />
              ))}
            </div>
          </div>
          <h2 className="reveal-label-name">{step.activeStreet.label}</h2>
          <p className="reveal-label-note">{step.activeStreet.note}</p>
          {step.activeStreet.approximate && (
            <p className="reveal-label-approx">
              {es ? 'Trazo aproximado de referencia' : 'Approximate reference trace'}
            </p>
          )}
          {!step.activeStreet.fromScript && (
            <p className="reveal-label-note">
              {zone.deckCanvaSlides?.length === 2 && zone.deckPdfSlides?.length === 2
                ? es
                  ? `Orden del deck de Caty · Canva ${zone.deckCanvaSlides[0]}–${zone.deckCanvaSlides[1]} (PDF ${zone.deckPdfSlides[0]}–${zone.deckPdfSlides[1]}; se ajustará si cambia en su guion).`
                  : `Caty’s deck order · Canva slides ${zone.deckCanvaSlides[0]}–${zone.deckCanvaSlides[1]} (PDF ${zone.deckPdfSlides[0]}–${zone.deckPdfSlides[1]}; updates if her script changes).`
                : es
                  ? 'Orden base de calles (se ajustará al orden del guion de Caty para esta zona).'
                  : 'Base street order (updates automatically once Caty’s script for this zone is added).'}
            </p>
          )}
        </aside>
      )}

      {/* Stage 4 (Post-streets Zone Talking Points / Fact Cards) — empty & marked for verification */}
      {step.phase === 'facts' && (
        <section
          className="reveal-facts-sheet"
          aria-labelledby="reveal-facts-title"
          data-testid="zone-facts-sheet"
        >
          <div className="reveal-facts-head">
            <div>
              <p className="reveal-facts-eyebrow">
                {`${es ? 'ZONA' : 'ZONE'} ${pad(zone.zone)} · ${zone.shortName.toLocaleUpperCase('es-MX')} · ${es ? 'DATOS DE LA ZONA' : 'ZONE TALKING POINTS'}`}
              </p>
              <h2 id="reveal-facts-title">
                {es
                  ? 'Ficha de conversación para video y guion'
                  : 'Zone talking points for video & script'}
              </h2>
            </div>
            <span className="reveal-facts-status" data-verified={verifiedFacts === totalFacts}>
              {verifiedFacts === totalFacts ? (
                <CheckCircle2 size={15} aria-hidden="true" />
              ) : (
                <ClipboardCheck size={15} aria-hidden="true" />
              )}
              {verifiedFacts === totalFacts
                ? es
                  ? 'Verificado por Caty'
                  : 'Verified by Caty'
                : es
                  ? `${TALKING_POINTS_META.pendingLabelEs} (${verifiedFacts}/${totalFacts})`
                  : `${TALKING_POINTS_META.pendingLabelEn} (${verifiedFacts}/${totalFacts})`}
            </span>
          </div>

          <p className="reveal-facts-policy">
            {es
              ? 'Estructura lista para completarse únicamente con guiones o respuestas verificadas de Caty Erhard. Ningún colegio, precio, década ni perfil familiar se inventa.'
              : 'Structure ready to be filled solely from Caty Erhard’s verified scripts or answers. No schools, prices, decades, or family profiles are invented.'}
          </p>

          <div className="reveal-facts-grid">
            {TALKING_POINT_CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category.id];
              const slot = talkingPoints[category.id];
              const isVerified = slot.status === 'verified' && slot.items.length > 0;
              return (
                <article
                  key={category.id}
                  className="reveal-fact-card"
                  data-category={category.id}
                  data-status={slot.status}
                >
                  <div className="reveal-fact-card-head">
                    <span className="reveal-fact-icon" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <h3>{es ? category.labelEs : category.labelEn}</h3>
                    <span className="reveal-fact-badge" data-verified={isVerified}>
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
                    <ul className="reveal-fact-items">
                      {slot.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="reveal-fact-empty">
                      {es ? category.promptEs : category.promptEn}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Optional Talking-Head safe-zone guide for Loom / CapCut / OBS live recording */}
      {cameraGuide === '16x9' && (
        <div className="reveal-camera-circle" aria-label={es ? 'Espacio reservado para tu cámara horizontal' : 'Horizontal talking-head camera area'}>
          <Camera size={22} aria-hidden="true" />
          <strong>{es ? 'Tu cámara aquí' : 'Your camera here'}</strong>
          <span>{es ? 'Círculo 16:9 · Loom / CapCut' : '16:9 Circle · Loom / CapCut'}</span>
        </div>
      )}

      {cameraGuide === '9x16' && (
        <div className="reveal-shorts-guide" aria-label={es ? 'Guía de encuadre vertical 9:16' : 'Vertical 9:16 Shorts framing guide'}>
          <div className="reveal-shorts-frame">
            <div className="reveal-shorts-map-area">
              <span>{es ? 'Mapa 9:16 · Shorts / Reels' : '9:16 Map · Shorts / Reels'}</span>
            </div>
            <div className="reveal-shorts-camera-area">
              <Camera size={20} aria-hidden="true" />
              <strong>{es ? 'Tu cámara (tercio inferior)' : 'Your camera (lower third)'}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Bottom playback dock + classification credit */}
      <footer className="reveal-footer">
        <div className="reveal-dock">
          <label className="reveal-zone-select-wrap">
            <span className="sr-only">{es ? 'Elegir zona' : 'Choose zone'}</span>
            <select
              className="reveal-zone-select"
              value={zone.zone}
              onChange={e => {
                const next = zones.find(z => z.zone === Number(e.target.value));
                if (next) handleSelectZone(next);
              }}
            >
              {zones.map(z => (
                <option key={z.zone} value={z.zone}>
                  {`${pad(z.zone)} · ${z.shortName}`}
                </option>
              ))}
            </select>
          </label>

          <div className="reveal-transport" role="group" aria-label={es ? 'Controles de paso' : 'Step controls'}>
            <button
              type="button"
              className="reveal-btn"
              disabled={clampedIndex === 0}
              onClick={() => handleStepDelta(-1)}
              aria-label={es ? 'Paso anterior' : 'Previous step'}
            >
              <ChevronLeft size={18} aria-hidden="true" />
              <span>{es ? 'Anterior' : 'Prev'}</span>
            </button>

            <button
              type="button"
              className="reveal-btn reveal-btn-primary"
              onClick={handleTogglePlay}
              aria-pressed={playing}
            >
              {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
              <span>
                {playing
                  ? es
                    ? 'Pausar'
                    : 'Pause'
                  : isLastStep
                    ? es
                      ? 'Repetir'
                      : 'Replay'
                    : es
                      ? 'Reproducir'
                      : 'Play'}
              </span>
            </button>

            <button
              type="button"
              className="reveal-btn"
              disabled={isLastStep}
              onClick={() => handleStepDelta(1)}
              aria-label={es ? 'Siguiente paso' : 'Next step'}
            >
              <span>{es ? 'Siguiente' : 'Next'}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="reveal-btn reveal-btn-icon"
              onClick={() => onUpdate({ ...reveal, stepIndex: 0, playing: false })}
              aria-label={es ? 'Reiniciar zona' : 'Restart zone'}
              title={es ? 'Reiniciar zona' : 'Restart zone'}
            >
              <RotateCcw size={17} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            className="reveal-btn"
            aria-pressed={cameraGuide !== 'off'}
            onClick={handleCycleCameraGuide}
            title={es ? 'Mostrar guía de cámara para grabar video explicativo' : 'Show talking-head camera safe-zone guide'}
          >
            <Camera size={17} aria-hidden="true" />
            <span>{cameraGuideLabel}</span>
          </button>

          <span className="reveal-step-counter" aria-live="polite">
            {`${clampedIndex + 1} / ${steps.length}`}
          </span>
        </div>

        <p className="reveal-credit">{mapCredit(lang)}</p>
      </footer>
    </div>
  );
};
