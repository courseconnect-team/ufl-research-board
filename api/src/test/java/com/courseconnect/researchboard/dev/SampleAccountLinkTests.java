package com.courseconnect.researchboard.dev;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

import com.courseconnect.researchboard.IntegrationTest;

/**
 * With sample data on (./dev.sh), signing up with a sample faculty member's
 * email links the new sign-in to that row. The seeder itself refuses this
 * test database, which isn't research_board_dev.
 */
@TestPropertySource(properties = "app.seed-sample-data=true")
class SampleAccountLinkTests extends IntegrationTest {

	@Test
	void signingUpWithASampleEmailTakesOverThatAccount() throws Exception {
		String email = "sample-" + UUID.randomUUID() + "@test.edu";
		jdbc.update("""
				insert into app_user (id, firebase_uid, email, first_name, last_name, role)
				values (gen_random_uuid(), ?, ?, 'Priya', 'Raman', 'FACULTY')
				""", "sample-data:faculty-" + UUID.randomUUID(), email);

		String uid = "uid-" + UUID.randomUUID();
		TestUser user = signIn(uid, email, false);
		getAs(user, "/api/v1/me")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.role").value("FACULTY"))
			.andExpect(jsonPath("$.firstName").value("Priya"));
		assertThat(role(user)).isEqualTo("FACULTY");
	}

	@Test
	void realAccountsAreNeverTakenOver() throws Exception {
		TestUser owner = faculty();
		String uid = "uid-" + UUID.randomUUID();
		TestUser other = signIn(uid, owner.email(), true);
		getAs(other, "/api/v1/me").andExpect(status().isUnauthorized());
	}

	@Test
	void noSampleDataGoesIntoOtherDatabases() {
		Integer listings = jdbc.queryForObject(
				"select count(*) from app_user where firebase_uid like 'sample-data:faculty-_'", Integer.class);
		assertThat(listings).isZero();
	}
}
