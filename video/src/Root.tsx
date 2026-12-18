import { Fragment } from 'react';
import { TalkingHeadZone, talkingHeadSchema } from './TalkingHeadZone';
import { Composition } from 'remotion';
import { EndCard } from './EndCard';
import { Overview, ZoneReveal } from './MapFilm';
import { duration, endSchema, fps, meta, overviewSchema, zoneSchema } from './model';

export function Root() {
  return (
    <>
      <Composition
        id="Overview15Zones-16x9"
        component={Overview}
        schema={overviewSchema}
        width={1920}
        height={1080}
        fps={fps}
        durationInFrames={300}
        defaultProps={{ episode: 1, showSafeZone: false }}
      />
      {(['16x9', '9x16'] as const).map((format) => {
        const dimensions =
          format === '16x9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
        return (
          <Fragment key={format}>
            <Composition
              id={'ZoneReveal-' + format}
              component={ZoneReveal}
              schema={zoneSchema}
              {...dimensions}
              fps={fps}
              durationInFrames={duration(1)}
              defaultProps={{ zoneId: 1, revealStyle: 'deck', includeFacts: true, showSafeZone: false }}
              calculateMetadata={({ props }) => ({
                durationInFrames: duration(
                  props.zoneId,
                  props.revealStyle,
                  zoneSchema.parse(props),
                ),
              })}
            />
            <Composition
              id={'TalkingHeadZone-' + format}
              component={TalkingHeadZone}
              schema={talkingHeadSchema}
              {...dimensions}
              fps={fps}
              durationInFrames={duration(1)}
              defaultProps={{ zoneId: 1, revealStyle: 'deck', includeFacts: true, muted: false }}
              calculateMetadata={({ props }) => {
                const input = talkingHeadSchema.parse(props);
                const frames = duration(input.zoneId, input.revealStyle, input);
                return {
                  durationInFrames: input.durationInSeconds
                    ? Math.max(1, Math.round(input.durationInSeconds * fps))
                    : frames,
                };
              }}
            />
          </Fragment>
        );
      })}
      {(['16x9', '9x16'] as const).map((format) => (
        <Composition
          key={format}
          id={'EndCard-' + format}
          component={EndCard}
          schema={endSchema}
          width={format === '16x9' ? 1920 : 1080}
          height={format === '16x9' ? 1080 : 1920}
          fps={fps}
          durationInFrames={180}
          defaultProps={{ phone: meta.contact.phone, handle: meta.contact.handle }}
        />
      ))}
    </>
  );
}
