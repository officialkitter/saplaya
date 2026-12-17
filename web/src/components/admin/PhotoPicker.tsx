'use client';

import { useRef } from 'react';
import { Camera, Images } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/format';

/**
 * Two ways to add a photo from the device: the gallery (photo library or files) and the camera.
 * A file input with `capture` opens only the camera on phones, so the gallery input never has it.
 */
export function PhotoPicker({
  onFile, busy = false, hasPhoto = false, size = 'md', className,
}: {
  onFile: (file: File) => void;
  busy?: boolean;
  hasPhoto?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const take = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (file) onFile(file);
  };
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Button type="button" size={size} variant="soft" icon={<Images size={size === 'sm' ? 14 : 18} />} disabled={busy} onClick={() => gallery.current?.click()}>
        {busy ? 'Adding photo…' : hasPhoto ? 'Change photo' : 'Choose from gallery'}
      </Button>
      <Button type="button" size={size} variant="ghost" icon={<Camera size={size === 'sm' ? 14 : 18} />} disabled={busy} onClick={() => camera.current?.click()}>
        Take photo
      </Button>
      <input ref={gallery} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => take(event.currentTarget)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => take(event.currentTarget)} />
    </div>
  );
}
