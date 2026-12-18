# Mapas de Caty Erhard

Desde la raíz del proyecto, con Node.js 22 o posterior y pnpm:

```sh
pnpm --dir video install --frozen-lockfile
pnpm --dir video exec tsc --noEmit
pnpm --dir video studio
node video/scripts/render-episode.mjs --episode 1
node video/scripts/verify-episode-1.mjs
```

La salida va a `deliverables/para-caty/videos/`. Los mapas sin cámara se exportan sin audio. Para revisar la versión anterior, agrega `--classic` al comando de verificación. La verificación del primer episodio requiere FFmpeg y ffprobe. Decodifica cada archivo, revisa las medidas, el formato, los cuadros y la duración, y guarda una imagen por calle y por cierre en `previews/`.

Para exportar solo una zona:

```sh
node video/scripts/render-episode.mjs --zone 1 --format 16x9
node video/scripts/render-episode.mjs --zone 14 --format 9x16
```

Sin `--format` se generan las dos proporciones. El mapa general solo se genera en horizontal. El mapa general y las pantallas finales comparten nombres entre episodios. Guarda una copia del mapa general antes de cambiar de episodio si necesitas conservar la selección anterior. Puedes indicar la ruta de Chromium con `REMOTION_BROWSER_EXECUTABLE`. En su ausencia se usa el navegador local de Playwright si está disponible o el de Remotion.

## Secuencia de cada zona

La opción predeterminada es `--reveal deck`. El mapa general del episodio dura 10 s y los cierres duran 6 s. Cada clip de zona tiene cuatro pasos a 30 cuadros por segundo.

1. De 0 a 2 s se ven las 15 zonas numeradas.
2. De 2 a 4.5 s la cámara se acerca a la zona aislada.
3. A partir de 4.5 s aparece una calle **junto con su letrero** cada 2.8 s en el orden del guion: primero se traza la línea y de inmediato aparece su nombre sobre el mapa y en la ficha lateral (una calle + su nombre a la vez, nunca en dos fases separadas). Los trazos y nombres anteriores permanecen visibles en el mapa.
4. Al terminar las calles, se muestra durante 5 s la tarjeta **Datos de la zona** (`../data/zone-talking-points.json`) con las 5 categorías (colegios, centros comerciales y servicios, rango aproximado de precios, época de construcción y perfil de familias hoy), vacías y marcadas como `[POR VERIFICAR]` hasta confirmarse con Caty.

El orden sigue `scriptAvenueOrder` (o `streetNumbers` en zonas sin guion todavía). Con `includeFacts: false` se puede omitir la tarjeta final. Con `--reveal classic` se mantiene una calle a la vez con la misma sincronización de línea + letrero y tarjeta final. Ambas versiones usan el mismo nombre de archivo. Guarda una copia si necesitas conservar las dos.

```sh
node video/scripts/render-episode.mjs --all-zones --format 9x16
node video/scripts/render-episode.mjs --episode 1 --reveal classic
```

Usa una sola selección por comando. Con `--all-zones` se exportan únicamente los 15 clips de zona.

## Cámara de Caty

```sh
node video/scripts/render-episode.mjs --zone 1 --talking-head-preview
node video/scripts/render-episode.mjs --zone 1 --format 16x9 --talking-head "./tomas/Caty 01.mp4"
```

La guía sirve para colocar la toma en CapCut Pro. En horizontal, el círculo mide 372 px y queda a 24 px de los bordes derecho e inferior. En vertical, la toma ocupa los 640 px inferiores. El video se recorta al centro para llenar el espacio. La ruta local se resuelve desde donde ejecutas el comando. También puedes usar una URL de video. Si seleccionas varias zonas se reutiliza la misma toma desde el inicio en cada clip.

En Studio selecciona `TalkingHeadZone-16x9` o `TalkingHeadZone-9x16`. En `talkingHeadSrc` usa una URL o una ruta relativa a `video/public/`. Sin toma verás la guía. Activa `muted` para quitar el audio. En las composiciones `ZoneReveal` puedes activar `showSafeZone` para revisar el espacio reservado.

Para sincronizar la voz, ajusta las propiedades en Studio. Ejemplo para la zona 1:

```json
{
  "zoneId": 1,
  "revealStyle": "deck",
  "zoneHoldEndSec": 6,
  "streetCueTimesSec": [6, 8, 10, 12, 14],
  "labelCueTimesSec": [16, 19, 22, 25, 28],
  "durationInSeconds": 32,
  "muted": false
}
```

Los tiempos son segundos desde el inicio. El acercamiento termina a los 4.5 s. La primera calle debe iniciar al terminar la pausa o después. Los tiempos de cada lista deben aumentar. Deja al menos 1.6 s entre el último trazo y el primer nombre. Si omites tiempos al final, se completan con el ritmo automático. Solo las composiciones con cámara aceptan `durationInSeconds`. Una duración menor corta la secuencia y una mayor mantiene la última ficha. Ajusta el valor a la duración de la toma.

## Fuentes

- Geometría, referencias, secuencia, crédito y contacto de `../data/san-pedro-map-data.json`. Orden de las tres primeras zonas cotejado con `../source/scripts/episodio-01-zonas-1-2-3.md`.
- Imagen satelital de Google, preparada en `public/san-pedro-aerial-4k.jpg` por `../scripts/build_4k_aerial_plate.py`. El encuadre, los polígonos y los trazos usan las mismas coordenadas de 3840 × 2160 px. La exportación de video es Full HD a 30 cuadros por segundo.
- Trazos viales de OpenStreetMap (© colaboradores de OpenStreetMap, https://www.openstreetmap.org/copyright) según `osmMatched`. Las calles 7, 29, 34 y 37 tienen trazos aproximados del mapa de referencia. La calle 7 aparece en la tercera indicación de Campestre. El mapa maestro distingue estos cuatro trazos con líneas discontinuas y asteriscos.
- La división en zonas corresponde a la clasificación de Caty. Los contornos no representan límites oficiales. La resolución de la imagen no permite garantizar precisión submétrica.
- Logo original de `../public/assets/brand/ametria-logo.png`, solo en los cierres. Monograma tipográfico trazado según la guía de marca.
- Montserrat local de `@fontsource/montserrat`, pesos 400, 500, 600 y 700, licencia SIL Open Font License 1.1. Solo se incluye el audio de la toma cuando se proporciona.

## Mapa maestro

Desde la raíz, ejecuta `node scripts/build_master_map.mjs` con Brave instalado en macOS. El proceso carga Montserrat y la imagen desde el disco, revisa los 15 rótulos y los 38 números de calle, y genera un PNG de 3840 × 2160 px y un PDF horizontal de 16 × 9 pulgadas en `deliverables/para-caty/`. Las coordenadas de los rótulos están ajustadas para esta imagen. Si cambian los encuadres o los nombres, revisa la separación entre rótulos, trazos y líneas de referencia antes de distribuir el mapa.
