import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { CATY_CONTACT, CuratedHouseListing, Language } from '../../data/listings';
import { t } from '../../data/i18n';

interface HouseWalkthroughModalProps {
  house: CuratedHouseListing;
  lang: Language;
  onClose: () => void;
}

const withBase = (p: string) => (/^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`);

export const HouseWalkthroughModal: React.FC<HouseWalkthroughModalProps> = ({
  house,
  lang,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copy = t(lang);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const waHref = `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(
    copy.whatsappPrefill(house.title[lang], house.ebId)
  )}`;

  return (
    <dialog
      ref={dialogRef}
      className="lightbox house-video-modal"
      aria-label={house.title[lang]}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <h2>{house.title[lang]}</h2>
        <span>{house.ebId} · {copy.walkthroughVideoTag}</span>
        <button type="button" onClick={onClose} aria-label={copy.close}>
          <X size={22} />
        </button>
      </header>

      <div className="house-video-stage">
        {house.walkthroughVideoUrl && (
          <video
            src={house.walkthroughVideoUrl ? withBase(house.walkthroughVideoUrl) : undefined}
            poster={house.photos[0]}
            controls
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
          />
        )}
      </div>

      <footer className="house-video-foot">
        <p>{copy.walkthroughDisclaimer}</p>
        <a href={waHref} target="_blank" rel="noreferrer">
          {copy.scheduleVisit} <ArrowUpRight size={15} />
        </a>
      </footer>
    </dialog>
  );
};
