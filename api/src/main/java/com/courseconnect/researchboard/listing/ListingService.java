package com.courseconnect.researchboard.listing;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.courseconnect.researchboard.application.Application;
import com.courseconnect.researchboard.application.ApplicationRepository;
import com.courseconnect.researchboard.application.ApplicationRepository.ListingCount;
import com.courseconnect.researchboard.common.ApiException;
import com.courseconnect.researchboard.common.PageResponse;
import com.courseconnect.researchboard.department.DepartmentRepository;
import com.courseconnect.researchboard.department.MetaController;
import com.courseconnect.researchboard.listing.ListingDtos.ListingRequest;
import com.courseconnect.researchboard.listing.ListingDtos.ListingResponse;
import com.courseconnect.researchboard.listing.ListingDtos.MyApplicationRef;
import com.courseconnect.researchboard.security.CurrentUser;
import com.courseconnect.researchboard.user.AppUser;
import com.courseconnect.researchboard.user.AppUserRepository;
import com.courseconnect.researchboard.user.Role;

import jakarta.persistence.EntityManager;

@Service
public class ListingService {

	private final ListingRepository listings;
	private final ApplicationRepository applications;
	private final DepartmentRepository departments;
	private final AppUserRepository users;
	private final ListingImageRepository images;
	private final EntityManager entityManager;

	ListingService(ListingRepository listings, ApplicationRepository applications, DepartmentRepository departments,
			AppUserRepository users, ListingImageRepository images, EntityManager entityManager) {
		this.listings = listings;
		this.applications = applications;
		this.departments = departments;
		this.users = users;
		this.images = images;
		this.entityManager = entityManager;
	}

	/**
	 * One query for the page, then one each for application counts and the
	 * caller's own applications (collections load in batches): no N+1.
	 */
	@Transactional(readOnly = true)
	public PageResponse<ListingResponse> search(CurrentUser me, String departmentId, String level, String term,
			String q, boolean mine, Pageable pageable) {
		String text = blankToNull(q);
		// A search orders by relevance (in the specification), so drop the page's own sort.
		Pageable paging = text == null ? pageable : PageRequest.of(pageable.getPageNumber(), pageable.getPageSize());
		Page<Listing> page = listings.findAll(
				ListingRepository.search(blankToNull(departmentId), blankToNull(level), blankToNull(term), text,
						mine ? me.id() : null),
				paging);
		List<UUID> ids = page.getContent().stream().map(Listing::getId).toList();
		if (ids.isEmpty()) {
			return PageResponse.of(page, List.of());
		}

		Map<UUID, Long> counts = applications.countByListingIds(ids).stream()
			.collect(Collectors.toMap(ListingCount::getListingId, ListingCount::getCount));
		Map<UUID, Application> myApplications = applications.findMine(me.id(), ids).stream()
			.collect(Collectors.toMap(a -> a.getListing().getId(), Function.identity()));

		return PageResponse.of(page, page.getContent().stream()
			.map(l -> toResponse(l, me, counts.getOrDefault(l.getId(), 0L), myApplications.get(l.getId())))
			.toList());
	}

	@Transactional(readOnly = true)
	public ListingResponse get(CurrentUser me, UUID id) {
		Listing listing = listings.requireActive(id);
		return single(listing, me);
	}

	@Transactional
	public ListingResponse create(CurrentUser me, ListingRequest req) {
		Listing listing = new Listing(users.require(me.id()));
		apply(listing, req);
		listings.save(listing);
		return toResponse(listing, me, 0, null);
	}

	/**
	 * Locks the listing even when no version is sent, so that two saves at the
	 * same moment can't mix.
	 */
	@Transactional
	public ListingResponse update(CurrentUser me, UUID id, ListingRequest req) {
		Listing listing = lockForEditing(me, id);
		if (req.version() != null && req.version() != listing.getVersion()) {
			throw ApiException.conflict("listing-changed",
					"Someone else changed this listing. Reload to see their changes.");
		}
		apply(listing, req);
		listing.textSaved();
		return single(listing, me);
	}

	/** Soft delete; only the owner or an admin (not co-faculty) can delete. */
	@Transactional
	public void delete(CurrentUser me, UUID id) {
		Listing listing = listings.lockActive(id);
		if (!me.isAdmin() && !listing.getOwner().getId().equals(me.id())) {
			throw ApiException.forbidden("Only the listing's owner can delete it.");
		}
		changeImage(listing, null);
		listing.markDeleted();
	}

	// ---------------------------------------------------------------- image

	@Transactional(readOnly = true)
	public byte[] image(UUID imageId) {
		return images.findShown(imageId).orElseThrow(() -> ApiException.notFound("Image")).getData();
	}

	/** For refusing an upload before reading it. setImage checks again, as this can change meanwhile. */
	@Transactional(readOnly = true)
	public void requireCanEdit(CurrentUser me, UUID id) {
		requireEditor(me, listings.requireActive(id));
	}

	/** Takes a JPEG from ThumbnailMaker, never the uploaded file itself. */
	@Transactional
	public ListingResponse setImage(CurrentUser me, UUID id, byte[] jpeg) {
		Listing listing = lockForEditing(me, id);
		changeImage(listing, images.saveAndFlush(new ListingImage(jpeg)).getId());
		entityManager.refresh(listing);
		return single(listing, me);
	}

	@Transactional
	public void removeImage(CurrentUser me, UUID id) {
		changeImage(lockForEditing(me, id), null);
	}

	/** Also deletes the previous image. The listing must be locked. */
	private void changeImage(Listing listing, UUID newImageId) {
		UUID previous = listing.getImageId();
		listings.setImageId(listing.getId(), newImageId);
		if (previous != null) {
			images.remove(previous);
		}
	}

	private Listing lockForEditing(CurrentUser me, UUID id) {
		Listing listing = listings.lockActive(id);
		requireEditor(me, listing);
		return listing;
	}

	private static void requireEditor(CurrentUser me, Listing listing) {
		if (!listing.canBeManagedBy(me.id(), me.isAdmin())) {
			throw ApiException.forbidden("Only this listing's faculty can edit it.");
		}
	}

	private ListingResponse single(Listing listing, CurrentUser me) {
		List<UUID> ids = List.of(listing.getId());
		long count = applications.countByListingIds(ids).stream().mapToLong(ListingCount::getCount).sum();
		Application mine = applications.findMine(me.id(), ids).stream().findFirst().orElse(null);
		return toResponse(listing, me, count, mine);
	}

	private static ListingResponse toResponse(Listing l, CurrentUser me, long count, Application mine) {
		MyApplicationRef ref = mine == null ? null
				: new MyApplicationRef(mine.getId(), mine.getStatus(), mine.getSubmittedAt());
		return ListingResponse.of(l, count, ref, l.canBeManagedBy(me.id(), me.isAdmin()));
	}

	private void apply(Listing l, ListingRequest req) {
		if (!MetaController.NATURE_OF_JOB.contains(req.natureOfJob())) {
			throw ApiException.badRequest("invalid-nature-of-job", "Unknown nature of job: " + req.natureOfJob());
		}
		for (String level : req.studentLevels()) {
			if (!MetaController.STUDENT_LEVELS.contains(level)) {
				throw ApiException.badRequest("invalid-student-level", "Unknown student level: " + level);
			}
		}

		l.setTitle(req.title().trim());
		l.setDescription(req.description().trim());
		l.setDepartment(departments.require(req.departmentId()));
		l.setNatureOfJob(req.natureOfJob());
		l.setCompensation(req.compensation().trim());
		l.setFacultyContact(req.facultyContact().trim());
		l.setPhdStudentContact(trimToNull(req.phdStudentContact()));
		l.setApplicationDeadline(req.applicationDeadline());
		l.setHoursPerWeek(req.hoursPerWeek().trim());
		l.setPrerequisites(trimToNull(req.prerequisites()));
		l.setApplicationRequirements(trimToNull(req.applicationRequirements()));
		l.setWebsite(trimToNull(req.website()));
		replace(l.getTerms(), req.terms().stream().map(String::trim).collect(Collectors.toSet()));
		replace(l.getStudentLevels(), req.studentLevels());
		replace(l.getFacultyMembers(), resolveFacultyMembers(l, req.facultyMemberEmails()));
	}

	/** Co-faculty must already have FACULTY or ADMIN accounts. */
	private Set<AppUser> resolveFacultyMembers(Listing listing, List<String> emails) {
		if (emails == null || emails.isEmpty()) {
			return Set.of();
		}
		List<String> wanted = emails.stream().map(e -> e.trim().toLowerCase()).distinct().toList();
		List<AppUser> found = users.findByEmailInIgnoreCase(wanted).stream()
			.filter(u -> u.getRole() != Role.STUDENT)
			.toList();
		Set<String> foundEmails = found.stream().map(u -> u.getEmail().toLowerCase()).collect(Collectors.toSet());
		Set<String> missing = new TreeSet<>(wanted);
		missing.removeAll(foundEmails);
		if (!missing.isEmpty()) {
			throw ApiException.badRequest("unknown-faculty",
					"No approved faculty account for: " + String.join(", ", missing));
		}
		Set<AppUser> members = new HashSet<>(found);
		members.removeIf(u -> u.getId().equals(listing.getOwner().getId()));
		return members;
	}

	private static <T> void replace(Set<T> target, Set<T> values) {
		target.retainAll(values);
		target.addAll(values);
	}

	private static String trimToNull(String s) {
		return s == null || s.isBlank() ? null : s.trim();
	}

	private static String blankToNull(String s) {
		return s == null || s.isBlank() ? null : s.trim();
	}
}
