package com.courseconnect.researchboard.listing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.courseconnect.researchboard.IntegrationTest;

/** The optional thumbnail on a listing, tested only through the API. */
class ListingImageApiTests extends IntegrationTest {

	private static final byte[] RED = TestImages.picture("jpg", 320, 140, Color.RED);
	private static final byte[] BLUE = TestImages.picture("jpg", 320, 140, Color.BLUE);

	@Test
	void anImageOpensOnlyForSignedInUsers() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);
		String image = upload(owner, listing, RED);

		getAs(student(), imagePath(image))
			.andExpect(status().isOk())
			.andExpect(content().contentType(MediaType.IMAGE_JPEG))
			// The browser may keep a copy, but shared caches may not.
			.andExpect(header().string("Cache-Control", containsString("private")));

		getAs(null, imagePath(image)).andExpect(status().isUnauthorized());
		mvc.perform(get(imagePath(image)).header("Authorization", "Bearer not-a-real-token"))
			.andExpect(status().isUnauthorized());
	}

	@Test
	void onlyPeopleWhoCanEditTheListingCanChangeItsImage() throws Exception {
		TestUser owner = faculty();
		TestUser coFaculty = faculty();
		TestUser admin = admin();
		String listing = createListing(owner, listingJson("Shared lab", List.of("Senior"), List.of("Fall 2027"),
				LocalDate.now().plusDays(10), List.of(coFaculty.email())));
		upload(owner, listing, RED);
		upload(admin, listing, RED);
		String image = upload(coFaculty, listing, BLUE);

		for (TestUser outsider : List.of(student(), faculty())) {
			putImage(outsider, listing, RED).andExpect(status().isForbidden());
			deleteAs(outsider, listingPath(listing) + "/image").andExpect(status().isForbidden());
		}
		putImage(null, listing, RED).andExpect(status().isUnauthorized());
		deleteAs(null, listingPath(listing) + "/image").andExpect(status().isUnauthorized());

		assertThat(imageId(owner, listing)).as("refused changes leave the image alone").isEqualTo(image);
		TestImages.assertColorAt(TestImages.decode(download(image)), 0.5, 0.5, Color.BLUE);

		deleteAs(coFaculty, listingPath(listing) + "/image").andExpect(status().is2xxSuccessful());
		assertThat(imageId(owner, listing)).isNull();
	}

	@Test
	void editingTheTextKeepsTheImage() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);
		String image = upload(owner, listing, RED);

		putAs(owner, listingPath(listing), listingJson("New title"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.title").value("New title"))
			.andExpect(jsonPath("$.imageId").value(image));

		assertThat(imageId(owner, listing)).isEqualTo(image);
		getAs(owner, "/api/v1/listings?mine=true").andExpect(jsonPath("$.items[0].imageId").value(image));
		download(image);
	}

	/**
	 * One person keeps saving text while another uploads. An edit that read the
	 * listing just before the upload must not put the old image back. Whether
	 * they collide is down to timing, so this repeats; correct code never fails it.
	 */
	@Test
	void editingTheTextDuringAnUploadKeepsTheNewImage() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);
		String previous = upload(owner, listing, RED);

		for (int round = 1; round <= 20; round++) {
			CompletableFuture<Integer> upload = CompletableFuture.supplyAsync(() -> statusOfUpload(owner, listing, BLUE));
			do {
				putAs(owner, listingPath(listing), listingJson("Round " + round)).andExpect(status().isOk());
			}
			while (!upload.isDone());
			assertThat(upload.get()).isBetween(200, 299);

			String current = imageId(owner, listing);
			assertThat(current).as("round %d: the new image is still there", round).isNotNull().isNotEqualTo(previous);
			download(current);
			previous = current;
		}
	}

	@Test
	void twoUploadsAtTheSameMomentLeaveOneCompleteImage() throws Exception {
		TestUser owner = faculty();
		TestUser coFaculty = faculty();
		String listing = createListing(owner, listingJson("Shared lab", List.of("Senior"), List.of("Fall 2027"),
				LocalDate.now().plusDays(10), List.of(coFaculty.email())));
		String previous = upload(owner, listing, RED);

		for (int round = 1; round <= 20; round++) {
			List<Integer> statuses = AtTheSameTime.send(() -> putImage(owner, listing, RED),
					() -> putImage(coFaculty, listing, BLUE));
			boolean redSaved = statuses.get(0) < 300;
			boolean blueSaved = statuses.get(1) < 300;
			// Refusing one of them would be fine; crashing would not.
			assertThat(statuses).as("round %d", round).allMatch(status -> status < 500);
			assertThat(redSaved || blueSaved).as("round %d: at least one upload works, %s", round, statuses).isTrue();

			String current = imageId(owner, listing);
			BufferedImage image = TestImages.decode(download(current));
			boolean showsRed = new Color(image.getRGB(5, 5)).getRed() > 128;
			assertThat(showsRed ? redSaved : blueSaved).as("round %d: shows an image that was saved", round).isTrue();
			TestImages.assertColorAt(image, 0.1, 0.1, showsRed ? Color.RED : Color.BLUE);
			TestImages.assertColorAt(image, 0.9, 0.9, showsRed ? Color.RED : Color.BLUE);
			getAs(owner, imagePath(previous)).andExpect(status().isNotFound());
			previous = current;
		}
	}

	@Test
	void replacedRemovedAndDeletedImagesAreGone() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);

		String first = upload(owner, listing, RED);
		String second = upload(owner, listing, BLUE);
		assertThat(second).isNotEqualTo(first);
		getAs(owner, imagePath(first)).andExpect(status().isNotFound());
		TestImages.assertColorAt(TestImages.decode(download(second)), 0.5, 0.5, Color.BLUE);

		deleteAs(owner, listingPath(listing) + "/image").andExpect(status().is2xxSuccessful());
		assertThat(imageId(owner, listing)).isNull();
		getAs(owner, imagePath(second)).andExpect(status().isNotFound());
		deleteAs(owner, listingPath(listing) + "/image").andExpect(status().is2xxSuccessful()); // nothing left to remove

		String third = upload(owner, listing, RED);
		deleteAs(owner, listingPath(listing)).andExpect(status().isNoContent());
		getAs(owner, imagePath(third)).andExpect(status().isNotFound());
	}

	@Test
	void phonePhotosAreTurnedUprightAndLoseTheirLocation() throws Exception {
		// Orientation tag -> where the red top-left quarter belongs once the photo is upright.
		Map<Integer, double[]> redQuarter = Map.of(
				3, new double[] { 0.75, 0.75 },
				6, new double[] { 0.75, 0.25 },
				8, new double[] { 0.25, 0.75 });
		TestUser owner = faculty();
		String listing = createListing(owner);

		for (int orientation : new int[] { 3, 6, 8 }) {
			byte[] photo = TestImages.phonePhoto(orientation);
			assertThat(TestImages.orientation(photo)).isEqualTo(orientation);
			assertThat(TestImages.gpsLatitude(photo)).isEqualTo(29);

			byte[] served = download(upload(owner, listing, photo));

			assertThat(TestImages.hasExif(served)).as("the served file still has photo metadata").isFalse();
			BufferedImage image = TestImages.decode(served);
			assertThat(image.getHeight() > image.getWidth()).as("orientation %d: is portrait", orientation)
				.isEqualTo(orientation != 3);
			double[] red = redQuarter.get(orientation);
			TestImages.assertColorAt(image, red[0], red[1], Color.RED);
			TestImages.assertColorAt(image, 1 - red[0], red[1], Color.BLUE);
			TestImages.assertColorAt(image, red[0], 1 - red[1], Color.BLUE);
		}
	}

	@Test
	void filesThatAreNotImagesOrAreTooLargeAreRefused() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);
		// Just under the limit is fine, so the refusals below are about the files.
		String image = upload(owner, listing, TestImages.padJpegTo(RED, 2_000_000));

		Map<String, byte[]> badFiles = new LinkedHashMap<>();
		badFiles.put("empty", new byte[0]);
		badFiles.put("text", "This is not a picture.".getBytes(StandardCharsets.UTF_8));
		badFiles.put("web page", "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8));
		badFiles.put("GIF", TestImages.picture("gif", 320, 140, Color.RED));
		badFiles.put("first 100 bytes of a JPEG", Arrays.copyOf(RED, 100));
		badFiles.put("one byte over 2 MB", TestImages.padJpegTo(RED, 2 * 1024 * 1024 + 1));
		badFiles.put("8.4 megapixels", TestImages.picture("png", 4000, 2100, Color.RED));
		badFiles.put("400 megapixels in a small file", TestImages.hugeButSmallFilePng());

		for (Map.Entry<String, byte[]> bad : badFiles.entrySet()) {
			// All are sent as image/jpeg. The plan doesn't say which of these codes each file gets.
			int status = putImage(owner, listing, bad.getValue()).andReturn().getResponse().getStatus();
			assertThat(status).as(bad.getKey()).isIn(400, 413, 415, 422);
			assertThat(imageId(owner, listing)).as("image after sending: " + bad.getKey()).isEqualTo(image);
		}
		TestImages.assertColorAt(TestImages.decode(download(image)), 0.5, 0.5, Color.RED);
	}

	@Test
	void bigTransparentPngsBecomeSmallJpegsOnWhite() throws Exception {
		TestUser owner = faculty();
		String listing = createListing(owner);
		byte[] png = TestImages.halfTransparentPng(4000, 2000); // exactly 8 megapixels

		putImage(owner, listing, png, MediaType.IMAGE_PNG).andExpect(status().is2xxSuccessful());

		BufferedImage image = TestImages.decode(download(imageId(owner, listing)));
		assertThat(image.getWidth()).isEqualTo(1280);
		assertThat(image.getHeight()).isEqualTo(640);
		TestImages.assertColorAt(image, 0.25, 0.5, Color.WHITE);
		TestImages.assertColorAt(image, 0.75, 0.5, Color.BLUE);
	}

	// ---------------------------------------------------------------- helpers

	private static String listingPath(String id) {
		return "/api/v1/listings/" + id;
	}

	private static String imagePath(String imageId) {
		return "/api/v1/listing-images/" + imageId;
	}

	private ResultActions putImage(TestUser as, String listing, byte[] file, MediaType type) throws Exception {
		return call(put(listingPath(listing) + "/image").contentType(type).content(file), as);
	}

	private ResultActions putImage(TestUser as, String listing, byte[] file) throws Exception {
		return putImage(as, listing, file, MediaType.IMAGE_JPEG);
	}

	/** Uploads, checks that it worked, and returns the listing's new image id. */
	private String upload(TestUser as, String listing, byte[] file) throws Exception {
		putImage(as, listing, file).andExpect(status().is2xxSuccessful());
		String id = imageId(as, listing);
		assertThat(id).as("the listing's imageId after an upload").isNotNull();
		download(id);
		return id;
	}

	private int statusOfUpload(TestUser as, String listing, byte[] file) {
		try {
			return putImage(as, listing, file).andReturn().getResponse().getStatus();
		}
		catch (Exception ex) {
			throw new IllegalStateException(ex);
		}
	}

	private String imageId(TestUser as, String listing) throws Exception {
		return json(getAs(as, listingPath(listing)).andExpect(status().isOk()), "$.imageId");
	}

	/** Fetches an image as an unrelated student, who is allowed to see it. */
	private byte[] download(String imageId) throws Exception {
		return getAs(student(), imagePath(imageId)).andExpect(status().isOk())
			.andReturn().getResponse().getContentAsByteArray();
	}
}
