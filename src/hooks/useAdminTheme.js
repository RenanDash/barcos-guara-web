import { useEffect, useState } from 'react';

const COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';

function getPreferredTheme() {
  return typeof globalThis.matchMedia === 'function'
    && globalThis.matchMedia(COLOR_SCHEME_QUERY).matches
    ? 'dark'
    : 'light';
}

export default function useAdminTheme() {
  const [theme, setTheme] = useState(getPreferredTheme);

  useEffect(() => {
    const mediaQuery = typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia(COLOR_SCHEME_QUERY)
      : null;
    let appliedTheme = '';

    const applyTheme = (isDark) => {
      appliedTheme = isDark ? 'dark' : 'light';
      document.documentElement.dataset.adminTheme = appliedTheme;
      setTheme(appliedTheme);
    };
    const handleChange = (event) => applyTheme(event.matches);

    applyTheme(mediaQuery?.matches ?? false);
    mediaQuery?.addEventListener('change', handleChange);

    return () => {
      mediaQuery?.removeEventListener('change', handleChange);
      if (document.documentElement.dataset.adminTheme === appliedTheme) {
        delete document.documentElement.dataset.adminTheme;
      }
    };
  }, []);

  return theme;
}
