(()=>{
const get=id=>document.getElementById(id),form=get('cloudForm'),invite=get('inviteForm'),gate=get('ayvo-beta-gate'),msg=get('cloudError'),notice=get('syncAlert')
let voiceOn=false,login,values={},dirty=false,waiting=null,timer,blocked=false,started=false
async function api(url,method='GET',data){
 const res=await fetch('/api/'+url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(18000)})
 const result=await res.json()
 if(!res.ok)throw Object.assign(Error(result.error),{status:res.status})
 return result
}
// Live-Daten fürs Team-Panel: nur zufällige Installations-ID, Typ und kurze technische Texte
let install,reports=0
try{install=localStorage.getItem('ayvo_install');if(!install)localStorage.setItem('ayvo_install',install=crypto.randomUUID())}catch{}
const clean=text=>String(text||'').replace(/https?:\/\/\S+/g,'[Adresse]').replace(/\S+@\S+/g,'[E-Mail]').slice(0,300)
const report=window.ayReport=(path,data={})=>{if(install&&(path!=='event'||reports++<50))fetch('/api/app/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,install,message:clean(data.message)}),keepalive:true}).catch(()=>{})}
window.addEventListener('error',e=>report('event',{type:'error',message:(e.error?.name||'Fehler')+': '+e.message}))
window.addEventListener('unhandledrejection',e=>report('event',{type:'error',message:(e.reason?.name||'Fehler')+': '+(e.reason?.message||e.reason)}))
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
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush().catch(()=>{});else if(started)report('heartbeat')})
function launch(data){
 if(started)return
 started=true;login=data;values=data.values||{};window.ayAccount=data.user
 gate.hidden=true;form.reset()
 if(data.user)window.ayChatAI=async u=>{
 // PrimAI ignoriert System-Rollen, darum stehen die Anweisungen in der letzten Nachricht
 const messages=[...u.history.slice(0,-1).filter(b=>b.text!=='…').slice(-12).map(b=>({role:b.role==='user'?'user':'assistant',content:String(b.text).slice(0,12000)})),{role:'user',content:('[Anweisungen für diese Unterhaltung: '+u.system+']\n\n'+u.userText).slice(-12000)}]
 const r=await fetch('/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages}),signal:AbortSignal.timeout(95000)})
 const x=await r.json()
 if(!r.ok)throw Error(x.error)
 return x.text
 }
 if(data.user&&voiceOn)window.ayVoice=async text=>{
 const r=await fetch('/api/voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:text.slice(0,1500)}),signal:AbortSignal.timeout(25000)})
 if(!r.ok)throw Error('Stimme nicht verfügbar')
 return new Audio(URL.createObjectURL(await r.blob()))
 }
 if(install){report('heartbeat');setInterval(()=>{if(!document.hidden)report('heartbeat')},90000)}
 const m=document.createElement('script');m.type='module';m.textContent=document.getElementById('ayvo-app-source').textContent;document.head.append(m)
}
const lock=flag=>form.querySelectorAll('button,input').forEach(x=>x.disabled=flag)
window.ayLogin=async()=>{
 gate.hidden=false;lock(true)
 const back=location.hash.startsWith('#login=')&&decodeURIComponent(location.hash.slice(7))
 if(back){history.replaceState(null,'',location.pathname);msg.textContent=back}
 if(location.hash==='#invite'){history.replaceState(null,'',location.pathname);form.hidden=true;invite.hidden=false;lock(false);return invite.invite.focus()}
 try{const x=await api('session');get('discordLogin').hidden=!x.discord;get('googleLogin').hidden=!x.google;window.ayGoogleClient=x.googleClient;voiceOn=x.voice;get('inviteLabel').hidden=!x.invite;if(x.user)return launch(x)}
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
for(const provider of ['discord','google'])get(provider+'Login').onclick=async()=>{
 lock(true)
 try{location.href=(await api(provider,'POST',{})).url}
 catch(e){msg.textContent=e.status?e.message:'Verbindung fehlgeschlagen.';lock(false)}
}
invite.onsubmit=async e=>{
 e.preventDefault();const button=invite.querySelector('button');button.disabled=true
 try{launch(await api('oauth/invite','POST',{invite:invite.invite.value}))}
 catch(e){get('inviteError').textContent=e.status?e.message:'Verbindung fehlgeschlagen.'}finally{button.disabled=false}
}
get('inviteCancel').onclick=()=>{invite.hidden=true;form.hidden=false}
get('demoLogin').onclick=()=>launch({user:null})
})()
