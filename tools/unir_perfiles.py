#!/usr/bin/env python3
"""
Une dos perfiles que son la misma persona (p. ej. un año su nombre vino distinto en los resultados).

    python3 tools/unir_perfiles.py PAR-14415 PAR-14416            # PAR-14416 pasa a PAR-14415
    python3 tools/unir_perfiles.py PAR-14415 PAR-14416 --simular  # solo muestra qué haría

- Los resultados del segundo perfil pasan al primero y toman su nombre.
- Si los dos tienen resultado en la misma edición y distancia, no une nada (serían dos personas).
- El segundo perfil se elimina y su enlace (#/resultados/par-14416) redirige al primero.
"""

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / 'assets' / 'datasets'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('destino', help='perfil que se conserva (PAR-xxxxx)')
    parser.add_argument('origen', help='perfil que se une al destino y desaparece (PAR-xxxxx)')
    parser.add_argument('--simular', action='store_true')
    args = parser.parse_args()
    target_id, source_id = args.destino.upper(), args.origen.upper()

    results_path = DATASETS / 'history_results.json'
    participants_path = DATASETS / 'participants.json'
    redirects_path = DATASETS / 'redirects.json'
    results = json.loads(results_path.read_text(encoding='utf-8'))
    participants = json.loads(participants_path.read_text(encoding='utf-8'))
    redirects = json.loads(redirects_path.read_text(encoding='utf-8')) if redirects_path.exists() else {}

    by_id = {p['participant_id']: p for p in participants}
    target, source = by_id.get(target_id), by_id.get(source_id)
    if not target or not source or target is source:
        sys.exit('Indica dos perfiles distintos que existan.')
    if target.get('sexo') != source.get('sexo'):
        sys.exit('Los perfiles son de ramas distintas; revisa antes de unirlos.')

    taken = {(r['evento'], r['distancia']) for r in results if r['participant_id'] == target_id}
    moving = [r for r in results if r['participant_id'] == source_id]
    clashes = [r for r in moving if (r['evento'], r['distancia']) in taken]
    if clashes:
        sys.exit('Ambos tienen resultado en: ' + ', '.join(f"{r['evento']} {r['distancia']}" for r in clashes)
                 + '. Parecen dos personas distintas; no se unió nada.')

    for record in moving:
        print(f"  {record['evento']} {record['distancia']} {record['tiempo_label']}  ({record['nombre_completo']})")
    print(f'{len(moving)} resultados pasan de {source_id} a {target_id} ({target["nombre_completo"]}).')
    if args.simular:
        print('Simulación: no se escribió nada.')
        return

    for record in moving:
        record['participant_id'] = target_id
        record['nombre_completo'] = target['nombre_completo']
        record['history_id'] = f"{target_id}|{record['evento']}|{record['distancia']}"
    for field in ('edad_categorias', 'procedencias'):
        merged = list(target.get(field) or [])
        merged += [value for value in source.get(field) or [] if value not in merged]
        target[field] = merged
    participants = [p for p in participants if p['participant_id'] != source_id]
    redirects[source_id] = target_id
    for key, value in list(redirects.items()):   # enlaces que apuntaban al perfil eliminado
        if value == source_id:
            redirects[key] = target_id

    dump = lambda data: json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    results_path.write_text(dump(results), encoding='utf-8')
    participants_path.write_text(dump(participants), encoding='utf-8')
    redirects_path.write_text(dump(dict(sorted(redirects.items()))), encoding='utf-8')
    index_path = ROOT / 'index.html'
    version = datetime.now().strftime('%Y%m%d-%H%M')
    html = index_path.read_text(encoding='utf-8')
    index_path.write_text(re.sub(r'(\./assets/[\w./-]+\.(?:css|js))\?v=[\w.-]+', rf'\1?v={version}', html), encoding='utf-8')
    print(f'Listo (versión {version}).')


if __name__ == '__main__':
    main()
