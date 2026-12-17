import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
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
  const [videoFailed, setVideoFailed] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const copy = t(lang);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (!videoFailed || house.photos.length <= 1) return;
    const id = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % house.photos.length);
    }, 4000);
    return () => window.clearInterval(id);
  }, [videoFailed, house.photos.length]);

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
        {house.walkthroughVideoUrl && !videoFailed ? (
          <video
            src={withBase(house.walkthroughVideoUrl)}
            poster={house.photos[0] ? withBase(house.photos[0]) : undefined}
            controls
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            onError={() => setVideoFailed(true)}
          />
        ) : (
          <div style={{ position: 'relative', width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}>
            <img
              src={withBase(house.photos[slideIdx] || house.photos[0])}
              alt={house.title[lang]}
              style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 4 }}
            />
            {house.photos.length > 1 && (
              <div style={{ position: 'absolute', bottom: 16, display: 'flex', gap: 10, alignItems: 'center', background: 'rgba(31,42,68,0.82)', color: '#F7F3EC', padding: '6px 14px', borderRadius: 999 }}>
                <button type="button" aria-label="Anterior" onClick={() => setSlideIdx((i) => (i - 1 + house.photos.length) % house.photos.length)}>
                  <ChevronLeft size={16} />
                </button>
                <span style={{ fontSize: 12, fontWeight: 500 }}>{slideIdx + 1} / {house.photos.length}</span>
                <button type="button" aria-label="Siguiente" onClick={() => setSlideIdx((i) => (i + 1) % house.photos.length)}>
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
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
