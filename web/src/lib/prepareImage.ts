const MAX_SIDE = 1280;
const MAX_BYTES = 2_000_000;

/** What the picker offers, and what this accepts. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Turns a chosen file into an upright JPEG small enough to upload, with white
 * behind any transparency. Throws an Error whose message can be shown as is.
 */
export async function prepareImage(file: File): Promise<Blob> {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new Error("That file type isn't supported. Choose a JPEG, PNG or WebP image.");
  }

  const url = URL.createObjectURL(file);
  try {
    // An <img> applies the rotation a phone stores beside the photo, and drawImage keeps it.
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("That image couldn't be read. Choose a different JPEG, PNG or WebP image.");
    }

    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error("That image couldn't be prepared. Please try again.");
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.85, 0.7, 0.5]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size < MAX_BYTES) return blob;
    }
    throw new Error("That image couldn't be made small enough. Choose a different one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
