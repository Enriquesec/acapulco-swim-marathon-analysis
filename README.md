# Maratón Internacional Acapulco · Análisis histórico

Sitio estático (HTML + JS sin framework) con resultados históricos, estadísticas y cuadro de honor.

> **Proyecto independiente y no oficial.** No está afiliado, patrocinado ni avalado por el comité organizador del
> Maratón Internacional Acapulco ni por la empresa de cronometraje. Los resultados válidos son los que publica la organización.

## Estructura

- `index.html`: contenedor, navegación y rutas (`#/panorama`, `#/resultados`, `#/resultados/<id>`, `#/cuadro-de-honor`, `#/acerca`).
- `pages/`: secciones que se cargan dentro de `index.html`.
- `assets/scripts/app.js`: lógica de datos, gráficas y navegación.
- `assets/datasets/`: datos (`events.json`, `history_results.json`, `participants.json`, `genders.json`).
- `assets/vendor/`: Chart.js empaquetado localmente.

## Estilos

Tailwind se compila a `assets/styles/tailwind.css` (archivo versionado). Si cambias clases en HTML/JS:

```bash
npm install
npm run build:css
```

## Agregar una edición nueva

1. Añade la edición en `assets/datasets/events.json` (`edition`, `year`, `dates`, `name` con el formato `id=<granretto>_<edición>_...`).
   - `"status": "en_curso"` o `"proxima"` muestra el aviso en el panorama general.
2. Importa el PDF de resultados de GranRetto (uno por distancia; requiere `pdftotext` de poppler-utils):

   ```bash
   python3 tools/importar_resultados.py RESULTADOS_1K.pdf --edicion 67 --anio 2026 --simular   # solo revisa
   python3 tools/importar_resultados.py RESULTADOS_1K.pdf --edicion 67 --anio 2026             # escribe
   ```

   Empata a cada persona con su `participant_id` por nombre (sin acentos) y rama, crea participantes
   nuevos cuando no existen y reemplaza los registros previos de esa edición y distancia: puedes
   volver a correrlo con los resultados oficiales y sustituye a los preliminares sin duplicar.
   Si el `name` de la edición está vacío lo llena (`--evento-id` permite poner el id de GranRetto).
3. Cuando la edición termine, quita `status` (o usa `"finalizado"`) y la nota de resultados preliminares.

## Corregir el nombre de un nadador

Agrega su número de participante en `assets/datasets/name_corrections.json` con el nombre correcto y la
forma en que aparece en el PDF (`variantes`), y corre `python3 tools/corregir_nombres.py`. El importador
respeta estas correcciones al volver a cargar resultados.

## Unir dos perfiles de la misma persona

Si alguien aparece en dos perfiles (un año su nombre vino distinto), corre
`python3 tools/unir_perfiles.py PAR-DESTINO PAR-ORIGEN --simular` y luego sin `--simular`. Sus resultados
pasan al primer perfil y el enlace del segundo redirige a él.

## Publicar cambios sin que se queden en caché

`index.html` carga estilos y scripts con `?v=<versión>`, y `app.js` usa esa misma versión para pedir
las secciones y los datos. Antes de publicar un cambio de código corre:

```bash
python3 tools/nueva_version.py
```

El importador de resultados ya actualiza la versión por su cuenta. (GitHub Pages deja que el navegador
reutilice `index.html` hasta 10 minutos; después de eso todos reciben la versión nueva.)

Para probar en local: `python3 -m http.server` y abre `http://localhost:8000`.
