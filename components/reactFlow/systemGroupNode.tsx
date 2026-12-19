import { memo } from 'react';
import { useTheme } from 'next-themes';

type SystemGroupNodeData = {
  label?: string;
  lockedBy?: string;
  lockedby?: string;
  [key: string]: unknown;
};

type SystemGroupNodeProps = {
  data: SystemGroupNodeData;
};

function SystemGroupNodeInner({ data }: SystemGroupNodeProps) {
  const themeColors = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];
  const { theme } = useTheme();
  const isDark = theme !== 'light';
  
  const isLocked = data.lockedBy !== undefined || data.lockedby !== undefined
  const colorIndex = (data.label?.length || 0) % themeColors.length;
  const themeColor = themeColors[colorIndex];

  return (
    
    <div 
      className="w-full h-full border-[3px] border-dashed rounded-3xl relative animate-fade-in"
      style={{ 
        backgroundColor: `${themeColor}05`, 
        borderColor: `${themeColor}65`,
        boxShadow: `inset 0 0 40px ${themeColor}08`
      }}
    >
      {/* Top accent line */}
      <div 
        className="absolute top-0 left-8 right-8 h-[3px] rounded-b-full"
        style={{ backgroundColor: `${themeColor}50` }}
      />

      {isLocked && (
        <div className="absolute -top-4 -right-4 flex items-center gap-1.5 bg-rose-500 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-full shadow-md z-50">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0110 0v4"></path>
          </svg>
          {data.lockedBy || data.lockedby}
        </div>
      )}
      {/* group-drag-handle: Only this label can be used to drag the group */}
      <div 
        className="group-drag-handle absolute -top-5 left-9 flex items-center gap-3 px-5 py-2.5 rounded-xl text-lg font-extrabold tracking-widest uppercase shadow-xl border-2 cursor-grab active:cursor-grabbing"
        style={{ 
          backgroundColor: isDark ? '#000000' : '#ffffff', 
          color: themeColor, 
          borderColor: `${themeColor}75`,
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: themeColor }}>
          <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
        </svg>
        {data.label}
      </div>

      {/* Bottom subtle label */}
      <div 
        className="absolute -bottom-4 right-10 px-4 py-1 rounded-lg text-[12px] font-bold tracking-widest uppercase"
        style={{ 
          backgroundColor: isDark ? '#000000' : '#ffffff', 
          color: `${themeColor}90`,
          border: `1px solid ${themeColor}55`,
        }}
      >
        Phase
      </div>
    </div>
  );
}

export const SystemGroupNode = memo(SystemGroupNodeInner);
SystemGroupNode.displayName = "SystemGroupNode";