package com.courseconnect.researchboard.user;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import com.courseconnect.researchboard.department.Department;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

/** A research board account. Identity comes from Firebase; the role lives here. */
@Entity
@Table(name = "app_user")
public class AppUser {

	/**
	 * Firebase uid prefix of the made-up accounts SampleDataSeeder adds to the dev
	 * database. No real Firebase uid looks like this.
	 */
	public static final String SAMPLE_UID_PREFIX = "sample-data:";

	@Id
	private UUID id;

	@Column(name = "firebase_uid", nullable = false, unique = true, updatable = false)
	private String firebaseUid;

	@Column(nullable = false, columnDefinition = "citext") // case-insensitive unique
	private String email;

	@Column(name = "first_name")
	private String firstName;

	@Column(name = "last_name")
	private String lastName;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false)
	private Role role = Role.STUDENT;

	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "department_id")
	private Department department;

	private String phone;

	private String degree;

	private BigDecimal gpa;

	@Column(name = "graduation_date")
	private LocalDate graduationDate;

	@Column(name = "created_at", nullable = false, insertable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false, insertable = false)
	private Instant updatedAt;

	protected AppUser() {
	}

	@PreUpdate
	void touch() {
		updatedAt = Instant.now();
	}

	public String displayName() {
		String name = ((firstName == null ? "" : firstName) + " " + (lastName == null ? "" : lastName)).trim();
		return name.isEmpty() ? email : name;
	}

	public UUID getId() {
		return id;
	}

	public String getFirebaseUid() {
		return firebaseUid;
	}

	public String getEmail() {
		return email;
	}

	public void setEmail(String email) {
		this.email = email;
	}

	public String getFirstName() {
		return firstName;
	}

	public void setFirstName(String firstName) {
		this.firstName = firstName;
	}

	public String getLastName() {
		return lastName;
	}

	public void setLastName(String lastName) {
		this.lastName = lastName;
	}

	public Role getRole() {
		return role;
	}

	public void setRole(Role role) {
		this.role = role;
	}

	public Department getDepartment() {
		return department;
	}

	public void setDepartment(Department department) {
		this.department = department;
	}

	public String getPhone() {
		return phone;
	}

	public void setPhone(String phone) {
		this.phone = phone;
	}

	public String getDegree() {
		return degree;
	}

	public void setDegree(String degree) {
		this.degree = degree;
	}

	public BigDecimal getGpa() {
		return gpa;
	}

	public void setGpa(BigDecimal gpa) {
		this.gpa = gpa;
	}

	public LocalDate getGraduationDate() {
		return graduationDate;
	}

	public void setGraduationDate(LocalDate graduationDate) {
		this.graduationDate = graduationDate;
	}

	public Instant getCreatedAt() {
		return createdAt;
	}
}
