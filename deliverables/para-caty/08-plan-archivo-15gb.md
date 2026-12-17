# Cómo aprovechar el archivo de Caty antes de volver a grabar

**Punto de partida** · Alejandro está descargando aproximadamente 15 GB. Esta hoja describe el trabajo al recibirlos. La cobertura se calcula después de ver y autorizar los fragmentos.

**Para Caty** · Primero buscamos lo que ya grabaste. Te mandamos una hoja con imágenes pequeñas para que reconozcas los lugares dudosos y otra con las tomas que falten, agrupadas por recorrido. Así puedes resolver varias en una misma salida.

## 1 · De la descarga al catálogo

1. **Alejandro** conserva la estructura de carpetas en `originales/`, sin renombrar ni editar los videos. Guarda una segunda copia y compara las huellas SHA-256. Entrega a Hermes un inventario `archivos.csv` con encabezado `source_path,sha256,duration_ms,width,height,rotation_deg,author,permission_ref`. Usa rutas relativas, duración en milisegundos y dimensiones en píxeles. Mantén los comprobantes en una carpeta privada. Si un archivo no abre, anótalo para volver a descargarlo.
2. **Hermes** identifica duplicados por huella y analiza una copia por contenido. Conserva todas las rutas en el inventario. Trabaja sobre copias ligeras con el mismo inicio y duración del original. Divide cada video cuando cambien el lugar, el tema o el tipo de toma. Crea una miniatura por fragmento y conserva la referencia al original.
3. **Hermes** identifica el lugar por lo visible, la voz y una referencia comprobable. Contrasta con [los datos de Caty](../../data/san-pedro-map-data.json). Si la voz menciona una colonia mientras se ve otra, etiqueta lo visible y explica la diferencia. Deja en `pendientes.csv` los fragmentos sin zona confirmada, con encabezado `source_path,in_ms,out_ms,question,thumbnail`. Aquí también caben tomas generales sin ubicación. Nunca asignes la zona más cercana por descarte.
4. **Edición** valida permisos de imagen y sonido, vigencia, encuadre y privacidad. Aparta tomas con menores, rostros sin autorización, placas, domicilios, documentos o datos de clientes. Revisa también los reflejos. Si hay música ajena, silencia el clip. Si la imagen tampoco tiene permiso, se queda fuera.

## 2 · Formato exacto de entrega de Hermes

Entregar `clips.json` como arreglo de objetos y `clips.csv` con las mismas filas y columnas. Una fila por tramo continuo. Incluir todos los campos. Guardar en UTF-8, CSV separado por comas, con cabecera, comillas dobles alrededor de valores con comas y comillas internas duplicadas. En CSV, escribir los arreglos como JSON compacto, los booleanos como `true` o `false` y el valor nulo como celda vacía. Conservar los identificadores como texto.

```csv
clip_id,source_path,in_ms,out_ms,zone_id,street_numbers,landmark,clip_type,audio_usable,orientation,episode_fit,shot_ids,description,rights,privacy_ok
```

| Campo | Tipo y regla |
|---|---|
| `clip_id` | Texto único y estable. Usar la huella SHA-256 del original en minúsculas, guion, inicio, guion y fin. |
| `source_path` | Texto. Ruta relativa exacta en el inventario. Debe resolver a un original que abra. |
| `in_ms`, `out_ms` | Enteros. Inicio incluido, fin fuera del corte. Debe cumplirse `0 <= in_ms < out_ms <= duration_ms`. |
| `zone_id` | Entero de 1 a 15 según `zones[].zone`. Si cambia la zona, separar los tramos. |
| `street_numbers` | Arreglo de enteros de 1 a 38, sin repetir, en orden de aparición. Solo calles identificadas según `streets[].number`. Usar `[]` si no se reconoce ninguna. |
| `landmark` | Texto con el nombre confirmado del lugar o `null`. Preferir `landmarks[].name`. Si falta en el catálogo, conservar la confirmación de Caty en el registro. |
| `clip_type` | Un valor entre `talking_head` (Caty a cámara), `exterior_broll` (apoyo exterior), `tour` (recorrido) y `opinion` (comentario o testimonio). |
| `audio_usable` | Booleano. Solo `true` con audio limpio, autorizado y adecuado para el corte. Con `false`, usar únicamente imagen aprobada bajo la voz nueva. |
| `orientation` | `horizontal`, `vertical` o `square` según ancho y alto después de aplicar la rotación. |
| `episode_fit` | Arreglo de números enteros de episodio, sin duplicados. Iniciar con `zones[].episode` y validar contra el guion. Usar `[]` si todavía no hay encaje. |
| `shot_ids` | Arreglo de textos del `"01"` al `"73"` para usos candidatos en el episodio 1. Vacío si no aplica. Un candidato puede servir en varias tomas. |
| `description` | Texto breve de lo que efectivamente se ve, movimiento y evidencia del lugar. Sin datos personales. |
| `rights` | `pending`, `approved` o `blocked`. Para aprobar, confirmar autor y comprobante de uso en el inventario para el formato de salida. |
| `privacy_ok` | Booleano. Iniciar en `false`. Cambiar tras revisar imagen y audio del tramo que se usará. |

**Ejemplo de consulta en JSON para la toma 18** · Es un filtro sobre el catálogo, sin suponer que ya apareció el video.

```json
{"zone_id":1,"landmark":"Parque Rufino Tamayo","clip_type":"exterior_broll","rights":"approved","privacy_ok":true}
```

A los resultados pídeles al menos los 3 segundos de sendero que marca la hoja 01. Si el parque se reconoce pero solo se ve el estacionamiento, sigue buscando. La etiqueta por sí sola no basta.

## 3 · Del catálogo a las 73 tomas del episodio 1

Copiar las filas numeradas de la [lista de tomas](01-lista-tomas-broll-episodio-01.md) a una tabla de montaje. Conservar los 73 identificadores, la frase y la duración. Hay tramos a cámara, animaciones y cierre, además de apoyos reales.

| Tomas | Qué resolver primero |
|---|---|
| 01–06 | Mantener la presentación nueva y la apertura de Remotion. |
| 07–26 | Zona 1. Buscar frentes y torres para 11–12, servicios y oficinas para 14–17, sendero para 18 y andador para 19. Distinguir imágenes de otra época de la panorámica actual para 22–23. En 24, [VERIFICAR con tu experiencia] horarios y cruces. En 25, [VERIFICAR número de colegios y centros comerciales]. |
| 27–48 | Zona 2. Conservar la transición y los trazos. Buscar San Patricio y casas para 33–36, club para 37, camellón y Parque de los Hoyos para 38, oficinas para 39. En 46, [VERIFICAR nombres] de los parques de Colorines con Caty. |
| 49–67 | Zona 3. Buscar caminata para 50, comercios para 54, casas para 56 y parque para 57. Reutilizar 54 y 57 en 63 si ayudan al relato. En 67, [VERIFICAR] número de departamentos en Arboleda. Omitir el dato mientras siga abierto. |
| 68–73 | Reservar el cierre y la invitación a pedir la guía para Caty a cámara. Mantener la tarjeta final propia. |

1. **Cruzar** por zona, lugar, acción y duración de la frase. Usar `rights=approved` y `privacy_ok=true`. Probar primero el encuadre horizontal para YouTube y después el recorte vertical para el Short. Si se pierde el punto de interés, buscar otra toma. Reservar la voz de Caty como pista principal.
2. **Montar** en CapCut Pro. Importar los originales elegidos, marcar entrada y salida y colocar el apoyo sobre la frase. No estirar una toma corta. Volver a Caty o combinar tramos del mismo sitio. Conservar la [secuencia del mapa](02-secuencia-mapa-y-textos-episodio-01.md) al nombrar las avenidas.
3. **Registrar** en `montaje.csv` con cabecera `shot_id,format,clip_id,in_ms,out_ms,status,reason`. Una fila por fragmento y formato (`16:9` o `9:16`). Estados permitidos `archivo`, `camara`, `mapa`, `tarjeta`, `verificar` o `grabar`. Si no hay clip, dejar vacíos su identificador y tiempos. Anotar motivo y copiar los usos finales al [registro de fuentes](05-registro-fuentes-activos.md), con autor, permiso y tiempos en el corte.
4. **Cerrar huecos** comprobando que el montaje horizontal cubra del 01 al 73 sin saltos. Contar identificadores distintos, aunque una frase tenga varios apoyos. Pasar `verificar` a la [lista de preguntas](03-preguntas-y-verificar-caty.md). Entregar a Caty solo las filas `grabar` con lugar, acción, duración y formato. Si el apoyo es opcional y funciona su explicación a cámara, quitar esa salida de la agenda.

## 4 · Reservar desde ahora los recorridos de las zonas 4 a 15

Agrupar el catálogo por zona y episodio. Esta es la agrupación de trabajo del mapa de Caty. Al recibir cada guion, cruzar los apoyos con las frases en su orden real y revisar cada marca [VERIFICAR] antes de rotular.

| Episodio | Zonas | Búsqueda inicial para evitar otra vuelta |
|---|---|---|
| 2 | 4 Chipinque / Valle de San Ángel · 5 Carrizalejo / Jerónimo Siller | Club Alpino Chipinque y vistas de montaña, sin fijar una sola calle como límite. Parque Los Olivos sobre Jerónimo Siller junto a Nuestra Señora Reina de los Ángeles y Parque El Caído sobre Alfonso Reyes. |
| 3 | 6 Sta. Engracia / Centrito / Fuentes del Valle · 7 Del Valle / Los Ríos | Andadores, comercios y recorridos por las calzadas. Separar por tramo visible. |
| 4 | 8 Bosques / Lomas del Valle · 9 Pedregal / El Rosario | Accesos, pendientes y calles arboladas. Pedir a Caty que ubique las vistas similares. |
| 5 | 10 Mirasierra / Palo Blanco · 11 La Cima / Villamontaña | Comparar tomas abiertas de las calles y acercamientos a las entradas. |
| 6 | 12 Callejones / Casco Urbano · 13 Valle Poniente / Jiménez | Buscar recorridos continuos por callejones y tomas de conexión hacia Jiménez. |
| 7 | 14 San Pedro Poniente · 15 Santa Catarina / Valle Poniente | Verificar la ubicación antes de separar los accesos. Mantener el nombre San Pedro Poniente para la zona 14. |

**Caty Erhard · Asesora inmobiliaria certificada**  
Las 15 zonas y las 38 calles son una clasificación propia de Caty Erhard. La división oficial del municipio comprende 6 sectores (K1–K6). En cada mapa o lista de calles, conservar esta firma y nota sin logo de AMETRÍA.
