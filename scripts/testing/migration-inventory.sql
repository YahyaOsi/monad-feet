-- Read-only aggregate inventory. No wallets, content, hashes or writes.
SELECT 'users' AS kind, count(*) AS total, count(registration_tx_hash) AS with_hash,
  0::bigint AS evidence_count FROM users
UNION ALL SELECT 'verified_registrations', count(*), count(tx_hash), count(*) FROM verified_registrations
UNION ALL SELECT 'posts', count(*), count(on_chain_tx_hash), count(chain_verified_at) FROM posts
UNION ALL SELECT 'post_likes', count(*), count(on_chain_tx_hash), count(chain_verified_at) FROM post_likes
UNION ALL SELECT 'subscription_quotes', count(*), count(consumed_hash),
  count(*) FILTER (WHERE contract IS NOT NULL AND chain_id IS NOT NULL) FROM subscription_quotes
UNION ALL SELECT 'subscription_payments', count(*), count(tx_hash), 0::bigint FROM subscription_payments
UNION ALL SELECT 'subscriptions', count(*), count(tx_hash),
  count(*) FILTER (WHERE expires_at > now()) FROM subscriptions;
-- evidence_count for subscriptions means unexpired rows, NOT verified access.
-- A valid paid entitlement additionally requires its matching payment ledger.
