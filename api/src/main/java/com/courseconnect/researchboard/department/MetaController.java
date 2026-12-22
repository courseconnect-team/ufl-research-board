package com.courseconnect.researchboard.department;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Public reference data for pickers and filters. */
@RestController
@RequestMapping("/api/v1")
public class MetaController {

	public static final List<String> STUDENT_LEVELS = List.of("Freshman", "Sophomore", "Junior", "Senior",
			"Graduate");

	public static final List<String> NATURE_OF_JOB = List.of("Research Assistant", "Lab Assistant",
			"Teaching Assistant", "Field Work", "Data Analysis", "Other");

	public static final int TERMS_AHEAD = 6;

	private final DepartmentRepository departments;
	private final Clock clock;

	MetaController(DepartmentRepository departments, Clock clock) {
		this.departments = departments;
		this.clock = clock;
	}

	public record DepartmentResponse(String id, String code, String fullName) {
	}

	public record OptionsResponse(List<String> studentLevels, List<String> terms, List<String> natureOfJob) {
	}

	@GetMapping("/departments")
	List<DepartmentResponse> departments() {
		return departments.findAllByOrderByCodeAsc().stream()
			.map(d -> new DepartmentResponse(d.getId(), d.getCode(), d.getFullName()))
			.toList();
	}

	@GetMapping("/meta/options")
	OptionsResponse options() {
		return new OptionsResponse(STUDENT_LEVELS, upcomingTerms(LocalDate.now(clock), TERMS_AHEAD), NATURE_OF_JOB);
	}

	/**
	 * The current term and the ones after it, e.g. "Spring 2027", "Summer 2027".
	 * Replaces the hard-coded TERMS list that had to be edited every year.
	 */
	public static List<String> upcomingTerms(LocalDate today, int count) {
		String[] seasons = { "Spring", "Summer", "Fall" };
		int month = today.getMonthValue();
		int season = month <= 4 ? 0 : month <= 7 ? 1 : 2;
		int year = today.getYear();
		List<String> terms = new ArrayList<>();
		for (int i = 0; i < count; i++) {
			terms.add(seasons[season] + " " + year);
			if (++season == seasons.length) {
				season = 0;
				year++;
			}
		}
		return terms;
	}
}
