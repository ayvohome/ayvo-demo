(()=>{
const get=id=>document.getElementById(id),form=get('cloudForm'),gate=get('ayvo-beta-gate'),msg=get('cloudError'),notice=get('syncAlert')
let login,values={},dirty=false,waiting=null,timer,blocked=false,started=false
async function api(url,method='GET',data){
 const res=await fetch('/api/'+url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(18000)})
 const result=await res.json()
 if(!res.ok)throw Object.assign(Error(result.error),{status:res.status})
 return result
}
function error(e){notice.hidden=false;notice.textContent=(e.status?e.message:'Server nicht erreichbar.')+' Änderungen nicht gespeichert.'}
async function flush(){
 clearTimeout(timer)
 if(waiting)await waiting
 if(blocked)throw Error('Stand prüfen')
 if(!dirty||!login?.user)return
 dirty=false
 waiting=api('state','PUT',{uid:login.user.id,rev:login.rev,values}).then(x=>{
 login.rev=x.rev;notice.hidden=true
 }).catch(e=>{
 dirty=true;blocked=[401,409,413].includes(e.status);error(e)
 if(!blocked)timer=setTimeout(()=>flush().catch(()=>{}),8000)
 throw e
 }).finally(()=>{waiting=null})
 await waiting
 if(dirty)return flush()
}
function record(key,value){
 if(values[key]===value)return
 if(value==null)delete values[key];else values[key]=value
 if(!login?.user)return
 dirty=true;clearTimeout(timer);timer=setTimeout(()=>flush().catch(()=>{}),350)
}
window.ayStore={getItem:k=>values[k]??null,setItem:(k,v)=>record(k,String(v)),removeItem:k=>record(k,null)}
window.aySync={flush,password:(current,password)=>api("password","POST",{current,password}),async exit(){
 try{await flush()}catch{if(!confirm('Ungespeicherte Änderungen gehen verloren. Trotzdem abmelden?'))return}
 try{if(login?.user)await api('logout','POST',{});dirty=false;clearTimeout(timer);sessionStorage.clear();location.replace('/')}catch{alert('Abmeldung fehlgeschlagen. Bitte erneut versuchen.')}
},async update(){try{await flush();location.reload()}catch{alert('Bitte zuerst die Speicherung prüfen.')}}}
window.addEventListener('beforeunload',event=>{if(dirty||waiting){event.preventDefault();event.returnValue=true}})
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush().catch(()=>{})})
function launch(data){
 if(started)return
 started=true;login=data;values=data.values||{};window.ayAccount=data.user
 gate.hidden=true;form.reset()
 const m=document.createElement('script');m.type='module';m.textContent=document.getElementById('ayvo-app-source').textContent;document.head.append(m)
}
const lock=flag=>form.querySelectorAll('button,input').forEach(x=>x.disabled=flag)
window.ayLogin=async()=>{
 gate.hidden=false;lock(true)
 if(location.hash.startsWith('#login=')){msg.textContent=decodeURIComponent(location.hash.slice(7));history.replaceState(null,'',location.pathname)}
 try{const x=await api('session');get('discordLogin').hidden=!x.discord;if(x.user)return launch(x)}
 catch{msg.textContent='Server nicht erreichbar. Bitte Verbindung prüfen.'}
 finally{lock(false)}
 form.email.focus()
}
let signup=false
get('mode').onclick=()=>{
 signup=!signup
 get('newFields').hidden=!signup;get('newName').required=signup
 get('mode').textContent=signup?'Zur Anmeldung':'Konto erstellen'
 get('submitLogin').textContent=signup?'Registrieren':'Anmelden'
 form.password.autocomplete=signup?'new-password':'current-password'
 msg.textContent=''
}
form.onsubmit=async e=>{
 e.preventDefault();const data=Object.fromEntries(new FormData(form));lock(true)
 try{launch(await api(signup?'register':'login','POST',data))}
 catch(e){msg.textContent=e.status?e.message:'Verbindung fehlgeschlagen.'}finally{lock(false)}
}
get('discordLogin').onclick=async()=>{
 lock(true)
 try{location.href=(await api('discord','POST',{invite:form.invite.value})).url}
 catch(e){msg.textContent=e.status?e.message:'Verbindung fehlgeschlagen.';lock(false)}
}
get('demoLogin').onclick=()=>launch({user:null})
})()
