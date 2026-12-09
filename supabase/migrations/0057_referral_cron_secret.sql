-- 0057_referral_cron_secret.sql
--
-- The referral-rewards Edge Function (0056) checks the hourly cron job's
-- x-referral-secret header. Rather than keep the same value in two places
-- (a function secret and the vault, where the cron job reads it), the
-- function can ask the database whether the header matches the vault's
-- 'referral_cron_secret'. Only the service role (the function) may ask.
--
-- Set up on a project, once:
--   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'referral_cron_secret');
-- and the cron job sends
--   (select decrypted_secret from vault.decrypted_secrets where name = 'referral_cron_secret').
-- plpgsql, so a database without the vault (the tests) can still create it.
create or replace function rpc_referral_cron_ok(p_secret text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  expected text;
begin
  if coalesce(length(p_secret), 0) < 32 then
    return false;
  end if;
  select decrypted_secret into expected from vault.decrypted_secrets where name = 'referral_cron_secret';
  return expected is not null and expected = p_secret;
end $$;

revoke all on function rpc_referral_cron_ok(text) from public, anon, authenticated;
grant execute on function rpc_referral_cron_ok(text) to service_role;
