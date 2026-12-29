'use client';

import { useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { fetchListingImage } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';

/**
 * A listing's image, filling its parent, which must be positioned. Shows
 * nothing without an image, while it loads or if it fails, so whatever the
 * parent draws behind it stays visible.
 */
export default function ListingImage({ imageId }: { imageId: string | null | undefined }) {
  const uid = useAuth().user?.uid;
  // The key starts over for a different image or user, so an old picture is never shown for a new one.
  return imageId && uid ? <LoadedImage key={`${uid}/${imageId}`} imageId={imageId} /> : null;
}

function LoadedImage({ imageId }: { imageId: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!boxRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: '300px' }
    );
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    fetchListingImage(imageId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        // The image is decoration: without it, the parent's own background shows.
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [near, imageId]);

  return (
    <Box ref={boxRef} sx={{ position: 'absolute', inset: 0 }}>
      {url && (
        <Box
          component="img"
          src={url}
          alt="" // the listing's title is beside it
          onError={() => setUrl(null)}
          sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
        />
      )}
    </Box>
  );
}
