package com.courseconnect.researchboard.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.courseconnect.researchboard.user.AppUser;
import com.courseconnect.researchboard.user.AppUserRepository;
import com.courseconnect.researchboard.user.Role;

/**
 * Maps a verified Firebase token to an app_user row, creating it on first
 * sign-in. New accounts are STUDENT; faculty go through the approval queue.
 */
@Service
public class UserProvisioningService {

	private static final Logger log = LoggerFactory.getLogger(UserProvisioningService.class);

	private final AppUserRepository users;
	private final String bootstrapAdminEmail;
	private final boolean sampleData;

	public UserProvisioningService(AppUserRepository users,
			@Value("${app.bootstrap-admin-email:}") String bootstrapAdminEmail,
			@Value("${app.seed-sample-data:false}") boolean sampleData) {
		this.users = users;
		this.bootstrapAdminEmail = bootstrapAdminEmail.trim();
		this.sampleData = sampleData;
	}

	@Transactional
	public CurrentUser provision(Jwt jwt) {
		String uid = jwt.getSubject();
		String email = jwt.getClaimAsString("email");
		if (uid == null || email == null || email.isBlank()) {
			throw new InvalidBearerTokenException("Token has no subject or email");
		}

		AppUser user = users.findByFirebaseUid(uid).orElseGet(() -> {
			String[] name = splitName(jwt.getClaimAsString("name"));
			users.insertIfAbsent(uid, email, name[0], name[1]);
			// Dev only: signing up with a sample account's email takes that account over.
			if (sampleData && users.findByFirebaseUid(uid).isEmpty()
					&& users.claimSampleAccount(uid, email) == 1) {
				log.info("Linked sample account {} to its new sign-in", email);
			}
			return users.findByFirebaseUid(uid).orElseThrow(() -> new InvalidBearerTokenException(
					"This email is already linked to another account"));
		});

		if (!email.equalsIgnoreCase(user.getEmail())) {
			user.setEmail(email); // changed in Firebase
		}

		// Only a *verified* email can claim the bootstrap admin role; otherwise
		// anyone could sign up with that address and become admin.
		if (user.getRole() != Role.ADMIN && !bootstrapAdminEmail.isEmpty()
				&& bootstrapAdminEmail.equalsIgnoreCase(email)
				&& Boolean.TRUE.equals(jwt.getClaimAsBoolean("email_verified"))) {
			log.info("Promoting bootstrap admin {}", email);
			user.setRole(Role.ADMIN);
		}

		return new CurrentUser(user.getId(), user.getEmail(), user.getRole());
	}

	private static String[] splitName(String fullName) {
		if (fullName == null || fullName.isBlank()) {
			return new String[] { null, null };
		}
		String trimmed = fullName.trim();
		int space = trimmed.lastIndexOf(' ');
		return space < 0 ? new String[] { trimmed, null }
				: new String[] { trimmed.substring(0, space), trimmed.substring(space + 1) };
	}
}
