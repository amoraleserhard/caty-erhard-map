import React, { useState } from 'react';
import { ArrowUpRight, Bookmark, ChevronUp, X } from 'lucide-react';
import { Language, TowerId } from '../../data/listings';
import { t } from '../../data/i18n';
import {
  Currency,
  buildShortlistWhatsAppUrl,
  formatCurrencyPrice,
  resolveShortlistEntries,
} from '../../utils/propertyHelpers';

interface ShortlistBarProps {
  ids: string[];
  lang: Language;
  currency: Currency;
  onRemove: (id: string) => void;
  onClear: () => void;
  onSelectEntry: (entry: { id: string; towerId?: TowerId; isHouse: boolean }) => void;
}

export const ShortlistBar: React.FC<ShortlistBarProps> = ({
  ids,
  lang,
  currency,
  onRemove,
  onClear,
  onSelectEntry,
}) => {
  const [expanded, setExpanded] = useState(false);
  if (ids.length === 0) return null;

  const copy = t(lang);
  const entries = resolveShortlistEntries(ids, lang);
  if (entries.length === 0) return null;
  const waHref = buildShortlistWhatsAppUrl(ids, lang);

  return (
    <aside className="shortlist-dock" data-expanded={expanded} aria-label={copy.shortlistTitle}>
      {expanded && (
        <div className="shortlist-panel">
          <header className="shortlist-panel-head">
            <div>
              <p className="shortlist-eyebrow">{copy.shortlistTitle}</p>
              <span>{copy.shortlistCount(entries.length)}</span>
            </div>
            <div className="shortlist-panel-head-actions">
              <button type="button" className="shortlist-clear" onClick={() => { onClear(); setExpanded(false); }}>
                {copy.shortlistClear}
              </button>
              <button
                type="button"
                className="shortlist-close"
                onClick={() => setExpanded(false)}
                aria-label={copy.close}
              >
                <X size={16} />
              </button>
            </div>
          </header>
          <ul className="shortlist-list editorial-scroll">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="shortlist-item-btn"
                  onClick={() => {
                    onSelectEntry(entry);
                    setExpanded(false);
                  }}
                >
                  <strong>{entry.title}</strong>
                  <span>
                    {entry.subtitle} · {formatCurrencyPrice(entry.priceMxn, entry.operation, currency, lang)}
                  </span>
                </button>
                <button
                  type="button"
                  className="shortlist-remove"
                  onClick={() => onRemove(entry.id)}
                  aria-label={`${copy.shortlistRemove}: ${entry.title}`}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            className="shortlist-wa-btn"
          >
            {copy.shortlistSendWa}
            <ArrowUpRight size={16} />
          </a>
        </div>
      )}

      <div className="shortlist-bar">
        <button
          type="button"
          className="shortlist-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <Bookmark size={14} aria-hidden="true" />
          <span>{copy.shortlistTitle}</span>
          <strong>{entries.length}</strong>
          <ChevronUp size={14} className="shortlist-chevron" aria-hidden="true" />
        </button>
        <a
          href={waHref}
          target="_blank"
          rel="noreferrer"
          className="shortlist-quick-wa"
          aria-label={copy.shortlistSendWa}
          title={copy.shortlistSendWa}
        >
          <span>WhatsApp</span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </aside>
  );
};
