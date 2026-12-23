import {createClient} from '@supabase/supabase-js'
import writeExcel from 'write-excel-file/universal-single-thread'
import config from '../config/app_config.json'
import {editor} from './editor.js'

const main=document.querySelector('article'), nav=document.querySelector('nav')
const alert=document.querySelector('aside')
const node=(parent,tag,text='',props={})=>{
  const e=Object.assign(document.createElement(tag),{textContent:text},props)
  parent.append(e)
  return e
}
let busy=false
const run=async fn=>{
  if(busy)return
  busy=true
  alert.textContent=''
  document.querySelector('main').inert=nav.inert=true
  try{await fn()}catch(err){
    alert.textContent=err.message || 'Anfrage fehlgeschlagen'
    window.scrollTo(0,0)
  }finally{busy=false;document.querySelector('main').inert=nav.inert=false}
}
const button=(p,title,fn,primary=false)=>node(p,'button',title,{
  type:'button',className:primary?'primary':'',onclick:()=>run(fn)
})
const field=(p,label,type)=>node(node(p,'label',label),'input','',{type,required:true})
function check({data,error}){if(error)throw error;return data}
let client, versions, role, timeout
const rpc=async(action,payload={})=>check(await client.rpc('ab_admin',{action,payload}))
function logout(){
  client.auth.signOut({scope:'local'}).catch(()=>{})
  location.reload()
}
function resetTimer(){
  clearTimeout(timeout)
  timeout=setTimeout(logout,15*60*1000)
}
function login(){
  if(!config.SUPABASE_URL || !config.SUPABASE_PUBLISHABLE_KEY)
    throw Error('Supabase-Konfiguration fehlt.')
  client=createClient(config.SUPABASE_URL,config.SUPABASE_PUBLISHABLE_KEY,{
    auth:{persistSession:false,detectSessionInUrl:false,storageKey:'ab-admin'}
  })
  main.replaceChildren()
  const form=node(main,'form')
  node(form,'h1','Teamzugang')
  node(form,'p','Mit dem freigeschalteten Studienkonto anmelden.')
  const email=field(form,'E-Mail','email'), password=field(form,'Passwort','password')
  node(form,'button','Weiter',{className:'primary'})
  form.onsubmit=e=>{
    e.preventDefault()
    run(async()=>{
      check(await client.auth.signInWithPassword({email:email.value.trim(),password:password.value}))
      password.value=''
      button(nav,'Abmelden',logout)
      for(const event of ['pointerdown','keydown'])window.addEventListener(event,resetTimer)
      resetTimer()
      const mfa=client.auth.mfa
      let factor=check(await mfa.listFactors()).totp[0]
      form.replaceChildren()
      node(form,'h2','Zweiter Faktor')
      if(!factor){
        factor=check(await mfa.enroll({factorType:'totp',issuer:'AB Forschung'}))
        node(form,'p','QR-Code mit der Authenticator-App scannen und den Code bestätigen.')
        node(form,'img','',{src:factor.totp.qr_code,alt:'TOTP einrichten'})
      }
      const code=field(form,'Sechsstelliger Code','text')
      code.pattern='[0-9]{6}'
      code.inputMode='numeric'
      node(form,'button','Bestätigen',{className:'primary'})
      form.onsubmit=e=>{
        e.preventDefault()
        run(async()=>{
          check(await mfa.challengeAndVerify({factorId:factor.id,code:code.value}))
          main.replaceChildren()
          await load()
        })
      }
    })
  }
}
async function load(){
  const data=await rpc('list')
  versions=data.versions
  role=data.role
  nav.replaceChildren()
  button(nav,'Auswertung',dashboard)
  if(role==='admin')button(nav,'Fragebogen',edit)
  if(role==='admin')button(nav,'Studieneinstellungen',settings)
  button(nav,'Abmelden',logout)
  await dashboard()
}
function edit(){
  const current=versions.find(v=>v.published)
  editor({main,node,button,current,publish:async draft=>{
    await rpc('publish',{...draft,version:current?.id})
    main.replaceChildren()
    await load()
  }})
}
async function dashboard(){
  main.replaceChildren()
  node(main,'h1','Auswertung')
  if(!versions.length){node(main,'p','Noch keine Version veröffentlicht.');return}
  node(main,'p','Gezählt werden Durchläufe nach Startdatum (UTC). Die Verteilungen zeigen die letzten Antworten abgeschlossener Durchläufe.')
  const filters=node(main,'section','',{className:'row'})
  const select=node(node(filters,'label','Fragebogenversion'),'select')
  versions.forEach(v=>node(select,'option',(v.published?'Aktiv · ':'')+v.title+' · '+v.created_at.slice(0,10)+' · '+v.id.slice(0,6),{value:v.id}))
  const from=field(filters,'Von','date'), until=field(filters,'Bis','date')
  from.required=until.required=false
  const output=node(main,'div')
  async function report(){
    output.replaceChildren()
    const v=versions.find(v=>v.id===select.value)
    const {total,finished,counts}=await rpc('report',{version:v.id,from:from.value||null,until:until.value||null})
    const cards=node(output,'div','',{className:'row'})
    const rows=[['Version','Von UTC','Bis UTC','Bereich','Merkmal','Anzahl']]
    const add=(...values)=>rows.push([v.id,from.value,until.value,...values])
    for(const [name,n] of [['Gestartet',total],['Abgeschlossen',finished],['Offen',total-finished]]){
      node(node(cards,'section',name),'b',String(n))
      add('Durchläufe',name,n)
    }
    const bar=node(output,'section','',{className:'row'})
    button(bar,'Excel speichern',async()=>save(await writeExcel(rows.map(row=>row.map(value=>({value,type:typeof value==='number'?Number:String})))).toBlob(),'xlsx'))
    button(bar,'CSV speichern',()=>save(new Blob(['\ufeff'+rows.map(row=>row.map(csv).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'csv'))
    function plot(title,id,items){
      const panel=node(output,'details','',{open:true})
      node(panel,'summary',title)
      for(const item of items){
        const n=counts.find(c=>c.question===id && c.item===item.id)?.n||0
        const name=item.label??item.title
        const label=node(panel,'label',name+' · '+n+(finished?' ('+Math.round(n*100/finished)+' %)':''))
        node(label,'progress','',{value:n,max:finished||1})
        add(title,name,n)
      }
    }
    plot('Ergebnisse',null,v.definition.rules)
    v.definition.questions.forEach(q=>plot(q.title,q.id,q.options))
  }
  filters.onchange=()=>run(report)
  await report()
}
function csv(value){
  const s=String(value)
  return '"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
}
function save(blob,ext){
  const link=document.createElement('a')
  link.download='AB-Auswertung.'+ext
  link.href=URL.createObjectURL(blob)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
run(login)

async function settings(saved=false){
  const cfg=check(await client.rpc('ab_settings',{}))
  main.replaceChildren()
  node(main,'h1','Studieneinstellungen')
  if(saved)node(main,'p','Einstellungen gespeichert.')
  const panel=node(main,'section')
  node(panel,'h2','Teilnahme')
  function toggle(title,checked){
    const row=node(panel,'label','',{className:'row'})
    const input=node(row,'input','',{type:'checkbox',checked})
    input.style.width='auto'
    node(row,'span',title)
    return input
  }
  const paused=toggle('Studie pausieren',cfg.paused)
  const enabled=toggle('Zugangscode verlangen',cfg.enabled)
  const code=field(panel,'Neuer Zugangscode','text')
  code.required=false
  code.autocomplete='off'
  code.maxLength=8
  code.placeholder=cfg.configured?'Leer lassen, um den bisherigen Code zu behalten':'8 Buchstaben oder Ziffern'
  button(panel,'Code generieren',()=>{
    const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    code.value=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join('')
    enabled.checked=true
  })
  node(panel,'p','Groß- und Kleinschreibung beachten. Sichere den neuen Code vor dem Speichern. Danach ist er nicht mehr abrufbar.')
  node(panel,'p','Fehlversuche insgesamt · '+cfg.failures)
  const dates=node(main,'section')
  node(dates,'h2','Teilnahmezeitraum')
  node(dates,'p','Ortszeit · '+Intl.DateTimeFormat().resolvedOptions().timeZone+' · Leere Felder lassen den Zeitraum offen.')
  function date(title,value){
    const el=field(dates,title,'datetime-local')
    el.required=false
    if(value){
      const d=new Date(value)
      el.value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
    }
    return el
  }
  const start=date('Start',cfg.starts),end=date('Ende',cfg.ends)
  node(dates,'p','Speichern setzt bestehende Freigaben zurück. Pause und Endzeit gelten auch für laufende Durchläufe.')
  button(dates,'Einstellungen speichern',async()=>{
    if(!start.validity.valid||!end.validity.valid||(start.value&&end.value&&start.value>=end.value))
      throw Error('Bitte einen gültigen Zeitraum mit Ende nach dem Start angeben.')
    if((code.value||enabled.checked&&!cfg.configured)&&!/^[A-Za-z0-9]{8}$/.test(code.value))
      throw Error('Bitte acht Zeichen aus A–Z, a–z und 0–9 wählen.')
    if(!confirm(enabled.checked?'Zugang mit Code speichern?':'Zugang ohne Code speichern?'))return
    const iso=el=>el.value?new Date(el.value).toISOString():null
    check(await client.rpc('ab_settings',{payload:{revision:cfg.revision,code:code.value,
      enabled:enabled.checked,paused:paused.checked,starts:iso(start),ends:iso(end)}}))
    await settings(true)
  },true)
}
