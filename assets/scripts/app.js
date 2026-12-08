const normalizeText = (text = '') => text
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const buildSearchIndex = (...fields) => normalizeText(fields.filter(Boolean).join(' '));

const numberFormatter = new Intl.NumberFormat('es-MX');
const formatNumber = (value) => {
    if (value === null || value === undefined || Number.isNaN(value)) return '0';
    return numberFormatter.format(value);
};

const extractYearFromEvent = (eventString = '') => {
    const match = eventString.match(/(19|20)\d{2}/);
    return match ? match[0] : 'Año N/D';
};

const escapeHtml = (value = '') => value
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Catálogo de ediciones. Se llena desde assets/datasets/events.json (única fuente de verdad):
// para agregar una edición nueva basta con añadirla a ese archivo.
const editionYearMap = {};
let editionCatalog = [];

// Versión de los archivos: se toma del ?v= con el que index.html carga este script. Al cambiar ese
// número, los navegadores descargan de nuevo secciones y datos en lugar de usar su copia guardada.
const ASSET_VERSION = (() => {
    try {
        return new URL(document.currentScript.src).searchParams.get('v') || '';
    } catch (error) {
        return '';
    }
})();
const withVersion = (path) => (ASSET_VERSION ? `${path}${path.includes('?') ? '&' : '?'}v=${encodeURIComponent(ASSET_VERSION)}` : path);

// Una pestaña que quedó abierta (p. ej. desde el día de la carrera) sigue mostrando los datos de entonces
// aunque el sitio ya se haya actualizado. Al volver a la pestaña se revisa si index.html trae otra versión
// y, si es así, se recarga (el # conserva la sección o el perfil que se estaba viendo).
const checkForNewVersion = async () => {
    if (!ASSET_VERSION || document.visibilityState !== 'visible' || document.querySelector('dialog[open]')) return;
    try {
        const response = await fetch(`./index.html?_=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) return;
        const latest = (await response.text()).match(/app\.js\?v=([\w.-]+)/)?.[1];
        if (!latest || latest === ASSET_VERSION) return;
        if (sessionStorage.getItem('reloadedForVersion') === latest) return;   // evita recargar en bucle
        sessionStorage.setItem('reloadedForVersion', latest);
        window.location.reload();
    } catch (error) {
        // Sin conexión: se vuelve a intentar la próxima vez que se regrese a la pestaña.
    }
};
let lastVersionCheck = 0;
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastVersionCheck < 60 * 1000) return;
    lastVersionCheck = Date.now();
    checkForNewVersion();
});

// Estadísticas de uso en Google Analytics. Solo se envían conteos: nunca nombres ni lo que la persona
// escribe en el buscador (las políticas de Analytics prohíben datos personales).
const trackEvent = (name, params = {}) => {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
};

const jsonCache = new Map();
const fetchJson = (path) => {
    if (!jsonCache.has(path)) {
        const request = fetch(withVersion(path))
            .then(response => {
                if (!response.ok) {
                    throw new Error(`No se pudo cargar ${path} (${response.status})`);
                }
                return response.json();
            })
            .catch(error => {
                jsonCache.delete(path);
                throw error;
            });
        jsonCache.set(path, request);
    }
    return jsonCache.get(path);
};

const DATA_PATHS = {
    events: './assets/datasets/events.json',
    genders: './assets/datasets/genders.json',
    results: './assets/datasets/history_results.json',
    participants: './assets/datasets/participants.json',
    redirects: './assets/datasets/redirects.json'
};

let editionCatalogPromise = null;
const loadEditionCatalog = () => {
    if (!editionCatalogPromise) {
        editionCatalogPromise = fetchJson(DATA_PATHS.events)
            .then(events => {
                editionCatalog = (Array.isArray(events) ? events : [])
                    .map(event => {
                        const match = (event.name || '').match(/id=(\d+)_(\d+)_/i);
                        return {
                            ...event,
                            eventId: match ? match[1] : null,
                            edition: parseInt(event.edition ?? match?.[2], 10) || null,
                            year: parseInt(event.year, 10) || null,
                            status: event.status || 'finalizado'
                        };
                    })
                    .sort((a, b) => (a.edition || 0) - (b.edition || 0));
                editionCatalog.forEach(event => {
                    if (event.edition && event.year) editionYearMap[event.edition] = event.year;
                });
                return editionCatalog;
            })
            .catch(error => {
                console.warn('No se pudo cargar el catálogo de ediciones:', error);
                editionCatalogPromise = null;
                return [];
            });
    }
    return editionCatalogPromise;
};

let statsRecordsPromise = null;
const loadStatsRecords = () => {
    if (!statsRecordsPromise) {
        statsRecordsPromise = Promise.all([loadEditionCatalog(), fetchJson(DATA_PATHS.results)])
            .then(([, rawResults]) => rawResults.map(normalizeRecordForStats).filter(Boolean))
            .catch(error => {
                statsRecordsPromise = null;
                throw error;
            });
    }
    return statsRecordsPromise;
};

const getOrdinalEdition = (edition) => (edition ? `${edition}ª` : '');

const formatShortEventLabel = (edition, year, fallback = 'Evento') => {
    const editionValue = Number.isFinite(edition) ? edition : parseInt(edition, 10);
    const editionLabel = editionValue && !Number.isNaN(editionValue) ? `${editionValue}°` : null;
    const numericYear = Number.isFinite(year) ? year : parseInt(year, 10);
    const yearLabel = !Number.isNaN(numericYear) ? numericYear : null;

    if (editionLabel && yearLabel) return `${editionLabel}, ${yearLabel}`;
    if (editionLabel) return editionLabel;
    if (yearLabel) return `${yearLabel}`;
    return fallback;
};

const parseEventInfo = (eventString = '') => {
    const eventPattern = /id=(\d+)_([\d]+)_marat[oó]n_(?:internacional_)?acapulco(?:_(\d{4}))?/i;
    const match = eventString.match(eventPattern);

    if (match) {
        const [, eventId, edition, year] = match;
        const numericEdition = parseInt(edition, 10);
        const numericYear = parseInt(year, 10);
        const resolvedYear = !Number.isNaN(numericYear)
            ? numericYear
            : (editionYearMap[numericEdition] || null);
        return {
            eventId,
            edition: numericEdition || null,
            year: resolvedYear,
            label: `${edition} Maratón Acapulco${resolvedYear ? ` ${resolvedYear}` : ''}`
        };
    }

    const sanitizedEvent = eventString
        .replace(/^id=/i, '')
        .replace(/^\d+_?/, '')
        .replace(/_/g, ' ')
        .trim();
    const year = extractYearFromEvent(eventString);
    return {
        eventId: sanitizedEvent || null,
        edition: null,
        year,
        label: sanitizedEvent || 'Evento no especificado'
    };
};

const buildEventKey = (eventInfo, fallback = '') => {
    if (eventInfo?.eventId) {
        return `${eventInfo.eventId}-${eventInfo.year || 'nd'}`;
    }

    if (eventInfo?.label) {
        return normalizeText(`${eventInfo.label}-${eventInfo.year || ''}`);
    }

    return normalizeText(fallback);
};

const buildCompetitorKey = (id, name) => {
    if (id) return normalizeText(id);
    return normalizeText(name || '');
};

let ageDistributionChart = null;
let distanceDistributionChart = null;
let distanceUniqueChart = null;
let genderSummaryChartInstance = null;
let oneKGenderChartInstance = null;
let oneKAgeChartInstance = null;
let oneKTimeChartInstance = null;
let yearTrendChartInstance = null;
let chronologyTimeChartInstance = null;

const pointValueLabelPlugin = {
    id: 'pointValueLabel',
    afterDatasetsDraw(chart) {
        const { ctx } = chart;
        ctx.save();
        chart.data.datasets.forEach((dataset, datasetIndex) => {
            const meta = chart.getDatasetMeta(datasetIndex);
            meta.data.forEach((element, index) => {
                const value = dataset.data[index];
                if (value === null || value === undefined) return;

                ctx.fillStyle = '#e2e8f0';
                ctx.font = 'bold 16px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                const label = typeof value === 'number' ? formatNumber(value) : value;
                ctx.fillText(label, element.x, element.y - 6);
            });
        });
        ctx.restore();
    }
};

const eventGrowthAnnotationPlugin = {
    id: 'eventGrowthAnnotation',
    afterDatasetsDraw(chart) {
        if (!chart?.canvas || chart.canvas.id !== 'chronologyTrendChart') return;
        const dataset = chart.data.datasets?.[0];
        if (!dataset) return;

        const meta = chart.getDatasetMeta(0);
        const points = meta?.data || [];
        const values = dataset.data || [];
        const ctx = chart.ctx;
        ctx.save();

        for (let i = 1; i < points.length; i += 1) {
            const current = points[i];
            const previous = points[i - 1];
            const currentVal = values[i];
            const previousVal = values[i - 1];

            const base = typeof dataset.compareBase?.[i] === 'number' ? dataset.compareBase[i] : previousVal;
            if (typeof currentVal !== 'number' || typeof base !== 'number' || base === 0) continue;

            const percent = Math.round(((currentVal - base) / base) * 100);
            const scope = dataset.compareLabel?.[i] ? ` en ${dataset.compareLabel[i]}` : '';
            const label = `${percent >= 0 ? '+' : ''}${percent}%${scope}`;
            const midX = (current.x + previous.x) / 2;
            const midY = (current.y + previous.y) / 2;

            ctx.fillStyle = percent >= 0 ? '#34d399' : '#fbbf24';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'center';
            // La comparación parcial (p. ej. «en 1K») va debajo de la línea para no tapar el valor del punto.
            ctx.textBaseline = scope ? 'top' : 'bottom';
            ctx.fillText(label, midX, scope ? midY + 8 : midY - 6);
        }

        ctx.restore();
    }
};

window.pendingParticipantNavigation = null;
window.activeRouteParamHandler = null;

const ROUTES = {
    panorama: 'pages/panorama-general.html',
    resultados: 'pages/resumen-resultados.html',
    'cuadro-de-honor': 'pages/cuadro-de-honor.html',
    acerca: 'pages/acerca-del-proyecto.html',
    convocatoria: 'pages/convocatoria-oficial.html'
};
const DEFAULT_ROUTE = 'panorama';
const ROUTE_TITLES = {
    panorama: 'Panorama general',
    resultados: 'Resultados',
    'cuadro-de-honor': 'Cuadro de honor',
    acerca: 'Acerca del proyecto',
    convocatoria: 'Convocatoria'
};

const parseRoute = (hash = window.location.hash) => {
    const cleaned = hash.replace(/^#\/?/, '');
    const [rawName = '', ...rest] = cleaned.split('/');
    const name = ROUTES[rawName] ? rawName : DEFAULT_ROUTE;
    const param = rest.length ? decodeURIComponent(rest.join('/')) : null;
    return { name, param };
};

const buildRouteHash = (name, param = null) => `#/${name}${param ? `/${encodeURIComponent(param)}` : ''}`;

const routeFromFile = (targetFile = '') => Object.keys(ROUTES).find(key => ROUTES[key] === targetFile) || DEFAULT_ROUTE;

document.addEventListener('DOMContentLoaded', () => {
    // Enlaces sin "#" (p. ej. al abrir el navegador desde Facebook): ?ruta=resultados/par-00001 → #/resultados/par-00001
    const routeParam = new URLSearchParams(window.location.search).get('ruta');
    if (routeParam && !window.location.hash) {
        history.replaceState(null, '', `${window.location.pathname}#/${routeParam.replace(/^[#/]+/, '')}`);
    }
    const links = document.querySelectorAll('[data-route]');
    const navContainer = document.getElementById('navbar-container');
    const mainNav = navContainer?.querySelector('.main-nav');
    const navToggle = document.getElementById('navToggle');
    const contentDiv = document.getElementById('content');
    const contentCache = new Map();
    let currentRouteName = null;

    loadEditionCatalog();

    const closeMobileMenu = () => {
        if (!mainNav || !navToggle) return;
        mainNav.classList.remove('open');
        navToggle.setAttribute('aria-expanded', 'false');
    };

    if (navToggle && mainNav) {
        navToggle.addEventListener('click', () => {
            const isOpen = mainNav.classList.toggle('open');
            navToggle.setAttribute('aria-expanded', String(isOpen));
        });
    }

    const setActiveLink = (routeName) => {
        links.forEach(link => {
            const isActive = link.getAttribute('data-route') === routeName;
            link.classList.toggle('active', isActive);
            if (isActive) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }
        });
    };

    const mountContent = (routeName, content) => {
        window.activeRouteParamHandler = null;
        contentDiv.innerHTML = content;
        currentRouteName = routeName;
        initializeEventListeners();
        setActiveLink(routeName);
        document.title = `${ROUTE_TITLES[routeName] || 'Inicio'} · Maratón Acapulco (no oficial)`;
        window.scrollTo({ top: 0, behavior: 'auto' });
    };

    const loadRoute = async ({ name, param }) => {
        closeMobileMenu();

        if (name === currentRouteName && typeof window.activeRouteParamHandler === 'function') {
            window.activeRouteParamHandler(param);
            return;
        }

        if (name === 'resultados' && param) {
            window.pendingParticipantNavigation = { key: normalizeText(param), name: '' };
        }

        const targetFile = ROUTES[name];
        try {
            contentDiv.setAttribute('aria-busy', 'true');

            if (!contentCache.has(targetFile)) {
                contentDiv.innerHTML = '<p class="text-center text-gray-400 py-16">Cargando sección...</p>';
                const response = await fetch(withVersion(`./${targetFile}`));
                if (!response.ok) {
                    throw new Error(`Error ${response.status}: No se pudo cargar el contenido.`);
                }
                contentCache.set(targetFile, await response.text());
            }

            mountContent(name, contentCache.get(targetFile));

            if (typeof window.gtag === 'function') {
                window.gtag('event', 'page_view', {
                    page_title: ROUTE_TITLES[name],
                    page_location: window.location.href,
                    page_path: `/${name}`
                });
            }
        } catch (error) {
            console.error(error);
            contentDiv.innerHTML = `<p class="text-center text-red-400 py-6">${escapeHtml(error.message)}</p>`;
        } finally {
            contentDiv.removeAttribute('aria-busy');
        }
    };

    // API pública usada por otras secciones (p. ej. enlaces a la convocatoria).
    window.navigateToSection = (targetFile, param = null) => {
        const hash = buildRouteHash(routeFromFile(targetFile), param);
        if (window.location.hash === hash) {
            loadRoute(parseRoute(hash));
        } else {
            window.location.hash = hash;
        }
    };

    window.addEventListener('hashchange', () => {
        // Anclas internas (p. ej. "#content" del enlace para saltar navegación) no son rutas.
        if (window.location.hash && !window.location.hash.startsWith('#/')) return;
        loadRoute(parseRoute());
    });
    loadRoute(parseRoute());

    window.addEventListener('scroll', () => {
        if (!mainNav) return;
        mainNav.classList.toggle('scrolled', window.scrollY > 10);
    }, { passive: true });
});

const navigateToResultsDetail = (participantKey, participantName = '') => {
    window.pendingParticipantNavigation = {
        key: normalizeText(participantKey),
        name: participantName
    };
    window.location.hash = buildRouteHash('resultados', normalizeText(participantKey));
};

const formatGenderLabel = (value = '') => {
    const normalized = normalizeText(value);
    if (normalized.startsWith('fem') || normalized === 'f') return 'Femenil';
    if (normalized.startsWith('var') || normalized === 'm') return 'Varonil';
    return 'N/D';
};

const formatDuration = (minutes) => {
    if (typeof minutes !== 'number' || Number.isNaN(minutes)) return null;
    const totalSeconds = Math.round(minutes * 60);
    const hours = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const secLabel = secs ? `:${String(secs).padStart(2, '0')}` : '';
    if (hours > 0) return `${hours} h ${String(mins).padStart(2, '0')}${secLabel} min`;
    return `${mins}${secLabel} min`;
};

const DISTANCE_KM = { '1K': 1, '5K': 5 };
const MEDAL_NAMES = { 1: 'Oro', 2: 'Plata', 3: 'Bronce' };
const MEDAL_EMOJI = { 1: '🥇', 2: '🥈', 3: '🥉' };

// Un tiempo es plausible si el ritmo queda entre 54 s y 10 min por cada 100 m.
// Algunos registros oficiales traen tiempos imposibles (p. ej. 5K en 11 min); esos no cuentan
// para marcas personales, mejoras, ritmos ni gráficas.
const isPlausibleTime = (minutes, distance) => {
    if (typeof minutes !== 'number' || Number.isNaN(minutes) || minutes <= 0) return false;
    const km = DISTANCE_KM[distance];
    if (!km) return true;
    const per100 = minutes / (km * 10);
    return per100 >= 0.9 && per100 <= 10;
};

// Ritmo por cada 100 m (métrica estándar de natación).
const formatPace = (minutes, km) => {
    if (typeof minutes !== 'number' || minutes <= 0 || !km) return null;
    const per100 = minutes / (km * 10);
    if (per100 < 0.9 || per100 > 10) return null;
    const totalSeconds = Math.round(per100 * 60);
    return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
};

// Separa un tiempo en número grande + unidad (estilo reloj deportivo).
const splitTime = (minutes) => {
    if (typeof minutes !== 'number' || Number.isNaN(minutes) || minutes <= 0) return { value: '—', unit: '' };
    const totalSeconds = Math.round(minutes * 60);
    const hours = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hours > 0) {
        return { value: `${hours}:${String(mins).padStart(2, '0')}${secs ? `:${String(secs).padStart(2, '0')}` : ''}`, unit: 'h' };
    }
    return { value: secs ? `${mins}:${String(secs).padStart(2, '0')}` : `${mins}`, unit: 'min' };
};

const describeCategory = (raw = '') => {
    const cleaned = raw.toString().toUpperCase()
        .replace(/\b\d+\s*(K|KM)\b/g, ' ')
        .replace(/\b(FEMENIL|VARONIL|FEM|VAR|MIXTO)\b/g, ' ')
        .replace(/\bATL\.?\s+ESP\.?/g, 'ATLETAS ESPECIALES')
        .replace(/[()"“”']/g, ' ')
        .replace(/\s*-\s*/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return 'Categoría única';
    return cleaned
        .toLowerCase()
        .split(' ')
        .map((word, index) => {
            if (word === 'años' || (index > 0 && ['y', 'con', 'de', 'menores', 'mayores', 'aletas'].includes(word))) return word;
            if (word.length === 1) return word.toUpperCase();
            return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(' ');
};

const getInitials = (name = '') => {
    const words = name.split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    const second = words.length >= 3 ? words[words.length - 2] : words[1];
    return `${words[0][0]}${second ? second[0] : ''}`.toUpperCase();
};

// Una edición en curso puede tener distancias ya oficiales (events.json: "official_distances").
const getEditionMeta = (edition, year, distance = null) => {
    const meta = editionCatalog.find(event => event.edition === edition) || {};
    return {
        edition,
        label: edition ? `${getOrdinalEdition(edition)} edición` : `Edición ${year || ''}`.trim(),
        dates: meta.dates || (year ? String(year) : ''),
        year: meta.year || year || null,
        preliminary: meta.status === 'en_curso' && !(distance && (meta.official_distances || []).includes(distance))
    };
};

const buildPlaceInfo = (place, total) => {
    const numericPlace = Number(place);
    if (!numericPlace || numericPlace < 1) return null;
    const validTotal = total && total >= numericPlace ? total : null;
    return {
        place: numericPlace,
        total: validTotal,
        ratio: validTotal ? (validTotal - numericPlace + 1) / validTotal : 0,
        top: validTotal ? Math.max(1, Math.ceil((numericPlace / validTotal) * 100)) : null
    };
};

const getSiteLabel = () => `${window.location.host}${window.location.pathname.replace(/index\.html$/, '').replace(/\/$/, '')}`;

const slugify = (value = '') => normalizeText(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const SWIM_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 18c1.5 0 2.5-1 4-1s2.5 1 4 1 2.5-1 4-1 2.5 1 4 1 2.5-1 4-1"/><path d="M2 13c1.5 0 2.5-1 4-1s2.5 1 4 1 2.5-1 4-1 2.5 1 4 1 2.5-1 4-1"/><circle cx="17" cy="5" r="2"/><path d="m7 10 4-4 3 3"/></svg>';
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>';

let participantProgressChartInstance = null;

async function setupResultsPage() {
    const searchInput = document.getElementById('searchInput');
    const resultsContainer = document.getElementById('resultsContainer');
    if (!searchInput || !resultsContainer) return;

    const searchButton = document.getElementById('searchButton');
    const searchStatus = document.getElementById('searchStatus');
    const participantDetail = document.getElementById('participantDetail');
    const detailContent = document.getElementById('detailContent');
    const detailName = document.getElementById('detailName');
    const detailChips = document.getElementById('detailChips');
    const detailStats = document.getElementById('detailStats');
    const progressWrapper = document.getElementById('detailProgress');
    const closeDetailButton = document.getElementById('closeParticipantDetail');
    const detailAvatar = document.getElementById('detailAvatar');
    const detailHonor = document.getElementById('detailHonor');
    const copyLinkButton = document.getElementById('copyProfileLink');
    const shareCareerButton = document.getElementById('shareCareer');
    const resultsNavigation = document.getElementById('resultsNavigation');
    const prevResultsButton = document.getElementById('prevResults');
    const nextResultsButton = document.getElementById('nextResults');
    const resultsPageIndicator = document.getElementById('resultsPageIndicator');

    const RESULTS_PER_PAGE = 12;
    const MIN_CHARACTERS = 3;
    let currentPage = 1;
    let currentResults = [];

    const setStatus = (message) => {
        if (searchStatus) searchStatus.textContent = message;
    };

    const normalizeResult = (result) => {
        const eventInfo = parseEventInfo(result.evento || result.event);
        const timeMinutes = toDisplayMinutes(typeof result.tiempo_minutos === 'number'
            ? result.tiempo_minutos
            : parseResultTimeInMinutes(result));

        return {
            year: parseInt(result.year || eventInfo.year, 10) || null,
            distance: normalizeDistanceLabel(result.distance || result.distancia) || 'N/D',
            category: result.category || result.categoria || 'Categoría N/D',
            timeMinutes,
            timeLabel: formatDuration(timeMinutes) || result.tiempo_label || '—',
            positionCategory: result.lugar_categoria ?? result['lugar_categoría'] ?? result.position_category ?? null,
            positionGender: result.lugar_rama ?? result.position_gender ?? null,
            positionGeneral: result.lugar_general ?? result.position_general ?? null,
            name: result.nombre_completo || result.name || 'Nombre no disponible',
            team: result.equipo || '',
            origin: result.procedencia || result.estado_estandarizado || '',
            eventEdition: eventInfo.edition,
            eventRaw: result.evento || result.event || '',
            gender: result.sexo || result.gender || '',
            edad: result.edad,
            categoria: result.categoria,
            participantId: result.participant_id || result.participantId || null
        };
    };

    const sortRecordsDesc = (a, b) => {
        if ((b.eventEdition || 0) !== (a.eventEdition || 0)) return (b.eventEdition || 0) - (a.eventEdition || 0);
        return (b.year || 0) - (a.year || 0);
    };

    const pickMostFrequent = (values) => {
        const counts = new Map();
        values.filter(Boolean).forEach(value => counts.set(value, (counts.get(value) || 0) + 1));
        let best = '';
        let bestCount = 0;
        counts.forEach((count, value) => {
            if (count > bestCount) {
                best = value;
                bestCount = count;
            }
        });
        return best;
    };

    const buildCompetitors = (records, catalog) => {
        const groups = new Map();

        records.forEach(record => {
            const key = buildCompetitorKey(record.participantId, record.name);
            if (!groups.has(key)) {
                groups.set(key, { key, participantId: record.participantId, name: record.name, records: [] });
            }
            groups.get(key).records.push(record);
        });

        catalog.forEach(participant => {
            const key = buildCompetitorKey(participant.participant_id, participant.nombre_completo);
            if (!key) return;
            if (!groups.has(key)) {
                groups.set(key, {
                    key,
                    participantId: participant.participant_id || null,
                    name: participant.nombre_completo || 'Participante no identificado',
                    records: []
                });
            }
            groups.get(key).catalog = participant;
        });

        return Array.from(groups.values()).map(entry => {
            entry.records.sort(sortRecordsDesc);
            const latest = entry.records[0];
            const catalogOrigin = entry.catalog?.procedencias?.[0] || '';
            entry.gender = latest?.gender || entry.catalog?.sexo || '';
            entry.origin = entry.records.find(record => record.origin)?.origin || catalogOrigin;
            entry.team = latest?.team || '';
            entry.origins = Array.from(new Set([...entry.records.map(r => r.origin), catalogOrigin].filter(Boolean)));
            entry.teams = Array.from(new Set(entry.records.map(r => r.team).filter(Boolean)));
            entry.mainTeam = pickMostFrequent(entry.records.map(r => r.team));
            entry.years = Array.from(new Set(entry.records.map(r => r.year).filter(Boolean))).sort((a, b) => a - b);
            entry.distances = Array.from(new Set(entry.records.map(r => r.distance))).sort();
            entry.bestTimes = {};
            entry.records.forEach(record => {
                if (!isPlausibleTime(record.timeMinutes, record.distance)) return;
                const current = entry.bestTimes[record.distance];
                if (current === undefined || record.timeMinutes < current) {
                    entry.bestTimes[record.distance] = record.timeMinutes;
                }
            });
            entry.normalizedName = normalizeText(entry.name);
            entry.searchIndex = buildSearchIndex(entry.name, entry.origins.join(' '), entry.teams.join(' '), entry.participantId);
            return entry;
        });
    };

    const scoreMatch = (entry, term, tokens) => {
        if (entry.normalizedName === term) return 0;
        if (entry.normalizedName.startsWith(term)) return 1;
        if (tokens.every(token => entry.normalizedName.includes(token))) return 2;
        return 3;
    };

    const renderLoading = () => {
        resultsContainer.innerHTML = '<p class="col-span-full text-gray-400 py-6">Cargando resultados históricos…</p>';
    };

    renderLoading();

    try {
        const [rawResults, participantsCatalog, statsRecords, redirects] = await Promise.all([
            loadEditionCatalog().then(() => fetchJson(DATA_PATHS.results)),
            fetchJson(DATA_PATHS.participants).catch(error => {
                console.warn('No se pudo cargar participants.json:', error);
                return [];
            }),
            loadStatsRecords(),
            // Perfiles que se unieron a otro al reimportar: sus enlaces llevan al perfil actual
            fetchJson(DATA_PATHS.redirects).catch(() => ({}))
        ]);
        const redirectMap = new Map(Object.entries(redirects || {})
            .map(([from, to]) => [normalizeText(from), normalizeText(to)]));

        // Si la persona cambió de sección mientras se cargaban los datos, no hacemos nada.
        if (!document.body.contains(resultsContainer)) return;

        const competitors = buildCompetitors(rawResults.map(normalizeResult), participantsCatalog);

        // Tamaño de cada clasificación (general, rama y categoría) para mostrar "7° de 4,701" y el "Top %".
        const fieldTotals = new Map();
        const bumpTotal = (key, place) => {
            const entry = fieldTotals.get(key) || { count: 0, max: 0 };
            entry.count += 1;
            if (place > entry.max) entry.max = place;
            fieldTotals.set(key, entry);
        };
        rawResults.forEach(result => {
            const eventRaw = result.evento || result.event || '';
            const distance = normalizeDistanceLabel(result.distancia || result.distance);
            bumpTotal(`g|${eventRaw}|${distance}`, Number(result.lugar_general) || 0);
            bumpTotal(`r|${eventRaw}|${distance}|${normalizeText(result.sexo || result.gender)}`, Number(result.lugar_rama) || 0);
            bumpTotal(`c|${eventRaw}|${normalizeText(result.categoria || result.category)}`, Number(result.lugar_categoria) || 0);
        });
        const competitorByKey = new Map(competitors.map(entry => [entry.key, entry]));
        const medalLookup = new Map(
            rankMedalists(statsRecords).map((entry, index) => [normalizeText(entry.key), {
                rank: index + 1,
                total: entry.total,
                medals: entry.medals
            }])
        );

        const instructions = `Busca entre ${formatNumber(competitors.length)} participantes por nombre, apellido, equipo o estado.`;
        setStatus(instructions);
        resultsContainer.innerHTML = '';

        const hideResultsNavigation = () => resultsNavigation?.classList.add('hidden');

        const updateNavigation = (totalItems) => {
            if (!resultsNavigation || !resultsPageIndicator) return;
            const totalPages = Math.ceil(totalItems / RESULTS_PER_PAGE) || 1;
            const shouldShow = totalItems > RESULTS_PER_PAGE;
            resultsNavigation.classList.toggle('hidden', !shouldShow);
            if (!shouldShow) return;
            resultsPageIndicator.textContent = `Página ${currentPage} de ${totalPages}`;
            if (prevResultsButton) prevResultsButton.disabled = currentPage === 1;
            if (nextResultsButton) nextResultsButton.disabled = currentPage === totalPages;
        };

        const renderCard = (entry) => {
            const medal = medalLookup.get(entry.key);
            const yearsLabel = entry.years.length ? entry.years.join(' · ') : 'Sin resultados registrados';
            const distanceBadges = entry.distances
                .map(distance => {
                    const best = formatDuration(entry.bestTimes[distance]);
                    return `<span class="result-badge">${escapeHtml(distance)}${best ? ` · ${escapeHtml(best)}` : ''}</span>`;
                })
                .join('');

            return `
                <a href="${buildRouteHash('resultados', entry.key)}" class="result-card" data-competitor-key="${escapeHtml(entry.key)}">
                    <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                            <h3 class="text-lg font-bold text-white leading-tight">${escapeHtml(entry.name)}</h3>
                            <p class="text-xs text-gray-400 mt-1">${escapeHtml(formatGenderLabel(entry.gender))}${entry.origin ? ` · ${escapeHtml(entry.origin)}` : ''}</p>
                        </div>
                        <span class="shrink-0 text-xs font-semibold text-green-300 bg-green-500/10 border border-green-500/30 rounded-full px-2 py-1">${entry.records.length} ${entry.records.length === 1 ? 'prueba' : 'pruebas'}</span>
                    </div>
                    <p class="text-xs text-gray-400">${escapeHtml(yearsLabel)}</p>
                    <div class="flex flex-wrap gap-2">
                        ${distanceBadges}
                        ${medal ? `<span class="result-badge medal">🏅 ${medal.total} ${medal.total === 1 ? 'medalla' : 'medallas'}</span>` : ''}
                    </div>
                </a>
            `;
        };

        const renderResultsPage = () => {
            const totalItems = currentResults.length;
            const totalPages = Math.ceil(totalItems / RESULTS_PER_PAGE) || 1;
            currentPage = Math.min(Math.max(currentPage, 1), totalPages);
            const start = (currentPage - 1) * RESULTS_PER_PAGE;
            resultsContainer.innerHTML = currentResults.slice(start, start + RESULTS_PER_PAGE).map(renderCard).join('');
            updateNavigation(totalItems);
        };

        // Cuenta una búsqueda cuando la persona deja de escribir 1.5 s (no cada letra); solo el número
        // de coincidencias, nunca el texto buscado.
        let searchTrackTimer = null;
        let lastTrackedTerm = '';
        const trackSearch = (term, count) => {
            clearTimeout(searchTrackTimer);
            searchTrackTimer = setTimeout(() => {
                if (term === lastTrackedTerm) return;
                lastTrackedTerm = term;
                trackEvent('search', { results_count: count, encontrado: count > 0 ? 'si' : 'no' });
            }, 1500);
        };

        const runSearch = () => {
            const term = normalizeText(searchInput.value).replace(/\s+/g, ' ');

            // Buscar con un perfil abierto regresa a la lista de resultados; el perfil queda en el
            // historial del navegador para volver a él con «Atrás».
            if (activeEntry) {
                closeParticipantDetail();
                if (parseRoute().param) history.pushState(null, '', buildRouteHash('resultados'));
            }

            if (!term) {
                currentResults = [];
                resultsContainer.innerHTML = '';
                hideResultsNavigation();
                setStatus(instructions);
                return;
            }

            if (term.length < MIN_CHARACTERS) {
                currentResults = [];
                resultsContainer.innerHTML = '';
                hideResultsNavigation();
                setStatus(`Escribe al menos ${MIN_CHARACTERS} caracteres.`);
                return;
            }

            const tokens = term.split(' ');
            currentResults = competitors
                .filter(entry => tokens.every(token => entry.searchIndex.includes(token)))
                .map(entry => ({ entry, score: scoreMatch(entry, term, tokens) }))
                .sort((a, b) => a.score - b.score
                    || b.entry.records.length - a.entry.records.length
                    || a.entry.name.localeCompare(b.entry.name, 'es'))
                .map(item => item.entry);
            currentPage = 1;

            if (!currentResults.length) {
                resultsContainer.innerHTML = '<p class="col-span-full text-gray-400 py-6">No encontramos coincidencias. Prueba solo con un apellido o revisa la ortografía.</p>';
                hideResultsNavigation();
                setStatus('0 coincidencias');
                trackSearch(term, 0);
                return;
            }

            setStatus(`${formatNumber(currentResults.length)} ${currentResults.length === 1 ? 'coincidencia' : 'coincidencias'}`);
            renderResultsPage();
            trackSearch(term, currentResults.length);
        };

        let searchTimer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(runSearch, 200);
        });
        searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                clearTimeout(searchTimer);
                runSearch();
            }
        });
        searchButton?.addEventListener('click', runSearch);

        prevResultsButton?.addEventListener('click', () => {
            currentPage -= 1;
            renderResultsPage();
            resultsContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        nextResultsButton?.addEventListener('click', () => {
            currentPage += 1;
            renderResultsPage();
            resultsContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        const renderProgressChart = (entry) => {
            if (!progressWrapper) return;
            if (participantProgressChartInstance) {
                participantProgressChartInstance.destroy();
                participantProgressChartInstance = null;
            }

            const timedRecords = entry.records.filter(record => isPlausibleTime(record.timeMinutes, record.distance));
            if (timedRecords.length < 2 || typeof Chart === 'undefined') {
                progressWrapper.classList.add('hidden');
                return;
            }
            progressWrapper.classList.remove('hidden');

            const editions = Array.from(new Map(
                timedRecords.map(record => [record.eventEdition || record.year, record])
            ).values()).sort((a, b) => (a.eventEdition || a.year) - (b.eventEdition || b.year));
            const labels = editions.map(record => formatShortEventLabel(record.eventEdition, record.year));
            const colors = { '1K': '#34d399', '5K': '#fbbf24' };

            const datasets = ['1K', '5K']
                .map(distance => {
                    const data = editions.map(editionRecord => {
                        const match = timedRecords.find(record =>
                            record.distance === distance
                            && (record.eventEdition || record.year) === (editionRecord.eventEdition || editionRecord.year));
                        return match ? match.timeMinutes : null;
                    });
                    return {
                        label: distance,
                        data,
                        borderColor: colors[distance],
                        backgroundColor: colors[distance],
                        pointRadius: 5,
                        pointHoverRadius: 7,
                        borderWidth: 2,
                        spanGaps: true,
                        tension: 0.25
                    };
                })
                .filter(dataset => dataset.data.some(value => value !== null));

            const canvas = document.getElementById('participantProgressChart');
            participantProgressChartInstance = new Chart(canvas, {
                type: 'line',
                data: { labels, datasets },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { labels: { color: '#cbd5e1', usePointStyle: true } },
                        tooltip: {
                            callbacks: {
                                label: (context) => `${context.dataset.label}: ${formatDuration(context.parsed.y) || '—'}`
                            }
                        }
                    },
                    scales: {
                        x: { ticks: { color: '#9ca3af' }, grid: { color: 'rgba(255,255,255,0.04)' } },
                        y: {
                            ticks: { color: '#9ca3af', precision: 0, callback: value => `${value} min` },
                            grid: { color: 'rgba(255,255,255,0.06)' },
                            title: { display: true, text: 'Tiempo (menos es mejor)', color: '#6b7280' }
                        }
                    }
                }
            });
        };

        const getFieldTotal = (key) => {
            const entry = fieldTotals.get(key);
            return entry ? Math.max(entry.count, entry.max) : null;
        };

        // Calcula una sola vez por persona: ritmo, totales de cada clasificación, marcas personales y mejoras.
        const enrichEntry = (entry) => {
            if (entry.enriched) return entry;
            const chronological = [...entry.records].sort((a, b) => sortRecordsDesc(b, a));
            const timedCount = {};
            chronological.forEach(record => {
                record.isValidTime = isPlausibleTime(record.timeMinutes, record.distance);
                record.isOutlier = record.timeMinutes > 0 && !record.isValidTime;
                if (record.isValidTime) timedCount[record.distance] = (timedCount[record.distance] || 0) + 1;
            });
            const lastByDistance = {};
            chronological.forEach((record, index) => {
                const km = DISTANCE_KM[record.distance] || null;
                record.participationNumber = index + 1;
                record.km = km;
                record.pace = formatPace(record.timeMinutes, km);
                record.speed = record.pace ? km / record.timeMinutes : null;
                // En 2022 (63ª) los datos solo guardan la rama ("1 KM VAR"), pero el lugar en categoría es el de
                // su grupo de edad: el total de esa "categoría" (toda la rama) no aplica y no se muestra.
                const genericCategory = describeCategory(record.category) === 'Categoría única';
                record.totals = {
                    category: genericCategory ? null : getFieldTotal(`c|${record.eventRaw}|${normalizeText(record.categoria || record.category)}`),
                    gender: getFieldTotal(`r|${record.eventRaw}|${record.distance}|${normalizeText(record.gender)}`),
                    general: getFieldTotal(`g|${record.eventRaw}|${record.distance}`)
                };
                const previous = lastByDistance[record.distance];
                record.improvement = previous && record.isValidTime ? previous.timeMinutes - record.timeMinutes : null;
                record.previousYear = previous ? previous.year : null;
                if (record.isValidTime) lastByDistance[record.distance] = record;
                record.isPR = false;
            });
            Object.keys(entry.bestTimes).forEach(distance => {
                if ((timedCount[distance] || 0) < 2) return;
                const best = chronological.find(record => record.distance === distance && record.timeMinutes === entry.bestTimes[distance]);
                if (best) best.isPR = true;
            });
            entry.totalKm = entry.records.reduce((sum, record) => sum + (record.km || 0), 0);
            entry.editionCount = new Set(entry.records.map(record => record.eventEdition || record.year)).size;
            entry.enriched = true;
            return entry;
        };

        const getRecordPlaces = (record) => ({
            category: buildPlaceInfo(record.positionCategory, record.totals?.category),
            gender: buildPlaceInfo(record.positionGender, record.totals?.gender),
            general: buildPlaceInfo(record.positionGeneral, record.totals?.general)
        });

        const metricBlock = (label, value, unit = '', sub = '') => `
            <div class="activity-metric">
                <p class="activity-metric-label">${escapeHtml(label)}</p>
                <p class="activity-metric-value">${escapeHtml(value)}${unit ? `<span>${escapeHtml(unit)}</span>` : ''}</p>
                ${sub ? `<p class="activity-metric-sub">${escapeHtml(sub)}</p>` : ''}
            </div>
        `;

        const renderActivity = (record, index) => {
            const places = getRecordPlaces(record);
            const meta = getEditionMeta(record.eventEdition, record.year, record.distance);
            const time = splitTime(record.timeMinutes);
            const medal = places.category && places.category.place <= 3 ? places.category.place : null;

            const badges = [];
            if (medal) {
                badges.push(`<span class="activity-badge medal-${medal}">${MEDAL_EMOJI[medal]} ${MEDAL_NAMES[medal]} en su categoría</span>`);
            } else if (places.category && places.category.place <= 6) {
                badges.push(`<span class="activity-badge">🏅 ${places.category.place}° lugar en su categoría</span>`);
            }
            if (record.isPR) badges.push('<span class="activity-badge pr">⚡ Mejor marca personal</span>');
            if (record.improvement > 0) {
                badges.push(`<span class="activity-badge up">▲ ${escapeHtml(formatDuration(record.improvement))} más rápido que en ${escapeHtml(String(record.previousYear))}</span>`);
            }
            if (record.participationNumber === 1) badges.push('<span class="activity-badge">🌊 Debut en el maratón</span>');
            if (meta.preliminary) badges.push('<span class="activity-badge warn" title="Resultados extraoficiales publicados por el cronometraje; pueden cambiar al oficializarse.">⏱ Resultado preliminar</span>');
            if (record.isOutlier) badges.push('<span class="activity-badge warn" title="El tiempo publicado parece incorrecto; no cuenta para marcas personales.">⚠ Tiempo atípico en el registro oficial</span>');

            const genderSub = places.gender?.total ? `${formatNumber(places.gender.place)}° de ${formatNumber(places.gender.total)}` : '';
            return `
                <article class="activity-card">
                    <header class="activity-head">
                        <div class="activity-icon ${record.distance === '5K' ? 'is-5k' : ''}">${SWIM_ICON}</div>
                        <div class="min-w-0 flex-1">
                            <h4 class="activity-title">${escapeHtml(meta.label)} · ${escapeHtml(record.distance)}</h4>
                            <p class="activity-sub">${escapeHtml(meta.dates)} · ${escapeHtml(describeCategory(record.category))}</p>
                        </div>
                        <button type="button" class="activity-share" data-share-record="${index}" aria-label="Compartir este resultado">${SHARE_ICON}<span>Compartir</span></button>
                    </header>
                    <div class="activity-metrics">
                        ${metricBlock('Tiempo', time.value, time.unit)}
                        ${metricBlock('Ritmo', record.pace || '—', record.pace ? '/100m' : '')}
                        ${metricBlock('Categoría', places.category ? `${places.category.place}°` : '—', '', places.category?.total ? `de ${formatNumber(places.category.total)}` : '')}
                        ${metricBlock('Rama', places.gender?.top ? `Top ${places.gender.top}%` : (places.gender ? `${formatNumber(places.gender.place)}°` : '—'), '', genderSub)}
                    </div>
                    ${badges.length ? `<div class="activity-badges">${badges.join('')}</div>` : ''}
                    ${places.general ? `<p class="activity-foot">General ${escapeHtml(record.distance)}: ${formatNumber(places.general.place)}°${places.general.total ? ` de ${formatNumber(places.general.total)}` : ''} · Participación n.º ${record.participationNumber}</p>` : ''}
                </article>
            `;
        };

        const profileStat = (label, value, unit = '', accent = '') => `
            <div class="profile-stat">
                <p class="profile-stat-value ${accent}">${escapeHtml(value)}${unit ? `<span>${escapeHtml(unit)}</span>` : ''}</p>
                <p class="profile-stat-label">${escapeHtml(label)}</p>
            </div>
        `;

        let activeEntry = null;

        const renderParticipantDetail = (entry) => {
            if (!participantDetail || !detailContent) return;
            enrichEntry(entry);
            if (activeEntry !== entry) trackEvent('ver_perfil', { ediciones: entry.editionCount });
            activeEntry = entry;

            resultsContainer.classList.add('hidden');
            hideResultsNavigation();
            participantDetail.classList.remove('hidden');
            detailName.textContent = entry.name;
            if (detailAvatar) detailAvatar.textContent = getInitials(entry.name);

            const chips = [
                formatGenderLabel(entry.gender),
                entry.origins.length ? entry.origins.join(' · ') : null,
                entry.mainTeam || null
            ].filter(Boolean);
            if (detailChips) {
                detailChips.innerHTML = chips.map(chip => `<span class="profile-chip">${escapeHtml(chip)}</span>`).join('');
            }

            const medal = medalLookup.get(entry.key);
            const best1K = splitTime(entry.bestTimes['1K']);
            const best5K = splitTime(entry.bestTimes['5K']);
            if (detailStats) {
                detailStats.innerHTML = [
                    profileStat('Ediciones', formatNumber(entry.editionCount)),
                    profileStat('Km nadados', formatNumber(entry.totalKm), 'km'),
                    profileStat('Mejor 1K', best1K.value, best1K.unit, 'text-green-300'),
                    profileStat('Mejor 5K', best5K.value, best5K.unit, 'text-yellow-300'),
                    profileStat('Medallas', medal ? formatNumber(medal.total) : '0', '', medal ? 'text-yellow-300' : '')
                ].join('');
            }
            if (detailHonor) {
                detailHonor.innerHTML = medal
                    ? `🏆 Lugar <strong>#${formatNumber(medal.rank)}</strong> del <a href="${buildRouteHash('cuadro-de-honor')}" class="underline underline-offset-4 hover:text-green-300">cuadro de honor histórico</a>`
                    : '';
                detailHonor.classList.toggle('hidden', !medal);
            }

            // Actividades separadas por distancia: 1K y 5K en columnas (apiladas en celular).
            const columns = ['1K', '5K']
                .map(distance => ({
                    distance,
                    items: entry.records
                        .map((record, index) => ({ record, index }))
                        .filter(item => item.record.distance === distance)
                }))
                .filter(column => column.items.length);
            const otherItems = entry.records
                .map((record, index) => ({ record, index }))
                .filter(item => !['1K', '5K'].includes(item.record.distance));
            if (otherItems.length) columns.push({ distance: 'Otras', items: otherItems });

            detailContent.innerHTML = columns.length
                ? `<div class="activity-columns ${columns.length > 1 ? 'cols-2' : ''}">${columns.map(column => {
                    const best = splitTime(entry.bestTimes[column.distance]);
                    return `
                        <section class="activity-column">
                            <header class="activity-column-head ${column.distance === '5K' ? 'is-5k' : ''}">
                                <span class="activity-column-title">${escapeHtml(column.distance)}</span>
                                <span class="activity-column-meta">${column.items.length} ${column.items.length === 1 ? 'prueba' : 'pruebas'}${best.unit ? ` · mejor ${escapeHtml(best.value)} ${escapeHtml(best.unit)}` : ''}</span>
                            </header>
                            ${column.items.map(item => renderActivity(item.record, item.index)).join('')}
                        </section>
                    `;
                }).join('')}</div>`
                : '<p class="text-gray-400">Esta persona está registrada, pero aún no tenemos resultados con tiempo para ella.</p>';
            if (shareCareerButton) shareCareerButton.disabled = !entry.records.length;

            renderProgressChart(entry);
            participantDetail.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };

        /* ---------- Imagen para compartir ---------- */

        const shareDialog = document.getElementById('shareDialog');
        const shareCanvas = document.getElementById('shareCanvas');
        const shareContentSelect = document.getElementById('shareContent');
        const sharePreview = document.getElementById('sharePreview');
        const shareNativeButton = document.getElementById('shareNative');
        const shareDownloadButton = document.getElementById('shareDownload');
        const shareThemeHint = document.getElementById('shareThemeHint');
        const shareImage = document.getElementById('shareImage');
        // Los navegadores integrados de Facebook/Instagram (y otros WebView) ignoran descargas y el menú de compartir.
        // Ahí se muestra la imagen como <img> (se guarda manteniéndola presionada) y un enlace para abrir el navegador.
        const userAgent = navigator.userAgent || '';
        const isInAppBrowser = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|; wv\)/i.test(userAgent);
        const isAndroid = /Android/i.test(userAgent);
        const shareState = { content: 'career', format: 'story', theme: 'oceano' };

        const buildResultCardData = (entry, record) => {
            const places = getRecordPlaces(record);
            const meta = getEditionMeta(record.eventEdition, record.year, record.distance);
            const medal = places.category && places.category.place <= 3 ? places.category.place : null;
            let badge = null;
            if (record.isPR) badge = 'MEJOR MARCA PERSONAL';
            else if (record.improvement > 0) badge = `${formatDuration(record.improvement).toUpperCase()} MÁS RÁPIDO QUE EN ${record.previousYear}`;
            else if (!medal && places.category && places.category.place <= 6) badge = `${places.category.place}° LUGAR EN SU CATEGORÍA`;
            else if (record.participationNumber === 1) badge = 'DEBUT EN EL MARATÓN';

            const genderLabel = formatGenderLabel(record.gender || entry.gender);
            const rings = [
                places.category && { label: 'Categoría', ...places.category },
                places.gender && { label: `Rama ${genderLabel.toLowerCase()}`, ...places.gender },
                places.general && { label: `General ${record.distance}`, ...places.general }
            ].filter(ring => ring && ring.total).map(ring => ({
                ...ring,
                placeLabel: formatNumber(ring.place),
                totalLabel: formatNumber(ring.total),
                topLabel: `Top ${ring.top}%`
            }));

            return {
                type: 'result',
                name: entry.name,
                editionLabel: meta.label,
                dates: meta.dates,
                timeLabel: meta.preliminary ? 'TIEMPO PRELIMINAR' : 'TIEMPO',
                subtitle: [record.distance, describeCategory(record.category), genderLabel].filter(Boolean).join(' · '),
                time: splitTime(record.timeMinutes),
                badge,
                medal,
                rings,
                stats: [
                    { label: 'Distancia', value: record.km ? String(record.km) : '—', unit: record.km ? 'km' : '' },
                    { label: 'Ritmo', value: record.pace || '—', unit: record.pace ? '/100m' : '' },
                    { label: 'Participación', value: `${record.participationNumber}ª` }
                ],
                siteLabel: getSiteLabel()
            };
        };

        const buildCareerCardData = (entry) => {
            const medal = medalLookup.get(entry.key);
            const bestCategoryPlace = entry.records
                .map(record => Number(record.positionCategory))
                .filter(value => value > 0)
                .sort((a, b) => a - b)[0];
            const years = entry.years;
            const period = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : `${years[0] || ''}`;
            const best1K = splitTime(entry.bestTimes['1K']);
            const best5K = splitTime(entry.bestTimes['5K']);

            const heroes = [
                { label: 'Km nadados', value: formatNumber(entry.totalKm), unit: 'km' },
                { label: 'Ediciones', value: formatNumber(entry.editionCount) },
                medal
                    ? { label: 'Medallas', value: formatNumber(medal.total) }
                    : { label: 'Pruebas', value: formatNumber(entry.records.length) }
            ];

            const splitGroups = ['1K', '5K'].map(distance => {
                const valid = entry.records.filter(record => record.distance === distance && record.isValidTime);
                return {
                    distance,
                    items: valid.map(record => {
                        const meta = getEditionMeta(record.eventEdition, record.year, record.distance);
                        return {
                            label: getOrdinalEdition(record.eventEdition) || String(record.year || ''),
                            sublabel: String(meta.year || record.year || ''),
                            minutes: record.timeMinutes,
                            value: formatDuration(record.timeMinutes),
                            pace: record.pace ? `${record.pace} /100m` : '',
                            highlight: record.isPR || valid.length === 1
                        };
                    })
                };
            }).filter(group => group.items.length);

            return {
                type: 'career',
                name: entry.name,
                periodLabel: `${period} · ${entry.editionCount} ${entry.editionCount === 1 ? 'edición' : 'ediciones'}`,
                subtitle: [formatGenderLabel(entry.gender), entry.origin, entry.mainTeam].filter(Boolean).join(' · '),
                heroes,
                splitsTitle: 'Tiempos por distancia',
                splitGroups,
                stats: [
                    { label: 'Mejor 1K', value: best1K.value, unit: best1K.unit, color: '#34d399' },
                    { label: 'Mejor 5K', value: best5K.value, unit: best5K.unit, color: '#fbbf24' },
                    { label: 'Mejor lugar', value: bestCategoryPlace ? `${bestCategoryPlace}°` : '—', unit: bestCategoryPlace ? 'cat.' : '' }
                ],
                siteLabel: getSiteLabel()
            };
        };

        const getShareRecord = () => (shareState.content === 'career' || !activeEntry
            ? null
            : activeEntry.records[Number(shareState.content)] || null);

        const renderShareCanvas = async () => {
            if (!activeEntry || !shareCanvas || typeof ShareCard === 'undefined') return;
            const record = getShareRecord();
            const data = record ? buildResultCardData(activeEntry, record) : buildCareerCardData(activeEntry);
            await ShareCard.render(shareCanvas, data, { format: shareState.format, theme: shareState.theme });
            if (isInAppBrowser && shareImage) shareImage.src = shareCanvas.toDataURL('image/png');
            sharePreview?.classList.toggle('is-transparent', shareState.theme === 'transparente');
            shareThemeHint?.classList.toggle('hidden', shareState.theme !== 'transparente');
            document.querySelectorAll('[data-share-format]').forEach(button => {
                button.classList.toggle('active', button.getAttribute('data-share-format') === shareState.format);
            });
            document.querySelectorAll('[data-share-theme]').forEach(button => {
                button.classList.toggle('active', button.getAttribute('data-share-theme') === shareState.theme);
            });
        };

        const getShareFileName = () => {
            const record = getShareRecord();
            const suffix = record ? `${record.eventEdition || record.year}-${record.distance}` : 'historial';
            return `maraton-acapulco-${slugify(activeEntry?.name || 'resultado')}-${suffix.toLowerCase()}-${shareState.format}.png`;
        };

        const getShareText = () => {
            const record = getShareRecord();
            const url = window.location.href;
            if (record) {
                const meta = getEditionMeta(record.eventEdition, record.year, record.distance);
                return `Nadé ${record.distance} en ${formatDuration(record.timeMinutes) || '—'} en la ${meta.label} del Maratón Internacional Acapulco 🌊 #MaratónAcapulco ${url}`;
            }
            return `Mi historia en el Maratón Internacional Acapulco: ${activeEntry.editionCount} ediciones y ${activeEntry.totalKm} km nadados 🌊 #MaratónAcapulco ${url}`;
        };

        const trackShare = (method) => {
            trackEvent('share', {
                method,
                content_type: shareState.content === 'career' ? 'historial' : 'resultado',
                item_id: `${shareState.format}-${shareState.theme}`
            });
        };

        const downloadBlob = (blob, fileName) => {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
        };

        const canShareFiles = (() => {
            try {
                const probe = new File([new Blob(['x'], { type: 'image/png' })], 'probe.png', { type: 'image/png' });
                return Boolean(navigator.canShare && navigator.canShare({ files: [probe] }));
            } catch (error) {
                return false;
            }
        })();
        shareNativeButton?.classList.toggle('hidden', !canShareFiles || isInAppBrowser);
        if (!canShareFiles || isInAppBrowser) shareDownloadButton?.classList.add('cta-button');
        if (isInAppBrowser) {
            shareCanvas?.classList.add('hidden');
            shareImage?.classList.remove('hidden');
            document.getElementById('shareInAppNotice')?.classList.remove('hidden');
            const openBrowser = document.getElementById('shareOpenBrowser');
            if (isAndroid && openBrowser) {
                const route = window.location.hash.replace(/^#\/?/, '');
                const target = `${window.location.host}${window.location.pathname}${route ? `?ruta=${encodeURIComponent(route)}` : ''}`;
                openBrowser.href = `intent://${target}#Intent;scheme=https;package=com.android.chrome;end`;
                openBrowser.classList.remove('hidden');
                openBrowser.addEventListener('click', () => trackShare('abrir_navegador'));
            } else {
                document.getElementById('shareOpenBrowserIos')?.classList.remove('hidden');
            }
        }

        const showSaveHint = () => {
            const notice = document.getElementById('shareInAppNotice');
            notice?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            notice?.classList.add('flash');
            setTimeout(() => notice?.classList.remove('flash'), 1200);
        };

        const openShareDialog = (content = 'career') => {
            if (!activeEntry || !shareDialog) return;
            shareState.content = String(content);
            if (shareContentSelect) {
                shareContentSelect.innerHTML = [
                    '<option value="career">Mi historial completo</option>',
                    ...activeEntry.records.map((record, index) => {
                        const meta = getEditionMeta(record.eventEdition, record.year, record.distance);
                        return `<option value="${index}">${escapeHtml(`${meta.label} · ${record.distance} · ${formatDuration(record.timeMinutes) || '—'}`)}</option>`;
                    })
                ].join('');
                shareContentSelect.value = shareState.content;
            }
            if (typeof shareDialog.showModal === 'function') shareDialog.showModal();
            else shareDialog.setAttribute('open', '');
            renderShareCanvas();
        };

        shareContentSelect?.addEventListener('change', () => {
            shareState.content = shareContentSelect.value;
            renderShareCanvas();
        });
        document.querySelectorAll('[data-share-format]').forEach(button => {
            button.addEventListener('click', () => {
                shareState.format = button.getAttribute('data-share-format');
                renderShareCanvas();
            });
        });
        document.querySelectorAll('[data-share-theme]').forEach(button => {
            button.addEventListener('click', () => {
                shareState.theme = button.getAttribute('data-share-theme');
                renderShareCanvas();
            });
        });

        shareDownloadButton?.addEventListener('click', async () => {
            if (isInAppBrowser) {
                showSaveHint();
                trackShare('descarga_app');
                return;
            }
            const blob = await ShareCard.toBlob(shareCanvas);
            downloadBlob(blob, getShareFileName());
            trackShare('descarga');
        });

        shareNativeButton?.addEventListener('click', async () => {
            const blob = await ShareCard.toBlob(shareCanvas);
            const file = new File([blob], getShareFileName(), { type: 'image/png' });
            try {
                await navigator.share({ files: [file], title: 'Maratón Internacional Acapulco', text: getShareText() });
                trackShare('compartir');
            } catch (error) {
                if (error?.name !== 'AbortError') {
                    downloadBlob(blob, getShareFileName());
                    trackShare('descarga');
                }
            }
        });

        document.getElementById('shareCopyText')?.addEventListener('click', async (event) => {
            const button = event.currentTarget;
            const original = button.textContent;
            try {
                await navigator.clipboard.writeText(getShareText());
                button.textContent = '¡Texto copiado!';
            } catch (error) {
                window.prompt('Copia este texto:', getShareText());
            }
            trackShare('copiar_texto');
            setTimeout(() => { button.textContent = original; }, 2000);
        });

        document.getElementById('shareClose')?.addEventListener('click', () => shareDialog?.close());
        shareDialog?.addEventListener('click', (event) => {
            if (event.target === shareDialog) shareDialog.close();
        });

        shareCareerButton?.addEventListener('click', () => openShareDialog('career'));
        detailContent?.addEventListener('click', (event) => {
            const button = event.target.closest('[data-share-record]');
            if (button) openShareDialog(button.getAttribute('data-share-record'));
        });


        const closeParticipantDetail = () => {
            if (shareDialog?.open) shareDialog.close();
            activeEntry = null;
            participantDetail?.classList.add('hidden');
            resultsContainer.classList.remove('hidden');
            updateNavigation(currentResults.length);
            if (participantProgressChartInstance) {
                participantProgressChartInstance.destroy();
                participantProgressChartInstance = null;
            }
        };

        const findCompetitor = (param) => {
            const key = normalizeText(param);
            return competitorByKey.get(key)
                || (redirectMap.has(key) ? competitorByKey.get(redirectMap.get(key)) : null)
                || competitors.find(entry => entry.normalizedName === key)
                || null;
        };

        const handleRouteParam = (param) => {
            if (!param) {
                closeParticipantDetail();
                return;
            }
            const entry = findCompetitor(param);
            if (entry) {
                if (!searchInput.value) searchInput.value = entry.name;
                // Enlace viejo (perfil unido a otro): se cambia la dirección por la actual sin recargar
                if (redirectMap.has(normalizeText(param)) && parseRoute().param) {
                    history.replaceState(null, '', buildRouteHash('resultados', entry.key));
                }
                renderParticipantDetail(entry);
            } else {
                closeParticipantDetail();
                setStatus('No encontramos a esa persona. Intenta buscarla por nombre.');
            }
        };

        closeDetailButton?.addEventListener('click', () => {
            window.location.hash = buildRouteHash('resultados');
        });

        copyLinkButton?.addEventListener('click', async () => {
            const url = window.location.href;
            const originalLabel = copyLinkButton.textContent;
            try {
                await navigator.clipboard.writeText(url);
                copyLinkButton.textContent = '¡Enlace copiado!';
            } catch (error) {
                window.prompt('Copia este enlace:', url);
            }
            setTimeout(() => { copyLinkButton.textContent = originalLabel; }, 2000);
        });

        window.activeRouteParamHandler = handleRouteParam;

        const pending = window.pendingParticipantNavigation;
        window.pendingParticipantNavigation = null;
        const initialParam = parseRoute().param || pending?.key || null;
        if (initialParam) {
            handleRouteParam(initialParam);
        } else {
            searchInput.focus({ preventScroll: true });
        }
    } catch (error) {
        console.error('Error al cargar resultados:', error);
        resultsContainer.innerHTML = '<p class="col-span-full text-red-400">Error al cargar los datos de resultados. Recarga la página para intentarlo de nuevo.</p>';
    }
}

function initializeEventListeners() {
    // Cada inicializador revisa si los elementos de su sección existen antes de actuar.
    setupResultsPage();
    initializeChronology();
    initializeHonorBoard();
    initializeEditionsTable();
}

const normalizeDistanceLabel = (value = '') => {
    const cleaned = value.toString().trim().toUpperCase();
    if (!cleaned) return '';

    const numericValue = cleaned.replace(/[^0-9]/g, '');
    if (numericValue === '1') return '1K';
    if (numericValue === '5') return '5K';

    return cleaned;
};

const deriveAgeGroup = (record) => {
    const normalizeAge = (value) => {
        if (!value) return null;
        const trimmed = value.toString().trim().replace(/\s+/g, ' ');
        if (!trimmed) return null;
        const lower = trimmed.toLowerCase();
        if (lower.includes('sin registro') || lower === 'nd' || lower === 'n/d' || lower === 'libre') return null;
        const hyphenNormalized = trimmed.replace(/\s*-\s*/g, '-');
        return hyphenNormalized;
    };

    const directAge = normalizeAge(record.edad);
    if (directAge) return directAge;

    if (Array.isArray(record.edad_categorias) && record.edad_categorias.length > 0) {
        const validCategories = record.edad_categorias.filter(a => a.toLowerCase() !== 'libre');
        if (validCategories.length > 0) {
            const joined = normalizeAge(validCategories.join(', '));
            if (joined) return joined;
        }
    }

    if (record.categoria) {
        const match = record.categoria.match(/(\d+\s*-\s*\d+)/);
        if (match) {
            const matched = normalizeAge(match[1]);
            if (matched) return matched;
        }
    }

    const fallback = normalizeAge(record.ageGroup);
    return fallback;
};

const buildParticipantKey = (recordOrId, fallbackName = '') => {
    if (!recordOrId) {
        return normalizeText(fallbackName);
    }

    if (typeof recordOrId === 'string' || typeof recordOrId === 'number') {
        return normalizeText(recordOrId);
    }

    const record = recordOrId;

    return (
        record.participant_id ||
        record.participantId ||
        record['número_de_competidor'] ||
        record.numero_de_competidor ||
        record.bib ||
        normalizeText(record.nombre_completo || record.name || fallbackName)
    );
};

// Las ediciones 2021–2025 solo tienen el tiempo en minutos. Para que todas se vean y comparen igual,
// los tiempos con segundos (2026 en adelante) se muestran sin los segundos, como se lee un tiempo
// oficial (26:43 → 26 min). Los datos conservan los segundos: cambia esto a false para volver a mostrarlos.
const ROUND_TIMES_TO_MINUTES = true;
const toDisplayMinutes = (minutes) => (
    ROUND_TIMES_TO_MINUTES && typeof minutes === 'number' && Number.isFinite(minutes) ? Math.floor(minutes + 1e-9) : minutes
);

const parseResultTimeInMinutes = (record) => {
    if (record.time && typeof record.time === 'string') {
        const parts = record.time.split(':').map(part => parseInt(part, 10));
        if (parts.length === 3 && parts.every(num => !Number.isNaN(num))) {
            return parts[0] * 60 + parts[1] + parts[2] / 60;
        }
        if (parts.length === 2 && parts.every(num => !Number.isNaN(num))) {
            return parts[0] * 60 + parts[1];
        }
    }

    const hours = parseFloat(record.time_hours ?? record.hours ?? record.horas);
    const minutes = parseFloat(record.time_minutes ?? record.minutes ?? record.minutos);
    const seconds = parseFloat(record.time_seconds ?? record.seconds ?? record.segundos);

    if (!Number.isNaN(hours) || !Number.isNaN(minutes) || !Number.isNaN(seconds)) {
        return (Number.isNaN(hours) ? 0 : hours) * 60 +
            (Number.isNaN(minutes) ? 0 : minutes) +
            (Number.isNaN(seconds) ? 0 : seconds) / 60;
    }

    return null;
};

const extractPlacementValue = (record = {}) => {
    const candidateFields = [
        'position_category',
        'positionCategory',
        'lugar_categoria',
        'lugar_categoría',
        'lugar_rama',
        'lugar_general',
        'posicion',
        'posición'
    ];

    for (const field of candidateFields) {
        if (record[field] === undefined || record[field] === null) continue;

        const numericPart = record[field].toString().match(/\d+/);
        if (!numericPart) continue;

        const value = parseInt(numericPart[0], 10);
        if (!Number.isNaN(value)) return value;
    }

    return null;
};

const normalizeRecordForStats = (record) => {
    const distanceLabel = normalizeDistanceLabel(record.distance || record.distancia || record['distancia (km)']);
    if (!distanceLabel) return null;

    const genderRaw = record.sexo || record.gender || 'No especificado';
    const gender = genderRaw.toString().trim().toUpperCase();

    const eventName = record.evento || record.event || 'Evento no especificado';
    const eventInfo = parseEventInfo(eventName);
    const category = record.categoria || record.category || 'Categoría N/D';
    const origin = record.procedencia || record.estado_estandarizado || record.origin || record.procedencias?.[0] || '';

    return {
        participantKey: buildParticipantKey(record, record.nombre_completo || record.name),
        name: record.nombre_completo || record.name || 'Sin nombre',
        gender,
        ageGroup: deriveAgeGroup(record),
        distance: distanceLabel,
        category,
        event: eventInfo.label,
        eventKey: buildEventKey(eventInfo, eventName),
        timeMinutes: toDisplayMinutes(parseResultTimeInMinutes(record)),
        year: eventInfo.year,
        edition: parseInt(eventInfo.edition, 10) || null,
        origin,
        placement: extractPlacementValue(record)
    };
};

const aggregateUniqueParticipantsByDistance = (records) => {
    const distanceMap = new Map();

    records.forEach(record => {
        if (!record) return;
        const key = record.distance;
        if (!distanceMap.has(key)) {
            distanceMap.set(key, new Set());
        }
        distanceMap.get(key).add(record.participantKey);
    });

    return Array.from(distanceMap.entries()).map(([distance, participants]) => ({
        label: distance,
        count: participants.size
    })).sort((a, b) => a.label.localeCompare(b.label));
};

const aggregateParticipantsByYear = (records) => {
    const yearMap = new Map();

    records.forEach(record => {
        if (!record) return;
        const year = record.year || 'Año N/D';
        if (!yearMap.has(year)) {
            yearMap.set(year, new Set());
        }
        yearMap.get(year).add(record.participantKey);
    });

    return Array.from(yearMap.entries())
        .map(([year, participants]) => ({
            year,
            count: participants.size
        }))
        .sort((a, b) => {
            const aNum = parseInt(a.year, 10);
            const bNum = parseInt(b.year, 10);
            if (Number.isNaN(aNum) && Number.isNaN(bNum)) return a.year.localeCompare(b.year);
            if (Number.isNaN(aNum)) return 1;
            if (Number.isNaN(bNum)) return -1;
            return aNum - bNum;
        });
};

const aggregateParticipantsByEvent = (records) => {
    const eventMap = new Map();

    records.forEach(record => {
        if (!record) return;
        const key = record.eventKey || record.event || record.year || 'Evento N/D';

        if (!eventMap.has(key)) {
            eventMap.set(key, {
                key,
                label: record.event || 'Evento no especificado',
                year: record.year ? parseInt(record.year, 10) || 0 : 0,
                edition: record.edition ? parseInt(record.edition, 10) || 0 : 0,
                participants: new Set()
            });
        }

        eventMap.get(key).participants.add(record.participantKey);
    });

    return Array.from(eventMap.values())
        .map(event => ({
            label: formatShortEventLabel(event.edition, event.year, event.label),
            year: event.year,
            edition: event.edition,
            count: event.participants.size
        }))
        .sort((a, b) => {
            if (a.edition !== b.edition) return a.edition - b.edition;
            if (a.year !== b.year) return a.year - b.year;
            return a.label.localeCompare(b.label);
        });
};

// La edición en curso puede traer solo algunas distancias (p. ej. el 1K preliminar). Se marca como
// preliminar y su cambio se compara contra esas mismas distancias de la edición anterior.
const markPreliminaryEditions = (eventStats, events = [], records = []) => {
    const liveEditions = new Set(events.filter(event => event.status === 'en_curso').map(event => event.edition));
    const distancesOf = edition => new Set(records.filter(record => record.edition === edition).map(record => record.distance));
    eventStats.forEach((item, index) => {
        if (!liveEditions.has(item.edition)) return;
        item.preliminary = true;
        const previous = eventStats[index - 1];
        if (!previous) return;
        const distances = distancesOf(item.edition);
        const previousDistances = distancesOf(previous.edition);
        if ([...previousDistances].every(distance => distances.has(distance))) return;
        item.compareLabel = [...distances].sort().join(' y ');
        item.compareBase = new Set(records
            .filter(record => record.edition === previous.edition && distances.has(record.distance))
            .map(record => record.participantKey)).size;
    });
    return eventStats;
};

const rankMedalists = (records) => {
    const medalMap = new Map();

    records.forEach(record => {
        if (!record || !record.placement || record.placement < 1 || record.placement > 6) return;

        const key = record.participantKey;
        if (!key) return;

        if (!medalMap.has(key)) {
            medalMap.set(key, {
                key,
                name: record.name || 'Participante no identificado',
                origin: record.origin || 'Procedencia no registrada',
                medals: [0, 0, 0, 0, 0, 0],
                total: 0
            });
        }

        const entry = medalMap.get(key);
        const placementIndex = record.placement - 1;

        entry.medals[placementIndex] += 1;
        entry.total += 1;

        if ((!entry.origin || entry.origin === 'Procedencia no registrada') && record.origin) {
            entry.origin = record.origin;
        }
        if ((!entry.name || entry.name === 'Participante no identificado') && record.name) {
            entry.name = record.name;
        }
    });

    return Array.from(medalMap.values()).sort((a, b) => {
        for (let i = 0; i < 6; i += 1) {
            if (a.medals[i] !== b.medals[i]) {
                return b.medals[i] - a.medals[i];
            }
        }

        if (a.total !== b.total) {
            return b.total - a.total;
        }

        return a.name.localeCompare(b.name);
    });
};

const stateKeywords = [
    { name: 'Aguascalientes', keywords: ['aguascalientes'] },
    { name: 'Baja California', keywords: ['baja california', 'tijuana', 'ensenada', 'mexicali'] },
    { name: 'Baja California Sur', keywords: ['baja california sur', 'la paz', 'los cabos', 'cabo san lucas'] },
    { name: 'Campeche', keywords: ['campeche'] },
    { name: 'Chiapas', keywords: ['chiapas', 'tuxtla', 'san cristobal'] },
    { name: 'Chihuahua', keywords: ['chihuahua', 'cd juarez', 'juarez'] },
    { name: 'Ciudad de México', keywords: ['ciudad de mexico', 'cdmx', 'distrito federal', 'df'] },
    { name: 'Coahuila', keywords: ['coahuila', 'saltillo', 'torreon'] },
    { name: 'Colima', keywords: ['colima', 'manzanillo'] },
    { name: 'Durango', keywords: ['durango'] },
    { name: 'Guanajuato', keywords: ['guanajuato', 'leon', 'irapuato', 'celaya'] },
    { name: 'Guerrero', keywords: ['guerrero', 'acapulco', 'chilpancingo', 'taxco'] },
    { name: 'Hidalgo', keywords: ['hidalgo', 'pachuca', 'tula'] },
    { name: 'Jalisco', keywords: ['jalisco', 'guadalajara', 'zapopan', 'puerto vallarta'] },
    { name: 'Estado de México', keywords: ['estado de mexico', 'edo de mexico', 'edomex', 'toluca', 'metepec', 'nezahualcoyotl', 'ecatepec', 'coacalco', 'atizapan', 'tlalnepantla', 'naucalpan', 'tepotzotlan', 'lerma', 'teotihuacan', 'tecamac', 'cuautitlan', 'tultitlan', 'texcoco', 'chalco', 'huixquilucan', 'nicolas romero', 'zumpango', 'jaltenco', 'tezoyuca', 'temascalapa', 'coyotepec', 'melchor ocampo'] },
    { name: 'Michoacán', keywords: ['michoacan', 'morelia', 'uruapan'] },
    { name: 'Morelos', keywords: ['morelos', 'cuernavaca', 'cuautla'] },
    { name: 'Nayarit', keywords: ['nayarit', 'tepic', 'bahia de banderas'] },
    { name: 'Nuevo León', keywords: ['nuevo leon', 'monterrey', 'apodaca', 'san nicolas'] },
    { name: 'Oaxaca', keywords: ['oaxaca', 'oaxaca de juarez', 'huatulco'] },
    { name: 'Puebla', keywords: ['puebla'] },
    { name: 'Querétaro', keywords: ['queretaro'] },
    { name: 'Quintana Roo', keywords: ['quintana roo', 'cancun', 'cozumel', 'tulum', 'solidaridad'] },
    { name: 'San Luis Potosí', keywords: ['san luis potosi', 'slp', 'soledad'] },
    { name: 'Sinaloa', keywords: ['sinaloa', 'culiacan', 'mazatlan', 'los mochis'] },
    { name: 'Sonora', keywords: ['sonora', 'hermosillo', 'obregon', 'ciudad obregon', 'nogales'] },
    { name: 'Tabasco', keywords: ['tabasco', 'villahermosa'] },
    { name: 'Tamaulipas', keywords: ['tamaulipas', 'tampico', 'matamoros', 'reynosa'] },
    { name: 'Tlaxcala', keywords: ['tlaxcala', 'apizaco'] },
    { name: 'Veracruz', keywords: ['veracruz', 'xalapa', 'orizaba', 'poza rica', 'coatzacoalcos'] },
    { name: 'Yucatán', keywords: ['yucatan', 'merida'] },
    { name: 'Zacatecas', keywords: ['zacatecas'] }
];

const stateTileLayout = [
    { code: 'BC', name: 'Baja California', row: 1, col: 2 },
    { code: 'BS', name: 'Baja California Sur', row: 2, col: 2 },
    { code: 'SO', name: 'Sonora', row: 1, col: 3 },
    { code: 'CH', name: 'Chihuahua', row: 1, col: 4 },
    { code: 'CO', name: 'Coahuila', row: 1, col: 5 },
    { code: 'NL', name: 'Nuevo León', row: 1, col: 6 },
    { code: 'TM', name: 'Tamaulipas', row: 1, col: 7 },
    { code: 'SI', name: 'Sinaloa', row: 2, col: 3 },
    { code: 'DU', name: 'Durango', row: 2, col: 4 },
    { code: 'ZA', name: 'Zacatecas', row: 2, col: 5 },
    { code: 'SL', name: 'San Luis Potosí', row: 2, col: 6 },
    { code: 'VE', name: 'Veracruz', row: 2, col: 7 },
    { code: 'NA', name: 'Nayarit', row: 3, col: 3 },
    { code: 'JA', name: 'Jalisco', row: 3, col: 4 },
    { code: 'AG', name: 'Aguascalientes', row: 3, col: 5 },
    { code: 'GJ', name: 'Guanajuato', row: 3, col: 6 },
    { code: 'HI', name: 'Hidalgo', row: 3, col: 7 },
    { code: 'PU', name: 'Puebla', row: 3, col: 8 },
    { code: 'CL', name: 'Colima', row: 4, col: 3 },
    { code: 'MI', name: 'Michoacán', row: 4, col: 4 },
    { code: 'QE', name: 'Querétaro', row: 4, col: 5 },
    { code: 'ME', name: 'Estado de México', row: 4, col: 6 },
    { code: 'CD', name: 'Ciudad de México', row: 4, col: 7 },
    { code: 'TL', name: 'Tlaxcala', row: 4, col: 8 },
    { code: 'MO', name: 'Morelos', row: 5, col: 6 },
    { code: 'GU', name: 'Guerrero', row: 5, col: 5 },
    { code: 'OA', name: 'Oaxaca', row: 5, col: 7 },
    { code: 'TB', name: 'Tabasco', row: 5, col: 8 },
    { code: 'CA', name: 'Campeche', row: 5, col: 9 },
    { code: 'CI', name: 'Chiapas', row: 6, col: 9 },
    { code: 'YU', name: 'Yucatán', row: 4, col: 9 },
    { code: 'QR', name: 'Quintana Roo', row: 5, col: 10 }
];

const stateNameLookup = new Map(stateKeywords.map(state => [normalizeText(state.name), state.name]));
// Palabras clave ordenadas de la más larga a la más corta para que "nuevo leon" gane sobre "leon"
// y "baja california sur" sobre "baja california".
const stateKeywordIndex = stateKeywords
    .flatMap(state => state.keywords.map(keyword => ({ keyword, name: state.name })))
    .sort((a, b) => b.keyword.length - a.keyword.length)
    .map(item => ({ ...item, pattern: new RegExp(`(^|[^a-z])${item.keyword}([^a-z]|$)`) }));
const stateResolutionCache = new Map();

const resolveStateFromOrigin = (origin = '') => {
    const normalizedOrigin = normalizeText(origin).replace(/[.,;]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!normalizedOrigin) return null;
    if (stateResolutionCache.has(normalizedOrigin)) return stateResolutionCache.get(normalizedOrigin);

    const resolved = stateNameLookup.get(normalizedOrigin)
        || stateKeywordIndex.find(item => item.pattern.test(normalizedOrigin))?.name
        || null;
    stateResolutionCache.set(normalizedOrigin, resolved);
    return resolved;
};

const aggregateParticipantsByState = (records = []) => {
    const stateMap = new Map();

    records.forEach(record => {
        if (!record?.participantKey) return;
        const stateName = resolveStateFromOrigin(record.origin);
        if (!stateName) return;

        if (!stateMap.has(stateName)) {
            stateMap.set(stateName, new Set());
        }

        stateMap.get(stateName).add(record.participantKey);
    });

    return stateMap;
};

const getStateTileColor = (count, maxCount) => {
    if (!count) return '#1f2937';
    const ratio = maxCount ? count / maxCount : 0;
    if (ratio > 0.7) {
        return `rgba(248, 180, 0, ${0.35 + ratio * 0.4})`;
    }
    return `rgba(72, 187, 120, ${0.25 + ratio * 0.6})`;
};

const renderStateMap = (stateParticipantMap) => {
    const list = document.getElementById('stateTopList');
    const grid = document.getElementById('stateMapGrid');

    if (grid) {
        grid.innerHTML = '';

        const maxCount = Math.max(
            1,
            ...stateTileLayout.map(tile => stateParticipantMap?.get(tile.name)?.size || 0)
        );

        stateTileLayout.forEach(tile => {
            const count = stateParticipantMap?.get(tile.name)?.size || 0;

            const tileElement = document.createElement('div');
            tileElement.className = 'state-tile';
            tileElement.style.gridRow = tile.row;
            tileElement.style.gridColumn = tile.col;
            tileElement.style.background = getStateTileColor(count, maxCount);
            tileElement.title = `${tile.name}: ${formatNumber(count)} participantes`;
            tileElement.setAttribute('tabindex', '0');
            tileElement.setAttribute('data-state-name', tile.name);
            tileElement.setAttribute('aria-label', `${tile.name}: ${formatNumber(count)} participantes`);
            tileElement.innerHTML = `<span>${tile.code}</span><strong>${formatNumber(count)}</strong>`;

            grid.appendChild(tileElement);
        });
    }

    if (list) {
        list.innerHTML = '';

        const mapEntries = stateParticipantMap ? Array.from(stateParticipantMap.entries()) : [];
        const counts = mapEntries.map(([name, participants]) => ({
            name,
            count: participants.size
        }));

        const topStates = counts
            .filter(item => item.count > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        if (!topStates.length) {
            list.innerHTML = '<li class="text-gray-500">Sin procedencias registradas</li>';
        } else {
            topStates.forEach(state => {
                const item = document.createElement('li');
                item.textContent = `${state.name}: ${formatNumber(state.count)}`;
                list.appendChild(item);
            });
        }
    }
};

const summarizeGenderCounts = (records) => {
    const genderGroups = records.reduce((acc, record) => {
        if (!record?.participantKey) return acc;

        const normalizedGender = normalizeText(record.gender);
        let key = 'other';

        if (normalizedGender.startsWith('fe')) {
            key = 'female';
        } else if (normalizedGender.includes('var') || normalizedGender.startsWith('ma')) {
            key = 'male';
        }

        if (!acc[key]) {
            acc[key] = new Set();
        }

        acc[key].add(record.participantKey);
        return acc;
    }, {});

    const femaleCount = genderGroups.female?.size || 0;
    const maleCount = genderGroups.male?.size || 0;
    const otherCount = genderGroups.other?.size || 0;
    const totalUnique = femaleCount + maleCount + otherCount;

    return { femaleCount, maleCount, totalUnique };
};

const getTimeLimitForRecord = (record) => {
    const distance = (record?.distance || '').toUpperCase();

    if (distance === '1K') return 60;
    if (distance === '5K') return 220;

    return null;
};

const buildTimeHistogram = (values, binSize = 5, customRange = null) => {
    if (!values.length) {
        return { labels: [], counts: [], range: null };
    }

    const minValue = customRange && typeof customRange.min === 'number'
        ? customRange.min
        : Math.max(0, Math.floor(Math.min(...values) / binSize) * binSize);

    const maxValue = customRange && typeof customRange.max === 'number'
        ? customRange.max
        : Math.ceil(Math.max(...values) / binSize) * binSize;

    if (maxValue <= minValue) {
        return { labels: [], counts: [], range: null };
    }

    const labels = [];
    const counts = [];

    for (let start = minValue; start < maxValue; start += binSize) {
        const end = start + binSize;
        labels.push(`${start}-${end} min`);
        const count = values.filter(value => value >= start && (value < end || (end === maxValue && value <= end))).length;
        counts.push(count);
    }

    return { labels, counts, range: { min: minValue, max: maxValue } };
};

const getTimesByGenderWithinLimits = (records, timeLimit = null) => {
    const grouped = { overall: [], male: [], female: [] };

    records.forEach(record => {
        const time = record?.timeMinutes;

        if (typeof time !== 'number' || Number.isNaN(time)) return;
        if (typeof timeLimit === 'number' && time > timeLimit) return;

        grouped.overall.push(time);

        const normalizedGender = normalizeText(record.gender);
        if (normalizedGender.startsWith('fe')) {
            grouped.female.push(time);
        } else if (normalizedGender.includes('var') || normalizedGender.startsWith('ma')) {
            grouped.male.push(time);
        }
    });

    return grouped;
};

const populateSelect = (id, data, placeholder, getValue, getLabel) => {
    const select = document.getElementById(id);
    if (!select) return;

    select.innerHTML = placeholder ? `<option value="">${placeholder}</option>` : '';
    data.forEach(item => {
        const option = document.createElement('option');
        option.value = getValue(item);
        option.textContent = getLabel(item);
        select.appendChild(option);
    });
};

const setTextContent = (id, value) => {
    const element = document.getElementById(id);
    if (element) {
        element.textContent = value;
    }
};

const aggregateDistanceCounts = (results) => {
    return results.reduce((acc, item) => {
        const key = item.distance || item.distancia || 'Sin dato';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
    }, {});
};

const renderAgeChart = (ageGroups) => {
    const canvas = document.getElementById('activityChart');
    if (!canvas) return;

    const validGroups = ageGroups.filter(group => group.count && group.count > 0);
    if (validGroups.length === 0) {
        canvas.replaceWith(createEmptyState('Sin datos de grupos de edad disponibles.'));
        return;
    }

    const labels = validGroups.map(group => group.label);
    const counts = validGroups.map(group => group.count);

    if (ageDistributionChart) {
        ageDistributionChart.destroy();
    }

    ageDistributionChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Participantes',
                data: counts,
                backgroundColor: '#48bb78'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: '#e2e8f0'
                    }
                },
                x: {
                    ticks: {
                        color: '#e2e8f0'
                    }
                }
            },
            plugins: {
                legend: {
                    labels: {
                        color: '#e2e8f0'
                    }
                }
            }
        }
    });
};

const renderChronologyAgeChart = (records) => {
    const canvas = document.getElementById('chronologyAgeChart');
    if (!canvas) return;

    const container = canvas.closest('.chart-wrapper') || canvas.parentElement || canvas;

    const removeEmptyState = () => {
        const empty = container.querySelector('[data-age-empty]');
        if (empty) empty.remove();
        canvas.classList.remove('hidden');
    };

    const showEmptyState = (message) => {
        if (ageDistributionChart) {
            ageDistributionChart.destroy();
            ageDistributionChart = null;
        }
        const empty = document.createElement('div');
        empty.setAttribute('data-age-empty', 'true');
        empty.className = 'flex items-center justify-center h-full min-h-[180px] text-sm text-gray-400';
        empty.textContent = message;
        canvas.classList.add('hidden');
        container.appendChild(empty);
    };

    const groupedByAge = records.reduce((acc, record) => {
        if (!record?.participantKey || !record?.ageGroup) return acc;

        const ageGroup = record.ageGroup;
        const normalizedGender = normalizeText(record.gender);
        const group = acc.get(ageGroup) || { female: new Set(), male: new Set() };

        if (normalizedGender.startsWith('fe')) {
            group.female.add(record.participantKey);
        } else if (normalizedGender.includes('var') || normalizedGender.startsWith('ma')) {
            group.male.add(record.participantKey);
        }

        acc.set(ageGroup, group);
        return acc;
    }, new Map());

    const labels = Array.from(groupedByAge.keys());
    if (!labels.length) {
        showEmptyState('Sin datos de edad disponibles.');
        return;
    }

    removeEmptyState();

    const sortedLabels = labels.sort((a, b) => {
        const aNum = parseInt(a, 10);
        const bNum = parseInt(b, 10);
        if (Number.isNaN(aNum) && Number.isNaN(bNum)) return a.localeCompare(b);
        if (Number.isNaN(aNum)) return 1;
        if (Number.isNaN(bNum)) return -1;
        return aNum - bNum;
    });

    const femaleCounts = sortedLabels.map(label => groupedByAge.get(label)?.female.size || 0);
    const maleCounts = sortedLabels.map(label => groupedByAge.get(label)?.male.size || 0);
    const hasData = femaleCounts.some(Boolean) || maleCounts.some(Boolean);

    if (ageDistributionChart) {
        ageDistributionChart.destroy();
    }

    if (!hasData) {
        canvas.replaceWith(createEmptyState('Sin datos de edad disponibles.'));
        return;
    }

    ageDistributionChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: sortedLabels,
            datasets: [
                {
                    label: 'Mujeres',
                    data: femaleCounts,
                    backgroundColor: 'rgba(72, 187, 120, 0.8)'
                },
                {
                    label: 'Hombres',
                    data: maleCounts,
                    backgroundColor: 'rgba(248, 180, 0, 0.8)'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: {
                    top: 24,
                    left: 8,
                    right: 8
                }
            },
            plugins: {
                legend: {
                    labels: { color: '#e2e8f0' }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { color: '#e2e8f0' }
                },
                x: {
                    ticks: { color: '#e2e8f0' }
                }
            }
        }
    });
};

const renderDistanceChart = (results) => {
    const canvas = document.getElementById('distanceChart');
    if (!canvas) return;

    const distanceCounts = aggregateDistanceCounts(results);
    const labels = Object.keys(distanceCounts);
    if (labels.length === 0) {
        canvas.replaceWith(createEmptyState('Sin datos de distancias disponibles.'));
        return;
    }
    const counts = Object.values(distanceCounts);
    const palette = ['#48bb78', '#63b3ed', '#ed8936', '#9f7aea', '#f6ad55', '#4fd1c5'];

    if (distanceDistributionChart) {
        distanceDistributionChart.destroy();
    }

    distanceDistributionChart = new Chart(canvas.getContext('2d'), {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{
                data: counts,
                backgroundColor: labels.map((_, index) => palette[index % palette.length])
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: {
                        color: '#e2e8f0'
                    }
                }
            }
        }
    });
};

const renderDistanceParticipantsChart = (data) => {
    const canvas = document.getElementById('distanceParticipantsChart');
    if (distanceUniqueChart) {
        distanceUniqueChart.destroy();
        distanceUniqueChart = null;
    }
    if (!canvas || data.length === 0) {
        return;
    }

    distanceUniqueChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: data.map(item => item.label),
            datasets: [{
                label: 'Participantes únicos',
                data: data.map(item => item.count),
                backgroundColor: '#48bb78'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { color: '#e2e8f0' }
                },
                x: {
                    ticks: { color: '#e2e8f0' }
                }
            }
        }
    });
};

const renderGenderSummaryChart = (distribution, canvasId = 'genderSummaryChart') => {
    const canvas = document.getElementById(canvasId);
    if (genderSummaryChartInstance) {
        genderSummaryChartInstance.destroy();
        genderSummaryChartInstance = null;
    }
    if (!canvas) return null;

    const labels = Object.keys(distribution);
    const counts = Object.values(distribution);
    if (!labels.length) return null;

    const palette = ['rgba(72, 187, 120, 0.9)', 'rgba(248, 180, 0, 0.9)'];

    genderSummaryChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{
                data: counts,
                backgroundColor: labels.map((_, index) => palette[index % palette.length])
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#e2e8f0'
                    }
                }
            }
        }
    });

    return genderSummaryChartInstance;
};

const renderOneKAgeChart = (distribution) => {
    const canvas = document.getElementById('oneKAgeChart');
    if (oneKAgeChartInstance) {
        oneKAgeChartInstance.destroy();
        oneKAgeChartInstance = null;
    }
    if (!canvas) return;

    const labels = Object.keys(distribution);
    if (!labels.length) return;

    const sortedLabels = labels.sort((a, b) => {
        const aNum = parseInt(a, 10);
        const bNum = parseInt(b, 10);
        if (Number.isNaN(aNum) && Number.isNaN(bNum)) {
            return a.localeCompare(b);
        }
        if (Number.isNaN(aNum)) return 1;
        if (Number.isNaN(bNum)) return -1;
        return aNum - bNum;
    });
    const counts = sortedLabels.map(label => distribution[label]);

    oneKAgeChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: sortedLabels,
            datasets: [{
                label: 'Participantes',
                data: counts,
                backgroundColor: '#ed8936'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { color: '#e2e8f0' }
                },
                x: {
                    ticks: { color: '#e2e8f0' }
                }
            }
        }
    });
};

const renderOneKTimeChart = (records, statusElement) => {
    const canvas = document.getElementById('oneKTimeChart');
    if (!canvas) return;

    const validTimes = records
        .map(record => ({ time: record.timeMinutes, limit: getTimeLimitForRecord(record) }))
        .filter(({ time, limit }) => typeof time === 'number' && !Number.isNaN(time) && (!limit || time <= limit))
        .map(item => item.time);

    if (oneKTimeChartInstance) {
        oneKTimeChartInstance.destroy();
    }

    if (!validTimes.length) {
        if (statusElement) {
            statusElement.textContent = 'Sin tiempos registrados para los filtros seleccionados.';
            statusElement.classList.remove('hidden');
        }
        return;
    }

    if (statusElement) {
        statusElement.textContent = '';
        statusElement.classList.add('hidden');
    }

    const histogram = buildTimeHistogram(validTimes, 5);

    oneKTimeChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: histogram.labels,
            datasets: [{
                label: 'Participantes',
                data: histogram.counts,
                backgroundColor: '#9f7aea'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { color: '#e2e8f0' }
                },
                x: {
                    ticks: { color: '#e2e8f0', maxRotation: 45, minRotation: 45 }
                }
            }
        }
    });
};

const renderChronologyTimeChartForDistance = (records, distanceLabel, statusElement, genderView = 'combined') => {
    const canvas = document.getElementById('chronologyTimeChart');
    if (!canvas) return;

    const distanceKey = distanceLabel.toUpperCase();
    const filteredRecords = records.filter(record => (record?.distance || '').toUpperCase() === distanceKey);
    const timeLimit = getTimeLimitForRecord({ distance: distanceKey });
    const timesByGender = getTimesByGenderWithinLimits(filteredRecords, timeLimit);
    const combinedTimes = [...timesByGender.female, ...timesByGender.male];

    const targetTimes = genderView === 'female'
        ? timesByGender.female
        : genderView === 'male'
            ? timesByGender.male
            : combinedTimes;

    if (!targetTimes.length) {
        if (chronologyTimeChartInstance) {
            chronologyTimeChartInstance.destroy();
            chronologyTimeChartInstance = null;
        }

        if (statusElement) {
            const genderLabel = genderView === 'combined' ? 'combinado' : genderView;
            statusElement.textContent = `Sin tiempos para ${distanceLabel} (${genderLabel}).`;
            statusElement.classList.remove('hidden');
        }
        return;
    }

    if (statusElement) {
        statusElement.textContent = '';
        statusElement.classList.add('hidden');
    }

    const baseHistogram = buildTimeHistogram(combinedTimes.length ? combinedTimes : targetTimes, 5);
    const rangeReference = baseHistogram.range;
    let chartLabels = baseHistogram.labels;
    let datasets = [];

    if (genderView === 'combined') {
        const femaleHistogram = buildTimeHistogram(timesByGender.female, 5, rangeReference);
        const maleHistogram = buildTimeHistogram(timesByGender.male, 5, rangeReference);
        chartLabels = chartLabels.length ? chartLabels : femaleHistogram.labels;

        datasets = [
            {
                label: 'Mujeres',
                data: femaleHistogram.labels.length ? femaleHistogram.counts : new Array(chartLabels.length).fill(0),
                backgroundColor: 'rgba(72, 187, 120, 0.7)'
            },
            {
                label: 'Hombres',
                data: maleHistogram.labels.length ? maleHistogram.counts : new Array(chartLabels.length).fill(0),
                backgroundColor: 'rgba(248, 180, 0, 0.7)'
            }
        ];
    } else if (genderView === 'female') {
        const femaleHistogram = buildTimeHistogram(timesByGender.female, 5, rangeReference);
        chartLabels = femaleHistogram.labels.length ? femaleHistogram.labels : chartLabels;
        datasets = [{
            label: 'Mujeres',
            data: femaleHistogram.counts,
            backgroundColor: 'rgba(72, 187, 120, 0.7)'
        }];
    } else {
        const maleHistogram = buildTimeHistogram(timesByGender.male, 5, rangeReference);
        chartLabels = maleHistogram.labels.length ? maleHistogram.labels : chartLabels;
        datasets = [{
            label: 'Hombres',
            data: maleHistogram.counts,
            backgroundColor: 'rgba(248, 180, 0, 0.7)'
        }];
    }

    if (chronologyTimeChartInstance) {
        chronologyTimeChartInstance.destroy();
        chronologyTimeChartInstance = null;
    }

    chronologyTimeChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: chartLabels,
            datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: '#e2e8f0' } } },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { color: '#e2e8f0' }
                },
                x: {
                    ticks: { color: '#e2e8f0', maxRotation: 45, minRotation: 45 }
                }
            }
        }
    });
};

const renderEventTrendChart = (data) => {
    const canvas = document.getElementById('chronologyTrendChart');
    if (!canvas) return;

    if (yearTrendChartInstance) {
        yearTrendChartInstance.destroy();
        yearTrendChartInstance = null;
    }

    if (!data.length) return;

    yearTrendChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: data.map(item => (item.preliminary ? [item.label, 'preliminar'] : item.label)),
            datasets: [{
                label: '',
                data: data.map(item => item.count),
                compareBase: data.map(item => item.compareBase ?? null),
                compareLabel: data.map(item => item.compareLabel || ''),
                segment: {
                    borderDash: context => (data[context.p1DataIndex]?.preliminary ? [6, 6] : undefined)
                },
                borderColor: '#22d3ee',
                backgroundColor: 'rgba(34, 211, 238, 0.2)',
                tension: 0.3,
                fill: true,
                pointRadius: 5,
                pointBackgroundColor: data.map(item => (item.preliminary ? '#0f172a' : '#38bdf8')),
                pointBorderColor: '#38bdf8',
                pointBorderWidth: 2,
                pointHoverRadius: 7
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: {
                    top: 24,
                    left: 8,
                    right: 8
                }
            },
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: context => {
                            const item = data[context.dataIndex] || {};
                            const note = item.preliminary ? ` · preliminar${item.compareLabel ? `, solo ${item.compareLabel}` : ''}` : '';
                            return `${formatNumber(context.parsed.y)} participantes${note}`;
                        }
                    }
                }
            },
            interaction: { mode: 'index', intersect: false },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        display: false
                    },
                    grid: {
                        color: '#374151'
                    }
                },
                x: {
                    ticks: {
                        color: '#e2e8f0',
                        font: { size: 13 }
                    }
                }
            }
        },
        plugins: [pointValueLabelPlugin, eventGrowthAnnotationPlugin]
    });
};

const createEmptyState = (message) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'flex items-center justify-center h-48 rounded-lg bg-gray-900 text-gray-400 text-center';
    wrapper.textContent = message;
    return wrapper;
};

async function initializeChronology() {
    const summaryElement = document.getElementById('summary-events');
    if (!summaryElement) return;

    try {
        const [events, genders, normalizedRecords] = await Promise.all([
            loadEditionCatalog(),
            fetchJson(DATA_PATHS.genders),
            loadStatsRecords()
        ]);

        if (!document.body.contains(summaryElement)) return;
        document.getElementById('dataLoadingNotice')?.classList.add('hidden');
        renderLiveEditionBanner(events, normalizedRecords);

        const updateChronologySummary = (records) => {
            const genderSummary = summarizeGenderCounts(records);
            const uniqueEventsCount = new Set(records.map(record => record.eventKey)).size;

            const oneKParticipants = new Set(records.filter(record => record.distance === '1K').map(record => record.participantKey)).size;
            const fiveKParticipants = new Set(records.filter(record => record.distance === '5K').map(record => record.participantKey)).size;

            setTextContent('summary-events', formatNumber(uniqueEventsCount || 0));
            setTextContent('summary-participants', formatNumber(genderSummary.totalUnique || 0));
            setTextContent('summary-female', formatNumber(genderSummary.femaleCount || 0));
            setTextContent('summary-male', formatNumber(genderSummary.maleCount || 0));
            setTextContent('summary-1k', formatNumber(oneKParticipants || 0));
            setTextContent('summary-5k', formatNumber(fiveKParticipants || 0));

            renderGenderSummaryChart({
                Mujeres: genderSummary.femaleCount,
                Hombres: genderSummary.maleCount
            });
        };

        updateChronologySummary(normalizedRecords);

        renderChronologyAgeChart(normalizedRecords);

        const participantsByEvent = markPreliminaryEditions(aggregateParticipantsByEvent(normalizedRecords), events, normalizedRecords);
        renderEventTrendChart(participantsByEvent);

        const updateEventGrowthSummary = (eventsStats = []) => {
            const growthCountEl = document.getElementById('summary-growth-count');
            const growthPercentEl = document.getElementById('summary-growth-percent');
            const growthContextEl = document.getElementById('summary-growth-context');
            const calloutDeltaEl = document.getElementById('trend-callout-delta');
            const calloutLabelEl = document.getElementById('trend-callout-label');

            const latest = eventsStats[eventsStats.length - 1];
            const previous = eventsStats[eventsStats.length - 2];

            if (!latest) {
                setTextContent('summary-growth-count', '—');
                setTextContent('summary-growth-percent', '—');
                setTextContent('summary-growth-context', 'Sin datos suficientes.');
                setTextContent('trend-callout-delta', '—');
                setTextContent('trend-callout-label', 'Sin ediciones registradas');
                if (growthPercentEl) growthPercentEl.classList.remove('negative');
                return;
            }

            const diff = previous ? latest.count - previous.count : null;
            const percent = previous && previous.count
                ? Math.round((diff / previous.count) * 100)
                : null;

            const formattedDiff = diff !== null ? `${diff >= 0 ? '+' : ''}${formatNumber(diff)}` : 'N/D';
            const formattedPercent = percent !== null ? `${percent >= 0 ? '+' : ''}${percent}%` : '—';
            const contextLabel = previous ? `Comparado con ${previous.label}` : 'Esperando más ediciones para comparar.';

            setTextContent('summary-growth-count', formattedDiff);
            setTextContent('summary-growth-percent', formattedPercent);
            setTextContent('summary-growth-context', contextLabel);
            setTextContent('trend-callout-delta', previous ? `${formattedPercent} vs edición previa` : `${formatNumber(latest.count)} participantes`);
            setTextContent('trend-callout-label', latest.label || 'Última edición');

            if (growthPercentEl) {
                growthPercentEl.classList.toggle('negative', typeof percent === 'number' && percent < 0);
            }
            if (growthContextEl) {
                growthContextEl.classList.toggle('text-gray-400', !previous);
            }
            if (calloutDeltaEl) {
                calloutDeltaEl.classList.toggle('text-green-300', !previous);
            }
        };

        updateEventGrowthSummary(participantsByEvent);

        renderStateMap(aggregateParticipantsByState(normalizedRecords));

        const uniqueCategories = Array.from(new Set(normalizedRecords.map(record => record.ageGroup))).filter(Boolean).sort();
        // Las opciones salen de las ediciones que realmente tienen resultados cargados.
        const eventOptionMap = new Map();
        normalizedRecords.forEach(record => {
            if (eventOptionMap.has(record.eventKey)) return;
            eventOptionMap.set(record.eventKey, {
                value: record.eventKey,
                label: `${getOrdinalEdition(record.edition)} edición · ${record.year || 'Año N/D'}`.trim(),
                year: parseInt(record.year, 10) || 0,
                edition: parseInt(record.edition, 10) || 0
            });
        });
        const eventOptions = Array.from(eventOptionMap.values()).sort((a, b) => {
            if (a.edition !== b.edition) return b.edition - a.edition;
            return b.year - a.year;
        });

        populateSelect('chronologyEventFilter', eventOptions, 'Todos', option => option.value, option => option.label);
        populateSelect('chronologyGenderFilter', genders, 'Todos', gender => gender.raw, gender => formatGenderLabel(gender.raw));
        populateSelect('chronologyCategoryFilter', uniqueCategories, 'Todos', value => value, value => value);

        const eventSelect = document.getElementById('chronologyEventFilter');
        const genderSelect = document.getElementById('chronologyGenderFilter');
        const categorySelect = document.getElementById('chronologyCategoryFilter');
        const timeStatus = document.getElementById('chronologyTimeStatus');
        const resetFiltersButton = document.getElementById('resetChronologyFilters');
        const distanceToggleButtons = document.querySelectorAll('[data-distance-toggle]');
        const genderToggleButtons = document.querySelectorAll('[data-gender-toggle]');
        const activeFiltersSummary = document.getElementById('activeFiltersSummary');
        const participantsList = document.getElementById('chronologyParticipantsList');
        const participantsCount = document.getElementById('chronologyParticipantsCount');

        let activeDistance = '1K';
        let activeGenderView = 'combined';
        let lastFilteredRecords = normalizedRecords;

        const setActiveToggle = (buttons, value, attribute) => {
            buttons.forEach(button => {
                const isActive = button.getAttribute(attribute) === value;
                button.classList.toggle('active', isActive);
            });
        };

        const renderParticipantChips = (participants) => {
            if (!participantsList || !participantsCount) return;

            participantsCount.textContent = formatNumber(participants.length || 0);

            if (!participants.length) {
                participantsList.innerHTML = '<p class="text-gray-400">No hay participantes que coincidan con los filtros seleccionados.</p>';
                return;
            }

            const chips = participants.slice(0, 24).map(participant => `
                <button
                    type="button"
                    class="participant-chip"
                    data-participant-key="${participant.key}"
                    data-participant-name="${participant.name}"
                >
                    ${participant.name}
                </button>
            `);

            participantsList.innerHTML = chips.join('');
        };

        const updateActiveFiltersSummary = () => {
            if (!activeFiltersSummary) return;

            const chips = [];

            if (eventSelect && eventSelect.value) {
                const label = eventSelect.selectedOptions[0]?.textContent || eventSelect.value;
                chips.push(`<span class="filter-chip">Evento: ${label}</span>`);
            }

            if (genderSelect && genderSelect.value) {
                chips.push(`<span class="filter-chip">Sexo: ${genderSelect.value}</span>`);
            }

            if (categorySelect && categorySelect.value) {
                chips.push(`<span class="filter-chip">Edad: ${categorySelect.value}</span>`);
            }

            activeFiltersSummary.innerHTML = chips.length
                ? chips.join('')
                : '<span class="text-gray-400">Sin filtros aplicados</span>';
        };

        const renderFilteredTimeChart = () => {
            renderChronologyTimeChartForDistance(lastFilteredRecords, activeDistance, timeStatus, activeGenderView);
        };

        const applyFilters = () => {
            const eventValue = eventSelect ? eventSelect.value : '';
            const genderValue = genderSelect ? normalizeText(genderSelect.value) : '';
            const categoryValue = categorySelect ? categorySelect.value : '';

            const filteredRecords = normalizedRecords.filter(record => {
                const matchesEvent = !eventValue || record.eventKey === eventValue;
                const matchesGender = !genderValue || normalizeText(record.gender) === genderValue;
                const matchesCategory = !categoryValue || record.ageGroup === categoryValue;
                return matchesEvent && matchesGender && matchesCategory;
            });

            updateChronologySummary(filteredRecords);
            renderChronologyAgeChart(filteredRecords);
            renderStateMap(aggregateParticipantsByState(filteredRecords));

            const participantMap = new Map();
            filteredRecords.forEach(record => {
                if (!record?.participantKey) return;
                if (participantMap.has(record.participantKey)) return;

                participantMap.set(record.participantKey, {
                    key: record.participantKey,
                    name: record.name || 'Participante sin nombre'
                });
            });

            renderParticipantChips(Array.from(participantMap.values()));

            lastFilteredRecords = filteredRecords;
            renderFilteredTimeChart();
            updateActiveFiltersSummary();
        };

        const resetFilters = () => {
            if (eventSelect) eventSelect.value = '';
            if (genderSelect) genderSelect.value = '';
            if (categorySelect) categorySelect.value = '';
            activeDistance = '1K';
            activeGenderView = 'combined';
            setActiveToggle(distanceToggleButtons, activeDistance, 'data-distance-toggle');
            setActiveToggle(genderToggleButtons, activeGenderView, 'data-gender-toggle');
            applyFilters();
        };

        distanceToggleButtons.forEach(button => {
            button.addEventListener('click', () => {
                activeDistance = button.getAttribute('data-distance-toggle');
                setActiveToggle(distanceToggleButtons, activeDistance, 'data-distance-toggle');
                renderFilteredTimeChart();
            });
        });

        genderToggleButtons.forEach(button => {
            button.addEventListener('click', () => {
                activeGenderView = button.getAttribute('data-gender-toggle');
                setActiveToggle(genderToggleButtons, activeGenderView, 'data-gender-toggle');
                renderFilteredTimeChart();
            });
        });

        if (participantsList) {
            participantsList.addEventListener('click', (event) => {
                const chip = event.target.closest('[data-participant-key]');
                if (!chip) return;

                const key = chip.getAttribute('data-participant-key');
                const name = chip.getAttribute('data-participant-name') || chip.textContent;
                if (key) {
                    navigateToResultsDetail(key, name);
                }
            });
        }

        setActiveToggle(distanceToggleButtons, activeDistance, 'data-distance-toggle');
        setActiveToggle(genderToggleButtons, activeGenderView, 'data-gender-toggle');

        [eventSelect, genderSelect, categorySelect].forEach(select => {
            if (select) {
                select.addEventListener('change', applyFilters);
            }
        });

        if (resetFiltersButton) {
            resetFiltersButton.addEventListener('click', resetFilters);
        }

        applyFilters();
    } catch (error) {
        console.error('Error al inicializar cronología:', error);
        const notice = document.getElementById('dataLoadingNotice');
        if (notice) {
            notice.textContent = 'No se pudieron cargar los datos. Recarga la página para intentarlo de nuevo.';
            notice.classList.add('text-red-400');
        }
    }
}

async function initializeHonorBoard() {
    const tableBody = document.getElementById('honorBoardBody');
    if (!tableBody) return;

    const prevButton = document.getElementById('honorBoardPrev');
    const nextButton = document.getElementById('honorBoardNext');
    const slideInfo = document.getElementById('honorBoardSlideInfo');
    const searchInput = document.getElementById('honorBoardSearch');
    const distanceButtons = document.querySelectorAll('[data-honor-distance]');
    const genderButtons = document.querySelectorAll('[data-honor-gender]');
    const pageSize = 15;

    tableBody.innerHTML = '<tr><td colspan="9" class="py-4 px-2 text-center text-gray-400">Calculando medallero...</td></tr>';

    try {
        const normalizedRecords = await loadStatsRecords();
        if (!document.body.contains(tableBody)) return;

        let activeDistance = '';
        let activeGender = '';
        let currentSlide = 0;
        let rankedMedalists = [];
        let visibleMedalists = [];

        const recompute = () => {
            const filtered = normalizedRecords.filter(record =>
                (!activeDistance || record.distance === activeDistance)
                && (!activeGender || normalizeText(record.gender).startsWith(activeGender)));
            rankedMedalists = rankMedalists(filtered).map((athlete, index) => ({
                ...athlete,
                rank: index + 1,
                searchName: normalizeText(athlete.name)
            }));
            const totalMedals = rankedMedalists.reduce((sum, athlete) => sum + athlete.total, 0);
            setTextContent('honorBoardAthletes', formatNumber(rankedMedalists.length));
            setTextContent('honorBoardTotalMedals', formatNumber(totalMedals));
            setTextContent('honorBoardGolds', formatNumber(rankedMedalists.reduce((sum, athlete) => sum + athlete.medals[0], 0)));
        };

        const applySearch = () => {
            const term = normalizeText(searchInput?.value || '');
            const tokens = term.split(/\s+/).filter(Boolean);
            visibleMedalists = tokens.length
                ? rankedMedalists.filter(athlete => tokens.every(token => athlete.searchName.includes(token)))
                : rankedMedalists;
            currentSlide = 0;
            renderSlide();
        };

        const updateButtons = (totalSlides) => {
            [[prevButton, currentSlide === 0], [nextButton, currentSlide >= totalSlides - 1]].forEach(([button, disabled]) => {
                if (!button) return;
                button.disabled = disabled;
                button.classList.toggle('opacity-50', disabled);
                button.classList.toggle('cursor-not-allowed', disabled);
            });
        };

        const medalCell = (value, className, extraClass = '') => `<td class="py-3 px-2 text-center ${extraClass} ${value ? className : 'text-gray-600'}">${value ? formatNumber(value) : '·'}</td>`;

        const renderSlide = () => {
            const totalSlides = Math.max(1, Math.ceil(visibleMedalists.length / pageSize));
            currentSlide = Math.min(currentSlide, totalSlides - 1);
            const startIndex = currentSlide * pageSize;
            const currentMedalists = visibleMedalists.slice(startIndex, startIndex + pageSize);

            if (!currentMedalists.length) {
                tableBody.innerHTML = '<tr><td colspan="9" class="py-6 px-2 text-center text-gray-400">No hay medallistas que coincidan.</td></tr>';
            } else {
                tableBody.innerHTML = currentMedalists.map(athlete => {
                    const [gold, silver, bronze, fourth, fifth, sixth] = athlete.medals;
                    const rankBadge = athlete.rank <= 3
                        ? `<span class="rank-badge rank-${athlete.rank}">${athlete.rank}</span>`
                        : `<span class="text-gray-400">${athlete.rank}</span>`;
                    return `
                        <tr class="border-b border-gray-800 hover:bg-gray-900/40">
                            <td class="py-3 px-2 text-sm">${rankBadge}</td>
                            <td class="py-3 px-2">
                                <a href="${buildRouteHash('resultados', normalizeText(athlete.key))}" class="font-semibold text-white hover:text-green-300 underline-offset-4 hover:underline">${escapeHtml(athlete.name)}</a>
                                <p class="text-xs text-gray-500">${escapeHtml(athlete.origin || 'Procedencia no registrada')}</p>
                            </td>
                            ${medalCell(gold, 'text-yellow-300 font-semibold')}
                            ${medalCell(silver, 'text-gray-200')}
                            ${medalCell(bronze, 'text-orange-300')}
                            ${medalCell(fourth, 'text-gray-300', 'hidden md:table-cell')}
                            ${medalCell(fifth, 'text-gray-300', 'hidden md:table-cell')}
                            ${medalCell(sixth, 'text-gray-300', 'hidden md:table-cell')}
                            <td class="py-3 px-2 text-center font-semibold text-green-400">${formatNumber(athlete.total)}</td>
                        </tr>
                    `;
                }).join('');
            }

            if (slideInfo) {
                slideInfo.textContent = visibleMedalists.length
                    ? `${startIndex + 1}–${Math.min(startIndex + currentMedalists.length, visibleMedalists.length)} de ${formatNumber(visibleMedalists.length)}`
                    : '0 resultados';
            }
            updateButtons(totalSlides);
        };

        const bindToggle = (buttons, attribute, onChange) => {
            buttons.forEach(button => {
                button.addEventListener('click', () => {
                    buttons.forEach(other => other.classList.toggle('active', other === button));
                    onChange(button.getAttribute(attribute));
                    recompute();
                    applySearch();
                });
            });
        };

        bindToggle(distanceButtons, 'data-honor-distance', value => { activeDistance = value; });
        bindToggle(genderButtons, 'data-honor-gender', value => { activeGender = value; });

        let searchTimer = null;
        searchInput?.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(applySearch, 150);
        });

        prevButton?.addEventListener('click', () => {
            if (currentSlide > 0) {
                currentSlide -= 1;
                renderSlide();
            }
        });
        nextButton?.addEventListener('click', () => {
            currentSlide += 1;
            renderSlide();
        });

        recompute();
        applySearch();
    } catch (error) {
        console.error('Error al construir medallero:', error);
        tableBody.innerHTML = '<tr><td colspan="9" class="py-4 px-2 text-center text-red-400">No se pudo cargar el medallero.</td></tr>';
    }
}

const describeEditionStatus = (event, hasResults) => {
    if (event.status === 'en_curso') {
        if (!hasResults) return 'En curso';
        return (event.official_distances || []).length ? `${event.official_distances.join(' y ')} oficial · faltan distancias` : 'Resultados preliminares';
    }
    if (event.status === 'proxima') return 'Próxima';
    if (event.status === 'cancelada') return 'Cancelada';
    return hasResults ? 'Con resultados' : 'Sin datos';
};

function renderLiveEditionBanner(events = [], records = []) {
    const banner = document.getElementById('liveEditionBanner');
    if (!banner) return;

    // "banner": true en events.json mantiene el aviso unos días después de oficializar los resultados.
    const live = [...events].reverse().find(event => event.status === 'en_curso' || event.status === 'proxima' || event.banner);
    if (!live) {
        banner.classList.add('hidden');
        return;
    }

    const liveRecords = records.filter(record => record.edition === live.edition);
    const participants = new Set(liveRecords.map(record => record.participantKey));
    const liveDistances = Array.from(new Set(liveRecords.map(record => record.distance))).sort();
    const hasResults = participants.size > 0;
    const title = live.status === 'proxima'
        ? `Próximamente: ${getOrdinalEdition(live.edition)} edición`
        : live.status === 'en_curso'
            ? `Hoy se nada la ${getOrdinalEdition(live.edition)} edición`
            : `Resultados oficiales de la ${getOrdinalEdition(live.edition)} edición`;
    const official = live.status === 'en_curso' ? (live.official_distances || []) : liveDistances;
    const officialDistances = liveDistances.filter(distance => official.includes(distance));
    const preliminaryDistances = liveDistances.filter(distance => !official.includes(distance));
    const resultsParts = [
        officialDistances.length ? `oficiales del ${officialDistances.join(' y ')}` : '',
        preliminaryDistances.length ? `preliminares del ${preliminaryDistances.join(' y ')}` : ''
    ].filter(Boolean).join(' y ');
    const detail = hasResults
        ? `Ya están los resultados ${resultsParts}: ${formatNumber(participants.size)} nadadores. Busca tu tiempo y compáralo con tu historial.${live.note && /incomplet/i.test(live.note) ? ` ${live.note}.` : ''}`
        : 'En cuanto se publiquen los resultados oficiales los agregaremos aquí junto con tu historial de ediciones anteriores.';

    banner.innerHTML = `
        <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div class="flex items-start gap-3">
                <span class="live-dot mt-2" aria-hidden="true"></span>
                <div>
                    <p class="eyebrow">${escapeHtml(live.dates || String(live.year || ''))} · Playa Caleta, Acapulco</p>
                    <p class="text-xl md:text-2xl font-extrabold text-white">${escapeHtml(title)}</p>
                    <p class="muted text-sm">${escapeHtml(detail)}</p>
                </div>
            </div>
            <a href="${buildRouteHash('resultados')}" class="cta-button shrink-0">${hasResults ? 'Buscar mi resultado' : 'Ver mi historial'}</a>
        </div>
    `;
    banner.classList.remove('hidden');
}

async function initializeEditionsTable() {
    const tableBody = document.getElementById('editionsTableBody');
    if (!tableBody) return;

    const events = await loadEditionCatalog();
    if (!document.body.contains(tableBody)) return;

    if (!events.length) {
        tableBody.innerHTML = '<tr><td colspan="4" class="py-2 px-3 text-gray-500">No se pudo cargar el catálogo de ediciones.</td></tr>';
        return;
    }

    const renderRows = (participantsByEdition = null) => {
        tableBody.innerHTML = [...events].reverse().map(event => {
            const count = participantsByEdition?.get(event.edition) || 0;
            const status = describeEditionStatus(event, count > 0);
            const statusClass = event.status === 'en_curso' ? 'text-green-300' : 'text-gray-400';
            return `
                <tr>
                    <td class="py-2 px-3 font-semibold text-white">${escapeHtml(getOrdinalEdition(event.edition))}</td>
                    <td class="py-2 px-3">${escapeHtml(event.dates || String(event.year || ''))}${event.note ? `<p class="text-xs text-gray-500">${escapeHtml(event.note)}</p>` : ''}</td>
                    <td class="py-2 px-3 text-right">${participantsByEdition ? (count ? formatNumber(count) : '—') : '…'}</td>
                    <td class="py-2 px-3 ${statusClass}">${escapeHtml(status)}</td>
                </tr>
            `;
        }).join('');
    };

    renderRows();

    try {
        const records = await loadStatsRecords();
        if (!document.body.contains(tableBody)) return;
        const byEdition = new Map();
        records.forEach(record => {
            if (!record.edition) return;
            if (!byEdition.has(record.edition)) byEdition.set(record.edition, new Set());
            byEdition.get(record.edition).add(record.participantKey);
        });
        renderRows(new Map(Array.from(byEdition.entries()).map(([edition, set]) => [edition, set.size])));
    } catch (error) {
        console.warn('No se pudieron contar participantes por edición:', error);
    }
}
