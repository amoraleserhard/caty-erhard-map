import React, { useEffect, useMemo } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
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
  { id: 'streets', es: '3. Calles', en: '3. Streets' },
  { id: 'labels', es: '4. Etiquetas', en: '4. Labels' },
];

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
          ? `Paso 2 · Trazo aislado de Zona ${pad(zone.zone)}, sin calles todavía`
          : `Step 2 · Isolated outline of Zone ${pad(zone.zone)}, no streets yet`;
      case 'streets':
        return es
          ? `Paso 3 · Calle ${pad(step.revealedStreets)} de ${pad(streets.length)} (trazo sin etiqueta)`
          : `Step 3 · Street ${pad(step.revealedStreets)} of ${pad(streets.length)} (line only, no label)`;
      case 'labels':
        return es
          ? `Paso 4 · Etiqueta ${pad(step.revealedLabels)} de ${pad(streets.length)} (automática)`
          : `Step 4 · Label ${pad(step.revealedLabels)} of ${pad(streets.length)} (auto-generated)`;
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

      {/* Stage 4 (Labels) large readable card for 40+ viewers — ONLY shown once labels start revealing */}
      {step.phase === 'labels' && step.activeStreet && (
        <aside className="reveal-label-card" aria-live="polite">
          <div className="reveal-label-card-top">
            <span className="reveal-label-counter">
              {es
                ? `CALLE ${pad(step.revealedLabels)} DE ${pad(streets.length)}`
                : `STREET ${pad(step.revealedLabels)} OF ${pad(streets.length)}`}
            </span>
            <div className="reveal-label-bars" aria-hidden="true">
              {streets.map((item, idx) => (
                <span
                  key={item.avenue.number}
                  className="reveal-label-bar"
                  data-lit={idx < step.revealedLabels}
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
        </aside>
      )}

      {/* Stage 3 (Streets without labels) clean progress pill — explicitly NO street names */}
      {step.phase === 'streets' && (
        <aside className="reveal-streets-pill" aria-live="polite">
          <span className="reveal-streets-pill-kicker">
            {es
              ? `CALLES PRINCIPALES · ${pad(step.revealedStreets)} DE ${pad(streets.length)}`
              : `MAIN STREETS · ${pad(step.revealedStreets)} OF ${pad(streets.length)}`}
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
          <p className="reveal-streets-pill-hint">
            {es ? 'Trazos sin etiqueta (como en tu presentación)' : 'Unlabeled road traces (matching your deck)'}
          </p>
        </aside>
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
