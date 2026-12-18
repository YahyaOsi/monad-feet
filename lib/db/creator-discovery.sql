-- Additive rollout for existing databases. Apply before starting the new API.
-- Existing posts and drafts retain their signed content commitments unchanged.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_description text;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS teaser_text text;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS teaser_image_url text;
ALTER TABLE post_drafts ADD COLUMN IF NOT EXISTS teaser_text text;
ALTER TABLE post_drafts ADD COLUMN IF NOT EXISTS teaser_image_url text;
COMMIT;
