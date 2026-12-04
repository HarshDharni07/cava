import { useTheme } from '../context/ThemeContext';

export default function FeatherBackground() {
  const { theme } = useTheme();

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-5">
      <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="featherPattern" x="0" y="0" width="200" height="200" patternUnits="userSpaceOnUse">
            {/* Feather shapes */}
            <path
              d="M 50 20 Q 55 40, 50 60 Q 45 40, 50 20 M 50 20 L 35 30 M 50 25 L 38 32 M 50 30 L 40 35 M 50 35 L 42 38 M 50 40 L 43 41 M 50 45 L 42 42 M 50 50 L 40 45 M 50 55 L 38 48 M 50 60 L 35 50 M 50 20 L 65 30 M 50 25 L 62 32 M 50 30 L 60 35 M 50 35 L 58 38 M 50 40 L 57 41 M 50 45 L 58 42 M 50 50 L 60 45 M 50 55 L 62 48 M 50 60 L 65 50"
              stroke={theme === 'dark' ? '#06B6D4' : '#D97706'}
              strokeWidth="0.5"
              fill="none"
              opacity="0.3"
            />
            <path
              d="M 150 120 Q 155 140, 150 160 Q 145 140, 150 120 M 150 120 L 135 130 M 150 125 L 138 132 M 150 130 L 140 135 M 150 135 L 142 138 M 150 140 L 143 141 M 150 145 L 142 142 M 150 150 L 140 145 M 150 155 L 138 148 M 150 160 L 135 150 M 150 120 L 165 130 M 150 125 L 162 132 M 150 130 L 160 135 M 150 135 L 158 138 M 150 140 L 157 141 M 150 145 L 158 142 M 150 150 L 160 145 M 150 155 L 162 148 M 150 160 L 165 150"
              stroke={theme === 'dark' ? '#06B6D4' : '#D97706'}
              strokeWidth="0.5"
              fill="none"
              opacity="0.3"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#featherPattern)" />
      </svg>
    </div>
  );
}
