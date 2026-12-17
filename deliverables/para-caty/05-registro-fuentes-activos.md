# Episodio 1 · Registro de fuentes y tomas

**Regla de edición.** Anota de dónde salió cada toma antes de incorporarla. La primera tabla identifica el material del proyecto. La segunda indica qué falta conseguir. La última se llena con el archivo y el fragmento que realmente queden en el corte.

**En todos los mapas y listas de calles**  
Caty Erhard · Asesora inmobiliaria certificada  
Las 15 zonas y las 38 calles son una clasificación propia de Caty Erhard. La división oficial del municipio comprende 6 sectores (K1–K6). Mantener firma y nota sin logo de AMETRÍA.

## 1. Material del proyecto

Las rutas parten de la carpeta principal del proyecto. Los números corresponden a la [lista de tomas del episodio](01-lista-tomas-broll-episodio-01.md).

| Clave y uso | Origen y ubicación | Alcance y revisión |
|---|---|---|
| M1 · Mapa base, zonas y calles | Clasificación de Caty Erhard. Láminas 5–7 de su presentación, datos en `source/caty-deck/zones.json`, `source/caty-deck/streets.json` y texto en `source/caty-deck/page-text.json`. | Los archivos extraídos están en el proyecto. Se solicitó la presentación y el PDF para cotejar las láminas originales. |
| M2 · Datos para animación y sitio | `scripts/build_san_pedro_map_data.py` reúne M1, guía y guion en `data/san-pedro-map-data.json`. Incluye 15 zonas, 38 calles y 15 puntos de referencia. El proceso documenta cruces de OpenStreetMap como referencia de ubicación. | La división es de Caty. Los trazos son orientativos. Para los dos nombres sin trazo propio, seguir las precauciones de la hoja 02. |
| V1 · Tomas 06–10, 21, 27–32, 42–44, 48–49 y 51–52 | Cartografía vectorial y animación originales en Remotion a partir de M1 y M2. Composiciones en `video/src/Atlas.tsx` y `video/src/MapFilm.tsx`. Salidas 00 a 03 en `deliverables/para-caty/videos/`. | Identificar formato y archivo según la [hoja 02](02-secuencia-mapa-y-textos-episodio-01.md). Reutilizar en 39, 56 y 59 si entra el mapa. Sin imágenes de terceros, bancos de video ni tomas de otros canales. |
| W1 · Mapa 3D del sitio | Google Maps Platform, Photorealistic 3D Tiles API, con la clave autorizada del proyecto. Integración en `src/components/scene/Google3DTilesLayer.tsx`. | Uso interactivo en el sitio. Mantener visible la atribución superpuesta de Google y sus proveedores. No incluir esa capa en los videos previstos. |
| W2 · Tomas 53, 55 y 67 | Modelos arquitectónicos propios hechos en Blender. `public/models/tower-arbol.glb`, `public/models/tower-dahlia.glb` y `public/models/tower-punto-central.glb`. Contexto en `public/models/*.glb`. | Para video, preparar una vista de los modelos sin W1 y registrar el archivo exportado. Identificarla como «Modelo 3D». Si falta la vista, usar una toma propia de Caty. |
| B1 · Toma 73 | Logo de AMETRÍA en `public/assets/brand/ametria-logo.png`. Copia para Remotion en `video/public/ametria-logo.png`. Pantalla final en `video/src/EndCard.tsx`. | Conservar los colores del original. CATY ERHARD, debajo «Cuarta generación en bienes raíces.», teléfono grande 81 8087 2002 y logo más pequeño al pie. Sin ciudad, zona ni año. |
| B2 · Retrato y fotos de propiedades | Material de Caty y AMETRÍA. Retrato en `public/assets/brand/caty-portrait.webp`. Fotografías en `public/assets/listings/`. La ficha de origen de cada propiedad se consulta en `src/data/listings.ts`, campo `sourceUrl`. | Disponibles como referencia del sitio. Antes de usarlos en miniatura o video, registrar archivo, ficha, autor y autorización para ese uso. Evitar datos de clientes. |
| B3 · Tipografía y monograma | Montserrat en `video/package.json` mediante `@fontsource/montserrat`. Versión de trabajo del monograma CE en `video/src/theme.tsx`. | Original de CE o visto bueno de Caty pendiente. Ver B4 en la hoja 03. |
| G1 · Voz, frases y decisiones de edición | `source/scripts/episodio-01-zonas-1-2-3.md`, `source/guia-caty-videos.md`, `source/brand/direccion-de-marca-caty-erhard.md` y `source/voice/voice-memo-caty.es.txt`. | La nota de voz orienta la propuesta del estacionamiento. No es audio para publicar. El documento de ideas de apoyo se consultó solo como referencia. |

## 2. Material pendiente de Caty y del equipo

[Carpeta de tomas de Caty en Google Drive](https://drive.google.com/drive/folders/1Sk6CayvRAyXBKpmEnkUL1VnS_9oGRl7g) · Acceso pendiente. Ningún archivo de esa carpeta se da por recibido. Primero revisar el material disponible y después grabar lo que falte.

| Clave | Tomas previstas | Qué buscar o grabar | Estado |
|---|---|---|---|
| C1 · Cámara y voz | 01–05, 07–72 donde hable Caty | Grabación original de Caty en casa. Guardar cámara y voz limpias, con las pausas de los tres bloques. | Por grabar o recibir. |
| C2 · Valle Oriente | 11–19, 22–24 | Viviendas, servicios, hoteles, oficinas, Parque Rufino Tamayo y cruces. Archivo personal de otra época solo si Caty reconoce el lugar y confirma el origen. | Revisar Drive. Completar con tomas propias. |
| C3 · Campestre | 33–40, 42–47 | Recorrido en carro filmado por acompañante, fachadas, exterior del club, camellones, oficinas y parques. | Revisar Drive. Identificar los parques con Caty. |
| C4 · Arboleda y Vereda Alta | 50, 53–61, 63–67 | Andadores, torres, Punto Central, Montebello, casas, parque, hotel y comercios. Exteriores propios como alternativa a W2. | Revisar Drive. Confirmar nombres y ubicación. |
| C5 · Logos | 14–17, 25, 33, 37, 39–40, 53–55, 58–60 | Catálogo de íconos de Caty. Hospital, tienda, colegios, centros comerciales, hoteles, corporativos, club, desarrollos y comercios. | Pendiente de aprobación por institución. Usar texto mientras tanto. |
| C6 · Sonido | Todo el episodio | Voz de Caty y ambiente propio identificado. | Sin música elegida. Si se agrega, registrar pista, autor, licencia, comprobante y plataformas autorizadas. |

## 3. Bitácora del corte final

Duplica una fila por archivo y por fragmento usado. Si repites una toma en un Short, añade su salida vertical. Cuando intervengan varias capas, registra cada una. Usa el nombre exacto del archivo y conserva el comprobante con el material.

| Toma y formato | Clave y archivo o enlace | Autor, fecha y lugar | Entrada y salida del original | Entrada y salida en edición | Permiso o comprobante y crédito | Estado |
|---|---|---|---|---|---|---|
| 06 · 16:9 | V1 · `00-mapa-15-zonas-16x9.mp4` | Equipo de producción · mapa de Caty | Por elegir | Por montar | Firma y nota de esta hoja | Revisar en corte final |
| 01 · 16:9 | C1 · pendiente | Caty · por registrar | — | — | Confirmar archivo original | Pendiente |
| ___ | ___ | ___ | ___ | ___ | ___ | ___ |

**Antes de exportar**, revisa que cada toma tenga fuente y permiso, que el crédito se lea completo y que no aparezcan placas, domicilios ni nombres de clientes. Si no puedes identificar un archivo, vuelve a la cámara de Caty o a la animación propia correspondiente.
