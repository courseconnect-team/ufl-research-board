package com.courseconnect.researchboard.listing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Random;
import java.util.TreeMap;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.courseconnect.researchboard.IntegrationTest;

import tools.jackson.databind.json.JsonMapper;

/**
 * Listings without an image must behave as they did before images existed.
 * This sends generated requests (same seed, so the same ones every run) and
 * compares every answer with listing-baseline.json, saved from the code before
 * the change. Ids and times are blanked out. Two new fields are allowed: an
 * empty imageId and a numeric version.
 *
 * To save new answers on purpose, which always reports a failure:
 * RECORD_LISTING_BASELINE=true ./gradlew test --rerun --tests '*ListingBaselineTests'
 */
class ListingBaselineTests extends IntegrationTest {

	private static final String FILE = "/listing-baseline.json";
	private static final boolean RECORD = "true".equals(System.getenv("RECORD_LISTING_BASELINE"));

	private static final List<String> DEPARTMENTS = List.of("cise", "ece", "mse", "bme");
	private static final List<String> JOBS = List.of("Research Assistant", "Lab Assistant", "Field Work", "Other");
	private static final List<String> LEVELS = List.of("Graduate", "Senior", "Freshman", "Junior", "Sophomore");
	private static final List<String> TERMS = List.of("Fall 2030", "Spring 2031", "Summer 2030", "Spring 2030");
	private static final List<String> WORDS = List.of("robotics", "genome", "battery", "vision", "climate", "turbine",
			"neural", "polymer");

	private final JsonMapper mapper = JsonMapper.builder().build();
	private final Random random = new Random(20270101);
	private final List<Map<String, Object>> cases = new ArrayList<>();

	private TestUser owner;
	private TestUser coFaculty;
	private TestUser student;
	/** The id in the latest answer; the saved answers have ids blanked out. */
	private String lastId;

	@Test
	void listingsWithoutAnImageBehaveAsBefore() throws Exception {
		owner = fixedUser("owner", "FACULTY");
		coFaculty = fixedUser("cofaculty", "FACULTY");
		student = fixedUser("student", "STUDENT");

		List<String> ids = createListings();
		rejectBadInput("create", HttpMethod.POST, "/api/v1/listings");
		editListings(ids);
		rejectBadInput("edit", HttpMethod.PUT, "/api/v1/listings/" + ids.get(0));
		send("after rejected edits, read", student, HttpMethod.GET, "/api/v1/listings/" + ids.get(0), null);
		refuseOutsiders(ids.get(1));
		search();
		deleteListings(ids);

		if (RECORD) {
			save();
			fail("Saved " + cases.size() + " answers. Run again without RECORD_LISTING_BASELINE to compare.");
		}
		compareWithSaved();
	}

	// ---------------------------------------------------------------- requests

	private List<String> createListings() throws Exception {
		List<String> ids = new ArrayList<>();
		for (int i = 1; i <= 16; i++) {
			ids.add(create("create " + i, validListing()));
		}
		Map<String, Object> longest = validListing();
		longest.put("title", "T".repeat(200));
		longest.put("description", "d".repeat(10_000));
		longest.put("hoursPerWeek", "9".repeat(50));
		ids.add(create("create with the longest allowed text", longest));
		return ids;
	}

	private void editListings(List<String> ids) throws Exception {
		for (int i = 1; i <= 10; i++) {
			String path = "/api/v1/listings/" + pick(ids);
			send("edit " + i, owner, HttpMethod.PUT, path, validListing());
			send("edit " + i + ", read back", student, HttpMethod.GET, path, null);
		}
	}

	/** Each request is valid except for one thing. */
	private void rejectBadInput(String action, HttpMethod method, String path) throws Exception {
		Map<String, Object[]> bad = new LinkedHashMap<>();
		for (String field : List.of("title", "description", "departmentId", "natureOfJob", "compensation",
				"facultyContact", "hoursPerWeek")) {
			bad.put(field, new Object[] { null, "", "  " });
		}
		bad.put("applicationDeadline", new Object[] { null, "soon", "2031-02-30" });
		bad.put("terms", new Object[] { null, List.of(), List.of(" "), List.of("t".repeat(31)) });
		bad.put("studentLevels", new Object[] { null, List.of(), List.of(" "), List.of("Alumni"), "Senior" });
		bad.put("website", new Object[] { "example.com", "ftp://example.com", "javascript:alert(1)" });
		bad.put("facultyMemberEmails", new Object[] { List.of(" "),
				List.of("nobody@test.edu", student.email(), coFaculty.email()) });
		for (Map.Entry<String, Object[]> field : bad.entrySet()) {
			for (Object value : field.getValue()) {
				rejectOne(action, method, path, field.getKey(), value);
			}
		}
		rejectOne(action, method, path, "departmentId", "astrology");
		rejectOne(action, method, path, "natureOfJob", "Astronaut");

		Map<String, Integer> limits = new LinkedHashMap<>();
		limits.put("title", 200);
		limits.put("description", 10_000);
		limits.put("compensation", 200);
		limits.put("facultyContact", 200);
		limits.put("phdStudentContact", 200);
		limits.put("hoursPerWeek", 50);
		limits.put("prerequisites", 2000);
		limits.put("applicationRequirements", 2000);
		for (Map.Entry<String, Integer> limit : limits.entrySet()) {
			rejectOne(action, method, path, limit.getKey(), "x".repeat(limit.getValue() + 1));
		}
		send(action + " with nothing filled in", owner, method, path, Map.of());
		send(action + " with broken JSON", owner, method, path, "{ \"title\": ");
	}

	private void rejectOne(String action, HttpMethod method, String path, String field, Object value)
			throws Exception {
		Map<String, Object> listing = validListing();
		listing.put(field, value);
		Object sent = shorten(value);
		send(action + " with " + field + " = " + mapper.writeValueAsString(sent), owner, method, path, listing);
	}

	private void refuseOutsiders(String id) throws Exception {
		String path = "/api/v1/listings/" + id;
		send("create as a student", student, HttpMethod.POST, "/api/v1/listings", validListing());
		send("create signed out", null, HttpMethod.POST, "/api/v1/listings", validListing());
		send("edit as a student", student, HttpMethod.PUT, path, validListing());
		send("edit as unrelated faculty", fixedUser("stranger", "FACULTY"), HttpMethod.PUT, path, validListing());
		send("edit a listing that doesn't exist", owner, HttpMethod.PUT, "/api/v1/listings/" + new UUID(0, 1),
				validListing());
	}

	private void search() throws Exception {
		searchFor("everything", Map.of("size", "100"));
		for (int i = 1; i <= 24; i++) {
			String word = pick(WORDS);
			// In turn: part of a word, a typo, two words, a whole word.
			String q = i % 4 == 3 ? word + " " + pick(WORDS)
					: List.of(word, word.substring(0, word.length() - 2), word.substring(0, 2) + word.substring(3)).get(i % 4);
			Map<String, String> filters = new LinkedHashMap<>(Map.of("q", q));
			if (random.nextInt(3) == 0) filters.put("department", pick(DEPARTMENTS));
			if (random.nextInt(3) == 0) filters.put("level", pick(LEVELS));
			if (random.nextInt(3) == 0) filters.put("term", pick(TERMS));
			searchFor(String.valueOf(i), filters);
		}
		searchFor("second page", Map.of("page", "1", "size", "5"));
		searchFor("a word nothing has", Map.of("q", "zzyzx"));
		searchFor("a percent sign", Map.of("q", "%"));
	}

	/** Searches only the owner's listings, so other tests' data can't show up, and mostly notes just the titles. */
	private void searchFor(String name, Map<String, String> filters) throws Exception {
		Map<String, String> params = new TreeMap<>(filters);
		params.put("mine", "true");
		Map<String, Object> result = send("search " + name, owner, HttpMethod.GET, "/api/v1/listings", params);
		if (name.equals("everything")) return;
		result.computeIfPresent("items", (key, items) -> ((List<?>) items).stream().map(l -> ((Map<?, ?>) l).get("title")).toList());
	}

	private void deleteListings(List<String> ids) throws Exception {
		String path = "/api/v1/listings/" + ids.get(0);
		Map<String, Object> shared = validListing();
		shared.put("facultyMemberEmails", List.of(coFaculty.email()));
		send("share a listing", owner, HttpMethod.PUT, path, shared);
		send("delete as co-faculty", coFaculty, HttpMethod.DELETE, path, null);
		send("delete as a student", student, HttpMethod.DELETE, path, null);
		send("delete", owner, HttpMethod.DELETE, path, null);
		send("read a deleted listing", owner, HttpMethod.GET, path, null);
		send("edit a deleted listing", owner, HttpMethod.PUT, path, validListing());
		send("delete a deleted listing", owner, HttpMethod.DELETE, path, null);
		send("delete as an admin", admin(), HttpMethod.DELETE, "/api/v1/listings/" + ids.get(1), null);
		searchFor("after deleting two", Map.of("size", "100"));
	}

	private Map<String, Object> validListing() {
		String topic = pick(WORDS) + " and " + pick(WORDS);
		Map<String, Object> listing = new LinkedHashMap<>();
		listing.put("title", pick(List.of("Study of ", "  Lab for ", "Intro to ")) + topic + " " + random.nextInt(1000));
		listing.put("description", "Help with " + pick(WORDS) + " experiments.\nNo experience needed. ");
		listing.put("departmentId", pick(DEPARTMENTS));
		listing.put("natureOfJob", pick(JOBS));
		listing.put("compensation", pick(List.of("3 credits", " $15/hr ", "Volunteer")));
		listing.put("facultyContact", pick(List.of("Dr. Zoë Núñez", "prof@test.edu", " Dr. O'Neil ")));
		listing.put("applicationDeadline", LocalDate.of(2020, 1, 1).plusDays(random.nextInt(5000)).toString());
		listing.put("hoursPerWeek", pick(List.of("10", "10-15", " up to 20 ")));
		listing.put("terms", some(TERMS));
		listing.put("studentLevels", some(LEVELS));
		for (String field : List.of("phdStudentContact", "prerequisites", "applicationRequirements")) {
			switch (random.nextInt(4)) {
				case 0 -> listing.put(field, null);
				case 1 -> listing.put(field, "  ");
				case 2 -> listing.put(field, " Some <b>text</b> & \"quotes\" ");
				default -> { } // left out
			}
		}
		listing.put("website", pick(List.of("", "https://example.com/lab?a=1", "http://lab.example.org")));
		listing.put("facultyMemberEmails",
				pick(List.of(List.of(), List.of(coFaculty.email()), List.of(owner.email(), coFaculty.email()))));
		return listing;
	}

	private <T> T pick(List<T> values) {
		return values.get(random.nextInt(values.size()));
	}

	private List<String> some(List<String> values) {
		int from = random.nextInt(values.size());
		return values.subList(from, from + 1 + random.nextInt(values.size() - from));
	}

	/** A user with the same email every run. New accounts are students, so an admin promotes the faculty. */
	private TestUser fixedUser(String name, String role) throws Exception {
		TestUser user = signIn("baseline-" + name, "baseline-" + name + "@test.edu", true);
		String id = json(getAs(user, "/api/v1/me").andExpect(status().isOk()), "$.id");
		patchAs(admin(), "/api/v1/admin/users/" + id + "/role", "{\"role\":\"" + role + "\"}")
			.andExpect(status().isOk());
		return user;
	}

	// ---------------------------------------------------------------- answers

	/** Sends one request, notes the answer, and returns the noted body so that a caller can trim it. */
	@SuppressWarnings("unchecked")
	private Map<String, Object> send(String name, TestUser as, HttpMethod method, String path, Object input)
			throws Exception {
		MockHttpServletRequestBuilder call = request(method, path);
		if (method == HttpMethod.GET && input != null) {
			((Map<String, String>) input).forEach(call::param);
		}
		else if (input != null) {
			call.contentType(MediaType.APPLICATION_JSON)
				.content(input instanceof String text ? text : mapper.writeValueAsString(input));
		}
		MockHttpServletResponse response = call(call, as).andReturn().getResponse();
		String body = response.getContentAsString(StandardCharsets.UTF_8);
		Object answer = body.isEmpty() ? null : mapper.readValue(body, Object.class);
		lastId = answer instanceof Map<?, ?> map ? (String) map.get("id") : null;

		Map<String, Object> noted = new LinkedHashMap<>();
		noted.put("case", name);
		noted.put("request", method + " " + blankIds(path));
		noted.put("input", shorten(input));
		noted.put("status", response.getStatus());
		noted.put("answer", shorten(blankIdsAndTimes(answer)));
		cases.add(noted);
		return noted.get("answer") instanceof Map<?, ?> map ? (Map<String, Object>) map : new LinkedHashMap<>();
	}

	private String create(String name, Map<String, Object> listing) throws Exception {
		send(name, owner, HttpMethod.POST, "/api/v1/listings", listing);
		return Objects.requireNonNull(lastId, "the listing should have been created");
	}

	private static Object blankIdsAndTimes(Object value) {
		if (value instanceof Map<?, ?> map) {
			Map<String, Object> copy = new LinkedHashMap<>();
			map.forEach((key, v) -> {
				boolean added = key.equals("imageId") && v == null || key.equals("version") && v instanceof Number;
				boolean time = v != null && (key.equals("createdAt") || key.equals("updatedAt"));
				if (!added) copy.put((String) key, time ? "<time>" : blankIdsAndTimes(v));
			});
			return copy;
		}
		if (value instanceof List<?> list) {
			return list.stream().map(ListingBaselineTests::blankIdsAndTimes).toList();
		}
		return value instanceof String text ? blankIds(text) : value;
	}

	private static String blankIds(String text) {
		return text.replaceAll("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", "<id>");
	}

	/** Keeps the file readable: "xxxx…" becomes "x… (201 characters)". */
	private static Object shorten(Object value) {
		if (value instanceof Map<?, ?> map) {
			Map<Object, Object> copy = new LinkedHashMap<>();
			map.forEach((key, v) -> copy.put(key, shorten(v)));
			return copy;
		}
		if (value instanceof List<?> list) {
			return new ArrayList<Object>(list.stream().map(ListingBaselineTests::shorten).toList());
		}
		return value instanceof String text && text.length() > 30 && text.chars().distinct().count() == 1
				? text.charAt(0) + "… (" + text.length() + " characters)" : value;
	}

	// ---------------------------------------------------------------- saved file

	private void save() throws Exception {
		List<String> blocks = new ArrayList<>();
		for (Map<String, Object> noted : cases) {
			List<String> lines = new ArrayList<>();
			for (Map.Entry<String, Object> part : noted.entrySet()) {
				lines.add("    \"" + part.getKey() + "\": " + mapper.writeValueAsString(part.getValue()));
			}
			blocks.add("  {\n" + String.join(",\n", lines) + "\n  }");
		}
		Path file = Path.of("src/test/resources" + FILE);
		Files.createDirectories(file.getParent());
		Files.writeString(file, "[\n" + String.join(",\n", blocks) + "\n]\n");
	}

	private void compareWithSaved() throws Exception {
		try (InputStream file = getClass().getResourceAsStream(FILE)) {
			assertThat(file).as("the saved answers, src/test/resources" + FILE).isNotNull();
			List<?> saved = mapper.readValue(file.readAllBytes(), List.class);
			List<?> actual = mapper.readValue(mapper.writeValueAsString(cases), List.class);

			List<String> differences = new ArrayList<>();
			for (int i = 0; i < Math.min(saved.size(), actual.size()); i++) {
				if (!saved.get(i).equals(actual.get(i))) {
					differences.add("\nbefore: " + saved.get(i) + "\nnow:    " + actual.get(i));
				}
			}
			assertThat(differences).as("answers that changed").isEmpty();
			assertThat(actual).as("number of answers").hasSameSizeAs(saved);
		}
	}
}
