import { useLayoutEffect, useState } from 'react';
import { Icon } from './Icon';

const preferenceKey = 'kstock.appearance';

export function ThemeToggle() {
  const [dark, setDark] = useState(() => localStorage.getItem(preferenceKey) === 'dark');
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  const label = dark ? '切换到浅色' : '切换到深色';
  return <button className="theme-toggle" type="button" title={label} aria-label={label} onClick={() => {
    localStorage.setItem(preferenceKey, dark ? 'light' : 'dark');
    setDark(!dark);
  }}><Icon name={dark ? 'sun' : 'moon'}/></button>;
}
