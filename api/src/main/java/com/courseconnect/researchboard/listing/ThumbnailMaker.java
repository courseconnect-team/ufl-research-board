package com.courseconnect.researchboard.listing;

import java.awt.color.ColorSpace;
import java.awt.image.BufferedImage;
import java.awt.image.ComponentColorModel;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import com.courseconnect.researchboard.common.ApiException;

/**
 * Turns an uploaded JPEG or PNG into the JPEG that is stored: upright, on
 * white, at most 1280 pixels on the longest side, and without metadata such as
 * the GPS position. Uploads are untrusted, and production has little memory, so
 * sizes are checked before decoding and only one image is decoded at a time.
 */
@Component
class ThumbnailMaker {

	static final int MAX_PIXELS = 8_000_000;
	static final int MAX_SIDE = 1280;

	private static final float JPEG_QUALITY = 0.85f;

	/** Real progressive JPEGs have about 10 scans. Thousands of tiny ones could keep the decoder busy for hours. */
	private static final int MAX_JPEG_SCANS = 200;

	private static final byte[] JPEG_START = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF };
	private static final byte[] PNG_START = { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n' };
	private static final byte[] EXIF_HEADER = "Exif\0\0".getBytes(StandardCharsets.US_ASCII);

	private final Semaphore decoding = new Semaphore(1, true);

	/** Throws an ApiException the user can act on if the file can't be used. */
	byte[] make(byte[] file) {
		if (file.length == 0) {
			throw invalid();
		}
		boolean jpeg = startsWith(file, JPEG_START);
		if (!jpeg && !startsWith(file, PNG_START)) {
			throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported-image-type",
					"Choose a JPEG or PNG image.");
		}
		if (jpeg && countScans(file) > MAX_JPEG_SCANS) {
			throw invalid();
		}

		waitForTurn();
		try {
			return encode(shrink(decode(file, jpeg ? "jpeg" : "png"), jpeg ? orientation(file) : 1));
		}
		finally {
			decoding.release();
		}
	}

	private void waitForTurn() {
		try {
			if (decoding.tryAcquire(20, TimeUnit.SECONDS)) {
				return;
			}
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
		}
		throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "busy",
				"The server is busy. Try the image again in a minute.");
	}

	private static BufferedImage decode(byte[] file, String format) {
		ImageReader reader = ImageIO.getImageReadersByFormatName(format).next();
		try (var in = new MemoryCacheImageInputStream(new ByteArrayInputStream(file))) {
			reader.setInput(in, true, true);
			if ((long) reader.getWidth(0) * reader.getHeight(0) > MAX_PIXELS) {
				throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "image-too-large",
						"Images can be at most 8 megapixels.");
			}
			BufferedImage image = reader.read(0);
			int colors = image.getColorModel().getColorSpace().getType();
			if (colors != ColorSpace.TYPE_RGB && colors != ColorSpace.TYPE_GRAY) {
				throw invalid(); // CMYK, meant for print: Java gets its colors wrong
			}
			return image;
		}
		catch (ApiException ex) {
			throw ex;
		}
		// The decoders also throw unchecked exceptions for damaged files.
		catch (IOException | RuntimeException ex) {
			throw invalid();
		}
		finally {
			reader.dispose();
		}
	}

	/**
	 * Shrinks to MAX_SIDE (never enlarges), puts transparency on white and turns
	 * the image upright, reading one row at a time so that no second full-size copy
	 * is made. Each new pixel is the average of the area it covers. Done in whole
	 * numbers: an old pixel is newWidth units wide, and a new one is width units.
	 */
	private static BufferedImage shrink(BufferedImage image, int orientation) {
		int width = image.getWidth();
		int height = image.getHeight();
		double scale = Math.min(1, (double) MAX_SIDE / Math.max(width, height));
		int newWidth = Math.max(1, (int) Math.round(width * scale));
		int newHeight = Math.max(1, (int) Math.round(height * scale));
		boolean sideways = orientation >= 5;
		BufferedImage result = new BufferedImage(sideways ? newHeight : newWidth, sideways ? newWidth : newHeight,
				BufferedImage.TYPE_INT_RGB);

		int[] argb = new int[width];
		float[] row = new float[newWidth * 3];
		float[] sums = new float[newWidth * 3];
		for (int y = 0; y < height; y++) {
			readRow(image, y, argb);
			shrinkRow(argb, row, newWidth);

			long start = (long) y * newHeight;
			int newY = (int) (start / height);
			long untilNext = (newY + 1L) * height - start;
			addTo(sums, row, (float) Math.min(newHeight, untilNext) / height);
			if (newHeight >= untilNext) {
				for (int x = 0; x < newWidth; x++) {
					setUpright(result, orientation, x, newY, toRgb(sums, x * 3));
				}
				Arrays.fill(sums, 0);
				addTo(sums, row, (float) (newHeight - untilNext) / height);
			}
		}
		return result;
	}

	private static void readRow(BufferedImage image, int y, int[] argb) {
		int width = argb.length;
		if (!(image.getColorModel() instanceof ComponentColorModel model)
				|| model.getColorSpace().getType() != ColorSpace.TYPE_GRAY) {
			image.getRGB(0, y, width, 1, argb, 0, width);
			return;
		}
		// Java takes gray values to be linear, so getRGB would make gray photos too light.
		Raster raster = image.getRaster();
		int shift = model.getComponentSize(0) - 8;
		for (int x = 0; x < width; x++) {
			int gray = raster.getSample(x, y, 0) >> shift;
			int alpha = model.hasAlpha() ? raster.getSample(x, y, 1) >> shift : 255;
			argb[x] = alpha << 24 | gray << 16 | gray << 8 | gray;
		}
	}

	private static void shrinkRow(int[] argb, float[] row, int newWidth) {
		int width = argb.length;
		Arrays.fill(row, 0);
		for (int x = 0; x < width; x++) {
			int alpha = argb[x] >>> 24;
			long start = (long) x * newWidth;
			int newX = (int) (start / width);
			long untilNext = (newX + 1L) * width - start;
			float here = (float) Math.min(newWidth, untilNext) / width;
			float next = (float) Math.max(0, newWidth - untilNext) / width;
			for (int c = 0; c < 3; c++) {
				int color = argb[x] >> (16 - 8 * c) & 0xFF;
				float onWhite = (color * alpha + 255 * (255 - alpha)) / 255f;
				row[newX * 3 + c] += onWhite * here;
				if (next > 0) {
					row[newX * 3 + 3 + c] += onWhite * next;
				}
			}
		}
	}

	private static void addTo(float[] sums, float[] row, float weight) {
		for (int i = 0; i < sums.length; i++) {
			sums[i] += row[i] * weight;
		}
	}

	private static int toRgb(float[] colors, int at) {
		int rgb = 0;
		for (int c = 0; c < 3; c++) {
			rgb = rgb << 8 | Math.clamp(Math.round(colors[at + c]), 0, 255);
		}
		return rgb;
	}

	/** Puts a pixel where the EXIF orientation (1-8) says it belongs. */
	private static void setUpright(BufferedImage image, int orientation, int x, int y, int rgb) {
		int right = image.getWidth() - 1;
		int bottom = image.getHeight() - 1;
		switch (orientation) {
			case 2 -> image.setRGB(right - x, y, rgb);
			case 3 -> image.setRGB(right - x, bottom - y, rgb);
			case 4 -> image.setRGB(x, bottom - y, rgb);
			case 5 -> image.setRGB(y, x, rgb);
			case 6 -> image.setRGB(right - y, x, rgb);
			case 7 -> image.setRGB(right - y, bottom - x, rgb);
			case 8 -> image.setRGB(y, bottom - x, rgb);
			default -> image.setRGB(x, y, rgb);
		}
	}

	private static byte[] encode(BufferedImage image) {
		ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		try (var out = new MemoryCacheImageOutputStream(bytes)) {
			writer.setOutput(out);
			ImageWriteParam param = writer.getDefaultWriteParam();
			param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
			param.setCompressionQuality(JPEG_QUALITY);
			writer.write(null, new IIOImage(image, null, null), param);
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		finally {
			writer.dispose();
		}
		return bytes.toByteArray();
	}

	// ---------------------------------------------------------------- JPEG structure

	/** In image data 0xFF is never followed by 0xDA, so every match there starts a scan. */
	private static int countScans(byte[] jpeg) {
		int scans = 0;
		for (int i = 0; i < jpeg.length - 1; i++) {
			if (jpeg[i] == (byte) 0xFF && jpeg[i + 1] == (byte) 0xDA) {
				scans++;
			}
		}
		return scans;
	}

	/** The EXIF orientation, 1 to 8, or 1 (upright) if it's missing or unreadable. */
	private static int orientation(byte[] jpeg) {
		ByteBuffer file = ByteBuffer.wrap(jpeg);
		int at = 2;
		// Segments: 0xFF, a marker, then a length that includes its own two bytes. EXIF comes before the first scan.
		while (at + 4 <= jpeg.length && jpeg[at] == (byte) 0xFF && jpeg[at + 1] != (byte) 0xDA) {
			if (jpeg[at + 1] == (byte) 0xFF) {
				at++; // padding
				continue;
			}
			int length = file.getShort(at + 2) & 0xFFFF;
			int end = Math.min(at + 2 + length, jpeg.length);
			int content = at + 4;
			if (jpeg[at + 1] == (byte) 0xE1 && end - content >= EXIF_HEADER.length
					&& Arrays.equals(jpeg, content, content + EXIF_HEADER.length, EXIF_HEADER, 0, EXIF_HEADER.length)) {
				int tiff = content + EXIF_HEADER.length;
				return orientationInTiff(file.slice(tiff, end - tiff));
			}
			at += 2 + length;
		}
		return 1;
	}

	private static int orientationInTiff(ByteBuffer tiff) {
		try {
			tiff.order(tiff.get(0) == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
			int directory = tiff.getInt(4);
			int entries = tiff.getShort(directory) & 0xFFFF;
			for (int i = 0; i < entries; i++) {
				int entry = directory + 2 + 12 * i;
				if (tiff.getShort(entry) == 0x0112) {
					int value = tiff.getShort(entry + 8);
					return value >= 1 && value <= 8 ? value : 1;
				}
			}
		}
		catch (IndexOutOfBoundsException ex) {
			// Damaged EXIF: show the picture as it is.
		}
		return 1;
	}

	private static boolean startsWith(byte[] file, byte[] start) {
		return file.length >= start.length && Arrays.equals(file, 0, start.length, start, 0, start.length);
	}

	private static ApiException invalid() {
		return ApiException.badRequest("invalid-image",
				"That image couldn't be read. Try another file, or save it again as a JPEG or PNG.");
	}
}
