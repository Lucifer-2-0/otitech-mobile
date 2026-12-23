(() => {
    const storageKey = 'otitech-theme';

    try {
        const savedTheme = window.localStorage.getItem(storageKey);
        const theme = savedTheme === 'light' || savedTheme === 'dark'
            ? savedTheme
            : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;

        const themeColor = document.querySelector('meta[name="theme-color"]');
        if (themeColor) themeColor.content = theme === 'dark' ? '#15121c' : '#24104f';
    } catch {
        document.documentElement.dataset.theme = 'light';
    }
})();
