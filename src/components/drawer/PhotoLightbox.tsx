import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Language } from '../../data/listings';
import { t } from '../../data/i18n';

interface PhotoLightboxProps {
  photos: string[];
  currentIndex: number;
  title: string;
  lang: Language;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
}

const withBase = (p: string) => (/^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`);

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({
  photos,
  currentIndex,
  title,
  lang,
  onClose,
  onChangeIndex,
}) => {
  const copy = t(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const currentThumb = useRef<HTMLButtonElement>(null);
  const move = (step: number) => onChangeIndex((currentIndex + step + photos.length) % photos.length);
  const showNavigation = photos.length > 1;

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    currentThumb.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [currentIndex]);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="lightbox"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Home') onChangeIndex(0);
        if (event.key === 'End') onChangeIndex(photos.length - 1);
        if (event.key === 'ArrowRight') move(1);
        if (event.key === 'ArrowLeft') move(-1);
      }}
    >
      <header>
        <h2>{title}</h2>
        {showNavigation && <span aria-live="polite">{copy.photoCount(currentIndex + 1, photos.length)}</span>}
        <button type="button" onClick={onClose} aria-label={copy.close}>
          <X size={25} />
        </button>
      </header>
      <div className="photo-stage" onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
        {showNavigation && (
          <button type="button" onClick={() => move(-1)} aria-label={copy.prevPhotoAria}>
            <ChevronLeft size={30} />
          </button>
        )}
        <img key={photos[currentIndex]} src={withBase(photos[currentIndex])} alt={title} />
        {showNavigation && (
          <button type="button" onClick={() => move(1)} aria-label={copy.nextPhotoAria}>
            <ChevronRight size={30} />
          </button>
        )}
      </div>
      {showNavigation && (
        <div className="filmstrip editorial-scroll">
          {photos.map((src, index) => (
            <button
              key={src}
              type="button"
              ref={index === currentIndex ? currentThumb : null}
              onClick={() => onChangeIndex(index)}
              aria-label={copy.photoCount(index + 1, photos.length)}
              aria-current={index === currentIndex}
            >
              <img src={withBase(src)} loading="lazy" alt="" />
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
};
