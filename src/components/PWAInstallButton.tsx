import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install Advance Tracker as an offline desktop / mobile app"
        className={
          compact
            ? 'win-mini-btn px-2 h-4 text-[10px] text-[#004d00] gap-1'
            : 'win-mini-btn px-2.5 text-[11px] text-[#0a246a] gap-1'
        }
      >
        <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.2"
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
        <span>{isInstallable ? 'Install Offline App' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3"
          onClick={() => setShowGuide(false)}
        >
          <div className="bevel-out w-full max-w-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="saral-titlebar">
              <span>Install Advance Tracker Offline</span>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="win-mini-btn text-black w-5 h-4"
              >
                ✕
              </button>
            </div>
            <div className="p-3 bg-[#d4d0c8] space-y-2.5 text-[12px] text-black">
              {isIOS ? (
                <div className="bevel-in bg-white p-2.5 space-y-1.5 leading-relaxed">
                  <div className="font-bold text-[#0a246a]">Install on iPhone / iPad (Safari):</div>
                  <div>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</div>
                  <div>2. Scroll down and tap <strong>Add to Home Screen</strong>.</div>
                  <div>3. Open <strong>AdvTracker</strong> from your Home Screen anytime, even offline.</div>
                </div>
              ) : (
                <div className="bevel-in bg-white p-2.5 space-y-1.5 leading-relaxed">
                  <div className="font-bold text-[#0a246a]">Install as Desktop / Android Software:</div>
                  <div>
                    1. Open your deployed <strong>Vercel URL</strong> directly in{' '}
                    <strong>Chrome</strong> or <strong>Edge</strong> (not inside an iframe preview).
                  </div>
                  <div>
                    2. Click the <strong>Install icon</strong> in the right side of the browser
                    address bar (or <strong>Menu → Apps / Cast, save, and share → Install Advance Tracker</strong>).
                  </div>
                  <div>
                    3. A desktop shortcut &amp; Start Menu icon will be created, and your ledger will
                    work offline with automatic MongoDB sync when back online.
                  </div>
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="glossy-cyan-btn px-4"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
