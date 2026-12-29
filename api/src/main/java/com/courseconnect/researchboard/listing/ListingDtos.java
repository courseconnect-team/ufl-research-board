package com.courseconnect.researchboard.listing;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.courseconnect.researchboard.application.ApplicationStatus;
import com.courseconnect.researchboard.department.MetaController;
import com.courseconnect.researchboard.user.AppUser;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class ListingDtos {

	private ListingDtos() {
	}

	static final String URL_REGEX = "^$|^https?://[\\w.-]+\\.[a-zA-Z]{2,}.*$";

	/** Body of POST and PUT /listings (PUT replaces every field except the image). */
	public record ListingRequest(
			@NotBlank(message = "Title is required.") @Size(max = 200) String title,
			@NotBlank(message = "Description is required.") @Size(max = 10000) String description,
			@NotBlank(message = "Select a department.") String departmentId,
			@NotBlank(message = "Select the nature of the job.") String natureOfJob,
			@NotBlank(message = "Compensation is required.") @Size(max = 200) String compensation,
			@NotBlank(message = "Faculty contact is required.") @Size(max = 200) String facultyContact,
			@Size(max = 200) String phdStudentContact,
			@NotNull(message = "Application deadline is required.") LocalDate applicationDeadline,
			@NotBlank(message = "Hours per week are required.") @Size(max = 50) String hoursPerWeek,
			@Size(max = 2000) String prerequisites,
			@NotEmpty(message = "Pick at least one term.") Set<@NotBlank @Size(max = 30) String> terms,
			@NotEmpty(message = "Pick at least one student level.") Set<@NotBlank String> studentLevels,
			@Size(max = 2000) String applicationRequirements,
			@Size(max = 2000) @Pattern(regexp = URL_REGEX, message = "Enter a full http(s) URL.") String website,
			/** Emails of other faculty who can edit this listing and review applicants. */
			List<@NotBlank String> facultyMemberEmails,
			/** PUT only: the version being edited. If it's out of date the save is refused; without it, nothing is checked. */
			Long version) {
	}

	public record DepartmentRef(String id, String code, String fullName) {
	}

	public record UserRef(UUID id, String name, String email) {

		static UserRef of(AppUser u) {
			return new UserRef(u.getId(), u.displayName(), u.getEmail());
		}
	}

	/** The caller's own application to a listing, if any. Drives the "Applied" chip. */
	public record MyApplicationRef(UUID id, ApplicationStatus status, Instant submittedAt) {
	}

	public record ListingResponse(UUID id, String title, String description, DepartmentRef department,
			String natureOfJob, String compensation, String facultyContact,
			String phdStudentContact, LocalDate applicationDeadline, String hoursPerWeek, String prerequisites,
			List<String> terms, List<String> studentLevels, String applicationRequirements, String website,
			UserRef owner, List<UserRef> facultyMembers, long applicationCount, MyApplicationRef myApplication,
			boolean canManage, Instant createdAt, Instant updatedAt, UUID imageId, long version) {

		static ListingResponse of(Listing l, long applicationCount, MyApplicationRef mine, boolean canManage) {
			var d = l.getDepartment();
			return new ListingResponse(l.getId(), l.getTitle(), l.getDescription(),
					new DepartmentRef(d.getId(), d.getCode(), d.getFullName()), l.getNatureOfJob(),
					l.getCompensation(), l.getFacultyContact(), l.getPhdStudentContact(), l.getApplicationDeadline(),
					l.getHoursPerWeek(), l.getPrerequisites(), l.getTerms().stream().sorted(TERM_ORDER).toList(),
					l.getStudentLevels().stream()
						.sorted(Comparator.comparingInt(MetaController.STUDENT_LEVELS::indexOf))
						.toList(),
					l.getApplicationRequirements(), l.getWebsite(), UserRef.of(l.getOwner()),
					l.getFacultyMembers().stream().map(UserRef::of).sorted(Comparator.comparing(UserRef::email)).toList(),
					applicationCount, mine, canManage, l.getCreatedAt(), l.getUpdatedAt(), l.getImageId(),
					l.getVersion());
		}
	}

	/** "Spring 2027" < "Summer 2027" < "Fall 2027" < "Spring 2028". */
	static final Comparator<String> TERM_ORDER = Comparator.comparing((String t) -> {
		String[] parts = t.split(" ");
		return parts.length == 2 ? parts[1] : t;
	}).thenComparingInt(t -> List.of("Spring", "Summer", "Fall").indexOf(t.split(" ")[0]));
}
