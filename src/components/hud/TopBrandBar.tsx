import React from 'react';
import { ArrowLeft, Film } from 'lucide-react';
import { Language } from '../../data/listings';
import { landingT, t } from '../../data/i18n';

interface TopBrandBarProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  onReturnHome: () => void;
  onOpenVideos: () => void;
  onOpenQuiz: () => void;
}

export const TopBrandBar: React.FC<TopBrandBarProps> = ({
  lang,
  onToggleLang,
  onReturnHome,
  onOpenVideos,
  onOpenQuiz,
}) => {
  const copy = t(lang);

  return (
    <header className="masthead" aria-label="Caty Erhard · San Pedro Garza García">
      <h1>
        <button type="button" className="brand" onClick={onReturnHome} title={copy.homeAria}>
          <img className="ce-logo" src={import.meta.env.BASE_URL + 'assets/brand/caty-logo-on-dark.png'} alt="Caty Erhard" />
          <span className="brand-city">San Pedro Garza García</span>
        </button>
      </h1>
      <div className="masthead-right">
        <button type="button" className="quiz-trigger" aria-haspopup="dialog" onClick={onOpenQuiz}>
          {landingT(lang).openQuiz}
        </button>
        <button type="button" className="home-link videos-map-link" onClick={onOpenVideos} title={copy.videosNavAria}>
          <Film aria-hidden="true" />
          {copy.videosNavLabel}
        </button>
        <button type="button" className="home-link" onClick={onReturnHome} title={copy.homeAria}>
          <ArrowLeft aria-hidden="true" />
          {copy.homeLabel}
        </button>
        <div role="group" aria-label={copy.langSwitcherAria} className="languages">
          {(['es', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-label={code === 'es' ? 'Español' : 'English'}
              onClick={() => onToggleLang(code)}
              aria-pressed={lang === code}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};
