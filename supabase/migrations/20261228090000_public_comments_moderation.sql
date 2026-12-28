-- Public website comments are held for moderation before publication.
create table if not exists public.cbt_public_comments (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 2 and 60),
  comment_text text not null check (char_length(comment_text) between 10 and 1200),
  status text not null default 'pending' check (status in ('pending','approved','rejected','hidden')),
  client_fingerprint text not null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

create index if not exists cbt_public_comments_status_created_idx
  on public.cbt_public_comments (status, created_at desc);
create index if not exists cbt_public_comments_fingerprint_created_idx
  on public.cbt_public_comments (client_fingerprint, created_at desc);

alter table public.cbt_public_comments enable row level security;
revoke all on public.cbt_public_comments from anon, authenticated;
grant all on public.cbt_public_comments to service_role;

comment on table public.cbt_public_comments is
  'Public homepage comments. All submissions remain pending until an authorized Super Admin approves them.';
