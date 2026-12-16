create table public.user_security_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  account_status text not null default 'active'
    check (account_status in ('active', 'inactive', 'suspended')),
  mfa_required boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.user_security_profiles is
  'Security state for identities provisioned through Supabase Auth; administrative accounts require MFA by default.';

create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_security_profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

alter table public.user_security_profiles enable row level security;

revoke all on public.user_security_profiles from anon, authenticated;
grant select on public.user_security_profiles to authenticated;

create policy "Users can read their own security profile"
  on public.user_security_profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create table public.auth_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text,
  revoked_at timestamptz
);

create index auth_sessions_user_active_idx
  on public.auth_sessions (user_id, last_seen_at desc)
  where revoked_at is null;

alter table public.auth_sessions enable row level security;
revoke all on public.auth_sessions from anon, authenticated;
