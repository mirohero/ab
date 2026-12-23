begin;
create table study_private.staff (
  uid uuid primary key references auth.users(id) on delete cascade,
  permission text not null check(permission in ('admin','research'))
);
create table study_private.publications (
  version_id uuid primary key references public.study_versions(id),
  actor uuid not null, created_at timestamptz not null default now()
);
revoke all on study_private.staff, study_private.publications from public, anon, authenticated;

create function public.ab_admin(action text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  access_level text;
  vid uuid;
  start_day date;
  end_day date;
  d jsonb;
begin
  select permission into access_level from study_private.staff where uid=auth.uid();
  if access_level is null or (auth.jwt()->>'aal') is distinct from 'aal2'
     or (auth.jwt()->>'is_anonymous') is distinct from 'false' then
    raise exception 'Kein Zugriff' using errcode='42501';
  end if;
  if action='list' then
    return jsonb_build_object('role',access_level,'versions',coalesce((
      select jsonb_agg(to_jsonb(v) order by published desc, created_at desc)
      from public.study_versions v),'[]'::jsonb));
  end if;
  vid := (payload->>'version')::uuid;
  if action='publish' and access_level='admin' then
    lock table public.study_versions in share row exclusive mode;
    if vid is distinct from (select id from public.study_versions where published)
      then raise exception 'Version geändert. Bitte neu laden.'; end if;
    d := payload->'definition';
    if nullif(trim(payload->>'title'),'') is null
       or (d->'rules'->-1->'when') is distinct from '{}'::jsonb
       or exists(select from jsonb_array_elements((d->'rules') - (-1)) r where r->'when'='{}'::jsonb)
      then raise exception 'Titel und genau eine Standardregel am Ende erforderlich'; end if;
    update public.study_versions set published=false where published;
    -- The v2 validation trigger checks IDs, codes and references on insert.
    insert into public.study_versions(title,definition,published)
      values(trim(payload->>'title'),d,true) returning id into vid;
    insert into study_private.publications(version_id,actor) values(vid,auth.uid());
    return to_jsonb(vid);
  elsif action='report' then
    start_day := (payload->>'from')::date;
    end_day := (payload->>'until')::date;
    if end_day < start_day then raise exception 'Zeitraum ungültig'; end if;
    return (
      with runs as (
        select completed_at,answers,result from public.study_runs
        where version_id=vid
          and (start_day is null or started_at >= (start_day::timestamp at time zone 'UTC'))
          and (end_day is null or started_at < ((end_day+1)::timestamp at time zone 'UTC'))
      ), counts as (
        select a.key question,a.value item,count(*) n
        from runs cross join lateral jsonb_each_text(answers) a
        where completed_at is not null group by 1,2
        union all
        select null,result->>'id',count(*) from runs where completed_at is not null group by 2
      )
      select jsonb_build_object('total',count(*),'finished',count(completed_at),
        'counts',coalesce((select jsonb_agg(to_jsonb(c)) from counts c),'[]'::jsonb)) from runs
    );
  end if;
  raise exception 'Aktion nicht erlaubt' using errcode='42501';
end $$;
revoke all on function public.ab_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.ab_admin(text,jsonb) to authenticated;
commit;
