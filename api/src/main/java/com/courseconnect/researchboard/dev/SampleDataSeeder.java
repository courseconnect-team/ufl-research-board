package com.courseconnect.researchboard.dev;

import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import com.courseconnect.researchboard.application.Application;
import com.courseconnect.researchboard.application.ApplicationRepository;
import com.courseconnect.researchboard.application.ApplicationStatus;
import com.courseconnect.researchboard.department.DepartmentRepository;
import com.courseconnect.researchboard.department.MetaController;
import com.courseconnect.researchboard.listing.Listing;
import com.courseconnect.researchboard.listing.ListingRepository;
import com.courseconnect.researchboard.user.AppUser;
import com.courseconnect.researchboard.user.AppUserRepository;
import com.courseconnect.researchboard.user.Role;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Fills the shared dev database with the made-up positions in
 * sample-data.json, for ./dev.sh. Its faculty and students start as database
 * rows with no Firebase login; it writes rows directly, so no email is sent.
 * The faculty use plus-addresses of the CourseConnect Gmail inbox: signing up
 * on the local site with one links that sign-in to the faculty member (see
 * UserProvisioningService). Students can't be signed in as.
 *
 * Off unless app.seed-sample-data is true, and refuses any database but
 * research_board_dev. Runs once: skipped when its rows already exist.
 */
@Component
@ConditionalOnProperty(name = "app.seed-sample-data", havingValue = "true")
class SampleDataSeeder implements ApplicationRunner {

	private static final Logger log = LoggerFactory.getLogger(SampleDataSeeder.class);

	private final AppUserRepository users;
	private final DepartmentRepository departments;
	private final ListingRepository listings;
	private final ApplicationRepository applications;
	private final ObjectMapper json;
	private final TransactionTemplate tx;
	private final Clock clock;
	private final String dbUrl;

	SampleDataSeeder(AppUserRepository users, DepartmentRepository departments, ListingRepository listings,
			ApplicationRepository applications, ObjectMapper json, TransactionTemplate tx, Clock clock,
			@Value("${spring.datasource.url:}") String dbUrl) {
		this.users = users;
		this.departments = departments;
		this.listings = listings;
		this.applications = applications;
		this.json = json;
		this.tx = tx;
		this.clock = clock;
		this.dbUrl = dbUrl;
	}

	@Override
	public void run(ApplicationArguments args) throws IOException {
		if (!dbUrl.contains("/research_board_dev?") && !dbUrl.endsWith("/research_board_dev")) {
			log.warn("Not adding sample data: it only goes into the dev database, research_board_dev.");
			return;
		}
		JsonNode data;
		try (InputStream in = new ClassPathResource("sample-data.json").getInputStream()) {
			data = json.readTree(in);
		}
		tx.executeWithoutResult(status -> {
			if (updateEmails(data)) {
				log.info("Sample data is already in the dev database.");
			}
			else {
				seed(data);
			}
		});
	}

	/**
	 * Brings already-seeded faculty up to date with the addresses in
	 * sample-data.json, so they can be signed up for. Returns whether the sample
	 * data is already there (including faculty someone has signed up as).
	 */
	private boolean updateEmails(JsonNode data) {
		List<String> emails = new ArrayList<>();
		JsonNode faculty = data.get("faculty");
		for (int i = 0; i < faculty.size(); i++) {
			String email = faculty.get(i).get("email").asString();
			emails.add(email);
			users.findByFirebaseUid(AppUser.SAMPLE_UID_PREFIX + "faculty-" + i)
				.filter(u -> !u.getEmail().equalsIgnoreCase(email))
				.ifPresent(u -> u.setEmail(email));
		}
		return users.findByFirebaseUid(AppUser.SAMPLE_UID_PREFIX + "student-0").isPresent()
				|| !users.findByEmailInIgnoreCase(emails).isEmpty();
	}

	private void seed(JsonNode data) {
		LocalDate today = LocalDate.now(clock);
		List<String> terms = MetaController.upcomingTerms(today, MetaController.TERMS_AHEAD);

		List<AppUser> faculty = new ArrayList<>();
		for (JsonNode f : data.get("faculty")) {
			faculty.add(user("faculty-" + faculty.size(), f, Role.FACULTY));
		}

		List<AppUser> students = new ArrayList<>();
		for (JsonNode s : data.get("students")) {
			AppUser u = user("student-" + students.size(), s, Role.STUDENT);
			u.setPhone("352-555-" + (1000 + students.size() * 37));
			u.setDegree(s.get("degree").asString());
			u.setGpa(s.get("gpa").decimalValue());
			u.setGraduationDate(LocalDate.parse(s.get("graduationDate").asString()));
			students.add(u);
		}

		List<Listing> created = new ArrayList<>();
		for (JsonNode l : data.get("listings")) {
			AppUser owner = faculty.get(l.get("owner").asInt());
			Listing listing = new Listing(owner);
			listing.setTitle(l.get("title").asString());
			listing.setDescription(l.get("description").asString());
			listing.setDepartment(departments.require(l.get("departmentId").asString()));
			listing.setNatureOfJob(l.get("natureOfJob").asString());
			listing.setCompensation(l.get("compensation").asString());
			listing.setFacultyContact("Dr. " + owner.displayName() + " (" + owner.getEmail() + ")");
			listing.setApplicationDeadline(today.plusDays(l.get("deadlineDays").asLong()));
			listing.setHoursPerWeek(l.get("hoursPerWeek").asString());
			listing.setPrerequisites(text(l, "prerequisites"));
			listing.setApplicationRequirements(text(l, "applicationRequirements"));
			listing.setWebsite(text(l, "website"));
			l.get("terms").forEach(i -> listing.getTerms().add(terms.get(Math.min(i.asInt(), terms.size() - 1))));
			l.get("studentLevels").forEach(level -> listing.getStudentLevels().add(level.asString()));
			if (l.has("coFaculty")) {
				l.get("coFaculty").forEach(i -> listing.getFacultyMembers().add(faculty.get(i.asInt())));
			}
			created.add(listings.save(listing));
		}

		JsonNode qualifications = data.get("qualifications");
		int n = 0;
		for (JsonNode a : data.get("applications")) {
			int si = a.get("student").asInt();
			AppUser student = students.get(si);
			JsonNode s = data.get("students").get(si);
			Listing listing = created.get(a.get("listing").asInt());

			// Same shape as ApplicationService's snapshot of the form and profile.
			Map<String, Object> answers = new LinkedHashMap<>();
			answers.put("firstName", student.getFirstName());
			answers.put("lastName", student.getLastName());
			answers.put("phone", student.getPhone());
			answers.put("department", student.getDepartment().getCode());
			answers.put("degree", student.getDegree());
			answers.put("gpa", student.getGpa());
			answers.put("graduationDate", student.getGraduationDate().toString());
			answers.put("qualifications", qualifications.get(n++ % qualifications.size()).asString());
			answers.put("weeklyHours", 8 + (si * 3) % 10);

			String resume = "https://example.com/resumes/" + s.get("firstName").asString().toLowerCase() + "-"
					+ s.get("lastName").asString().toLowerCase() + ".pdf";
			Application app = new Application(listing, student, answers, resume);
			ApplicationStatus status = ApplicationStatus.valueOf(a.get("status").asString());
			if (status != ApplicationStatus.PENDING) {
				app.setStatus(status, listing.getOwner());
			}
			applications.save(app);
		}

		log.info("Added sample data to the dev database: {} positions from {} made-up faculty, {} applications.",
				created.size(), faculty.size(), n);
	}

	private AppUser user(String key, JsonNode node, Role role) {
		String uid = AppUser.SAMPLE_UID_PREFIX + key;
		String email = node.get("email").asString();
		users.insertIfAbsent(uid, email, node.get("firstName").asString(), node.get("lastName").asString());
		AppUser user = users.findByFirebaseUid(uid)
			.orElseThrow(() -> new IllegalStateException(email + " already belongs to another account"));
		user.setRole(role);
		user.setDepartment(departments.require(node.get("departmentId").asString()));
		return user;
	}

	private static String text(JsonNode node, String field) {
		return node.hasNonNull(field) ? node.get(field).asString() : null;
	}
}
