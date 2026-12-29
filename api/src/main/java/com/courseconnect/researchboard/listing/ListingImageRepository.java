package com.courseconnect.researchboard.listing;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ListingImageRepository extends JpaRepository<ListingImage, UUID> {

	/** The image, if a listing that isn't deleted still shows it. */
	@Query("""
			select i from ListingImage i
			where i.id = :id and exists (
				select 1 from Listing l where l.imageId = i.id and l.deletedAt is null)
			""")
	Optional<ListingImage> findShown(@Param("id") UUID id);

	/** Deletes without loading the image data first, unlike deleteById. */
	@Modifying
	@Query("delete from ListingImage i where i.id = :id")
	void remove(@Param("id") UUID id);
}
