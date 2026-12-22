package com.courseconnect.researchboard.dev;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.courseconnect.researchboard.IntegrationTest;

/** Without sample data on (production), a sample row's email can't be claimed. */
class SampleAccountLinkDisabledTests extends IntegrationTest {

	@Test
	void sampleAccountsAreOnlyLinkedWhenSampleDataIsOn() throws Exception {
		String email = "sample-" + UUID.randomUUID() + "@test.edu";
		jdbc.update("""
				insert into app_user (id, firebase_uid, email, role)
				values (gen_random_uuid(), ?, ?, 'FACULTY')
				""", "sample-data:faculty-" + UUID.randomUUID(), email);

		String uid = "uid-" + UUID.randomUUID();
		TestUser user = signIn(uid, email, true);
		getAs(user, "/api/v1/me").andExpect(status().isUnauthorized());
	}
}
