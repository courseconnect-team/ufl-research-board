'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import type { ImageChange } from '@/api/types';
import { IMAGE_TYPES, prepareImage } from '@/lib/prepareImage';
import { brand } from '@/theme/theme';
import ListingImage from './ListingImage';

const KEEP: ImageChange = { kind: 'keep' };

/** The image picked in the listing form. Nothing is sent until the form is saved. */
export function useImageChoice() {
  const [storedId, setStoredId] = useState<string | null>(null);
  const [change, setChange] = useState<ImageChange>(KEEP);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  // A failed upload may still have reached the API, so removing it has to ask the API too.
  const maybeStored = useRef(false);
  // Only the latest action counts: a slow file must not land after a later choice or in a reopened form.
  const latest = useRef(0);

  const start = (isPreparing: boolean) => {
    setPreparing(isPreparing);
    setError('');
    return ++latest.current;
  };

  return {
    storedId,
    change,
    preparing,
    error,
    /** Forgets any choice. Call when the form opens or closes. */
    reset: (imageId: string | null) => {
      start(false);
      setStoredId(imageId);
      setChange(KEEP);
      maybeStored.current = !!imageId;
    },
    /** An unreadable file leaves the previous choice in place. */
    choose: async (file: File) => {
      const mine = start(true);
      try {
        const blob = await prepareImage(file);
        if (mine === latest.current) setChange({ kind: 'new', blob });
      } catch (err) {
        if (mine === latest.current) setError((err as Error).message);
      } finally {
        if (mine === latest.current) setPreparing(false);
      }
    },
    remove: () => {
      start(false);
      setChange(maybeStored.current ? { kind: 'remove' } : KEEP);
    },
    saveFailed: () => {
      maybeStored.current = true;
    },
  };
}

/** Optional image for a listing: preview, choose, replace and remove. */
export default function ListingImageField({
  image,
  disabled,
}: {
  image: ReturnType<typeof useImageChoice>;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const { change, storedId, preparing, error } = image;
  const hasImage = change.kind === 'new' || (change.kind === 'keep' && !!storedId);

  return (
    <Box role="group" aria-labelledby="listing-image-label">
      <Typography id="listing-image-label" variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
        Image (optional)
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <Box
          sx={{
            position: 'relative',
            width: 224,
            flexShrink: 0,
            aspectRatio: '16 / 7',
            borderRadius: '12px',
            overflow: 'hidden',
            border: `1px solid ${brand.borderStrong}`,
            backgroundColor: brand.tint,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <ImageOutlinedIcon sx={{ fontSize: 32, color: brand.accentText }} />
          {change.kind === 'new' ? (
            <BlobPreview blob={change.blob} />
          ) : change.kind === 'keep' ? (
            <ListingImage imageId={storedId} />
          ) : null}
        </Box>
        <Box>
          <Stack direction="row" spacing={1}>
            <Button
              ref={chooseRef}
              size="small"
              variant="outlined"
              disabled={disabled}
              // Not `disabled` while preparing, because that would drop keyboard focus.
              aria-disabled={preparing || undefined}
              onClick={() => {
                if (!preparing) inputRef.current?.click();
              }}
              sx={{ '&[aria-disabled="true"]': { opacity: 0.5, cursor: 'default' } }}
            >
              {preparing ? 'Preparing…' : hasImage ? 'Replace image' : 'Choose image'}
            </Button>
            {hasImage && (
              <Button
                size="small"
                color="error"
                disabled={disabled}
                onClick={(e) => {
                  // This button is about to disappear, so hand its focus on.
                  if (document.activeElement === e.currentTarget) chooseRef.current?.focus();
                  image.remove();
                }}
              >
                Remove image
              </Button>
            )}
          </Stack>
          <Typography variant="caption" component="p" sx={{ color: brand.muted, mt: 0.75 }}>
            JPEG, PNG or WebP. Cropped to fit the banner on the card.
          </Typography>
        </Box>
      </Stack>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        hidden
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // so choosing the same file again still counts
          if (file) void image.choose(file);
        }}
      />
      {error && (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {error}
        </Alert>
      )}
    </Box>
  );
}

function BlobPreview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  return url ? (
    <Box
      component="img"
      src={url}
      alt="Preview of the chosen image"
      sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
    />
  ) : null;
}
