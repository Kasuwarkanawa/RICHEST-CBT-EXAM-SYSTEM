-- Set every active student account to the shared first-login PIN.
-- The Edge Function accepts 0000 only while pin_reset_required is true and
-- blocks dashboard access until the student creates a different private PIN.
update public.cbt_candidates
set pin_reset_required = true,
    pin_failed_attempts = 0,
    pin_locked_until = null,
    updated_at = now()
where is_active = true;
