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
          <Composition
            key={format}
            id={'ZoneReveal-' + format}
            component={ZoneReveal}
            schema={zoneSchema}
            {...dimensions}
            fps={fps}
            durationInFrames={duration(1, true)}
            defaultProps={{ zoneId: 1, showSafeZone: false, includeFacts: true }}
            calculateMetadata={({ props }) => {
              const parsed = zoneSchema.parse(props);
              return {
                durationInFrames: duration(parsed.zoneId, parsed.includeFacts ?? true),
              };
            }}
          />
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
