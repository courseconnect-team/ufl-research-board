package com.courseconnect.researchboard.listing;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.courseconnect.researchboard.common.ApiException;
import com.courseconnect.researchboard.user.AppUser;

import jakarta.persistence.LockModeType;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;

public interface ListingRepository extends JpaRepository<Listing, UUID>, JpaSpecificationExecutor<Listing> {

	default Optional<Listing> findActive(UUID id) {
		return findById(id).filter(l -> !l.isDeleted());
	}

	default Listing requireActive(UUID id) {
		return findActive(id).orElseThrow(() -> ApiException.notFound("Listing"));
	}

	/**
	 * Locks the listing's row until the transaction ends, so changes to one listing
	 * happen one after another. Call it before anything else loads the listing in
	 * the transaction: then the row and its collections are read after the wait,
	 * and include what the previous transaction saved.
	 */
	default Listing lockActive(UUID id) {
		return lockById(id).filter(l -> !l.isDeleted()).orElseThrow(() -> ApiException.notFound("Listing"));
	}

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select l from Listing l where l.id = :id")
	Optional<Listing> lockById(@Param("id") UUID id);

	/** Changes only this column. The Listing in memory keeps its old value until it's refreshed. */
	@Modifying
	@Query("update Listing l set l.imageId = :imageId where l.id = :id")
	void setImageId(@Param("id") UUID id, @Param("imageId") UUID imageId);

	/** How close a search word must be to a word in the text to count as a match (0-1). */
	double FUZZY_THRESHOLD = 0.5;

	/** At most this many search words are used; more add little and cost a lot. */
	int MAX_SEARCH_WORDS = 8;

	/**
	 * Filters for GET /listings; every argument is optional. With q, at least one
	 * word must appear in the title or description, exactly or nearly (typos,
	 * partial words), and results are ordered by how well they match: more words
	 * and title matches first.
	 */
	static Specification<Listing> search(String departmentId, String level, String term, String q,
			UUID managedBy) {
		return (root, query, cb) -> {
			List<Predicate> predicates = new ArrayList<>();
			predicates.add(cb.isNull(root.get("deletedAt")));
			if (departmentId != null) {
				predicates.add(cb.equal(root.get("department").get("id"), departmentId));
			}
			// Subqueries, not joins: no duplicate rows, so no DISTINCT to clash with ordering by relevance.
			if (level != null) {
				predicates.add(cb.exists(containing(query, cb, root, "studentLevels", level)));
			}
			if (term != null) {
				predicates.add(cb.exists(containing(query, cb, root, "terms", term)));
			}
			if (managedBy != null) {
				// Owner, or listed as co-faculty.
				Subquery<Integer> sub = query.subquery(Integer.class);
				Root<Listing> other = sub.from(Listing.class);
				Join<Listing, AppUser> member = other.join("facultyMembers");
				sub.select(cb.literal(1))
					.where(cb.equal(other, root), cb.equal(member.get("id"), managedBy));
				predicates.add(cb.or(cb.equal(root.get("owner").get("id"), managedBy), cb.exists(sub)));
			}
			List<String> words = q == null ? List.of()
					: Arrays.stream(q.toLowerCase(Locale.ROOT).trim().split("\\s+"))
						.filter(w -> !w.isEmpty())
						.distinct()
						.limit(MAX_SEARCH_WORDS)
						.toList();
			if (!words.isEmpty()) {
				Expression<String> title = cb.lower(root.get("title"));
				Expression<String> text = cb.concat(cb.concat(title, " "), cb.lower(root.get("description")));
				Expression<Double> score = null;
				List<Predicate> wordMatches = new ArrayList<>();
				for (String word : words) {
					Predicate exact = cb.like(text, "%" + escapeLike(word) + "%", '\\');
					if (word.length() < 3) {
						wordMatches.add(exact); // too short for trigrams to tell words apart
						continue;
					}
					Expression<Double> inText = similarity(cb, word, text);
					wordMatches.add(cb.or(exact, cb.ge(inText, FUZZY_THRESHOLD)));
					// A title match counts double.
					Expression<Double> wordScore = cb.sum(cb.prod(similarity(cb, word, title), 2.0), inText);
					score = score == null ? wordScore : cb.sum(score, wordScore);
				}
				// Any one word is enough; listings matching more words score higher.
				predicates.add(cb.or(wordMatches.toArray(Predicate[]::new)));
				if (score != null && query != null && !Long.class.equals(query.getResultType())) {
					query.orderBy(cb.desc(score), cb.desc(root.get("createdAt")));
				}
			}
			return cb.and(predicates.toArray(Predicate[]::new));
		};
	}

	private static Subquery<Integer> containing(CriteriaQuery<?> query, CriteriaBuilder cb, Root<Listing> root,
			String collection, String value) {
		Subquery<Integer> sub = query.subquery(Integer.class);
		Root<Listing> other = sub.from(Listing.class);
		Join<Listing, String> values = other.join(collection);
		return sub.select(cb.literal(1)).where(cb.equal(other, root), cb.equal(values, value));
	}

	/** pg_trgm's word_similarity: how well the word matches some part of the text, 0-1. */
	private static Expression<Double> similarity(CriteriaBuilder cb, String word, Expression<String> text) {
		return cb.function("word_similarity", Double.class, cb.literal(word), text);
	}

	private static String escapeLike(String s) {
		return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
	}
}
