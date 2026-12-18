import React, { useRef, useState } from 'react';

interface EmployeePhotoCardProps {
  displayName: string;
  companyId?: string;
  refLabel: string;
  disabled: boolean;
  photoUrl: string | undefined;
  onUploadPhoto: (file: File) => Promise<void>;
  onRemovePhoto: () => Promise<void>;
}

export const EmployeePhotoCard: React.FC<EmployeePhotoCardProps> = ({
  displayName,
  companyId,
  refLabel,
  disabled,
  photoUrl,
  onUploadPhoto,
  onRemovePhoto
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;
    setIsUploading(true);
    try {
      await onUploadPhoto(file);
    } catch {
      // Status message is reported by parent handler
    } finally {
      setIsUploading(false);
    }
  };

  const initials = displayName
    ? displayName
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase()
    : 'NEW';

  return (
    <>
      <div className="bevel-out-thin p-1 flex items-center gap-1.5 bg-[#d4d0c8]">
        <button
          type="button"
          onClick={() => (photoUrl ? setPreviewOpen(true) : fileInputRef.current?.click())}
          disabled={disabled}
          title={photoUrl ? 'Click to view photo' : 'Click to add employee photo'}
          className="bevel-in w-10 h-10 bg-white flex items-center justify-center overflow-hidden shrink-0 cursor-pointer"
        >
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={displayName ? `${displayName} photo` : 'Employee photo'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-[10.5px] font-bold text-[#404040] leading-tight text-center">
              {initials}
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-[10.5px] font-bold text-black truncate">
            {displayName ? `Photo: ${displayName}` : 'New Employee Photo'}
            {companyId ? ` (${companyId})` : ''}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={disabled || isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="win-mini-btn px-2 text-[11px] font-bold whitespace-nowrap"
            >
              {isUploading ? 'Saving...' : photoUrl ? 'Change Photo' : '+ Add Photo'}
            </button>
            {photoUrl && (
              <button
                type="button"
                onClick={() => void onRemovePhoto()}
                title="Remove employee photo"
                className="win-mini-btn px-2 text-[11px] text-[#660000] whitespace-nowrap"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {previewOpen && photoUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="bevel-out w-full max-w-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="saral-titlebar">
              <span className="truncate">
                {displayName || 'Employee'} {companyId ? `(${companyId})` : `(${refLabel})`}
              </span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="win-mini-btn text-black w-5 h-4"
              >
                ✕
              </button>
            </div>
            <div className="p-2 bg-[#d4d0c8]">
              <div className="bevel-in bg-white p-1">
                <img
                  src={photoUrl}
                  alt={displayName || 'Employee'}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-72 object-contain"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
