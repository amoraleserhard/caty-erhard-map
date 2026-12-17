import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Language } from '../../data/listings';
import { t } from '../../data/i18n';

interface TopBrandBarProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  onReturnHome: () => void;
}

export const TopBrandBar: React.FC<TopBrandBarProps> = ({
  lang,
  onToggleLang,
  onReturnHome,
}) => {
  const copy = t(lang);

  return (
    <header className="masthead">
      <h1>
        <button type="button" className="brand" onClick={onReturnHome} title={copy.homeAria}>
          <span className="brand-line">
            <span className="brand-name">Caty Erhard</span>
          </span>
          <span className="brand-city">San Pedro Garza García</span>
        </button>
      </h1>
      <div className="masthead-right">
        <button type="button" className="home-link" onClick={onReturnHome} aria-label={copy.homeAria}>
          <ArrowLeft aria-hidden="true" />
          {copy.homeLabel}
        </button>
        <div role="group" aria-label={copy.langSwitcherAria} className="languages">
          {(['es', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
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
