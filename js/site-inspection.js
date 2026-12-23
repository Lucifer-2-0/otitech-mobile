import { installEstimatePrint } from './estimate-print.js';

const RATE_SOURCE = 'https://rates.buildocrat.store/data/rate-data.json';
const RATE_CACHE_KEY = 'otitech-site-inspection-region-v1';
const REFERENCE_SOURCE_DATE = '2026-10-29';

const FALLBACK_LOCATIONS = [
    ['Abuja (FCT)', 1, 1, 1],
    ['Lagos', 1.06, 1.08, 1.05],
    ['Port Harcourt', 1.08, 0.95, 1.08],
    ['Ibadan', 0.95, 0.8, 0.95],
    ['Osogbo (Osun)', 0.96, 0.75, 0.97],
    ['Kano', 0.93, 0.75, 0.95],
    ['Kaduna', 0.94, 0.78, 0.95],
    ['Enugu', 0.98, 0.8, 0.98],
    ['Benin City', 0.99, 0.82, 1],
    ['Uyo', 1.03, 0.85, 1.03],
    ['Jos', 0.95, 0.78, 0.97],
    ['Riverine / creek site', 1.3, 1.1, 1.4]
];

const SERVICE_RATES = {
    condition: { label: 'Standard home condition inspection', amount: 500000 },
    'move-in': { label: 'Move-in readiness inspection', amount: 350000 },
    snag: { label: 'Snag / handover inspection', amount: 700000 },
    'no-utility': { label: 'No-utility inspection', amount: 400000 },
    foundation: { label: 'Foundation / pre-pour stage visit', amount: 350000 },
    'pre-cover': { label: 'Pre-cover / pre-plaster stage visit', amount: 400000 },
    'site-visit': { label: 'Single construction site visit', amount: 250000 },
    'core-control': { label: 'Construction control — Core, per month', minimum: 500000, percentage: 0.01 },
    'premium-control': { label: 'Construction control — Premium, per month', minimum: 750000, percentage: 0.02 }
};

const PROJECT_TYPES = {
    bungalow: { label: 'Bungalow / single-level home', referenceArea: 140, suggestedArea: 140, floors: 1, complexity: 1 },
    duplex: { label: 'Duplex / townhouse', referenceArea: 140, suggestedArea: 240, floors: 2, complexity: 1.08 },
    apartments: { label: 'Block of flats / apartments', referenceArea: 140, suggestedArea: 510, floors: 3, complexity: 1.18 },
    highrise: { label: 'High-rise residential', referenceArea: 140, suggestedArea: 1000, floors: 6, complexity: 1.32 },
    commercial: { label: 'Commercial building', referenceArea: 140, suggestedArea: 500, floors: 3, complexity: 1.4 },
    industrial: { label: 'Industrial / institutional project', referenceArea: 140, suggestedArea: 1000, floors: 2, complexity: 1.55 }
};

const HOME_INSPECTION_SCOPES = new Set(['condition', 'move-in', 'snag', 'no-utility']);
const form = document.getElementById('inspection-form');
const scopeInput = document.getElementById('inspection-scope');
const projectTypeInput = document.getElementById('project-type');
const areaInput = document.getElementById('floor-area');
const floorsInput = document.getElementById('floor-count');
const locationInput = document.getElementById('inspection-location');
const projectValueInput = document.getElementById('project-value');
const projectValueField = document.getElementById('project-value-field');
const resultEmpty = document.getElementById('result-empty');
const resultContent = document.getElementById('result-content');
const resultStatus = document.getElementById('inspection-status');
const marketStatus = document.getElementById('market-meta');

let regionData = null;
let estimateVisible = false;
let areaEdited = false;

const formatNaira = (amount) => '₦' + new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 }).format(Math.max(0, Math.round(amount)));

const formatDate = (value) => {
    if (!value) return 'date not supplied';
    const date = new Date(String(value).slice(0, 10) + 'T12:00:00');
    return Number.isNaN(date.getTime())
        ? String(value)
        : new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

const normaliseRateBook = (data) => {
    if (!data || !data.meta || !Array.isArray(data.locations) || data.locations.length === 0) {
        throw new Error('Regional cost data is not in the expected format.');
    }
    const locations = data.locations.filter((row) => Array.isArray(row) && row.length >= 4 && typeof row[0] === 'string');
    if (!locations.length) throw new Error('Regional cost data contains no market locations.');
    return { meta: data.meta, locations };
};

const regionFactorsFor = (name) => {
    const row = regionData?.locations.find((location) => location[0] === name);
    if (!row) return { labour: 1, plant: 1 };
    return {
        labour: Number(row[2]) || 1,
        plant: Number(row[3]) || 1
    };
};

const renderLocations = () => {
    const previous = locationInput.value;
    locationInput.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a market';
    locationInput.append(placeholder);

    regionData.locations.forEach(([name]) => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        locationInput.append(option);
    });

    const preferred = regionData.locations.some(([name]) => name === previous)
        ? previous
        : (regionData.locations.some(([name]) => name === regionData.meta.base) ? regionData.meta.base : regionData.locations[0][0]);
    locationInput.value = preferred;
};

const updateMarketStatus = (label) => {
    if (!regionData) return;
    const isOld = regionData.meta.updated && (Date.now() - new Date(`${regionData.meta.updated}T12:00:00`).getTime()) > 30 * 24 * 60 * 60 * 1000;
    const freshness = isOld ? 'Regional index may be stale · ' : 'Regional index as at ';
    const update = formatDate(regionData.meta.updated);
    const location = locationInput.value ? ` · ${locationInput.value}` : '';
    marketStatus.textContent = `${label ? `${label} · ` : ''}${freshness}${update}${location}`;
    marketStatus.dataset.stale = String(Boolean(isOld));
};

const fetchRegionData = async () => {
    const sameOrigin = new URL('/api/build-cost-rates', window.location.origin).toString();
    let lastError;
    for (const endpoint of [sameOrigin, RATE_SOURCE]) {
        try {
            const response = await fetch(endpoint, { cache: 'no-cache', headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`Regional cost request returned ${response.status}.`);
            return normaliseRateBook(await response.json());
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError || new Error('Regional cost data is unavailable.');
};

const loadRegionData = async () => {
    const refreshButton = document.getElementById('refresh-inspection-rates');
    refreshButton.disabled = true;
    refreshButton.textContent = 'Updating…';
    marketStatus.textContent = 'Loading the latest regional cost indices…';

    try {
        regionData = await fetchRegionData();
        try {
            localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(regionData));
        } catch (error) {
            // Live regional factors remain available when browser storage is disabled.
        }
        renderLocations();
        updateMarketStatus('Updated now');
        if (estimateVisible) calculateEstimate();
    } catch (error) {
        let cached = null;
        try {
            const saved = localStorage.getItem(RATE_CACHE_KEY);
            if (saved) cached = normaliseRateBook(JSON.parse(saved));
        } catch (storageError) {
            cached = null;
        }

        if (cached) {
            regionData = cached;
            renderLocations();
            updateMarketStatus('Using saved regional index');
            resultStatus.textContent = `The live regional source is unavailable. Using saved location factors dated ${formatDate(regionData.meta.updated)}.`;
        } else {
            regionData = { meta: { updated: '2026-10-24', base: 'Abuja (FCT)' }, locations: FALLBACK_LOCATIONS };
            renderLocations();
            updateMarketStatus('Live data unavailable; using saved reference factors');
            resultStatus.textContent = 'The live regional source is unavailable. The estimate can still use the dated reference factors shown above.';
        }
        if (estimateVisible) calculateEstimate();
    } finally {
        refreshButton.disabled = false;
        refreshButton.textContent = 'Refresh';
    }
};

const setSuggestedProjectSize = () => {
    const type = PROJECT_TYPES[projectTypeInput.value] || PROJECT_TYPES.bungalow;
    if (!areaEdited) areaInput.value = String(type.suggestedArea);
    floorsInput.value = String(type.floors);
    document.getElementById('inspection-area-hint').textContent =
        `${type.label} suggested size · total floor area across every level. Adjust it to match your project.`;
};

const updateScopeFields = () => {
    const usesContractValue = scopeInput.value === 'core-control' || scopeInput.value === 'premium-control';
    projectValueField.hidden = !usesContractValue;
    projectValueInput.required = usesContractValue;
    document.getElementById('inspection-area-hint').textContent = usesContractValue
        ? 'Area and floors describe the site; the entered project value sets the monthly fee basis.'
        : `${(PROJECT_TYPES[projectTypeInput.value] || PROJECT_TYPES.bungalow).label} suggested size · total floor area across every level. Adjust it to match your project.`;
};

const addBreakdownRow = (container, label, value) => {
    const row = document.createElement('div');
    row.className = 'build-cost-breakdown-row';
    const name = document.createElement('span');
    name.textContent = label;
    const amount = document.createElement('strong');
    amount.textContent = value;
    row.append(name, amount);
    container.append(row);
};

const showCustomQuote = (service, project, area, floors, location) => {
    document.getElementById('result-title').textContent = 'A project-specific quote is needed';
    document.getElementById('result-scope').textContent = `${service.label} · ${project.label} · ${area.toLocaleString('en-NG')} m² · ${floors} floors · ${location}`;
    document.getElementById('inspection-low').textContent = 'Quote';
    document.getElementById('inspection-mid').textContent = 'Required';
    document.getElementById('inspection-high').textContent = 'Quote';
    document.querySelector('.build-cost-result__range').hidden = true;
    const breakdown = document.getElementById('inspection-breakdown');
    breakdown.replaceChildren();
    const note = document.createElement('p');
    note.className = 'inspection-result-note';
    note.textContent = 'The public source lists this inspection type as on-demand and does not publish a starting fee for commercial or industrial buildings. Share the project details with OTI-TECH for a scoped price.';
    breakdown.append(note);
    document.getElementById('inspection-source-date').textContent = `Published benchmark source checked ${formatDate(REFERENCE_SOURCE_DATE)}. A regional index date is shown in the market panel.`;
    const enquiry = document.getElementById('inspection-enquiry');
    const message = `Hello OTI-TECH, please quote a ${service.label} for a ${project.label}, approximately ${area} m2 over ${floors} floors in ${location}.`;
    enquiry.href = `https://wa.me/2349017017156?text=${encodeURIComponent(message)}`;
    resultEmpty.hidden = true;
    resultContent.hidden = false;
    resultStatus.textContent = 'No public starting price is available for this scope and building type.';
};

const calculateEstimate = () => {
    if (!regionData) {
        resultStatus.textContent = 'Loading regional indices. Your estimate will be ready shortly.';
        return;
    }

    const scope = scopeInput.value;
    const service = SERVICE_RATES[scope];
    const project = PROJECT_TYPES[projectTypeInput.value] || PROJECT_TYPES.bungalow;
    const area = Math.min(100000, Math.max(40, Number(areaInput.value) || project.suggestedArea));
    const floors = Math.min(60, Math.max(1, Number(floorsInput.value) || project.floors));
    const location = locationInput.value || regionData.meta.base || 'Abuja (FCT)';

    if (HOME_INSPECTION_SCOPES.has(scope) && ['commercial', 'industrial'].includes(projectTypeInput.value)) {
        showCustomQuote(service, project, area, floors, location);
        estimateVisible = true;
        return;
    }

    let publishedStartingPrice = service.amount || 0;
    let minimumText = '';
    if (service.percentage) {
        const projectValue = Number(projectValueInput.value);
        if (!Number.isFinite(projectValue) || projectValue <= 0) {
            resultEmpty.hidden = false;
            resultContent.hidden = true;
            estimateVisible = false;
            resultStatus.textContent = 'Enter a construction contract value to estimate monthly construction control.';
            projectValueInput.focus();
            return;
        }
        publishedStartingPrice = Math.max(service.minimum, Math.min(1000000000000, projectValue) * service.percentage);
        minimumText = `${(service.percentage * 100).toFixed(0)}% of the entered project value, subject to a ${formatNaira(service.minimum)} monthly minimum`;
    }

    const locationFactors = regionFactorsFor(location);
    const regionalFactor = (locationFactors.labour * 0.75) + (locationFactors.plant * 0.25);
    const areaFactor = Math.max(1, Math.sqrt(area / project.referenceArea));
    const floorFactor = 1 + (Math.max(0, floors - 1) * 0.05);
    const isProjectValuePriced = Boolean(service.percentage);
    const appliedComplexity = isProjectValuePriced ? 1 : project.complexity;
    const appliedArea = isProjectValuePriced ? 1 : areaFactor;
    const appliedFloors = isProjectValuePriced ? 1 : floorFactor;
    const planningMid = publishedStartingPrice * appliedComplexity * appliedArea * appliedFloors * regionalFactor;
    const low = planningMid * 0.85;
    const high = planningMid * 1.2;

    document.getElementById('result-title').textContent = service.label;
    document.querySelector('.build-cost-result__range').hidden = false;
    document.getElementById('result-scope').textContent = `${project.label} · ${area.toLocaleString('en-NG')} m² total floor area · ${floors} ${floors === 1 ? 'floor' : 'floors'} · ${location}`;
    document.getElementById('inspection-low').textContent = formatNaira(low);
    document.getElementById('inspection-mid').textContent = formatNaira(planningMid);
    document.getElementById('inspection-high').textContent = formatNaira(high);

    const breakdown = document.getElementById('inspection-breakdown');
    breakdown.replaceChildren();
    addBreakdownRow(breakdown, 'Published starting price', formatNaira(publishedStartingPrice));
    if (minimumText) addBreakdownRow(breakdown, 'Monthly service basis', minimumText);
    if (isProjectValuePriced) {
        addBreakdownRow(breakdown, 'Building and size', 'Included in the entered project value');
    } else {
        addBreakdownRow(breakdown, 'Building / scope allowance', `${project.complexity.toFixed(2)} × building type`);
        addBreakdownRow(breakdown, 'Size and floor allowance', `${areaFactor.toFixed(2)} × area · ${floorFactor.toFixed(2)} × floors`);
    }
    addBreakdownRow(breakdown, 'Regional labour / plant index', `${regionalFactor.toFixed(2)} × · ${location}`);

    const note = document.createElement('p');
    note.className = 'inspection-result-note';
    note.textContent = 'The range includes OTI-TECH planning allowances for project complexity and size. Confirm the scope, travel, access and report requirements before treating it as a service quote.';
    breakdown.append(note);

    document.getElementById('inspection-source-date').textContent = `Third-party fee reference checked ${formatDate(REFERENCE_SOURCE_DATE)} · regional index dated ${formatDate(regionData.meta.updated)}.`;
    const enquiry = document.getElementById('inspection-enquiry');
    const message = `Hello OTI-TECH, please confirm an inspection quote: ${service.label}; ${project.label}; ${area} m2; ${floors} floors; ${location}. Planning range ${formatNaira(low)}–${formatNaira(high)}.`;
    enquiry.href = `https://wa.me/2349017017156?text=${encodeURIComponent(message)}`;
    resultEmpty.hidden = true;
    resultContent.hidden = false;
    resultStatus.textContent = `Estimate uses regional labour factor ${locationFactors.labour.toFixed(2)} and plant factor ${locationFactors.plant.toFixed(2)}.`;
    estimateVisible = true;
};

projectTypeInput.addEventListener('change', () => {
    areaEdited = false;
    setSuggestedProjectSize();
    updateScopeFields();
    if (estimateVisible) calculateEstimate();
});

areaInput.addEventListener('input', () => {
    areaEdited = true;
    if (estimateVisible) calculateEstimate();
});

document.getElementById('reset-inspection-area').addEventListener('click', () => {
    areaEdited = false;
    setSuggestedProjectSize();
    updateScopeFields();
    if (estimateVisible) calculateEstimate();
});

floorsInput.addEventListener('input', () => {
    if (estimateVisible) calculateEstimate();
});

scopeInput.addEventListener('change', () => {
    updateScopeFields();
    if (estimateVisible) calculateEstimate();
});

[projectValueInput, locationInput].forEach((input) => {
    input.addEventListener('input', () => {
        updateMarketStatus('');
        if (estimateVisible) calculateEstimate();
    });
    input.addEventListener('change', () => {
        updateMarketStatus('');
        if (estimateVisible) calculateEstimate();
    });
});

form.addEventListener('submit', (event) => {
    event.preventDefault();
    calculateEstimate();
});

document.getElementById('refresh-inspection-rates').addEventListener('click', loadRegionData);
installEstimatePrint('print-inspection', 'site-inspection');

setSuggestedProjectSize();
updateScopeFields();
loadRegionData();
