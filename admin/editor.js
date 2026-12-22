export function editor({main,node,button,current,publish}){
  const option=code=>({id:crypto.randomUUID(),label:'',code})
  const question=()=>({id:crypto.randomUUID(),title:'',options:[option(1),option(2)]})
  const rule=()=>({id:crypto.randomUUID(),title:'',text:'',code:0,when:{}})
  const draft={title:current?.title||'',definition:structuredClone(current?.definition||
    {questions:[question()],rules:[rule()]})}
  const {questions,rules}=draft.definition
  function input(parent,label,obj,key,type='text'){
    const el=node(node(parent,'label',label),type==='textarea'?'textarea':'input')
    if(type!=='textarea')el.type=type
    el.value=obj[key]
    el.required=true
    el.oninput=()=>{obj[key]=type==='number'?el.valueAsNumber:el.value}
  }
  function controls(parent,list,i,remove,limit=list.length){
    const row=node(parent,'div','',{className:'row'})
    function move(to){
      list.splice(to,0,list.splice(i,1)[0])
      render()
    }
    if(i>0)button(row,'Nach oben',()=>move(i-1))
    if(i+1<limit)button(row,'Nach unten',()=>move(i+1))
    if(remove)button(row,'Entfernen',()=>{
      if(!confirm('Element und zugehörige Bedingungen entfernen?'))return
      remove()
      list.splice(i,1)
      render()
    })
  }
  function render(){
    main.replaceChildren()
    node(main,'h1','Neue Version')
    node(main,'p','Entwurf im Arbeitsspeicher. Beim Verlassen gehen Änderungen verloren. Laufende Durchläufe behalten ihre Version.')
    const form=node(main,'div')
    input(form,'Titel',draft,'title')
    questions.forEach((q,i)=>{
      const box=node(form,'section')
      node(box,'h2','Frage '+(i+1))
      input(box,'Fragetext',q,'title')
      q.options.forEach((o,j)=>{
        const row=node(box,'div','',{className:'row'})
        input(row,'Antwort',o,'label')
        input(row,'Code',o,'code','number')
        controls(row,q.options,j,q.options.length>2?()=>{
          rules.forEach(r=>{if(r.when[q.id]===o.id)delete r.when[q.id]})
        }:null)
      })
      if(q.options.length<20)button(box,'+ Antwort',()=>{q.options.push(option(q.options.length+1));render()})
      node(box,'p','Frage bearbeiten')
      controls(box,questions,i,questions.length>1?()=>rules.forEach(r=>delete r.when[q.id]):null)
    })
    if(questions.length<50)button(form,'+ Frage',()=>{questions.push(question());render()})
    node(form,'h2','Ergebnisregeln')
    node(form,'p','Die erste passende Regel gewinnt. Alle ausgewählten Bedingungen müssen zutreffen.')
    rules.forEach((r,i)=>{
      const box=node(form,'section'), last=i===rules.length-1
      node(box,'h2',last?'Standardergebnis':'Regel '+(i+1))
      input(box,'Ergebnis',r,'title')
      input(box,'Hinweis',r,'text','textarea')
      input(box,'Code',r,'code','number')
      if(last)return
      questions.forEach((q,k)=>{
        const select=node(node(box,'label',q.title||'Frage '+(k+1)),'select')
        node(select,'option','Beliebig',{value:''})
        q.options.forEach((o,j)=>node(select,'option',o.label||'Antwort '+(j+1),{value:o.id}))
        select.value=r.when[q.id]||''
        select.onchange=()=>{if(select.value)r.when[q.id]=select.value;else delete r.when[q.id]}
      })
      controls(box,rules,i,()=>{},rules.length-1)
    })
    if(rules.length<100)button(form,'+ Regel',()=>{rules.splice(-1,0,rule());render()})
    button(form,'Bedingungen aktualisieren',render)
    button(form,'Veröffentlichen',async()=>{
      for(const field of form.querySelectorAll('input,textarea')){
        if(!field.checkValidity()||!field.value.trim())throw Error('Alle Felder ausfüllen und ganzzahlige Codes verwenden.')
      }
      if(rules.slice(0,-1).some(r=>!Object.keys(r.when).length))throw Error('Jede Regel vor dem Standardergebnis benötigt eine Bedingung.')
      if(confirm('Neue Version für alle neuen Durchläufe aktivieren?'))await publish(draft)
    },true)
  }
  render()
}
