package com.courseconnect.researchboard.listing;

import java.time.Instant;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import com.courseconnect.researchboard.department.Department;
import com.courseconnect.researchboard.user.AppUser;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/**
 * A research position. Deleting one only sets deletedAt, so applicants keep
 * seeing their application history.
 */
@Entity
@Table(name = "listing")
public class Listing {

	@Id
	@GeneratedValue(strategy = GenerationType.UUID)
	private UUID id;

	@Column(nullable = false)
	private String title;

	@Column(nullable = false)
	private String description;

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "department_id")
	private Department department;

	@Column(name = "nature_of_job")
	private String natureOfJob;

	private String compensation;

	@Column(name = "faculty_contact")
	private String facultyContact;

	@Column(name = "phd_student_contact")
	private String phdStudentContact;

	@Column(name = "application_deadline")
	private LocalDate applicationDeadline;

	@Column(name = "hours_per_week")
	private String hoursPerWeek;

	private String prerequisites;

	@Column(name = "application_requirements")
	private String applicationRequirements;

	private String website;

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "owner_id", updatable = false)
	private AppUser owner;

	@ElementCollection
	@CollectionTable(name = "listing_term", joinColumns = @JoinColumn(name = "listing_id"))
	@Column(name = "term")
	private Set<String> terms = new HashSet<>();

	@ElementCollection
	@CollectionTable(name = "listing_student_level", joinColumns = @JoinColumn(name = "listing_id"))
	@Column(name = "level")
	private Set<String> studentLevels = new HashSet<>();

	/** Other faculty who can edit the listing and review its applicants. */
	@ManyToMany
	@JoinTable(name = "listing_faculty_member", joinColumns = @JoinColumn(name = "listing_id"),
			inverseJoinColumns = @JoinColumn(name = "user_id"))
	private Set<AppUser> facultyMembers = new HashSet<>();

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt = Instant.now();

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt = Instant.now();

	@Column(name = "deleted_at")
	private Instant deletedAt;

	/**
	 * Read-only here, so that saving a listing can't put back an image that was
	 * replaced meanwhile. ListingRepository.setImageId changes it.
	 */
	@Column(name = "image_id", insertable = false, updatable = false)
	private UUID imageId;

	/**
	 * Goes up on every text save, so an out-of-date edit can be refused. Not a
	 * JPA @Version: image changes and deleting mustn't count as text edits.
	 */
	@Column(nullable = false)
	private long version;

	protected Listing() {
	}

	public Listing(AppUser owner) {
		this.owner = owner;
	}

	/** Owner, a listed faculty member, or any admin. */
	public boolean canBeManagedBy(UUID userId, boolean isAdmin) {
		return isAdmin || owner.getId().equals(userId)
				|| facultyMembers.stream().anyMatch(m -> m.getId().equals(userId));
	}

	public boolean isDeleted() {
		return deletedAt != null;
	}

	public void markDeleted() {
		deletedAt = Instant.now();
	}

	/** Call on every text save, with the row locked (see ListingRepository.lockActive). */
	public void textSaved() {
		updatedAt = Instant.now();
		version++;
	}

	public UUID getId() {
		return id;
	}

	public String getTitle() {
		return title;
	}

	public void setTitle(String title) {
		this.title = title;
	}

	public String getDescription() {
		return description;
	}

	public void setDescription(String description) {
		this.description = description;
	}

	public Department getDepartment() {
		return department;
	}

	public void setDepartment(Department department) {
		this.department = department;
	}

	public String getNatureOfJob() {
		return natureOfJob;
	}

	public void setNatureOfJob(String natureOfJob) {
		this.natureOfJob = natureOfJob;
	}

	public String getCompensation() {
		return compensation;
	}

	public void setCompensation(String compensation) {
		this.compensation = compensation;
	}

	public String getFacultyContact() {
		return facultyContact;
	}

	public void setFacultyContact(String facultyContact) {
		this.facultyContact = facultyContact;
	}

	public String getPhdStudentContact() {
		return phdStudentContact;
	}

	public void setPhdStudentContact(String phdStudentContact) {
		this.phdStudentContact = phdStudentContact;
	}

	public LocalDate getApplicationDeadline() {
		return applicationDeadline;
	}

	public void setApplicationDeadline(LocalDate applicationDeadline) {
		this.applicationDeadline = applicationDeadline;
	}

	public String getHoursPerWeek() {
		return hoursPerWeek;
	}

	public void setHoursPerWeek(String hoursPerWeek) {
		this.hoursPerWeek = hoursPerWeek;
	}

	public String getPrerequisites() {
		return prerequisites;
	}

	public void setPrerequisites(String prerequisites) {
		this.prerequisites = prerequisites;
	}

	public String getApplicationRequirements() {
		return applicationRequirements;
	}

	public void setApplicationRequirements(String applicationRequirements) {
		this.applicationRequirements = applicationRequirements;
	}

	public String getWebsite() {
		return website;
	}

	public void setWebsite(String website) {
		this.website = website;
	}

	public AppUser getOwner() {
		return owner;
	}

	public Set<String> getTerms() {
		return terms;
	}

	public Set<String> getStudentLevels() {
		return studentLevels;
	}

	public Set<AppUser> getFacultyMembers() {
		return facultyMembers;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}

	public UUID getImageId() {
		return imageId;
	}

	public long getVersion() {
		return version;
	}
}
