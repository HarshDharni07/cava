import { useTheme } from '../context/ThemeContext';
import ravenVideo from '../../assets/raven_logo.mp4';

export default function RavenLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'full' }) {
  const { theme } = useTheme();

  const sizes = {
    sm: 'w-8 h-8',
    md: 'w-[52px] h-[52px]', // ~52px requested
    lg: 'w-16 h-16',
    full: 'w-full aspect-video'
  };

  return (
    <div 
      className={`
        ${sizes[size]} 
        ${size === 'full' ? 'rounded-none border-x-0 border-t-0' : 'rounded-xl border'} 
        overflow-hidden 
        flex items-center justify-center 
        transition-all duration-300 ease-out
        hover:scale-105 
        bg-black
        ${theme === 'dark'
          ? 'shadow-[0_0_15px_rgba(6,182,212,0.25)] hover:shadow-[0_0_20px_rgba(6,182,212,0.4)] border-cyan-500/20'
          : 'shadow-[0_0_15px_rgba(217,119,6,0.25)] hover:shadow-[0_0_20px_rgba(217,119,6,0.4)] border-amber-500/20'
        }
      `}
    >
      <video 
        src={ravenVideo}
        autoPlay
        loop
        muted
        playsInline
        controls={false}
        className="w-full h-full object-cover contrast-110 saturate-110"
      />
    </div>
  );
}
