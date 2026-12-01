import React, { useEffect, useState } from 'react';

interface PostImageProps {
  src: string;
  alt: string;
  className?: string;
  imageClassName?: string;
  fallbackSrc?: string;
  watermark?: boolean;
  loading?: React.ImgHTMLAttributes<HTMLImageElement>['loading'];
  decoding?: React.ImgHTMLAttributes<HTMLImageElement>['decoding'];
  fetchPriority?: React.ImgHTMLAttributes<HTMLImageElement>['fetchPriority'];
  referrerPolicy?: React.ImgHTMLAttributes<HTMLImageElement>['referrerPolicy'];
  onError?: React.ReactEventHandler<HTMLImageElement>;
  draggable?: boolean;
  onClick?: React.MouseEventHandler<HTMLImageElement>;
  onContextMenu?: React.MouseEventHandler<HTMLImageElement>;
  fit?: 'contain' | 'cover' | 'natural';
}

export const PostImage: React.FC<PostImageProps> = ({
  src,
  alt,
  className = '',
  imageClassName = '',
  fallbackSrc,
  watermark = true,
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
  referrerPolicy,
  onError,
  draggable,
  onClick,
  onContextMenu,
  fit = 'contain',
}) => (
  <PostImageContent
    src={src}
    alt={alt}
    className={className}
    imageClassName={imageClassName}
    fallbackSrc={fallbackSrc}
    watermark={watermark}
    loading={loading}
    decoding={decoding}
    fetchPriority={fetchPriority}
    referrerPolicy={referrerPolicy}
    onError={onError}
    draggable={draggable}
    onClick={onClick}
    onContextMenu={onContextMenu}
    fit={fit}
  />
);

const PostImageContent: React.FC<PostImageProps> = ({
  src,
  alt,
  className = '',
  imageClassName = '',
  fallbackSrc,
  watermark = true,
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
  referrerPolicy,
  onError,
  draggable,
  onClick,
  onContextMenu,
  fit = 'contain',
}) => {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [isUnavailable, setIsUnavailable] = useState(false);
  const displaySource = failedSource === src && fallbackSrc && fallbackSrc !== src
    ? fallbackSrc
    : isUnavailable ? '' : src;

  useEffect(() => {
    setFailedSource(null);
    setIsUnavailable(false);
  }, [src, fallbackSrc]);

  return (
    <div data-post-image="true" data-prevent-global-image-viewer={onClick ? 'true' : undefined} className={`relative isolate overflow-hidden bg-transparent ${className}`}>
      {displaySource ? (
        <img
          src={displaySource}
          alt={alt}
          className={`relative z-10 block w-full ${fit === 'natural' ? 'h-auto' : `h-full ${fit === 'cover' ? 'object-cover' : 'object-contain'}`} ${imageClassName}`}
          loading={loading}
          decoding={decoding}
          fetchPriority={fetchPriority}
          referrerPolicy={referrerPolicy}
          onError={event => {
            if (failedSource !== src && fallbackSrc && fallbackSrc !== src) setFailedSource(src);
            else setIsUnavailable(true);
            onError?.(event);
          }}
          draggable={draggable}
          onClick={onClick}
          onContextMenu={onContextMenu}
        />
      ) : (
        <div role="img" aria-label={`Image unavailable: ${alt}`} className={`grid ${fit === 'natural' ? 'aspect-[4/5] min-h-48' : 'h-full'} w-full place-items-center bg-neutral-900/80 text-xs text-neutral-500 ${imageClassName}`}>
          Image unavailable
        </div>
      )}
      {watermark && (
        <img
          src="/logo.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 right-2 z-20 h-8 w-8 rounded-xl border border-white/20 bg-black/60 p-1.5 object-contain shadow-lg shadow-black/40"
          loading="lazy"
          decoding="async"
        />
      )}
    </div>
  );
};
