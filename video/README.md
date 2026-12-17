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
- El mapa general dura 10 s. Cada zona abre con 2 s de contexto y 2.5 s de acercamiento. A partir de 4.5 s se dibuja una calle cada 2.8 s. Los cierres duran 6 s.
- Para ajustar los episodios siguientes, completa `scriptAvenueOrder` en los datos canónicos. Si está vacío, se usa la lista `streetNumbers` de la zona. Revisa el orden con el guion antes de publicar.

## Fuentes

- Geometría, referencias, secuencia, crédito y contacto de `../data/san-pedro-map-data.json`. Orden de las tres primeras zonas cotejado con `../source/scripts/episodio-01-zonas-1-2-3.md`.
- Arte vectorial propio. El río, las curvas de nivel y las tramas de las áreas verdes son ilustraciones orientativas. Los centros de las dos áreas verdes provienen de los puntos de referencia del mapa.
- Logo original de `../public/assets/brand/ametria-logo.png`, solo en los cierres. Monograma tipográfico trazado según la guía de marca.
- Montserrat local de `@fontsource/montserrat`, pesos 400, 500, 600 y 700, licencia SIL Open Font License 1.1. No se usan tomas ni audio de terceros.
