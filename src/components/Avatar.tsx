import React from 'react';

export type AvatarProps = React.ImgHTMLAttributes<HTMLImageElement>;

/**
 * Shared avatar image primitive that defaults to lazy loading and async
 * decoding while allowing callers to override attributes (e.g. loading="eager"
 * on hero profile headers).
 */
export const Avatar = React.forwardRef<HTMLImageElement, AvatarProps>(
  ({ loading = 'lazy', decoding = 'async', alt = '', ...props }, ref) => (
    <img
      ref={ref}
      alt={alt}
      loading={loading}
      decoding={decoding}
      {...props}
    />
  ),
);
Avatar.displayName = 'Avatar';
