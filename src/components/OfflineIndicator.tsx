import React, { useEffect, useState } from 'react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface OfflineIndicatorProps {
  pendingSyncCount?: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ pendingSyncCount = 0 }) => {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingSyncCount === 0) return null;

  return (
    <div className="fixed bottom-12 left-3 z-50 bevel-out-thin bg-[#ffffe1] px-2.5 py-1 text-[11px] font-bold text-[#660000] shadow-md flex items-center gap-2">
      <span
        className={`inline-block w-2 h-2 rounded-full ${
          !isOnline ? 'bg-[#cc0000] animate-pulse' : 'bg-[#006600]'
        }`}
      />
      {!isOnline ? (
        <span>
          Offline Mode — Saved locally
          {pendingSyncCount > 0 ? ` (${pendingSyncCount} pending sync)` : ''}
        </span>
      ) : (
        <span className="text-[#004d00]">
          Syncing {pendingSyncCount} offline change{pendingSyncCount === 1 ? '' : 's'} to MongoDB...
        </span>
      )}
    </div>
  );
};
