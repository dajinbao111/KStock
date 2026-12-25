import { useLayoutEffect, useState } from 'react';

const preferenceKey = 'kstock.appearance';
type Theme = 'system' | 'light' | 'dark';

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(preferenceKey);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return <label className="theme-picker">外观
    <select value={theme} onChange={event => {
      const next = event.currentTarget.value as Theme;
      localStorage.setItem(preferenceKey, next);
      setTheme(next);
    }}>
      <option value="light">浅色</option>
      <option value="dark">深色</option>
      <option value="system">跟随系统</option>
    </select>
  </label>;
}
