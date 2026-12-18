# Mapas de Caty Erhard

Desde la raíz del proyecto, con Node.js 22 o posterior y pnpm:

```sh
pnpm --dir video install --frozen-lockfile
pnpm --dir video exec tsc --noEmit
pnpm --dir video studio
node video/scripts/render-episode.mjs --episode 1
node video/scripts/verify-episode-1.mjs
```

La salida va a `deliverables/para-caty/videos/`. Los clips son mudos para editar con la voz de Caty. La verificación del primer episodio requiere FFmpeg y ffprobe. Decodifica cada archivo, revisa las medidas, el formato, los cuadros y la duración, y guarda una imagen por calle y por cierre en `previews/`.

Para exportar solo una zona:

```sh
node video/scripts/render-episode.mjs --zone 1 --format 16x9
node video/scripts/render-episode.mjs --zone 14 --format 9x16
```

Sin `--format` se generan las dos proporciones. El mapa general solo se genera en horizontal. El mapa general y las pantallas finales comparten nombres entre episodios. Guarda una copia del mapa general antes de cambiar de episodio si necesitas conservar la selección anterior. Puedes indicar la ruta de Chromium con `REMOTION_BROWSER_EXECUTABLE`. En su ausencia se usa el navegador local de Playwright si está disponible o el de Remotion.

## Montaje

- En Studio, activa `showSafeZone` solo para revisar el espacio de la cámara. En horizontal, usa un círculo de hasta 372 px a 24 px de los bordes inferior y derecho. En vertical, queda libre el tercio inferior de cada mapa.
- El mapa general dura 10 s. Cada zona abre con 2 s de contexto y 2.5 s de acercamiento. A partir de 4.5 s aparece una calle cada 2.8 s en el orden del guion: primero se traza la línea de la calle y de inmediato aparece su letrero sobre el mapa (una calle + su nombre a la vez, nunca en dos fases separadas). Al terminar las calles, se muestra durante 5 s la tarjeta de datos de la zona (colegios, centros comerciales, rango aproximado de precios, época de construcción y perfil de familias), cargada desde `../data/zone-talking-points.json` y marcada como pendiente hasta verificarse con Caty. Los cierres duran 6 s.
- Para ajustar los episodios siguientes, completa `scriptAvenueOrder` en los datos canónicos. Si está vacío, se usa la lista `streetNumbers` de la zona. Revisa el orden con el guion antes de publicar.

## Fuentes

- Geometría, referencias, secuencia, crédito y contacto de `../data/san-pedro-map-data.json`. Orden de las tres primeras zonas cotejado con `../source/scripts/episodio-01-zonas-1-2-3.md`.
- Imagen satelital de Google, preparada en `public/san-pedro-aerial-4k.jpg` por `../scripts/build_4k_aerial_plate.py`. El encuadre, los polígonos y los trazos usan las mismas coordenadas de 3840 × 2160 px. La exportación de video es Full HD a 30 cuadros por segundo.
- Trazos viales de OpenStreetMap (© colaboradores de OpenStreetMap, https://www.openstreetmap.org/copyright) según `osmMatched`. Las calles 7, 29, 34 y 37 tienen trazos aproximados del mapa de referencia. La calle 7 aparece en la tercera indicación de Campestre. El mapa maestro distingue estos cuatro trazos con líneas discontinuas y asteriscos.
- La división en zonas corresponde a la clasificación de Caty. Los contornos no representan límites oficiales. La resolución de la imagen no permite garantizar precisión submétrica.
- Logo original de `../public/assets/brand/ametria-logo.png`, solo en los cierres. Monograma tipográfico trazado según la guía de marca.
- Montserrat local de `@fontsource/montserrat`, pesos 400, 500, 600 y 700, licencia SIL Open Font License 1.1. Los clips no incluyen música ni voz.

## Mapa maestro

Desde la raíz, ejecuta `node scripts/build_master_map.mjs` con Brave instalado en macOS. El proceso carga Montserrat y la imagen desde el disco, revisa los 15 rótulos y los 38 números de calle, y genera un PNG de 3840 × 2160 px y un PDF horizontal de 16 × 9 pulgadas en `deliverables/para-caty/`. Las coordenadas de los rótulos están ajustadas para esta imagen. Si cambian los encuadres o los nombres, revisa la separación entre rótulos, trazos y líneas de referencia antes de distribuir el mapa.
