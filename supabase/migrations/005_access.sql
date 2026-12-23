begin;
create table study_private.access_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  paused boolean not null default false,
  starts timestamptz, ends timestamptz,
  secret_hash text, revision bigint not null default 1,
  failures bigint not null default 0,
  check(not enabled or secret_hash is not null),
  check(ends > starts)
);
insert into study_private.access_config default values;
create table study_private.access_sessions (
  sid bytea primary key, mistakes timestamptz[] not null default '{}',
  granted_until timestamptz, revision bigint, expires timestamptz not null
);
create index access_expiry on study_private.access_sessions(expires);
alter table study_private.access_config enable row level security;
alter table study_private.access_sessions enable row level security;
revoke all on study_private.access_config,study_private.access_sessions from public,anon,authenticated;

create function public.ab_settings(payload jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c study_private.access_config; new_code text:=nullif(payload->>'code','');
begin
  if (auth.jwt()->>'aal') is distinct from 'aal2'
     or (auth.jwt()->>'is_anonymous') is distinct from 'false'
     or not exists(select from study_private.staff where uid=auth.uid() and permission='admin')
    then raise exception 'Kein Zugriff' using errcode='42501'; end if;
  if payload is not null and payload <> 'null'::jsonb then
    if new_code is not null and new_code !~ '^[A-Za-z0-9]{8}$' then
      raise exception 'Bitte acht Buchstaben oder Ziffern eingeben.';
    end if;
    update study_private.access_config set
      enabled=(payload->>'enabled')::boolean, paused=(payload->>'paused')::boolean,
      starts=(payload->>'starts')::timestamptz, ends=(payload->>'ends')::timestamptz,
      secret_hash=case when new_code is null then secret_hash
        else extensions.crypt(new_code,extensions.gen_salt('bf',10)) end,
      revision=revision+1
      where revision=(payload->>'revision')::bigint;
    if not found then raise exception 'Einstellungen wurden geändert. Bitte neu laden.'; end if;
  end if;
  select * into strict c from study_private.access_config;
  return (to_jsonb(c)-'secret_hash'-'singleton')||jsonb_build_object('configured',c.secret_hash is not null);
end $$;

-- Keep the existing request cache and research actions behind the gate.
alter function public.study_call(uuid,text,uuid,text,text) set schema study_private;
revoke all on function study_private.study_call(uuid,text,uuid,text,text) from public,anon,authenticated;
create function public.study_call(p_request uuid,p_action text,p_run uuid default null,
 p_question text default null,p_option text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  c study_private.access_config;
  k bytea; s study_private.access_sessions;
  t timestamptz:=clock_timestamp(); attempts timestamptz[];
  denied jsonb:='{"ok":false,"error":"CODE_REQUIRED"}';
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into strict c from study_private.access_config;
  if c.paused or t<c.starts or t>=c.ends then
    return jsonb_build_object('ok',false,'error','STUDY_CLOSED');
  end if;
  if c.enabled then
    k:=sha256(convert_to(nullif(auth.jwt()->>'session_id',''),'UTF8'));
    if k is null then return denied; end if;
    if p_action='unlock' then
      perform pg_advisory_xact_lock(hashtextextended(encode(k,'hex'),820029));
      t:=clock_timestamp();
      delete from study_private.access_sessions where expires<=t;
      select * into s from study_private.access_sessions where sid=k;
      attempts:=array(select x from unnest(s.mistakes) x where x>t-interval '15 minutes' order by x);
      if cardinality(attempts)<5 then
        if not study_private.take_limit('access_global',300) then
          return '{"ok":false,"error":"RATE_LIMIT","retry_after":60}'::jsonb;
        end if;
        if p_option ~ '^[A-Za-z0-9]{8}$' and extensions.crypt(p_option,c.secret_hash)=c.secret_hash then
          insert into study_private.access_sessions(sid,mistakes,granted_until,revision,expires)
            values(k,attempts,t+interval '2 hours',c.revision,t+interval '2 hours')
            on conflict(sid) do update set mistakes=excluded.mistakes,granted_until=excluded.granted_until,
              revision=excluded.revision,expires=excluded.expires;
          return '{"ok":true,"data":{}}'::jsonb;
        end if;
        attempts:=array_append(attempts,t);
        insert into study_private.access_sessions(sid,mistakes,expires)
          values(k,attempts,t+interval '15 minutes')
          on conflict(sid) do update set mistakes=excluded.mistakes,expires=excluded.expires,granted_until=null;
        update study_private.access_config set failures=failures+1;
      end if;
      if cardinality(attempts)>=5 then
        return jsonb_build_object('ok',false,'error','CODE_LIMIT','retry_after',
          greatest(1,ceil(extract(epoch from attempts[1]+interval '15 minutes'-t))));
      end if;
      return '{"ok":false,"error":"CODE_INVALID"}'::jsonb;
    end if;
    if not exists(select from study_private.access_sessions where sid=k and revision=c.revision and granted_until>t)
      then return denied; end if;
  end if;
  if p_action='unlock' then return '{"ok":true,"data":{}}'::jsonb; end if;
  return study_private.study_call(p_request,p_action,p_run,p_question,p_option);
end $$;
revoke all on function public.ab_settings(jsonb),public.study_call(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.ab_settings(jsonb),public.study_call(uuid,text,uuid,text,text) to authenticated;
commit;
