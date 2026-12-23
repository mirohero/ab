import {JSDOM} from 'jsdom'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {readFileSync as read} from 'node:fs'
const definition=JSON.parse(read('../supabase/definition.example.json'))
let published,download,settings={revision:1,failures:0}
const {window:w}=new JSDOM(read('index.html','utf8'),{runScripts:'outside-only',url:'https://example.org/'})
w.structuredClone=structuredClone
w.TextEncoder=TextEncoder
w.TextDecoder=TextDecoder
w.Blob=Blob
w.Response=Response
w.URL.createObjectURL=b=>{download=b;return 'blob:test'}
w.HTMLAnchorElement.prototype.click=()=>{}
w.confirm=()=>true
w.mock={auth:{
  signInWithPassword:()=>({}),mfa:{listFactors:()=>({data:{totp:[{id:'a'}]}}),challengeAndVerify:()=>({})}
},rpc:(action,{action:a,payload})=>{
  if(action==='ab_settings')return {data:settings=payload||settings}
  if(a==='publish')published=payload
  return {data:a==='list'?{role:'admin',versions:[{published:true,id:'abc',title:'=Test',created_at:'2026-01-01',definition}]}:{total:3,finished:2,counts:[]}}
}}
const bundle=await build({entryPoints:['app.js'],bundle:true,write:false,plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/supabase-js|app_config.json/},args=>({path:args.path,namespace:'mock'}))
  b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path.includes('config')?
    'export default {SUPABASE_URL:"test",SUPABASE_PUBLISHABLE_KEY:"test"}':'export const createClient=()=>window.mock'}))
}}]})
w.eval(bundle.outputFiles[0].text)
const doc=w.document
async function wait(){
  for(let i=0;i<200 && doc.querySelector('main').inert;i++)await new Promise(r=>setTimeout(r,10))
  assert.equal(doc.querySelector('aside').textContent,'')
}
async function click(name){
  Array.from(doc.querySelectorAll('button')).find(b=>b.textContent===name).click()
  await wait()
}
await wait()
for(let i=0;i<2;i++){doc.querySelector('form').onsubmit({preventDefault(){}});await wait()}
assert.equal(doc.querySelector('b').textContent,'3')
await click('CSV speichern')
assert.match(await download.text(),/Durchläufe/)
await click('Excel speichern')
assert.equal((await download.slice(0,2).text()),'PK')
await click('Fragebogen')
const first=doc.querySelector('section input')
first.value='Frage geändert'
first.oninput()
await click('Veröffentlichen')
assert.equal(published.definition.questions[0].title,'Frage geändert')
assert.deepEqual(JSON.stringify(published.definition.rules),JSON.stringify(definition.rules))
await click('Studieneinstellungen')
await click('Code generieren')
await click('Einstellungen speichern')
assert.equal(settings.enabled,true)
assert.match(settings.code,/^[A-Z0-9]{8}$/)
w.close()
