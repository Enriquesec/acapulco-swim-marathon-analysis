# Maratón Internacional Acapulco · Análisis histórico

Sitio estático (HTML + JS sin framework) con resultados históricos, estadísticas y cuadro de honor.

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
2. Agrega los registros a `history_results.json` con `evento` igual al `name` de la edición y el mismo `participant_id` para las personas que ya existen.
3. Cuando la edición termine, quita `status` (o usa `"finalizado"`).

Para probar en local: `python3 -m http.server` y abre `http://localhost:8000`.
