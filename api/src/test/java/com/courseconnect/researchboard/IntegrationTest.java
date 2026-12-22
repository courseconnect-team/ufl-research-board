package com.courseconnect.researchboard;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.ServerSetupTest;
import com.jayway.jsonpath.JsonPath;

import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;

/**
 * Full-stack API tests: real Postgres + Flyway, the real security filter
 * chain (with a test token decoder) and a GreenMail SMTP server.
 * Each test makes its own users, so tests don't depend on each other.
 */
@SpringBootTest(properties = {
		"spring.mail.host=localhost",
		"spring.mail.port=3025",
		"app.bootstrap-admin-email=" + IntegrationTest.BOOTSTRAP_ADMIN })
@AutoConfigureMockMvc
@Import({ TestDatabaseConfiguration.class, TestAuthConfiguration.class })
public abstract class IntegrationTest {

	protected static final String BOOTSTRAP_ADMIN = "boot-admin@test.edu";

	@RegisterExtension
	static GreenMailExtension greenMail = new GreenMailExtension(ServerSetupTest.SMTP);

	@Autowired
	protected MockMvc mvc;

	@Autowired
	protected JdbcTemplate jdbc;

	protected record TestUser(String uid, String email, String token) {
	}

	// ---------------------------------------------------------------- users

	protected TestUser student() {
		return user("STUDENT");
	}

	protected TestUser faculty() {
		return user("FACULTY");
	}

	protected TestUser admin() {
		return user("ADMIN");
	}

	/** Signs a new user in (which creates their row), then sets the role directly. */
	protected TestUser user(String role) {
		String uid = "uid-" + UUID.randomUUID();
		String email = uid + "@test.edu";
		TestUser user = new TestUser(uid, email, TestAuthConfiguration.token(uid, email, true, "Test " + role));
		try {
			call(get("/api/v1/me"), user).andExpect(status().isOk());
		}
		catch (Exception ex) {
			throw new IllegalStateException(ex);
		}
		jdbc.update("update app_user set role = ? where firebase_uid = ?", role, uid);
		return user;
	}

	/** A sign-in for any uid and email, without creating its row first. */
	protected static TestUser signIn(String uid, String email, boolean emailVerified) {
		return new TestUser(uid, email, TestAuthConfiguration.token(uid, email, emailVerified, "Test User"));
	}

	protected String role(TestUser user) {
		return jdbc.queryForObject("select role from app_user where firebase_uid = ?", String.class, user.uid());
	}

	// ---------------------------------------------------------------- http

	protected ResultActions call(MockHttpServletRequestBuilder request, TestUser as) throws Exception {
		if (as != null) {
			request.header("Authorization", "Bearer " + as.token());
		}
		return mvc.perform(request);
	}

	protected ResultActions getAs(TestUser as, String path) throws Exception {
		return call(get(path), as);
	}

	protected ResultActions postAs(TestUser as, String path, String json) throws Exception {
		return call(post(path).contentType(MediaType.APPLICATION_JSON).content(json), as);
	}

	protected ResultActions putAs(TestUser as, String path, String json) throws Exception {
		return call(put(path).contentType(MediaType.APPLICATION_JSON).content(json), as);
	}

	protected ResultActions patchAs(TestUser as, String path, String json) throws Exception {
		return call(patch(path).contentType(MediaType.APPLICATION_JSON).content(json), as);
	}

	protected ResultActions deleteAs(TestUser as, String path) throws Exception {
		return call(delete(path), as);
	}

	protected static <T> T json(ResultActions result, String path) throws Exception {
		return JsonPath.read(result.andReturn().getResponse().getContentAsString(), path);
	}

	// ---------------------------------------------------------------- fixtures

	protected static String listingJson(String title, List<String> levels, List<String> terms,
			LocalDate deadline, List<String> facultyEmails) {
		return """
				{
				  "title": "%s",
				  "description": "Study things carefully.",
				  "departmentId": "cise",
				  "natureOfJob": "Research Assistant",
				  "compensation": "3 credits",
				  "facultyContact": "prof@test.edu",
				  "applicationDeadline": "%s",
				  "hoursPerWeek": "10",
				  "terms": %s,
				  "studentLevels": %s,
				  "facultyMemberEmails": %s
				}
				""".formatted(title, deadline, jsonArray(terms), jsonArray(levels), jsonArray(facultyEmails));
	}

	protected static String listingJson(String title) {
		return listingJson(title, List.of("Junior", "Senior"), List.of("Fall 2027"), LocalDate.now().plusDays(30),
				List.of());
	}

	protected String createListing(TestUser owner, String json) throws Exception {
		return json(postAs(owner, "/api/v1/listings", json).andExpect(status().isCreated()), "$.id");
	}

	protected String createListing(TestUser owner) throws Exception {
		return createListing(owner, listingJson("Listing " + UUID.randomUUID()));
	}

	protected static String applyJson() {
		return """
				{
				  "firstName": "Ada",
				  "lastName": "Lovelace",
				  "phone": "352-555-1234",
				  "departmentId": "cise",
				  "degree": "BS Computer Science",
				  "gpa": 3.8,
				  "graduationDate": "2028-05-01",
				  "resumeUrl": "https://example.com/resume.pdf",
				  "qualifications": "Built a compiler.",
				  "weeklyHours": 12
				}
				""";
	}

	private static String jsonArray(List<String> values) {
		return values.stream().map(v -> "\"" + v + "\"").reduce((a, b) -> a + "," + b).map(s -> "[" + s + "]")
			.orElse("[]");
	}

	// ---------------------------------------------------------------- mail

	/** Waits for the async after-commit email to reach the given address. */
	protected static MimeMessage awaitEmailTo(String address) {
		long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (System.nanoTime() < deadline) {
			MimeMessage found = Arrays.stream(greenMail.getReceivedMessages())
				.filter(m -> isTo(m, address))
				.findFirst()
				.orElse(null);
			if (found != null) {
				return found;
			}
			try {
				Thread.sleep(50);
			}
			catch (InterruptedException ex) {
				Thread.currentThread().interrupt();
				break;
			}
		}
		throw new AssertionError("No email reached " + address);
	}

	private static boolean isTo(MimeMessage message, String address) {
		try {
			return Arrays.stream(message.getRecipients(Message.RecipientType.TO))
				.anyMatch(a -> a.toString().equalsIgnoreCase(address));
		}
		catch (MessagingException ex) {
			return false;
		}
	}
}
