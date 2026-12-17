import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { Language, PropertyListing } from '../../data/listings';
import { t } from '../../data/i18n';

interface WalkthroughPlayerProps {
  listing: PropertyListing;
  lang: Language;
}

const withBase = (p: string) => (/^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`);

export const WalkthroughPlayer: React.FC<WalkthroughPlayerProps> = ({ listing, lang }) => {
  const copy = t(lang);
  const stops = listing.walkthroughStops;
  const [index, setIndex] = useState(0);
  const [videoFailed, setVideoFailed] = useState(false);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const stop = stops[index];
  const next = () => setIndex((i) => (i + 1) % stops.length);
  const previous = () => setIndex((i) => (i + stops.length - 1) % stops.length);
  const useVideo = Boolean(listing.walkthroughVideoUrl && !videoFailed);

  return (
    <section className="walkthrough">
      <div className="walkthrough-heading">
        <h3>{copy.walkthroughBadge}</h3>
        <span>{useVideo ? copy.walkthroughVideoTag : `${index + 1} / ${stops.length}`}</span>
      </div>

      {useVideo && listing.walkthroughVideoUrl ? (
        <video
          aria-label={listing.title[lang]}
          aria-describedby="walkthrough-note"
          src={withBase(listing.walkthroughVideoUrl)}
          poster={listing.photos[0] ? withBase(listing.photos[0]) : undefined}
          preload="metadata"
          controls
          muted
          autoPlay={playing}
          loop
          playsInline
          onError={() => setVideoFailed(true)}
        />
      ) : stop && (
        <>
          <div
            className="walkthrough-stage"
            style={{ animationPlayState: playing ? 'running' : 'paused', animationDuration: `${stop.durationMs}ms` }}
          >
            <img key={stop.image} src={withBase(stop.image)} alt={stop.caption[lang]} />
            <div className="walkthrough-controls">
              <button type="button" onClick={previous} aria-label={copy.prevStopAria}>
                <ChevronLeft size={19} />
              </button>
              <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? copy.pauseWalkthrough : copy.playWalkthrough}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button type="button" onClick={next} aria-label={copy.nextStopAria}>
                <ChevronRight size={19} />
              </button>
            </div>
            <div className="walkthrough-timeline">
              {stops.map((item, i) => (
                <button
                  key={item.image}
                  type="button"
                  aria-current={i === index}
                  aria-label={item.caption[lang]}
                  onClick={() => setIndex(i)}
                >
                  {i === index && <span onAnimationEnd={next} />}
                </button>
              ))}
            </div>
          </div>
          <h4>{stop.caption[lang]}</h4>
        </>
      )}
      <p id="walkthrough-note">{copy.walkthroughDisclaimer}</p>
      <footer>{listing.ebId} <span>{listing.totalAreaM2} m²</span></footer>
    </section>
  );
};
