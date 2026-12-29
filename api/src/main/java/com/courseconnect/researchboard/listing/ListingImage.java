package com.courseconnect.researchboard.listing;

import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A listing's thumbnail. Never changed: a new upload gets a new row and id. */
@Entity
@Table(name = "listing_image")
public class ListingImage {

	@Id
	@GeneratedValue(strategy = GenerationType.UUID)
	private UUID id;

	/** A JPEG made by ThumbnailMaker. */
	@Column(nullable = false, updatable = false)
	private byte[] data;

	protected ListingImage() {
	}

	ListingImage(byte[] data) {
		this.data = data;
	}

	public UUID getId() {
		return id;
	}

	public byte[] getData() {
		return data;
	}
}
