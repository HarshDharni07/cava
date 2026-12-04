import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>('dark');

  useEffect(() => {
    const savedTheme = localStorage.getItem('cava-theme') as Theme;
    if (savedTheme) {
      setTheme(savedTheme);
    }
  }, []);

  const toggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(newTheme);
    localStorage.setItem('cava-theme', newTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <div className={theme}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}

// Theme color utilities
export const colors = {
  dark: {
    bg: '#05050A',
    panel: '#0F131D',
    border: 'rgba(6, 182, 212, 0.2)',
    borderHover: 'rgba(6, 182, 212, 0.4)',
    text: '#FFFFFF',
    textSecondary: '#9CA3AF',
    primary: '#06B6D4',
    primaryLight: 'rgba(6, 182, 212, 0.2)',
    secondary: '#3B82F6',
    accent: '#8B5CF6',
    success: '#10B981',
    warning: '#F59E0B',
    error: '#EF4444',
  },
  light: {
    bg: '#FFFBF5',
    panel: '#FFFFFF',
    border: 'rgba(180, 140, 80, 0.2)',
    borderHover: 'rgba(180, 140, 80, 0.4)',
    text: '#1F2937',
    textSecondary: '#6B7280',
    primary: '#D97706',
    primaryLight: 'rgba(217, 119, 6, 0.1)',
    secondary: '#B45309',
    accent: '#92400E',
    success: '#059669',
    warning: '#D97706',
    error: '#DC2626',
  }
};
