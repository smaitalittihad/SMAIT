import React, { useId, useRef, useState } from 'react';
import { compressProfilePhoto, hasUploadedPhoto } from '../../utils/imageUtils';
import { Upload, Trash2, Loader2, AlertCircle } from 'lucide-react';

interface ProfilePhotoControlProps {
  photoUrl?: string;
  alt: string;
  onChangePhoto: (nextPhotoUrl: string) => Promise<void> | void;
  disabled?: boolean;
  compact?: boolean;
  helperText?: string;
}

export function ProfilePhotoControl({
  photoUrl,
  alt,
  onChangePhoto,
  disabled = false,
  compact = false,
  helperText,
}: ProfilePhotoControlProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasPhoto = hasUploadedPhoto(photoUrl);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const compressedDataUrl = await compressProfilePhoto(file, 280, 0.72);
      await onChangePhoto(compressedDataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses foto.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemove = async () => {
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      await onChangePhoto('');
    } catch {
      setErrorMsg('Gagal menghapus foto profil.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3.5">
        {/* Photo frame: strictly empty when not uploaded */}
        <div
          className={`${
            compact ? 'w-14 h-14 rounded-xl' : 'w-20 h-20 rounded-2xl'
          } overflow-hidden shrink-0 ${
            hasPhoto
              ? 'border border-slate-200 bg-white shadow-2xs'
              : 'border-2 border-dashed border-slate-300 bg-slate-50'
          }`}
          aria-label={hasPhoto ? alt : 'Foto belum diunggah'}
        >
          {hasPhoto ? (
            <img src={photoUrl} alt={alt} className="w-full h-full object-cover" />
          ) : null}
        </div>

        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept="image/*"
              disabled={disabled || isProcessing}
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={disabled || isProcessing}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold shadow-2xs cursor-pointer transition"
            >
              {isProcessing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{hasPhoto ? 'Ganti Foto' : 'Upload Foto'}</span>
            </button>

            {hasPhoto && (
              <button
                type="button"
                disabled={disabled || isProcessing}
                onClick={handleRemove}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Foto</span>
              </button>
            )}
          </div>

          {helperText && (
            <p className="text-[11px] text-slate-500 leading-snug">{helperText}</p>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
