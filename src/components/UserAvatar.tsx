import React, { useEffect, useState } from 'react';
import { isSafeAvatarUrl } from '../utils/avatarImage';

interface UserAvatarProps {
  src?: string | null;
  initials?: string;
  alt?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-9 w-9 text-[12px]',
  lg: 'h-12 w-12 text-[14px]',
  xl: 'h-16 w-16 text-[18px]',
};

export function UserAvatar({
  src,
  initials = 'S',
  alt = 'User profile picture',
  size = 'md',
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImage = Boolean(src && isSafeAvatarUrl(src) && !imgFailed);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#147D73]/12 font-semibold text-[#147D73] ${SIZE_CLASSES[size]} ${className}`}
    >
      {showImage ? (
        <img
          src={src ?? ''}
          alt={alt}
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span>{initials.slice(0, 2).toUpperCase() || 'S'}</span>
      )}
    </span>
  );
}
