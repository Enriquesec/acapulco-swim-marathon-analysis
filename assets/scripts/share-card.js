/*
 * Generador de tarjetas para compartir resultados (Instagram / Facebook).
 * Dibuja directamente en <canvas> para obtener una imagen PNG nítida sin dependencias.
 *
 * Uso: await ShareCard.render(canvas, data, { format: 'story' | 'post', theme: 'oceano' | 'reloj' | 'transparente' })
 */
(function (global) {
    'use strict';

    const FONT_STACK = '"Roboto", "Segoe UI", "Helvetica Neue", Arial, sans-serif';

    const FORMATS = {
        story: { width: 1080, height: 1920, label: 'Historia' },
        post: { width: 1080, height: 1350, label: 'Publicación' }
    };

    const drawWaves = (ctx, w, h, color, startRatio = 0.8) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        for (let i = 0; i < 6; i += 1) {
            const baseY = h * startRatio + i * h * 0.032;
            const amplitude = 14 + i * 3;
            const wavelength = w / (1.4 + i * 0.15);
            const phase = i * 0.9;
            ctx.beginPath();
            for (let x = 0; x <= w; x += 8) {
                const y = baseY + Math.sin((x / wavelength) * Math.PI * 2 + phase) * amplitude;
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
        ctx.restore();
    };

    const THEMES = {
        oceano: {
            label: 'Océano',
            paintBackground(ctx, w, h) {
                const base = ctx.createLinearGradient(0, 0, w * 0.35, h);
                base.addColorStop(0, '#065f46');
                base.addColorStop(0.42, '#0c4a6e');
                base.addColorStop(1, '#0b1321');
                ctx.fillStyle = base;
                ctx.fillRect(0, 0, w, h);

                const glow = ctx.createRadialGradient(w * 0.9, h * 0.06, 0, w * 0.9, h * 0.06, w);
                glow.addColorStop(0, 'rgba(52, 211, 153, 0.35)');
                glow.addColorStop(1, 'rgba(52, 211, 153, 0)');
                ctx.fillStyle = glow;
                ctx.fillRect(0, 0, w, h);

                drawWaves(ctx, w, h, 'rgba(255, 255, 255, 0.06)');
            },
            text: '#ffffff',
            muted: 'rgba(226, 232, 240, 0.78)',
            faint: 'rgba(226, 232, 240, 0.55)',
            panel: 'rgba(255, 255, 255, 0.08)',
            panelStroke: 'rgba(255, 255, 255, 0.10)',
            track: 'rgba(255, 255, 255, 0.12)',
            rings: ['#34d399', '#38bdf8', '#fbbf24'],
            accent: '#6ee7b7',
            accentText: '#052e2b',
            shadow: false
        },
        reloj: {
            label: 'Reloj',
            paintBackground(ctx, w, h) {
                ctx.fillStyle = '#000000';
                ctx.fillRect(0, 0, w, h);
                const glow = ctx.createRadialGradient(w / 2, h * 0.55, 0, w / 2, h * 0.55, w * 0.9);
                glow.addColorStop(0, 'rgba(30, 41, 59, 0.55)');
                glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
                ctx.fillStyle = glow;
                ctx.fillRect(0, 0, w, h);
            },
            text: '#ffffff',
            muted: '#a1a1aa',
            faint: '#71717a',
            panel: '#111113',
            panelStroke: 'rgba(255, 255, 255, 0.06)',
            track: 'rgba(255, 255, 255, 0.10)',
            rings: ['#22c55e', '#3b82f6', '#f97316'],
            accent: '#4ade80',
            accentText: '#052e16',
            shadow: false
        },
        transparente: {
            label: 'Transparente',
            paintBackground: null,
            text: '#ffffff',
            muted: 'rgba(255, 255, 255, 0.92)',
            faint: 'rgba(255, 255, 255, 0.82)',
            panel: 'rgba(0, 0, 0, 0.30)',
            panelStroke: 'rgba(255, 255, 255, 0.28)',
            track: 'rgba(255, 255, 255, 0.30)',
            rings: ['#6ee7b7', '#7dd3fc', '#fde68a'],
            accent: '#6ee7b7',
            accentText: '#052e2b',
            shadow: true
        }
    };

    /* ---------- utilidades de dibujo ---------- */

    const setFont = (ctx, size, weight = 700) => {
        ctx.font = `${weight} ${Math.round(size)}px ${FONT_STACK}`;
    };

    const withShadow = (ctx, theme, fn) => {
        ctx.save();
        if (theme.shadow) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
            ctx.shadowBlur = 16;
            ctx.shadowOffsetY = 2;
        }
        fn();
        ctx.restore();
    };

    const drawText = (ctx, value, x, y, options = {}) => {
        const {
            size = 32,
            weight = 700,
            color = '#fff',
            align = 'left',
            baseline = 'alphabetic',
            letterSpacing = 0,
            theme = null,
            maxWidth = null
        } = options;
        const paint = () => {
            setFont(ctx, size, weight);
            ctx.fillStyle = color;
            ctx.textAlign = align;
            ctx.textBaseline = baseline;
            if ('letterSpacing' in ctx) ctx.letterSpacing = `${letterSpacing}px`;
            if (maxWidth) ctx.fillText(value, x, y, maxWidth);
            else ctx.fillText(value, x, y);
            if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
        };
        if (theme) withShadow(ctx, theme, paint);
        else {
            ctx.save();
            paint();
            ctx.restore();
        }
    };

    const measure = (ctx, value, size, weight = 700, letterSpacing = 0) => {
        ctx.save();
        setFont(ctx, size, weight);
        if ('letterSpacing' in ctx) ctx.letterSpacing = `${letterSpacing}px`;
        const width = ctx.measureText(value).width;
        ctx.restore();
        return width;
    };

    const fitSize = (ctx, value, maxWidth, size, weight = 700, min = 20) => {
        let current = size;
        while (current > min && measure(ctx, value, current, weight) > maxWidth) current -= 2;
        return current;
    };

    // maxWidth puede ser un número o una lista de anchos por línea (p. ej. la primera más corta
    // para dejar espacio a la medalla); la última entrada aplica a las líneas siguientes.
    const wrapLines = (ctx, value, maxWidth, size, weight, maxLines) => {
        const widthAt = index => (Array.isArray(maxWidth) ? maxWidth[Math.min(index, maxWidth.length - 1)] : maxWidth);
        const words = value.split(/\s+/).filter(Boolean);
        const lines = [];
        let current = '';
        words.forEach(word => {
            const candidate = current ? `${current} ${word}` : word;
            if (measure(ctx, candidate, size, weight) <= widthAt(lines.length) || !current) {
                current = candidate;
            } else {
                lines.push(current);
                current = word;
            }
        });
        if (current) lines.push(current);
        if (lines.length <= maxLines) return lines;
        const kept = lines.slice(0, maxLines);
        let last = `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`;
        while (measure(ctx, `${last}…`, size, weight) > widthAt(maxLines - 1) && last.length > 1) last = last.slice(0, -1);
        kept[maxLines - 1] = `${last.trim()}…`;
        return kept;
    };

    const roundRect = (ctx, x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    };

    const drawPanel = (ctx, x, y, w, h, theme, r = 28) => {
        ctx.save();
        roundRect(ctx, x, y, w, h, r);
        ctx.fillStyle = theme.panel;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = theme.panelStroke;
        ctx.stroke();
        ctx.restore();
    };

    const drawPill = (ctx, label, x, y, theme, options = {}) => {
        const { size = 28, fill = theme.accent, color = theme.accentText, paddingX = 24, height = size * 1.9 } = options;
        const width = measure(ctx, label, size, 800, 1.5) + paddingX * 2;
        ctx.save();
        roundRect(ctx, x, y, width, height, height / 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();
        drawText(ctx, label, x + paddingX, y + height / 2 + 1, {
            size, weight: 800, color, baseline: 'middle', letterSpacing: 1.5
        });
        return width;
    };

    const drawLogo = (ctx, x, y, size, theme) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
        ctx.fillStyle = theme.accent;
        ctx.fill();
        ctx.strokeStyle = theme.accentText;
        ctx.lineWidth = size * 0.075;
        ctx.lineCap = 'round';
        [-0.2, 0.02, 0.24].forEach(offset => {
            ctx.beginPath();
            const cy = y + size / 2 + offset * size;
            const startX = x + size * 0.2;
            const endX = x + size * 0.8;
            for (let px = startX; px <= endX; px += 2) {
                const py = cy + Math.sin(((px - startX) / (endX - startX)) * Math.PI * 2) * size * 0.06;
                if (px === startX) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.stroke();
        });
        ctx.restore();
    };

    const drawRing = (ctx, cx, cy, radius, lineWidth, ratio, color, track) => {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = track;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();

        const clamped = Math.max(0.03, Math.min(1, ratio || 0));
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamped);
        ctx.stroke();
        ctx.restore();
    };

    const MEDAL_COLORS = {
        1: ['#fef08a', '#f59e0b', '#78350f', 'ORO'],
        2: ['#f8fafc', '#94a3b8', '#1e293b', 'PLATA'],
        3: ['#fed7aa', '#c2410c', '#431407', 'BRONCE']
    };

    const drawMedal = (ctx, cx, cy, radius, place, theme) => {
        const [light, dark, ink, label] = MEDAL_COLORS[place] || MEDAL_COLORS[1];
        ctx.save();
        // listones
        ctx.fillStyle = theme.rings[1];
        ctx.beginPath();
        ctx.moveTo(cx - radius * 0.55, cy - radius * 1.55);
        ctx.lineTo(cx - radius * 0.1, cy - radius * 1.55);
        ctx.lineTo(cx + radius * 0.25, cy - radius * 0.6);
        ctx.lineTo(cx - radius * 0.2, cy - radius * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = theme.rings[0];
        ctx.beginPath();
        ctx.moveTo(cx + radius * 0.55, cy - radius * 1.55);
        ctx.lineTo(cx + radius * 0.1, cy - radius * 1.55);
        ctx.lineTo(cx - radius * 0.25, cy - radius * 0.6);
        ctx.lineTo(cx + radius * 0.2, cy - radius * 0.6);
        ctx.closePath();
        ctx.fill();

        if (theme.shadow) {
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 18;
        }
        const gradient = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.35, radius * 0.1, cx, cy, radius);
        gradient.addColorStop(0, light);
        gradient.addColorStop(1, dark);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = radius * 0.08;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        drawText(ctx, `${place}°`, cx, cy + radius * 0.06, {
            size: radius * 0.78, weight: 800, color: ink, align: 'center', baseline: 'middle'
        });
        drawText(ctx, label, cx, cy + radius * 1.45, {
            size: radius * 0.34, weight: 800, color: theme.text, align: 'center', letterSpacing: 3, theme
        });
    };

    const drawValueUnit = (ctx, value, unit, x, y, valueSize, theme, options = {}) => {
        const { unitColor = theme.accent, align = 'left', unitScale = 0.32 } = options;
        const unitSize = Math.max(26, valueSize * unitScale);
        const gap = valueSize * 0.08;
        const valueWidth = measure(ctx, value, valueSize, 800, -2);
        const unitWidth = unit ? measure(ctx, unit, unitSize, 700) : 0;
        const total = valueWidth + (unit ? gap + unitWidth : 0);
        const startX = align === 'center' ? x - total / 2 : (align === 'right' ? x - total : x);
        drawText(ctx, value, startX, y, { size: valueSize, weight: 800, color: theme.text, letterSpacing: -2, theme });
        if (unit) {
            drawText(ctx, unit, startX + valueWidth + gap, y, { size: unitSize, weight: 700, color: unitColor, theme });
        }
        return total;
    };

    // Tamaño máximo con el que valor + unidad caben en maxWidth (los tiempos con segundos son más anchos).
    const fitValueUnit = (ctx, value, unit, maxWidth, size, unitScale = 0.32, min = 90) => {
        let current = size;
        const widthAt = valueSize => measure(ctx, value, valueSize, 800, -2)
            + (unit ? valueSize * 0.08 + measure(ctx, unit, Math.max(26, valueSize * unitScale), 700) : 0);
        while (current > min && widthAt(current) > maxWidth) current -= 4;
        return current;
    };

    const drawHeader = (ctx, theme, W, P, top, title, subtitle, reserveRight = 0) => {
        const logoSize = 64;
        drawLogo(ctx, P, top, logoSize, theme);
        drawText(ctx, title, P + logoSize + 22, top + 28, {
            size: 28, weight: 800, color: theme.text, letterSpacing: 3, theme, maxWidth: W - 2 * P - logoSize - 200
        });
        drawText(ctx, subtitle, P + logoSize + 22, top + 64, {
            size: 26, weight: 500, color: theme.muted, letterSpacing: 1.5, theme,
            maxWidth: W - 2 * P - logoSize - 22 - reserveRight
        });
        return top + logoSize;
    };

    const drawName = (ctx, name, x, y, maxWidth, size, theme, maxLines = 2) => {
        const widths = Array.from({ length: maxLines }, (_, index) => (Array.isArray(maxWidth) ? maxWidth[Math.min(index, maxWidth.length - 1)] : maxWidth));
        const fitted = Math.max(size * 0.72, fitSize(ctx, name, widths.reduce((sum, width) => sum + width, 0) * 0.92, size, 800));
        const lines = wrapLines(ctx, name, maxWidth, fitted, 800, maxLines);
        const lineHeight = fitted * 1.06;
        lines.forEach((line, index) => {
            drawText(ctx, line, x, y + index * lineHeight, { size: fitted, weight: 800, color: theme.text, letterSpacing: -1, theme });
        });
        return y + (lines.length - 1) * lineHeight;
    };

    const drawFooter = (ctx, data, theme, W, P, y) => {
        drawText(ctx, 'Consulta tu historial (sitio no oficial) en', P, y - 36, { size: 24, weight: 500, color: theme.faint, theme });
        drawText(ctx, data.siteLabel || '', P, y, { size: 28, weight: 700, color: theme.text, theme, maxWidth: W - 2 * P - 330 });
        drawText(ctx, '#MaratónAcapulco', W - P, y, { size: 30, weight: 800, color: theme.accent, align: 'right', theme });
    };

    const drawStatPanels = (ctx, stats, x, y, width, height, theme, options = {}) => {
        const { columns = stats.length, gap = 22, valueSize = 62, labelSize = 24 } = options;
        const rows = Math.ceil(stats.length / columns);
        const panelW = (width - gap * (columns - 1)) / columns;
        const panelH = (height - gap * (rows - 1)) / rows;
        stats.forEach((stat, index) => {
            const col = index % columns;
            const row = Math.floor(index / columns);
            const px = x + col * (panelW + gap);
            const py = y + row * (panelH + gap);
            drawPanel(ctx, px, py, panelW, panelH, theme, 26);
            drawText(ctx, stat.label.toUpperCase(), px + 28, py + 26 + labelSize, {
                size: labelSize, weight: 700, color: theme.muted, letterSpacing: 2, theme, maxWidth: panelW - 56
            });
            const fittedValue = fitSize(ctx, `${stat.value}${stat.unit ? ` ${stat.unit}` : ''}`, panelW - 56, valueSize, 800, 28);
            drawValueUnit(ctx, stat.value, stat.unit || '', px + 28, py + panelH - 30, fittedValue, theme, {
                unitColor: stat.color || theme.accent, unitScale: 0.45
            });
        });
    };

    /* ---------- tarjeta de un resultado ---------- */

    const drawResultCard = (ctx, data, theme, fmt) => {
        const W = fmt.width;
        const H = fmt.height;
        const P = 84;
        const story = H > 1500;

        const top = story ? 110 : 80;
        drawHeader(ctx, theme, W, P, top, 'MARATÓN INTERNACIONAL ACAPULCO', `${data.editionLabel} · ${data.dates}`.toUpperCase(), data.medal ? 150 : 0);
        if (data.medal) {
            drawMedal(ctx, W - P - 60, top + (story ? 150 : 120), story ? 62 : 52, data.medal, theme);
        }

        // Solo la primera línea del nombre comparte altura con la medalla.
        const nameMaxWidth = data.medal ? [W - 2 * P - 170, W - 2 * P] : W - 2 * P;
        let y = story ? 400 : 300;
        y = drawName(ctx, data.name, P, y, nameMaxWidth, story ? 96 : 80, theme);
        y += story ? 62 : 52;
        drawText(ctx, data.subtitle, P, y, { size: story ? 32 : 28, weight: 500, color: theme.muted, theme, maxWidth: W - 2 * P });

        const rings = (data.rings || []).filter(ring => ring.place && ring.total);

        if (story) {
            y += 140;
            drawText(ctx, data.timeLabel || 'TIEMPO', P, y, { size: 28, weight: 700, color: theme.muted, letterSpacing: 4, theme });
            y += 210;
            drawValueUnit(ctx, data.time.value, data.time.unit, P - 6, y, fitValueUnit(ctx, data.time.value, data.time.unit, W - 2 * P, 230), theme);
            if (data.badge) {
                drawPill(ctx, data.badge, P, y + 40, theme, { size: 26 });
            }

            const cy = y + 360;
            const cx = P + 200;
            const radii = [200, 152, 104];
            rings.slice(0, 3).forEach((ring, index) => {
                drawRing(ctx, cx, cy, radii[index], 36, ring.ratio, theme.rings[index], theme.track);
            });
            if (rings.length) {
                const rowGap = 128;
                const firstRowY = cy - rowGap * ((rings.length - 1) / 2);
                rings.forEach((ring, index) => {
                    const rowY = firstRowY + index * rowGap;
                    const lx = P + 460;
                    ctx.save();
                    ctx.fillStyle = theme.rings[index];
                    ctx.beginPath();
                    ctx.arc(lx + 12, rowY - 30, 12, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                    drawText(ctx, ring.label, lx + 36, rowY - 20, { size: 28, weight: 600, color: theme.muted, theme });
                    const placeText = `${ring.placeLabel || ring.place}°`;
                    const placeWidth = measure(ctx, placeText, 60, 800, -1);
                    drawText(ctx, placeText, lx, rowY + 44, { size: 60, weight: 800, color: theme.text, letterSpacing: -1, theme });
                    drawText(ctx, `de ${ring.totalLabel}`, lx + placeWidth + 14, rowY + 44, { size: 30, weight: 600, color: theme.muted, theme });
                    drawText(ctx, ring.topLabel, W - P, rowY + 44, { size: 30, weight: 800, color: theme.rings[index], align: 'right', theme });
                });
            }

            drawStatPanels(ctx, data.stats, P, cy + 290, W - 2 * P, 190, theme, { columns: 3, valueSize: 64 });
            drawFooter(ctx, data, theme, W, P, H - 84);
        } else {
            y += 100;
            const heroBaseline = Math.max(y + 170, 610);
            const ringLeft = W - P - 170 - 170 - 14;
            drawText(ctx, data.timeLabel || 'TIEMPO', P, heroBaseline - 180, { size: 26, weight: 700, color: theme.muted, letterSpacing: 4, theme });
            drawValueUnit(ctx, data.time.value, data.time.unit, P - 4, heroBaseline, fitValueUnit(ctx, data.time.value, data.time.unit, ringLeft - 28 - P, 190), theme);
            if (data.badge) {
                drawPill(ctx, data.badge, P, heroBaseline + 34, theme, { size: 24 });
            }

            const cx = W - P - 170;
            const cy = heroBaseline - 70;
            const radii = [170, 130, 90];
            rings.slice(0, 3).forEach((ring, index) => {
                drawRing(ctx, cx, cy, radii[index], 28, ring.ratio, theme.rings[index], theme.track);
            });

            const legendY = heroBaseline + 190;
            if (rings.length) {
                const colW = (W - 2 * P) / rings.length;
                rings.forEach((ring, index) => {
                    const lx = P + index * colW;
                    ctx.save();
                    ctx.fillStyle = theme.rings[index];
                    ctx.beginPath();
                    ctx.arc(lx + 10, legendY - 9, 10, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                    drawText(ctx, ring.label, lx + 30, legendY, { size: 24, weight: 600, color: theme.muted, theme, maxWidth: colW - 40 });
                    const placeText = `${ring.placeLabel || ring.place}°`;
                    const placeWidth = measure(ctx, placeText, 52, 800, -1);
                    drawText(ctx, placeText, lx, legendY + 62, { size: 52, weight: 800, color: theme.text, letterSpacing: -1, theme });
                    drawText(ctx, `de ${ring.totalLabel}`, lx + placeWidth + 10, legendY + 62, { size: 24, weight: 600, color: theme.muted, theme });
                });
            }

            drawStatPanels(ctx, data.stats, P, legendY + 110, W - 2 * P, 150, theme, { columns: 3, valueSize: 54, labelSize: 22 });
            drawFooter(ctx, data, theme, W, P, H - 64);
        }
    };

    /* ---------- tarjeta de historial (resumen de carrera) ---------- */

    // Columnas por distancia (1K | 5K). Cada barra es proporcional al tiempo dentro de su propia distancia.
    const drawDistanceColumns = (ctx, groups, x, y, width, bottom, theme, story) => {
        const gap = story ? 44 : 34;
        const colW = (width - gap * (groups.length - 1)) / groups.length;
        const headerH = story ? 74 : 58;
        const rowH = story ? 112 : 76;
        const labelSize = story ? 30 : 24;
        const barH = story ? 18 : 14;
        const maxRows = Math.max(1, Math.floor((bottom - y - headerH) / rowH));

        groups.forEach((group, columnIndex) => {
            const cx = x + columnIndex * (colW + gap);
            const color = group.distance === '5K' ? theme.rings[2] : theme.rings[0];
            const shown = group.items.slice(0, maxRows);
            const headerBaseline = y + (story ? 44 : 34);

            drawText(ctx, group.distance, cx, headerBaseline, { size: story ? 46 : 36, weight: 800, color, theme });
            const countLabel = shown.length < group.items.length
                ? `ÚLTIMAS ${shown.length} DE ${group.items.length}`
                : `${group.items.length} ${group.items.length === 1 ? 'PRUEBA' : 'PRUEBAS'}`;
            drawText(ctx, countLabel, cx + colW, headerBaseline, {
                size: story ? 20 : 17, weight: 700, color: theme.faint, align: 'right', letterSpacing: 2, theme
            });
            ctx.save();
            ctx.strokeStyle = color;
            ctx.globalAlpha = 0.5;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(cx, y + headerH - 16);
            ctx.lineTo(cx + colW, y + headerH - 16);
            ctx.stroke();
            ctx.restore();

            const maxMinutes = Math.max(...group.items.map(item => item.minutes || 0), 0.0001);
            shown.forEach((item, rowIndex) => {
                const rowY = y + headerH + rowIndex * rowH;
                const textY = rowY + labelSize;
                drawText(ctx, item.label, cx, textY, { size: labelSize, weight: 800, color: theme.text, theme });
                const labelWidth = measure(ctx, item.label, labelSize, 800);
                drawText(ctx, item.sublabel, cx + labelWidth + 10, textY, { size: labelSize * 0.72, weight: 500, color: theme.muted, theme });
                drawText(ctx, item.value, cx + colW, textY, {
                    size: labelSize, weight: 800, color: item.highlight ? color : theme.text, align: 'right', theme
                });

                const barY = textY + (story ? 16 : 11);
                const barW = Math.max(barH, colW * ((item.minutes || 0) / maxMinutes));
                ctx.save();
                roundRect(ctx, cx, barY, colW, barH, barH / 2);
                ctx.fillStyle = theme.track;
                ctx.fill();
                roundRect(ctx, cx, barY, barW, barH, barH / 2);
                ctx.fillStyle = color;
                ctx.globalAlpha = item.highlight ? 1 : 0.55;
                ctx.fill();
                ctx.restore();

                const footY = barY + barH + (story ? 28 : 20);
                const footSize = story ? 21 : 17;
                if (item.highlight) {
                    drawText(ctx, 'MEJOR MARCA', cx, footY, { size: footSize, weight: 800, color, letterSpacing: 2, theme });
                }
                if (item.pace) {
                    drawText(ctx, item.pace, cx + colW, footY, { size: footSize, weight: 500, color: theme.muted, align: 'right', theme });
                }
            });
        });
    };

    const drawCareerCard = (ctx, data, theme, fmt) => {
        const W = fmt.width;
        const H = fmt.height;
        const P = 84;
        const story = H > 1500;
        const top = story ? 110 : 80;

        drawHeader(ctx, theme, W, P, top, 'MI HISTORIA EN EL MARATÓN ACAPULCO', data.periodLabel.toUpperCase());

        let y = story ? 400 : 290;
        y = drawName(ctx, data.name, P, y, W - 2 * P, story ? 96 : 80, theme);
        y += story ? 62 : 52;
        drawText(ctx, data.subtitle, P, y, { size: story ? 32 : 28, weight: 500, color: theme.muted, theme, maxWidth: W - 2 * P });

        // Cifras principales
        y += story ? 120 : 90;
        const heroes = data.heroes || [];
        const colW = (W - 2 * P) / Math.max(1, heroes.length);
        const heroSize = story ? 150 : 118;
        heroes.forEach((hero, index) => {
            const hx = P + index * colW;
            drawText(ctx, hero.label.toUpperCase(), hx, y, { size: story ? 26 : 22, weight: 700, color: theme.muted, letterSpacing: 3, theme });
            drawValueUnit(ctx, hero.value, hero.unit || '', hx - 4, y + heroSize * 1.02, fitSize(ctx, hero.value, colW - 80, heroSize, 800, 60), theme, {
                unitColor: theme.rings[index] || theme.accent, unitScale: 0.3
            });
        });
        y += heroSize * 1.02;

        // Los recuadros inferiores tienen posición fija; las filas de "parciales" ocupan solo el espacio libre.
        const panelsHeight = story ? 190 : 150;
        const panelsY = story ? H - 84 - 100 - panelsHeight : H - 64 - 90 - panelsHeight;

        const groups = (data.splitGroups || []).filter(group => group.items.length);
        if (groups.length) {
            const titleY = y + (story ? 110 : 60);
            drawText(ctx, (data.splitsTitle || 'TIEMPOS POR DISTANCIA').toUpperCase(), P, titleY, {
                size: story ? 26 : 22, weight: 700, color: theme.muted, letterSpacing: 3, theme
            });
            drawDistanceColumns(ctx, groups, P, titleY + 14, W - 2 * P, panelsY - 18, theme, story);
        }

        drawStatPanels(ctx, data.stats, P, panelsY, W - 2 * P, panelsHeight, theme, {
            columns: data.stats.length, valueSize: story ? 58 : 48, labelSize: story ? 22 : 20
        });
        drawFooter(ctx, data, theme, W, P, H - (story ? 84 : 64));
    };

    /* ---------- API ---------- */

    let fontsReady = null;
    const ensureFonts = () => {
        if (!fontsReady) {
            const loads = document.fonts
                ? ['500', '700', '800'].map(weight => document.fonts.load(`${weight} 40px Roboto`).catch(() => null))
                : [];
            fontsReady = Promise.race([
                Promise.all(loads),
                new Promise(resolve => setTimeout(resolve, 1500))
            ]);
        }
        return fontsReady;
    };

    const render = async (canvas, data, options = {}) => {
        const fmt = FORMATS[options.format] || FORMATS.story;
        const theme = THEMES[options.theme] || THEMES.oceano;
        await ensureFonts();

        canvas.width = fmt.width;
        canvas.height = fmt.height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, fmt.width, fmt.height);
        if (theme.paintBackground) theme.paintBackground(ctx, fmt.width, fmt.height);

        if (data.type === 'career') drawCareerCard(ctx, data, theme, fmt);
        else drawResultCard(ctx, data, theme, fmt);
        return canvas;
    };

    const toBlob = (canvas) => new Promise((resolve, reject) => {
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('No se pudo generar la imagen'))), 'image/png');
    });

    global.ShareCard = { render, toBlob, FORMATS, THEMES };
})(window);
