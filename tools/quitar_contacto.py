#!/usr/bin/env python3
"""
Vacía los campos de texto libre (equipo y procedencia) que traen un teléfono o un correo.

    python3 tools/quitar_contacto.py --revisar   # no escribe; termina con error si encuentra alguno
    python3 tools/quitar_contacto.py

Al registrarse, algunas personas escriben su contacto en lugar de su club. Corre la revisión antes de
publicar resultados nuevos. Solo muestra cuántos encontró, nunca el dato.
"""

import argparse
import json
import re
import sys
from pathlib import Path

DATASETS = Path(__file__).resolve().parent.parent / 'assets' / 'datasets'
# Correos (aunque vengan cortados), 7 dígitos o más con o sin separadores, y números que Excel
# convirtió a notación científica (5,53E+09). «Amig@s» no es un correo.
CONTACTO = re.compile(r'@\s*\w{3,}|\d(?:[\s().+-]*\d){6,}|\d[.,]\d+E\+\d+', re.IGNORECASE)


def tiene_contacto(texto):
    return bool(CONTACTO.search(texto or ''))


def limpiar(resultados, participantes):
    """Vacía los campos con datos de contacto y regresa cuántos había de cada tipo."""
    cuenta = {'equipo': 0, 'procedencia': 0, 'procedencias': 0}
    for registro in resultados:
        for campo in ('equipo', 'procedencia'):
            if tiene_contacto(registro.get(campo)):
                registro[campo] = ''
                cuenta[campo] += 1
    for participante in participantes:
        antes = participante.get('procedencias') or []
        despues = [p for p in antes if not tiene_contacto(p)]
        if len(despues) != len(antes):
            participante['procedencias'] = despues
            cuenta['procedencias'] += len(antes) - len(despues)
    return cuenta


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--revisar', action='store_true', help='Solo revisa; termina con error si encuentra alguno.')
    args = parser.parse_args()
    rutas = [DATASETS / 'history_results.json', DATASETS / 'participants.json']
    datos = [json.loads(ruta.read_text(encoding='utf-8')) for ruta in rutas]
    cuenta = limpiar(*datos)
    total = sum(cuenta.values())
    print(f'Campos con datos de contacto: {total} {cuenta}')
    if args.revisar:
        sys.exit(1 if total else 0)
    if total:
        for ruta, contenido in zip(rutas, datos):
            ruta.write_text(json.dumps(contenido, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print('Listo. Falta correr tools/nueva_version.py antes de publicar.')


if __name__ == '__main__':
    main()
