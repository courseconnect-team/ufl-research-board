package com.courseconnect.researchboard.listing;

import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.courseconnect.researchboard.common.ApiException;
import com.courseconnect.researchboard.listing.ListingDtos.ListingResponse;
import com.courseconnect.researchboard.security.CurrentUser;

@RestController
@RequestMapping("/api/v1")
public class ListingImageController {

	/** The largest upload accepted, in bytes. */
	static final int MAX_BYTES = 2 * 1024 * 1024;

	private final ListingService service;
	private final ThumbnailMaker thumbnails;

	ListingImageController(ListingService service, ThumbnailMaker thumbnails) {
		this.service = service;
		this.thumbnails = thumbnails;
	}

	/**
	 * The body is the image file itself. It's a stream, not a byte[], so that
	 * nothing is read before the permission check and never more than the limit.
	 * Decoding happens between two short transactions, holding no database connection.
	 */
	@PutMapping("/listings/{id}/image")
	@PreAuthorize("hasAnyRole('FACULTY', 'ADMIN')")
	ListingResponse replace(@AuthenticationPrincipal CurrentUser me, @PathVariable UUID id, InputStream body)
			throws IOException {
		service.requireCanEdit(me, id);
		byte[] file = body.readNBytes(MAX_BYTES + 1);
		if (file.length > MAX_BYTES) {
			throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "image-too-large", "Images can be at most 2 MB.");
		}
		return service.setImage(me, id, thumbnails.make(file));
	}

	@DeleteMapping("/listings/{id}/image")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	@PreAuthorize("hasAnyRole('FACULTY', 'ADMIN')")
	void remove(@AuthenticationPrincipal CurrentUser me, @PathVariable UUID id) {
		service.removeImage(me, id);
	}

	/**
	 * Browsers may keep their own copy for an hour; shared caches may not, because
	 * images need a sign-in. Vary limits a copy to the token that fetched it, so the
	 * next person on a shared browser never gets it. It's added to CORS's Vary values.
	 */
	@GetMapping("/listing-images/{imageId}")
	ResponseEntity<byte[]> get(@PathVariable UUID imageId) {
		return ResponseEntity.ok()
			.contentType(MediaType.IMAGE_JPEG)
			.header(HttpHeaders.CACHE_CONTROL, "private, max-age=3600")
			.varyBy(HttpHeaders.AUTHORIZATION)
			.body(service.image(imageId));
	}
}
