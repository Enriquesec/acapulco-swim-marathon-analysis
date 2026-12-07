#!/usr/bin/env python3
"""
Corrección única: en la 63ª edición (2022) los tiempos del 5K se cargaron sin la hora
(1:42 quedó como 00:42). Aquí se reconstruye la hora con el orden de llegada de cada rama:
dentro de una rama los tiempos solo pueden subir, así que cada vez que los minutos "regresan"
(…1:58, 1:59, 2:00…) empieza una hora nueva.

    python3 tools/corregir_horas_5k_63.py --simular
    python3 tools/corregir_horas_5k_63.py

Es idempotente: si algún tiempo del 5K de esa edición ya trae hora, no hace nada.
"""

import argparse
import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATASETS = ROOT / 'assets' / 'datasets'
EVENT_PREFIX = 'id=68_63_'
# Nadie nada 5 km en menos de 45 min: si la primera "hora" trae tiempos menores, en realidad es la hora 1.
MIN_PLAUSIBLE = 45


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--simular', action='store_true')
    args = parser.parse_args()
    path = DATASETS / 'history_results.json'
    results = json.loads(path.read_text(encoding='utf-8'))
    records = [r for r in results if r['evento'].startswith(EVENT_PREFIX) and r['distancia'] == '5K']
    if any(r.get('time_hours') for r in records):
        print('Ya corregido: no se hizo nada.')
        return

    changed = 0
    for sexo in sorted({r['sexo'] for r in records}):
        ordered = sorted((r for r in records if r['sexo'] == sexo), key=lambda r: (r['lugar_rama'] or 10**9))
        hours, previous, assigned = 0, None, []
        for record in ordered:
            minutes = record['time_minutes']
            if previous is not None and minutes < previous:
                hours += 1
            assigned.append(hours)
            previous = minutes
        if any(h == 0 and r['time_minutes'] < MIN_PLAUSIBLE for h, r in zip(assigned, ordered)):
            assigned = [h + 1 for h in assigned]
        for hour, record in zip(assigned, ordered):
            record['time_hours'] = hour
            record['tiempo_label'] = f"{hour:02d}:{record['time_minutes']:02d}"
            record['tiempo_minutos'] = hour * 60 + record['time_minutes']
            changed += 1
        times = [h * 60 + r['time_minutes'] for h, r in zip(assigned, ordered)]
        print(f'{sexo}: {len(ordered)} tiempos · más rápido {min(times) // 60}:{min(times) % 60:02d} · '
              f'más lento {max(times) // 60}:{max(times) % 60:02d}')

    if args.simular:
        print('Simulación: no se escribió nada.')
        return
    path.write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    index_path = ROOT / 'index.html'
    version = datetime.now().strftime('%Y%m%d-%H%M')
    html = index_path.read_text(encoding='utf-8')
    index_path.write_text(re.sub(r'(\./assets/[\w./-]+\.(?:css|js))\?v=[\w.-]+', rf'\1?v={version}', html), encoding='utf-8')
    print(f'Tiempos corregidos: {changed} (versión {version}).')


if __name__ == '__main__':
    main()
