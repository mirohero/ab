import {PGlite} from '@electric-sql/pglite'
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values(gen_random_uuid());
create function auth.uid() returns uuid language sql as 'select id from auth.users';
create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt')::jsonb$$;
set test.jwt='{"aal":"aal2","is_anonymous":false}';`)
for(const file of ['002_research','004_admin'])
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
await db.close()
