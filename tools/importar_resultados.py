#!/usr/bin/env python3
"""
Importa resultados de GranRetto (1K o 5K) al dataset del sitio, desde un PDF o desde la página web.

Uso:
    python3 tools/importar_resultados.py RESULTADOS_1K.pdf --edicion 67 --anio 2026
    python3 tools/importar_resultados.py RESULTADOS_1K.pdf --edicion 67 --anio 2026 --simular
    # Página de resultados (https://www.granretto.com/resultados/detalle?id=NNN) guardada como .html:
    # importa todas las distancias que traiga, o solo una con --distancia 5K
    python3 tools/importar_resultados.py detalle.html --edicion 67 --anio 2026 --evento-id 297

Qué hace:
  1. Del PDF extrae el texto con `pdftotext -layout` (paquete poppler-utils); de la página web lee la
     tabla completa que viene incluida en el HTML (no hace falta navegar sus filtros).
  2. Lee cada fila: número, lugar general, lugar en rama, lugar en categoría, tiempo, nombre y equipo.
  3. Completa los nombres de categoría que el PDF corta (p. ej. "9 - 10 AÑOS FE" -> "... FEMENIL").
  4. Empata a cada persona con el catálogo existente por nombre normalizado (sin acentos ni
     mayúsculas) + rama. Si no existe, crea un participante nuevo (PAR-xxxxx).
  5. Reemplaza los registros previos de esa edición y distancia (se puede volver a correr con los
     resultados oficiales y sustituye a los preliminares sin duplicar).

No toca la procedencia (estado): el PDF solo trae el equipo/club.
"""

import argparse
import html
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from corregir_nombres import apply_corrections, load_corrections  # noqa: E402
from quitar_contacto import tiene_contacto  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / 'assets' / 'datasets'

ROW = re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)\s+(\S.*?)\s*$')
SECTION = re.compile(r'^(\dK)\s+(VARONIL|FEMENIL|ATLETAS ESPECIALES)$')
EXPLICIT_GENDER = re.compile(r'\b(VARONIL|FEMENIL)\b')
CATEGORY = re.compile(r'^\dK\s')
# Categorías mal configuradas en el cronometraje, p. ej. "19-24 Female" dentro de la rama varonil.
# Se importan con la rama de la sección y sin lugar en categoría (ese lugar no corresponde a una categoría real).
ODD_CATEGORY = re.compile(r'^(\d+)\s*-\s*(\d+)\s+(?:FEMALE|MALE|F|M)$', re.IGNORECASE)
GENDER_FRAGMENTS = {
    'FEMENIL': ['F', 'FE', 'FEM', 'FEME', 'FEMEN', 'FEMENI', 'FEMENIL'],
    'VARONIL': ['V', 'VA', 'VAR', 'VARO', 'VARON', 'VARONI', 'VARONIL'],
}
SKIP_PREFIXES = ('PRELIMINARES', 'OFICIALES', 'MARATON', 'MARATÓN', 'Page:', 'Place', 'Bib Num', 'Timing by')


def normalize(text):
    text = unicodedata.normalize('NFD', text or '')
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    return re.sub(r'\s+', ' ', text).strip().lower()


def title_case(name):
    words = re.sub(r'\s+', ' ', name).strip().split(' ')
    return ' '.join(w[:1].upper() + w[1:].lower() if w else w for w in words)


def clean_category(raw, gender):
    text = re.sub(r'\s+-\s*$', '', raw.strip())          # "... FE -" = continuación en otra página
    text = re.sub(r'\bCON ALE\w*$', 'CON ALETAS', text)
    words = text.split(' ')
    if words and words[-1] in GENDER_FRAGMENTS[gender]:
        words = words[:-1]
    text = ' '.join(words)
    if gender not in text:
        text = f'{text} {gender}'
    return text


NO_TEAM = {'', '.', '-', ':)', 'na', 'n/a', 'n.a.', 'no', 'ninguno', 'ninguna', 'sin equipo', 's/n', 'sn',
           'none', 'ok', 'si', 'x', 'no tengo', 'no aplica'}


def clean_team(raw):
    """El PDF trae lo que cada persona escribió como club; quita vacíos, teléfonos y correos."""
    team = re.sub(r'\s+', ' ', raw or '').strip()
    if normalize(team) in NO_TEAM or tiene_contacto(team):
        return ''
    return title_case(team)


def parse_time(value):
    """Acepta mm:ss, h:mm:ss y décimas (los resultados oficiales traen p. ej. 22:36.8); redondea al segundo."""
    parts = value.split(':')
    total = round(float(parts[-1])) + int(parts[-2]) * 60 + (int(parts[-3]) * 3600 if len(parts) == 3 else 0)
    return total // 3600, total // 60 % 60, total % 60


def parse_pdf(pdf_path):
    try:
        text = subprocess.run(['pdftotext', '-layout', str(pdf_path), '-'],
                              check=True, capture_output=True, text=True).stdout
    except FileNotFoundError:
        sys.exit('Falta pdftotext (instala poppler-utils).')

    rows, unparsed = [], []
    distance = gender = category = None
    odd_category = False
    for line in text.split('\n'):
        stripped = line.strip()
        if not stripped or stripped == '.' or stripped.startswith(SKIP_PREFIXES) or re.match(r'^\d\d/\d\d/\d\d', stripped):
            continue
        section = SECTION.match(stripped)
        if section:
            distance, gender = section.groups()
            category = None
            odd_category = False
            if gender not in GENDER_FRAGMENTS:   # p. ej. "1K ATLETAS ESPECIALES": la rama viene en cada categoría
                gender = None
            continue
        row = ROW.match(line)
        if row:
            if not (distance and gender and category):
                unparsed.append(line)
                continue
            _bib, place_all, place_sex, place_div, time_value, rest = row.groups()
            parts = re.split(r'\s{2,}', rest, maxsplit=1)
            rows.append({
                'lugar_general': int(place_all),
                'lugar_rama': int(place_sex),
                'lugar_categoria': None if odd_category else int(place_div),
                'tiempo': time_value,
                'nombre': parts[0].strip(),
                'equipo': parts[1].strip() if len(parts) > 1 else '',
                'distancia': distance,
                'sexo': gender,
                'categoria': category,
            })
            continue
        if CATEGORY.match(stripped):
            explicit = EXPLICIT_GENDER.search(stripped)
            if explicit:
                gender = explicit.group(1)
            if gender:
                category = clean_category(stripped, gender)
                odd_category = False
                continue
        odd = ODD_CATEGORY.match(stripped)
        if odd and distance and gender:
            category = f'{distance} {odd.group(1)} - {odd.group(2)} AÑOS {gender}'
            odd_category = True
            continue
        unparsed.append(line)
    return rows, unparsed


def parse_web(path):
    """Lee la tabla de resultados que la página de GranRetto trae incluida como JSON («resultados»)."""
    source = Path(path).read_text(encoding='utf-8', errors='replace')
    start = source.find('"resultados":[')
    if start < 0:
        sys.exit('No se encontró la tabla de resultados en la página.')
    depth, begin = 0, start          # retroceder hasta la llave que abre el objeto que la contiene
    while begin > 0:
        begin -= 1
        if source[begin] == '}':
            depth += 1
        elif source[begin] == '{':
            if depth == 0:
                break
            depth -= 1
    data, _ = json.JSONDecoder().raw_decode(source[begin:])
    columns = data['_encabezado']
    rows, unparsed, seen = [], [], {}
    for raw in data['resultados']:
        item = {columns[int(k)]: html.unescape(v) if isinstance(v, str) else v for k, v in raw.items() if k.isdigit()}
        category = re.sub(r'\s+', ' ', item.get('_categoria') or '').strip()
        name = re.sub(r'\s+', ' ', f"{item.get('_nombre') or ''} {item.get('_apellidos') or ''}").strip()
        gender = EXPLICIT_GENDER.search(category)
        time_value = (item.get('_tiempo_oficial') or item.get('_tiempo_chip') or '').strip()
        if not (gender and CATEGORY.match(category) and name and re.match(r'^\d{1,2}:\d{2}', time_value)):
            unparsed.append(f"{item.get('_num_competidor')} {name} | {category} | {time_value}")
            continue
        row = {
            'lugar_general': int(item['_lugar_general']),
            'lugar_rama': int(item['_lugar_rama']),
            'lugar_categoria': int(item['_lugar_categoria']),
            'tiempo': time_value,
            'nombre': name,
            'equipo': (item.get('Equipo') or '').strip(),
            'distancia': category.split(' ')[0],
            'sexo': gender.group(1),
            'categoria': category,
        }
        # La página a veces repite a una persona (una vez en MAYÚSCULAS, con otro número) con el mismo tiempo.
        key = (row['distancia'], normalize(name), time_value)
        if key in seen:
            skipped = name
            if seen[key]['nombre'].isupper() and not name.isupper():
                skipped = seen[key]['nombre']
                seen[key].update(row)
            unparsed.append(f"(repetido, se omite) {skipped} | {category} | {time_value}")
            continue
        seen[key] = row
        rows.append(row)
    return rows, unparsed


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('archivo', help='PDF de resultados, o la página de resultados de GranRetto guardada (.html).')
    parser.add_argument('--edicion', type=int, required=True)
    parser.add_argument('--anio', type=int, required=True)
    parser.add_argument('--evento-id', default='0', help='Id del evento en GranRetto, si se conoce (por defecto 0).')
    parser.add_argument('--distancia', help='Con la página web: importar solo esta distancia (p. ej. 5K).')
    parser.add_argument('--simular', action='store_true', help='Solo muestra el resumen; no escribe archivos.')
    args = parser.parse_args()

    is_pdf = Path(args.archivo).suffix.lower() == '.pdf'
    rows, unparsed = parse_pdf(args.archivo) if is_pdf else parse_web(args.archivo)
    if not rows:
        sys.exit('No se encontraron resultados en el archivo.')
    distances = sorted({r['distancia'] for r in rows})
    if is_pdf and len(distances) != 1:
        sys.exit(f'Se esperaba una sola distancia por PDF y se encontraron: {distances}')
    if args.distancia:
        if args.distancia.upper() not in distances:
            sys.exit(f'El archivo no trae la distancia {args.distancia}; trae: {distances}')
        distances = [args.distancia.upper()]
    for distance in distances:
        importar(args, distance, [r for r in rows if r['distancia'] == distance],
                 [line for line in unparsed if f'| {distance} ' in line] if not is_pdf else unparsed)
        print()


def importar(args, distance, rows, unparsed):
    events_path = DATASETS / 'events.json'
    results_path = DATASETS / 'history_results.json'
    participants_path = DATASETS / 'participants.json'
    events = json.loads(events_path.read_text(encoding='utf-8'))
    results = json.loads(results_path.read_text(encoding='utf-8'))
    participants = json.loads(participants_path.read_text(encoding='utf-8'))

    event = next((e for e in events if e.get('edition') == args.edicion), None)
    event_name = (event or {}).get('name') or f'id={args.evento_id}_{args.edicion}_maratón_internacional_acapulco_{args.anio}'

    # Quitar registros previos de esta edición y distancia (reimportación idempotente)
    previous = {r['participant_id']: r for r in results if r.get('evento') == event_name and r.get('distancia') == distance}
    results = [r for r in results if not (r.get('evento') == event_name and r.get('distancia') == distance)]
    replaced = len(previous)

    # Índice de participantes por nombre normalizado + rama; con su última edición para desempatar
    last_edition = defaultdict(int)
    for r in results:
        match = re.match(r'id=\d+_(\d+)_', r.get('evento', ''))
        if match:
            last_edition[r['participant_id']] = max(last_edition[r['participant_id']], int(match.group(1)))
    # Se busca por el nombre del catálogo y también por cada forma en que aparece en sus resultados:
    # a veces el catálogo guarda una variante con error («Rodruiguez») y los resultados la correcta.
    # Primero se empata con el nombre principal (catálogo) y, si no hay, con las variantes. Así un perfil
    # que en el pasado juntó a dos personas («Jan» y «Joan Nava Gonzalez») se queda con su nombre principal.
    by_id = {p['participant_id']: p for p in participants}
    index = defaultdict(list)
    variant_index = defaultdict(list)
    for p in participants:
        index[(normalize(p.get('nombre_completo')), p.get('sexo'))].append(p)
    # Nombres corregidos a petición del nadador: su forma en el PDF sigue apuntando al mismo perfil.
    corrections = load_corrections()
    for participant_id, fix in corrections.items():
        p = by_id.get(participant_id)
        for variant in (fix.get('variantes') or []) if p else []:
            key = (normalize(variant), p.get('sexo'))
            if p not in index[key]:
                index[key].append(p)
    for r in results:
        participant = by_id.get(r.get('participant_id'))
        if not participant:
            continue
        key = (normalize(r.get('nombre_completo')), participant.get('sexo'))
        if participant not in index.get(key, []) and participant not in variant_index[key]:
            variant_index[key].append(participant)
    next_id = max(int(p['participant_id'].split('-')[1]) for p in participants) + 1

    used_ids = set()
    stats = Counter()
    new_records = []
    row_names = []
    assigned = {}
    assigned_by_name = {}
    # Orden de empate: 1) nombre principal con historial, 2) variante con historial, 3) perfiles sin otras
    # ediciones (creados al importar antes esta misma edición: conservan su número y sus enlaces compartidos).
    has_history = lambda p: last_edition[p['participant_id']] > 0
    passes = (
        (index, has_history, 'existentes'),
        (variant_index, has_history, 'existentes (por variante de nombre)'),
        (index, lambda p: not has_history(p), 'ya importados antes en esta edición'),
    )
    for lookup, accepts, label in passes:
        for position, row in enumerate(rows):
            if position in assigned:
                continue
            key = (normalize(row['nombre']), row['sexo'])
            candidates = [p for p in lookup.get(key, []) if p['participant_id'] not in used_ids and accepts(p)]
            if not candidates:
                continue
            candidates.sort(key=lambda p: last_edition[p['participant_id']], reverse=True)
            assigned[position] = candidates[0]
            used_ids.add(candidates[0]['participant_id'])
            stats[label] += 1
            if len(candidates) > 1:
                stats['homonimos (se eligió el más reciente)'] += 1

    for position, row in enumerate(rows):
        key = (normalize(row['nombre']), row['sexo'])
        if position in assigned:
            participant = assigned[position]
        else:
            participant = {
                'participant_id': f'PAR-{next_id:05d}',
                'nombre_completo': title_case(row['nombre']),
                'sexo': row['sexo'],
                'edad_categorias': [],
                'procedencias': [],
            }
            next_id += 1
            participants.append(participant)
            by_id[participant['participant_id']] = participant
            index[key].append(participant)
            stats['nuevos'] += 1
        used_ids.add(participant['participant_id'])
        assigned_by_name[key] = participant['participant_id']

        age = re.search(r'(\d+)\s*-\s*(\d+)', row['categoria'])
        if age:
            label = f'{age.group(1)} - {age.group(2)}'
            if label not in participant.setdefault('edad_categorias', []):
                participant['edad_categorias'].append(label)

        hours, minutes, seconds = parse_time(row['tiempo'])
        total_minutes = round(hours * 60 + minutes + seconds / 60, 4)
        new_records.append({
            'history_id': f"{participant['participant_id']}|{event_name}|{distance}",
            'participant_id': participant['participant_id'],
            'nombre_completo': participant['nombre_completo'],
            'evento': event_name,
            'distancia': distance,
            'categoria': row['categoria'],
            'sexo': row['sexo'],
            'procedencia': '',
            'time_hours': hours,
            'time_minutes': minutes,
            'time_seconds': seconds,
            'tiempo_label': f'{hours:02d}:{minutes:02d}:{seconds:02d}',
            'tiempo_minutos': total_minutes,
            'lugar_general': row['lugar_general'],
            'lugar_rama': row['lugar_rama'],
            'lugar_categoria': row['lugar_categoria'],
            'equipo': clean_team(row['equipo']),
        })
        row_names.append(normalize(row['nombre']))

    print(f'Archivo: {args.archivo}')
    print(f'Distancia {distance} · edición {args.edicion} ({args.anio}) · evento "{event_name}"')
    print(f'Filas leídas: {len(rows)} · líneas sin interpretar: {len(unparsed)}')
    for line in unparsed[:10]:
        print('   ?', line.strip())
    print(f'Registros previos reemplazados: {replaced}')
    for label, value in stats.items():
        print(f'  {label}: {value}')
    print(f'Categorías: {len({r["categoria"] for r in rows})}')

    if args.simular:
        print('Simulación: no se escribió nada.')
        return

    results.extend(new_records)

    # El nombre del perfil es la forma que más se repite en sus resultados (corrige catálogos con errores
    # de captura como «Rodruiguez» cuando casi todos sus resultados dicen «Rodriguez»).
    name_counts = defaultdict(Counter)
    for r in results:
        name_counts[r['participant_id']][r['nombre_completo']] += 1
    renamed = 0
    for participant in participants:
        counts = name_counts.get(participant['participant_id'])
        if not counts:
            continue
        top, top_count = counts.most_common(1)[0]
        if top != participant['nombre_completo'] and top_count > counts.get(participant['nombre_completo'], 0):
            participant['nombre_completo'] = top
            renamed += 1
    apply_corrections(participants, results, corrections)
    for record in new_records:
        record['nombre_completo'] = by_id[record['participant_id']]['nombre_completo']
    if renamed:
        print(f'Nombres de perfil corregidos a su forma más usada: {renamed}')

    # Participantes que se quedaron sin resultados (p. ej. creados por una importación anterior de esta
    # misma edición cuyo nombre cambió en la versión nueva del PDF).
    with_results = {r['participant_id'] for r in results}
    orphans = [p for p in participants if p['participant_id'] not in with_results]
    redirects_path = DATASETS / 'redirects.json'
    redirects = json.loads(redirects_path.read_text(encoding='utf-8')) if redirects_path.exists() else {}
    if orphans:
        participants = [p for p in participants if p['participant_id'] in with_results]
        print(f'Participantes sin resultados eliminados: {len(orphans)}')
        # Los enlaces ya compartidos a esos perfiles llevan al perfil que ahora tiene su resultado.
        for orphan in orphans:
            target = assigned_by_name.get((normalize(orphan.get('nombre_completo')), orphan.get('sexo')))
            old = previous.get(orphan['participant_id'])
            if not target and old:
                # Nombre que la versión anterior traía cortado («Elisa» → «Elisa Contreras Urban»):
                # mismo resultado (categoría y tiempo) y un nombre empieza con el otro.
                old_name = normalize(old.get('nombre_completo'))
                matches = [record['participant_id'] for record, name in zip(new_records, row_names)
                           if record['categoria'] == old['categoria']
                           and abs(record['tiempo_minutos'] - old['tiempo_minutos']) <= 2 / 60 + 1e-6
                           and (name.startswith(old_name) or old_name.startswith(name))]
                target = matches[0] if len(matches) == 1 else None
            if target and target != orphan['participant_id']:
                redirects[orphan['participant_id']] = target
    # Resolver cadenas (A→B→C) y quitar redirecciones hacia perfiles que ya no existen
    for source in list(redirects):
        target, seen = redirects[source], {source}
        while target in redirects and target not in seen:
            seen.add(target)
            target = redirects[target]
        if target in with_results and source not in with_results:
            redirects[source] = target
        else:
            del redirects[source]
    if event:
        event['name'] = event_name
    else:
        events.append({'id': max(e['id'] for e in events) + 1, 'name': event_name,
                       'edition': args.edicion, 'year': args.anio, 'dates': str(args.anio)})
    dump = lambda data: json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    results_path.write_text(dump(results), encoding='utf-8')
    participants_path.write_text(dump(participants), encoding='utf-8')
    events_path.write_text(dump(events), encoding='utf-8')
    redirects_path.write_text(dump(dict(sorted(redirects.items()))), encoding='utf-8')

    # Nueva versión en index.html para que los navegadores no usen los datos viejos guardados
    index_path = ROOT / 'index.html'
    version = datetime.now().strftime('%Y%m%d-%H%M')
    html = index_path.read_text(encoding='utf-8')
    index_path.write_text(re.sub(r'(\./assets/[\w./-]+\.(?:css|js))\?v=[\w.-]+', rf'\1?v={version}', html), encoding='utf-8')
    print(f'Listo: datasets actualizados (versión {version}).')


if __name__ == '__main__':
    main()
