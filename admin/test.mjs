import {PGlite} from '@electric-sql/pglite'
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
const db=new PGlite({extensions:{pgcrypto}})
await db.exec('create schema extensions; create extension pgcrypto schema extensions')
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values(gen_random_uuid());
create function auth.uid() returns uuid language sql as 'select id from auth.users';
create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt')::jsonb$$;
set test.jwt='{"aal":"aal2","is_anonymous":false}';`)
for(const file of ['002_research','004_admin','005_access'])
  await db.exec(read('../supabase/migrations/'+file+'.sql','utf8'))
const call=async(action,payload={})=>(await db.query('select public.ab_admin($1,$2) data',[action,JSON.stringify(payload)])).rows[0].data
await assert.rejects(call('list'),/Kein Zugriff/)
await db.exec("insert into study_private.staff select id,'admin' from auth.users; set role authenticated")
const draft={title:'Test',definition:JSON.parse(read('../supabase/definition.example.json'))}
const version=await call('publish',draft)
await assert.rejects(call('publish',draft),/Version geändert/)
await assert.rejects(call('publish',{...draft,version,definition:{...draft.definition,questions:[]}}))
assert.equal((await call('list')).versions[0].published,true)
await db.exec(`reset role; update study_private.staff set permission='research';
insert into public.study_runs(user_id,version_id,completed_at,answers,result)
select auth.uid(),id,now(),'{"topic":"software"}','{"id":"high"}' from public.study_versions;
set role authenticated`)
await assert.rejects(call('publish',{...draft,version}),/nicht erlaubt/)
await assert.rejects(db.query('select * from public.study_runs'))
const report=await call('report',{version})
assert.equal(report.finished,1)
assert.equal(report.counts.length,2)
assert.equal((await call('report',{version,until:'2001-01-01'})).total,0)
for(const jwt of ['{"aal":"aal1","is_anonymous":false}','{"aal":"aal2","is_anonymous":true}']){
  await db.exec("set test.jwt='"+jwt+"'")
  await assert.rejects(call('list'),/Kein Zugriff/)
}
const settings=async payload=>(await db.query('select public.ab_settings($1) data',[JSON.stringify(payload)])).rows[0].data
const request=async (action='visit',code=null)=>(await db.query(
  'select public.study_call(gen_random_uuid(),$1,null,null,$2) data',[action,code])).rows[0].data
await db.exec(`set test.jwt='{"aal":"aal2","is_anonymous":false,"session_id":"one"}'`)
await assert.rejects(settings(null),/Kein Zugriff/)
await db.exec("reset role; update study_private.staff set permission='admin'; set role authenticated")
const cfg=await settings({revision:1,enabled:true,paused:false,code:'Test1234'})
assert.equal(cfg.secret_hash,undefined)
assert.equal((await request()).error,'CODE_REQUIRED')
await assert.rejects(db.query("select study_private.study_call(gen_random_uuid(),'visit')"))
for(let i=1;i<=5;i++)
  assert.equal((await request('unlock','Wrong123')).error,i===5?'CODE_LIMIT':'CODE_INVALID')
assert.equal((await request('unlock','Test1234')).error,'CODE_LIMIT')
assert.equal((await settings(null)).failures,5)
await db.exec(`reset role; update study_private.access_sessions set expires=now()-interval '1 minute'; set role authenticated`)
assert.equal((await request('unlock','Test1234')).ok,true)
assert.ok((await request()).data.questions.length)
await settings({...cfg,paused:true})
assert.equal((await request()).error,'STUDY_CLOSED')
await settings({...cfg,revision:3,starts:'2099-01-01'})
assert.equal((await request()).error,'STUDY_CLOSED')
await settings({...cfg,revision:4,code:'Change12'})
assert.equal((await request()).error,'CODE_REQUIRED')
assert.equal((await request('unlock','Test1234')).error,'CODE_INVALID')
await db.exec('reset role')
assert.equal((await db.query("select count(*)::int n from study_private.requests r where r::text like '%Test1234%'")).rows[0].n,0)
await db.close()
