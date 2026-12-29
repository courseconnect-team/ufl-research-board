-- The optional thumbnail on a listing. It has its own table so that searching
-- listings never reads image data.
CREATE TABLE listing_image (
    id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    data bytea NOT NULL              -- always a JPEG that the API encoded itself
);

ALTER TABLE listing
    ADD COLUMN image_id uuid REFERENCES listing_image (id),
    -- Goes up on every text save, so an out-of-date edit can be refused.
    ADD COLUMN version  bigint NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX uq_listing_image ON listing (image_id);
