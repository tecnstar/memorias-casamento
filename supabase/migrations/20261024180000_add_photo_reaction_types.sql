alter table public.reactions
  add column reaction_type text not null default 'like'
  check (reaction_type in ('like', 'fire', 'cheers', 'confetti', 'love'));
