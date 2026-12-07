#!/usr/bin/env python3
"""
Aplica las correcciones de nombre que piden los nadadores (assets/datasets/name_corrections.json).

    python3 tools/corregir_nombres.py

Formato del archivo:
    { "PAR-17271": { "nombre": "Andrea Fanny Olalde Soto", "variantes": ["Andrea Fany Olalde Soto"] } }

- "nombre": cómo debe verse en el sitio (perfil y todos sus resultados).
- "variantes": cómo aparece en los PDF del cronometraje. El importador las usa para seguir empatando
  esos resultados con el mismo perfil, y después vuelve a aplicar el nombre corregido.
"""

import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / 'assets' / 'datasets'
CORRECTIONS_PATH = DATASETS / 'name_corrections.json'


def load_corrections():
    if not CORRECTIONS_PATH.exists():
        return {}
    return json.loads(CORRECTIONS_PATH.read_text(encoding='utf-8'))


def apply_corrections(participants, results, corrections=None):
    """Pone el nombre corregido en el catálogo y en cada resultado. Devuelve cuántos registros cambió."""
    corrections = load_corrections() if corrections is None else corrections
    changed = 0
    for item in [*participants, *results]:
        fix = corrections.get(item.get('participant_id'))
        if fix and item.get('nombre_completo') != fix['nombre']:
            item['nombre_completo'] = fix['nombre']
            changed += 1
    return changed


def main():
    results_path = DATASETS / 'history_results.json'
    participants_path = DATASETS / 'participants.json'
    results = json.loads(results_path.read_text(encoding='utf-8'))
    participants = json.loads(participants_path.read_text(encoding='utf-8'))
    changed = apply_corrections(participants, results)
    if not changed:
        print('Sin cambios: los nombres ya estaban corregidos.')
        return
    dump = lambda data: json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    results_path.write_text(dump(results), encoding='utf-8')
    participants_path.write_text(dump(participants), encoding='utf-8')
    index_path = ROOT / 'index.html'
    version = datetime.now().strftime('%Y%m%d-%H%M')
    html = index_path.read_text(encoding='utf-8')
    index_path.write_text(re.sub(r'(\./assets/[\w./-]+\.(?:css|js))\?v=[\w.-]+', rf'\1?v={version}', html), encoding='utf-8')
    print(f'Registros corregidos: {changed} (versión {version}).')


if __name__ == '__main__':
    main()
