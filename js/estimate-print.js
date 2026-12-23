const text = (value) => String(value ?? '').trim();

const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = text(value);
    return node;
};

const selectedLabel = (id) => {
    const field = document.getElementById(id);
    if (!field) return '';
    return field.selectedOptions?.[0]?.textContent.trim() || field.value || '';
};

const numberLabel = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 }).format(amount) : text(value);
};

const currentDate = () => new Intl.DateTimeFormat('en-NG', {
    day: 'numeric', month: 'long', year: 'numeric'
}).format(new Date());

const sourceText = (source) => {
    if (!source) return '';
    const copy = source.cloneNode(true);
    copy.querySelectorAll('a').forEach((link) => {
        link.replaceWith(document.createTextNode(`${link.textContent.trim()} (${link.href})`));
    });
    return copy.textContent.trim();
};

const addFact = (list, label, value) => {
    if (!text(value)) return;
    const item = element('div', 'estimate-print-report__fact');
    item.append(element('dt', '', label), element('dd', '', value));
    list.append(item);
};

const addParagraph = (parent, className, value) => {
    if (!text(value)) return;
    parent.append(element('p', className, value));
};

const collectFacts = (pageType) => {
    const area = numberLabel(document.getElementById('floor-area')?.value);
    const floors = numberLabel(document.getElementById('floor-count')?.value);

    if (pageType === 'build-cost') {
        const isApartmentBlock = !document.getElementById('units-field')?.hidden;
        const optionalLand = document.getElementById('land-cost')?.value;
        const facts = [
            ['Building type', selectedLabel('building-type')],
            [isApartmentBlock ? 'Number of apartments' : 'Bedrooms per home', isApartmentBlock
                ? numberLabel(document.getElementById('unit-count')?.value)
                : selectedLabel('bedrooms')],
            ['Total floor area', `${area} m2`],
            ['Number of floors', floors],
            ['Build location', selectedLabel('build-location')],
            ['Finish level', selectedLabel('finish-level')],
            ['Imported-item FX scenario', document.getElementById('fx-scenario-value')?.textContent || '+0%'],
            ['Land cost', optionalLand ? `NGN ${numberLabel(optionalLand)}` : 'Not included']
        ];
        return facts;
    }

    const facts = [
        ['Inspection scope', selectedLabel('inspection-scope')],
        ['Building or project type', selectedLabel('project-type')],
        ['Total floor area', `${area} m2`],
        ['Number of floors', floors],
        ['Site location / nearest market', selectedLabel('inspection-location')]
    ];
    const projectValueField = document.getElementById('project-value-field');
    const projectValue = document.getElementById('project-value')?.value;
    if (projectValueField && !projectValueField.hidden && projectValue) {
        facts.push(['Estimated construction contract value', `NGN ${numberLabel(projectValue)}`]);
    }
    return facts;
};

const buildReport = (pageType, report) => {
    const isBuildCost = pageType === 'build-cost';
    const title = isBuildCost ? 'Building cost estimate' : 'Site inspection estimate';
    const date = currentDate();
    const resultTitle = document.getElementById('result-title')?.textContent || title;
    const scope = document.getElementById('result-scope')?.textContent;
    const range = document.querySelector('.build-cost-result__range');
    const sourceDate = document.getElementById(isBuildCost ? 'estimate-source-date' : 'inspection-source-date')?.textContent;
    const resultStatus = document.getElementById(isBuildCost ? 'estimate-status' : 'inspection-status')?.textContent;

    report.replaceChildren();
    report.dataset.ready = 'true';
    report.dataset.type = pageType;
    report.setAttribute('aria-hidden', 'false');

    const masthead = element('header', 'estimate-print-report__masthead');
    const brand = element('div', 'estimate-print-report__brand');
    const logo = document.createElement('img');
    logo.src = '../img/favicon.svg';
    logo.alt = '';
    logo.width = 48;
    logo.height = 48;
    const brandWords = element('div', '');
    brandWords.append(element('strong', 'estimate-print-report__brand-name', 'OTI-TECH'));
    brandWords.append(element('span', 'estimate-print-report__brand-tagline', 'PROPERTY AND CONSTRUCTION'));
    brand.append(logo, brandWords);

    const contact = element('div', 'estimate-print-report__contact');
    contact.append(element('strong', '', 'Project support'));
    contact.append(element('span', '', '+234 901 701 7156'));
    contact.append(element('span', '', 'info@otitech.com'));
    contact.append(element('span', '', 'otitech.com'));
    masthead.append(brand, contact);
    report.append(masthead, element('div', 'estimate-print-report__accent-rule'));

    const titleBlock = element('section', 'estimate-print-report__title-block');
    const titleCopy = element('div', '');
    titleCopy.append(element('p', 'estimate-print-report__eyebrow', 'PROJECT PLANNING DOCUMENT'));
    titleCopy.append(element('h1', '', title));
    titleCopy.append(element('p', 'estimate-print-report__subtitle', 'Prepared from the project details entered in the OTI-TECH online planner.'));
    const dateBlock = element('div', 'estimate-print-report__date');
    dateBlock.append(element('span', '', 'Prepared on'), element('strong', '', date));
    titleBlock.append(titleCopy, dateBlock);
    report.append(titleBlock);

    const factsSection = element('section', 'estimate-print-report__section');
    factsSection.append(element('h2', '', 'Project details'));
    const facts = element('dl', 'estimate-print-report__facts');
    collectFacts(pageType).forEach(([label, value]) => addFact(facts, label, value));
    factsSection.append(facts);
    report.append(factsSection);

    const estimateSection = element('section', 'estimate-print-report__estimate');
    const estimateHeading = element('div', 'estimate-print-report__estimate-heading');
    const estimateHeadingCopy = element('div', '');
    estimateHeadingCopy.append(element('p', 'estimate-print-report__eyebrow', isBuildCost ? 'INDICATIVE CONSTRUCTION BUDGET' : 'INDICATIVE SERVICE FEE'));
    estimateHeadingCopy.append(element('h2', '', resultTitle));
    estimateHeading.append(estimateHeadingCopy, element('span', 'estimate-print-report__badge', 'FOR PLANNING USE'));
    estimateSection.append(estimateHeading);
    addParagraph(estimateSection, 'estimate-print-report__scope', scope);

    if (range && !range.hidden) {
        const amounts = element('div', 'estimate-print-report__range');
        [
            ['Low estimate', isBuildCost ? 'estimate-low' : 'inspection-low', ''],
            ['Planning estimate', isBuildCost ? 'estimate-mid' : 'inspection-mid', 'estimate-print-report__range-main'],
            ['High estimate', isBuildCost ? 'estimate-high' : 'inspection-high', '']
        ].forEach(([label, id, className]) => {
            const card = element('div', `estimate-print-report__range-item ${className}`.trim());
            card.append(element('span', '', label));
            card.append(element('strong', '', document.getElementById(id)?.textContent));
            amounts.append(card);
        });
        estimateSection.append(amounts);
    } else {
        estimateSection.append(element('div', 'estimate-print-report__quote-needed', 'A project-specific quote is required for this scope. Contact OTI-TECH to confirm the inspection requirements and fee.'));
    }

    const ratePerArea = isBuildCost ? document.getElementById('estimate-per-sqm')?.textContent : '';
    addParagraph(estimateSection, 'estimate-print-report__rate', ratePerArea);
    const landTotal = document.getElementById('land-total-row');
    if (isBuildCost && landTotal && !landTotal.hidden) {
        const landRow = element('div', 'estimate-print-report__land-total');
        landRow.append(element('span', '', landTotal.querySelector('span')?.textContent));
        landRow.append(element('strong', '', landTotal.querySelector('strong')?.textContent));
        estimateSection.append(landRow);
    }
    report.append(estimateSection);

    const breakdownRows = [...document.querySelectorAll('.build-cost-result__breakdown .build-cost-breakdown-row')];
    if (breakdownRows.length) {
        const breakdownSection = element('section', 'estimate-print-report__section estimate-print-report__breakdown');
        breakdownSection.append(element('h2', '', 'Calculation basis'));
        const rows = element('div', 'estimate-print-report__rows');
        breakdownRows.forEach((sourceRow) => {
            const row = element('div', 'estimate-print-report__row');
            row.append(element('span', '', sourceRow.querySelector('span')?.textContent));
            row.append(element('strong', '', sourceRow.querySelector('strong')?.textContent));
            rows.append(row);
        });
        breakdownSection.append(rows);
        const serviceNote = document.querySelector('.inspection-result-note')?.textContent;
        addParagraph(breakdownSection, 'estimate-print-report__small-note', serviceNote);
        report.append(breakdownSection);
    }

    const dateLine = element('section', 'estimate-print-report__source-date');
    dateLine.append(element('strong', '', 'Rate and benchmark dates'));
    dateLine.append(element('p', '', sourceDate));
    report.append(dateLine);

    const noteSection = element('section', 'estimate-print-report__notes');
    noteSection.append(element('h2', '', 'How to use this estimate'));
    if (isBuildCost) {
        addParagraph(noteSection, '', 'This is an early planning range based on an illustrative bill of quantities and dated market rates. It is not a measured bill of quantities, contractor quotation or final project budget. Actual costs can change with design, soil conditions, structural requirements, specifications, approvals, professional fees and external works. High-rise and complex projects need project-specific design and quantity surveying.');
    } else {
        addParagraph(noteSection, '', 'This is an indicative service fee range, not a confirmed OTI-TECH quotation or an inspection report. Travel, access, testing, drawings, specialist equipment and report depth can change the final fee. Confirm the scope and service terms with OTI-TECH before making a commitment.');
    }
    addParagraph(noteSection, 'estimate-print-report__status', resultStatus);
    report.append(noteSection);

    const sourcesSection = element('section', 'estimate-print-report__sources');
    sourcesSection.append(element('h2', '', 'Sources'));
    if (isBuildCost) {
        addParagraph(sourcesSection, '', sourceText(document.querySelector('.build-cost-market__source')));
        addParagraph(sourcesSection, '', 'The rate book is refreshed periodically. Rates are market references and are not guaranteed supplier quotations.');
    } else {
        document.querySelectorAll('.inspection-source').forEach((source) => addParagraph(sourcesSection, '', sourceText(source)));
    }
    report.append(sourcesSection);

    const footer = element('footer', 'estimate-print-report__footer');
    footer.append(element('strong', '', 'OTI-TECH'));
    footer.append(element('p', '', 'For a confirmed quote or project discussion, contact +234 901 701 7156 or info@otitech.com.'));
    report.append(footer);
};

export const installEstimatePrint = (buttonId, pageType) => {
    const button = document.getElementById(buttonId);
    const report = document.getElementById('estimate-print-report');
    const resultContent = document.getElementById('result-content');
    if (!button || !report) return;

    const prepare = () => {
        if (!resultContent || resultContent.hidden) return false;
        buildReport(pageType, report);
        document.body.classList.add('is-estimate-printing');
        return true;
    };

    const restore = () => {
        document.body.classList.remove('is-estimate-printing');
        report.setAttribute('aria-hidden', 'true');
        report.dataset.ready = 'false';
    };

    button.addEventListener('click', () => {
        if (!prepare()) return;
        requestAnimationFrame(() => window.print());
    });

    window.addEventListener('beforeprint', () => {
        if (!prepare()) restore();
    });
    window.addEventListener('afterprint', restore);
};
