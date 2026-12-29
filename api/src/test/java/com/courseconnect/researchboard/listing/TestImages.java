package com.courseconnect.researchboard.listing;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

import javax.imageio.ImageIO;

/** Pictures drawn in code for the image tests, so the repo holds no real photos. */
final class TestImages {

	private static final byte[] EXIF_HEADER = "Exif\0\0".getBytes(StandardCharsets.US_ASCII);

	private TestImages() {
	}

	/** A plain picture in one color. Format is "jpg", "png" or "gif". */
	static byte[] picture(String format, int width, int height, Color color) {
		BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		fill(image, color, 0, 0, width, height);
		return encode(image, format);
	}

	/** A PNG whose left half is see-through and whose right half is blue. */
	static byte[] halfTransparentPng(int width, int height) {
		BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
		fill(image, Color.BLUE, width / 2, 0, width / 2, height);
		return encode(image, "png");
	}

	/** A small file that takes a lot of memory once decoded: black and white, so it compresses well. */
	static byte[] hugeButSmallFilePng() {
		return encode(new BufferedImage(20_000, 20_000, BufferedImage.TYPE_BYTE_BINARY), "png");
	}

	/**
	 * A 400x200 photo as a phone saves it: blue with a red top-left quarter, a
	 * tag saying how to turn it for viewing, and the GPS position it was taken at.
	 */
	static byte[] phonePhoto(int orientation) {
		BufferedImage image = new BufferedImage(400, 200, BufferedImage.TYPE_INT_RGB);
		fill(image, Color.BLUE, 0, 0, 400, 200);
		fill(image, Color.RED, 0, 0, 200, 100);

		ByteBuffer exif = ByteBuffer.allocate(146);
		exif.put(EXIF_HEADER);
		exif.put("MM".getBytes(StandardCharsets.US_ASCII)).putShort((short) 42).putInt(8);
		// Main directory: orientation, then where the GPS directory starts.
		exif.putShort((short) 2);
		exif.putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0);
		exif.putShort((short) 0x8825).putShort((short) 4).putInt(1).putInt(38);
		exif.putInt(0);
		// GPS directory: 29° 38' 42" N, 82° 20' 24" W.
		exif.putShort((short) 4);
		exif.putShort((short) 1).putShort((short) 2).putInt(2).put(new byte[] { 'N', 0, 0, 0 });
		exif.putShort((short) 2).putShort((short) 5).putInt(3).putInt(92);
		exif.putShort((short) 3).putShort((short) 2).putInt(2).put(new byte[] { 'W', 0, 0, 0 });
		exif.putShort((short) 4).putShort((short) 5).putInt(3).putInt(116);
		exif.putInt(0);
		for (int part : new int[] { 29, 38, 42, 82, 20, 24 }) {
			exif.putInt(part).putInt(1);
		}
		return insertAfterStart(encode(image, "jpg"), segment(0xE1, exif.array()));
	}

	/** Makes a JPEG exactly this many bytes long by adding comments, which leaves it valid. */
	static byte[] padJpegTo(byte[] jpeg, int size) {
		ByteArrayOutputStream comments = new ByteArrayOutputStream();
		int left = size - jpeg.length;
		while (left > 0) {
			int next = Math.min(left, 60_000);
			if (left - next > 0 && left - next < 4) {
				next -= 4; // a segment needs at least 4 bytes
			}
			comments.writeBytes(segment(0xFE, new byte[next - 4]));
			left -= next;
		}
		return insertAfterStart(jpeg, comments.toByteArray());
	}

	static BufferedImage decode(byte[] file) throws IOException {
		BufferedImage image = ImageIO.read(new ByteArrayInputStream(file));
		assertThat(image).as("the file should be a readable image").isNotNull();
		return image;
	}

	/** Checks the color at a point given as fractions of the width and height. JPEG shifts colors a little. */
	static void assertColorAt(BufferedImage image, double x, double y, Color expected) {
		Color actual = new Color(image.getRGB((int) (image.getWidth() * x), (int) (image.getHeight() * y)));
		int difference = Math.max(Math.abs(actual.getRed() - expected.getRed()), Math.max(
				Math.abs(actual.getGreen() - expected.getGreen()), Math.abs(actual.getBlue() - expected.getBlue())));
		assertThat(difference).as("color at %s, %s: expected %s but was %s", x, y, expected, actual).isLessThan(50);
	}

	static boolean hasExif(byte[] file) {
		return exifStart(file) >= 0;
	}

	/** The orientation tag of a file made by phonePhoto, read back from its bytes. */
	static int orientation(byte[] file) {
		return directoryEntry(file, 8, 0x0112).getShort(8);
	}

	/** The whole degrees of latitude of a file made by phonePhoto, read back from its bytes. */
	static int gpsLatitude(byte[] file) {
		int gpsDirectory = directoryEntry(file, 8, 0x8825).getInt(8);
		int latitude = directoryEntry(file, gpsDirectory, 2).getInt(8);
		return tiff(file).getInt(latitude);
	}

	private static ByteBuffer directoryEntry(byte[] file, int directory, int tag) {
		ByteBuffer tiff = tiff(file);
		for (int i = 0; i < tiff.getShort(directory); i++) {
			int entry = directory + 2 + 12 * i;
			if (tiff.getShort(entry) == (short) tag) {
				return tiff.slice(entry, 12);
			}
		}
		throw new AssertionError("No tag " + Integer.toHexString(tag));
	}

	private static ByteBuffer tiff(byte[] file) {
		int start = exifStart(file) + EXIF_HEADER.length;
		return ByteBuffer.wrap(file, start, file.length - start).slice();
	}

	private static int exifStart(byte[] file) {
		for (int i = 0; i <= file.length - EXIF_HEADER.length; i++) {
			if (Arrays.equals(file, i, i + EXIF_HEADER.length, EXIF_HEADER, 0, EXIF_HEADER.length)) {
				return i;
			}
		}
		return -1;
	}

	private static byte[] segment(int marker, byte[] content) {
		return ByteBuffer.allocate(content.length + 4)
			.put((byte) 0xFF).put((byte) marker).putShort((short) (content.length + 2)).put(content)
			.array();
	}

	/** Every JPEG starts with a two-byte marker; extra segments can follow it. */
	private static byte[] insertAfterStart(byte[] jpeg, byte[] extra) {
		return ByteBuffer.allocate(jpeg.length + extra.length)
			.put(jpeg, 0, 2).put(extra).put(jpeg, 2, jpeg.length - 2)
			.array();
	}

	private static void fill(BufferedImage image, Color color, int x, int y, int width, int height) {
		Graphics2D g = image.createGraphics();
		g.setColor(color);
		g.fillRect(x, y, width, height);
		g.dispose();
	}

	private static byte[] encode(BufferedImage image, String format) {
		try {
			ByteArrayOutputStream out = new ByteArrayOutputStream();
			assertThat(ImageIO.write(image, format, out)).as("can write " + format).isTrue();
			return out.toByteArray();
		}
		catch (IOException ex) {
			throw new IllegalStateException(ex);
		}
	}
}
