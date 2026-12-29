package com.courseconnect.researchboard.listing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.Color;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.courseconnect.researchboard.IntegrationTest;

/** Two people editing one listing's text: nobody's work is silently overwritten. */
class ListingTextConflictApiTests extends IntegrationTest {

	private static final LocalDate DAY = LocalDate.of(2099, 1, 1);

	/** Everything the two people change. Other fields are the same in every request. */
	private record Text(String title, LocalDate deadline, List<String> terms, List<String> levels, List<String> coFaculty) {
	}

	private TestUser owner;
	private TestUser coFaculty;
	private Text original;
	private String path;

	// Two rival edits. Both add Spring 2028 and Junior, so they also try to store the same new values.
	private Text ownersText;
	private Text coFacultysText;

	@BeforeEach
	void aSharedListing() throws Exception {
		owner = faculty();
		coFaculty = faculty();
		original = new Text("Original", DAY, List.of("Fall 2027"), List.of("Senior"), List.of(coFaculty.email()));
		path = "/api/v1/listings/" + createListing(owner, json(original));
		ownersText = new Text("Owner's", DAY.plusDays(1), List.of("Spring 2028", "Summer 2028"),
				List.of("Junior", "Freshman"), List.of(coFaculty.email(), faculty().email()));
		coFacultysText = new Text("Co-faculty's", DAY.plusDays(2), List.of("Spring 2028", "Fall 2028"),
				List.of("Junior", "Graduate"), List.of(coFaculty.email(), faculty().email()));
	}

	@Test
	void anOutOfDateSaveIsRefusedAndChangesNothing() throws Exception {
		Object version = read().get("version"); // both people open the form now
		save(owner, new Text("Owner's", DAY.plusDays(1), List.of("Spring 2028"), List.of("Junior"),
				List.of(coFaculty.email(), faculty().email())), version).andExpect(status().isOk());
		Map<String, Object> ownersListing = read();

		Text late = new Text("Co-faculty's", DAY.plusDays(2), List.of("Summer 2028"), List.of("Graduate"),
				List.of(coFaculty.email()));
		save(coFaculty, late, version)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("listing-changed"));
		assertThat(read()).as("the listing after the refused save").isEqualTo(ownersListing);

		// Having seen the owner's changes, co-faculty can save.
		save(coFaculty, late, ownersListing.get("version")).andExpect(status().isOk());
		assertShows(read(), late);
	}

	@Test
	void ofTwoSavesAtTheSameMomentOneWinsCompletely() throws Exception {
		for (int round = 1; round <= 20; round++) {
			save(owner, original, read().get("version")).andExpect(status().isOk());
			Object version = read().get("version");

			List<Integer> statuses = AtTheSameTime.send(() -> save(owner, ownersText, version),
					() -> save(coFaculty, coFacultysText, version));

			assertThat(statuses).as("round %d: one save works and one is refused", round)
				.containsExactlyInAnyOrder(200, 409);
			assertShows(read(), statuses.get(0) == 200 ? ownersText : coFacultysText);
		}
	}

	/** Browser tabs opened before the release send no version, so neither save is refused. */
	@Test
	void ofTwoSavesWithoutAVersionTheLastOneWinsCompletely() throws Exception {
		for (int round = 1; round <= 20; round++) {
			putAs(owner, path, json(original)).andExpect(status().isOk());

			List<Integer> statuses = AtTheSameTime.send(() -> putAs(owner, path, json(ownersText)),
					() -> putAs(coFaculty, path, json(coFacultysText)));

			assertThat(statuses).as("round %d: both saves work", round).containsExactly(200, 200);
			Map<String, Object> listing = read();
			assertShows(listing, listing.get("title").equals(ownersText.title()) ? ownersText : coFacultysText);
		}
	}

	@Test
	void imageChangesAndTextEditsNeverConflict() throws Exception {
		Object version = read().get("version");
		assertThat(version).as("the listing's version").isInstanceOf(Number.class);

		putImage(coFaculty, Color.RED).andExpect(status().is2xxSuccessful());
		putImage(coFaculty, Color.BLUE).andExpect(status().is2xxSuccessful());
		deleteAs(coFaculty, path + "/image").andExpect(status().is2xxSuccessful());

		Text edit = new Text("Edited", DAY, List.of("Fall 2027"), List.of("Senior"), List.of(coFaculty.email()));
		save(owner, edit, version).andExpect(status().isOk());
		putImage(coFaculty, Color.RED).andExpect(status().is2xxSuccessful());
		assertShows(read(), edit);
		assertThat(read().get("imageId")).isNotNull();
	}

	// ---------------------------------------------------------------- helpers

	private static String json(Text text) {
		return listingJson(text.title(), text.levels(), text.terms(), text.deadline(), text.coFaculty());
	}

	private ResultActions save(TestUser as, Text text, Object version) throws Exception {
		return putAs(as, path, json(text).replaceFirst("\\{", "{ \"version\": " + version + ","));
	}

	private ResultActions putImage(TestUser as, Color color) throws Exception {
		byte[] file = TestImages.picture("jpg", 320, 140, color);
		return call(put(path + "/image").contentType(MediaType.IMAGE_JPEG).content(file), as);
	}

	private Map<String, Object> read() throws Exception {
		return json(getAs(owner, path).andExpect(status().isOk()), "$");
	}

	@SuppressWarnings("unchecked")
	private static void assertShows(Map<String, Object> listing, Text text) {
		assertThat(listing).containsEntry("title", text.title())
			.containsEntry("applicationDeadline", text.deadline().toString());
		assertThat((List<String>) listing.get("terms")).containsExactlyInAnyOrderElementsOf(text.terms());
		assertThat((List<String>) listing.get("studentLevels")).containsExactlyInAnyOrderElementsOf(text.levels());
		assertThat((List<Map<String, String>>) listing.get("facultyMembers")).extracting(m -> m.get("email"))
			.containsExactlyInAnyOrderElementsOf(text.coFaculty());
	}
}
