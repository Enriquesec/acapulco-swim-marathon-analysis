#!/usr/bin/env python3
"""
Cambia el número de versión (?v=...) con el que index.html carga estilos, scripts, secciones y datos.

Córrelo antes de publicar cualquier cambio para que los navegadores descarguen los archivos nuevos
en lugar de usar su copia guardada:

    python3 tools/nueva_version.py
"""

import re
from datetime import datetime
from pathlib import Path

INDEX = Path(__file__).resolve().parent.parent / 'index.html'


def bump_asset_version():
    version = datetime.now().strftime('%Y%m%d-%H%M')
    html = INDEX.read_text(encoding='utf-8')
    updated, count = re.subn(r'(\./assets/[\w./-]+\.(?:css|js))\?v=[\w.-]+', rf'\1?v={version}', html)
    INDEX.write_text(updated, encoding='utf-8')
    return version, count


if __name__ == '__main__':
    version, count = bump_asset_version()
    print(f'Versión {version} ({count} archivos en index.html)')
