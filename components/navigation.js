export const navigationHTML = (currentPage = 'home', basePath = '') => {
    const navItems = [
        { href: `${basePath}pages/services.html`, label: 'Services', id: 'services' },
        { href: `${basePath}pages/build-cost.html`, label: 'Build Cost', id: 'build-cost' },
        { href: `${basePath}pages/properties.html`, label: 'Properties', id: 'properties' },
        { href: `${basePath}pages/projects.html`, label: 'Projects', id: 'projects' },
        { href: `${basePath}pages/about.html`, label: 'About', id: 'about' },
        { href: `${basePath}pages/contact.html`, label: 'Contact', id: 'contact' }
    ];

    const navLinks = navItems.map(item => {
        const isActive = item.id === currentPage;
        const ariaCurrent = isActive ? ' aria-current="page"' : '';
        const dataNav = ` data-nav="${item.id}"`;
        return `<a href="${item.href}"${dataNav}${ariaCurrent}>${item.label}</a>`;
    }).join('');

    return `
<header class="nav">
    <div class="wrap navin">
        <a class="logo" href="${basePath}index.html" aria-label="OTI-TECH Home"><span class="logo-text">OTI-TECH</span></a>
        <button class="theme-toggle" type="button" data-theme-toggle aria-label="Activate dark mode" aria-pressed="false" title="Switch to dark mode">
            <svg class="theme-toggle-icon theme-toggle-icon--sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.55 1.55M17.52 17.52l1.55 1.55M2 12h2.2M19.8 12H22M4.93 19.07l1.55-1.55M17.52 6.48l1.55-1.55"/></svg>
            <svg class="theme-toggle-icon theme-toggle-icon--moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.7 8.7 0 0 1 9.8 3.5a8.7 8.7 0 1 0 10.7 10.7Z"/></svg>
            <span class="sr-only" data-theme-toggle-label>Activate dark mode</span>
        </button>
        <button class="nav-toggle" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="main-nav"><span></span><span></span><span></span></button>
        <nav id="main-nav" aria-label="Main navigation">
            ${navLinks}
        </nav>
    </div>
</header>
`;
};

export const initNavigation = () => {
    const navToggle = document.querySelector('.nav-toggle');
    const mainNav = document.querySelector('#main-nav');
    const themeToggle = document.querySelector('[data-theme-toggle]');
    const themeStorageKey = 'otitech-theme';

    const setTheme = (theme, persist = false) => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;

        const isDark = theme === 'dark';
        themeToggle?.setAttribute('aria-pressed', String(isDark));
        themeToggle?.setAttribute('aria-label', isDark ? 'Activate light mode' : 'Activate dark mode');
        themeToggle?.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
        themeToggle?.querySelector('[data-theme-toggle-label]')?.replaceChildren(isDark ? 'Activate light mode' : 'Activate dark mode');

        const themeColor = document.querySelector('meta[name="theme-color"]');
        if (themeColor) themeColor.content = isDark ? '#15121c' : '#24104f';

        if (persist) window.localStorage.setItem(themeStorageKey, theme);
    };

    setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

    themeToggle?.addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
    });

    if (navToggle && mainNav) document.documentElement.classList.add('js-enabled');

    const setNavigationOpen = (isOpen, returnFocus = false) => {
        if (!navToggle || !mainNav) return;

        navToggle.setAttribute('aria-expanded', String(isOpen));
        navToggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
        navToggle.classList.toggle('is-open', isOpen);
        mainNav.classList.toggle('is-open', isOpen);
        document.body.classList.toggle('nav-open', isOpen);

        if (returnFocus) navToggle.focus();
    };

    navToggle?.addEventListener('click', () => {
        setNavigationOpen(navToggle.getAttribute('aria-expanded') !== 'true');
    });

    mainNav?.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => setNavigationOpen(false));
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && mainNav?.classList.contains('is-open')) {
            setNavigationOpen(false, true);
        }
    });

    document.addEventListener('click', (event) => {
        if (mainNav?.classList.contains('is-open') && !mainNav.contains(event.target) && !navToggle?.contains(event.target) && !themeToggle?.contains(event.target)) {
            setNavigationOpen(false);
        }
    });

    const mobileNavigation = window.matchMedia('(max-width: 1024px)');
    mobileNavigation.addEventListener('change', (event) => {
        if (!event.matches) setNavigationOpen(false);
    });
};
