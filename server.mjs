import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash,timingSafeEqual,scrypt} from 'node:crypto'
import {promisify} from 'node:util'
import {mkdirSync,readFileSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
process.umask(0o077)
const env=process.env,port=Number(env.PORT||3000),origin=env.ORIGIN||'http://localhost:'+port
const secure=origin.startsWith('https://')
if(new URL(origin).origin!==origin||(!secure&&!['localhost','127.0.0.1'].includes(new URL(origin).hostname)))throw Error('ORIGIN muss eine HTTPS-Adresse ohne abschließenden Schrägstrich sein. HTTP nur lokal.')
const dir=env.DATA_DIR||'data'
mkdirSync(dir,{recursive:true})
const db=new DatabaseSync(dir+'/ayvo.sqlite')
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS states(uid INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,rev INTEGER NOT NULL,body TEXT NOT NULL,updated INTEGER NOT NULL);
`)
// v2: Discord-Konten
if(db.prepare('PRAGMA user_version').get().user_version<2)db.exec('BEGIN; ALTER TABLE users ADD COLUMN discord_id TEXT; CREATE UNIQUE INDEX users_discord ON users(discord_id); PRAGMA user_version=2; COMMIT')
// v3: Google-Konten
if(db.prepare('PRAGMA user_version').get().user_version<3)db.exec('BEGIN; ALTER TABLE users ADD COLUMN google_id TEXT; CREATE UNIQUE INDEX users_google ON users(google_id); PRAGMA user_version=3; COMMIT')
const run=(q,...a)=>db.prepare(q).run(...a),one=(q,...a)=>db.prepare(q).get(...a)
const release=JSON.parse(readFileSync('public/version.json'))
const staticFiles=new Map(Object.entries({'/':'index.html','/index.html':'index.html','/admin':'admin.html','/sync.js':'sync.js','/manifest.webmanifest':'manifest.webmanifest','/icon.svg':'icon.svg','/version.json':'version.json','/logos/spring.svg':'logos/spring.svg','/logos/summer.svg':'logos/summer.svg','/logos/autumn.svg':'logos/autumn.svg'}).map(([url,file])=>[url,[file,readFileSync('public/'+file)]]))
const types={html:'text/html',js:'text/javascript',webmanifest:'application/manifest+json',svg:'image/svg+xml',json:'application/json'}
const hash=s=>createHash('sha256').update(s).digest(),random=()=>randomBytes(32).toString('hex')
const derive=(pw,salt)=>promisify(scrypt)(pw,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const limit=new Map(),pending=new Map(),signups=new Map()
// Anmeldung über Discord oder Google: gleicher Ablauf, nur Adressen und Profilfelder unterscheiden sich
const providers={
 discord:{name:'Discord',id:env.DISCORD_CLIENT_ID,secret:env.DISCORD_CLIENT_SECRET,column:'discord_id',auth:'https://discord.com/oauth2/authorize',token:'https://discord.com/api/v10/oauth2/token',me:'https://discord.com/api/v10/users/@me',params:{scope:'identify email',prompt:'none'},profile:x=>({id:x.id,email:x.email,verified:x.verified,name:x.global_name||x.username})},
 google:{name:'Google',id:env.GOOGLE_CLIENT_ID,secret:env.GOOGLE_CLIENT_SECRET,column:'google_id',auth:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',me:'https://openidconnect.googleapis.com/v1/userinfo',params:{scope:'openid email profile',prompt:'select_account'},profile:x=>({id:x.sub,email:x.email,verified:x.email_verified,name:x.name})}
}
const ready=p=>!!(p?.id&&p.secret)
let busy=0
function throttle(ip){
 const now=Date.now(),entry=limit.get(ip)
 if(!entry||entry.until<now)limit.set(ip,{count:1,until:now+60000})
 else if(++entry.count>15)fail(429,'Bitte eine Minute warten.')
}
function cleanup(){
 run('DELETE FROM sessions WHERE expires<=?',Date.now())
 for(const m of [limit,pending,signups])for(const [key,v] of m)if(v.until<Date.now())m.delete(key)
}
cleanup();setInterval(cleanup,60000).unref()
const cookie=(token,age,name='ayvo_sid')=>name+'='+token+'; Max-Age='+age+'; HttpOnly; SameSite=Lax; Path=/'+(secure?'; Secure':'')
const cap=6*1024*1024
async function body(req,n){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'JSON erforderlich')
 if(+req.headers['content-length']>n)fail(413,'Speicherlimit erreicht')
 let size=0,chunks=[]
 for await(const b of req){if((size+=b.length)>n)fail(413,'Speicherlimit erreicht');chunks.push(b)}
 try{const x=JSON.parse(Buffer.concat(chunks));if(x&&typeof x==='object'&&!Array.isArray(x))return x}catch{}
 fail(400,'Ungültige Eingabe')
}
function oauthUser(p,me){
 // Kein Verknüpfen über die E-Mail: Konten hier haben keine E-Mail-Bestätigung, sonst Übernahme möglich
 const result=run(`INSERT OR IGNORE INTO users(email,name,salt,hash,created,${p.column}) VALUES(?,?,?,?,?,?)`,me.email.toLowerCase(),String(me.name||me.email).slice(0,60),random(),randomBytes(64).toString('hex'),Date.now(),me.id)
 if(!result.changes)fail(409,'Diese E-Mail hat schon ein Konto. Bitte wie bisher anmelden.')
 return result.lastInsertRowid
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
 try{
 const path=req.url.split('?')[0],method=req.method
 if(method==='GET'||method==='HEAD'){
 if(staticFiles.has(path)){const [name,data]=staticFiles.get(path);res.writeHead(200,{'Content-Type':types[name.split('.').pop()]+'; charset=utf-8'});return res.end(data)}
 if(path==='/health')return send({ok:one('SELECT 1 AS ok').ok===1,version:release.version})
 }else if(req.headers.origin!==origin)fail(403,'Adresse stimmt nicht mit ORIGIN überein.')
 const ip=env.TRUST_CADDY==='1'?String(req.headers['x-forwarded-for']||'').split(',').pop().trim():req.socket.remoteAddress
 const token=hash((req.headers.cookie||'').match(/(?:^|; *)ayvo_sid=([a-f0-9]{64})/)?.[1]||'').toString('hex')
 const account=()=>one('SELECT users.id,email,name FROM sessions JOIN users ON users.id=sessions.uid WHERE token=? AND expires>?',token,Date.now())
 const signIn=uid=>{
 const sid=random()
 run('DELETE FROM sessions WHERE token=?',token)
 run('INSERT INTO sessions VALUES(?,?,?)',hash(sid).toString('hex'),uid,Date.now()+604800000)
 return cookie(sid,604800)
 }
 const view=user=>{
 const state=one('SELECT rev,body FROM states WHERE uid=?',user.id)
 return {user,rev:state?.rev||0,values:JSON.parse(state?.body||'{}')}
 }
 if(path==='/api/session'&&method==='GET'){const u=account();return send({...(u?view(u):{user:null}),discord:ready(providers.discord),google:ready(providers.google),googleClient:env.GOOGLE_CLIENT_ID||'',invite:!!env.INVITE_CODE,voice:!!env.ELEVENLABS_API_KEY})}
 if(path==='/api/logout'&&method==='POST'){run('DELETE FROM sessions WHERE token=?',token);res.setHeader('Set-Cookie',cookie('',0));return send({ok:true})}
 if(method==='POST'&&['/api/register','/api/login'].includes(path)){
 throttle(ip)
 const input=await body(req,4096),register=path.endsWith('register')
 const email=String(input.email||'').trim().toLowerCase(),name=String(input.name||'').trim(),pw=input.password
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof pw!=='string'||pw.length<12||pw.length>256||register&&(!name||name.length>60))fail(400,'E-Mail, Name und Passwort prüfen. Mindestens 12 Zeichen.')
 if(register&&(env.REGISTRATION==='closed'||env.INVITE_CODE&&!timingSafeEqual(hash(String(input.invite||'')),hash(env.INVITE_CODE))))fail(403,'Registrierung gesperrt oder Einladung ungültig.')
 if(busy>=3)fail(503,'Bitte gleich erneut probieren.')
 let user=one('SELECT id,salt,hash FROM users WHERE email=?',email)
 const salt=register?random():user?.salt||random()
 let digest
 busy++
 try{digest=await derive(pw,salt)}finally{busy--}
 if(register){
 const result=run('INSERT OR IGNORE INTO users(email,name,salt,hash,created) VALUES(?,?,?,?,?)',email,name,salt,digest.toString('hex'),Date.now())
 if(!result.changes)fail(409,'Registrierung nicht möglich. Bitte Anmeldung prüfen.')
 }else if(!user||!timingSafeEqual(digest,Buffer.from(user.hash,'hex')))fail(401,'Anmeldung fehlgeschlagen.')
 const u=one('SELECT id,email,name FROM users WHERE email=?',email)
 res.setHeader('Set-Cookie',signIn(u.id))
 return send(view(u))
 }
 const oauth=path.match(/^\/api\/(discord|google)(\/callback)?$/),p=providers[oauth?.[1]]
 if(oauth&&!oauth[2]&&method==='POST'){
 throttle(ip)
 if(!ready(p))fail(404,p.name+'-Anmeldung ist nicht eingerichtet.')
 const state=random()
 pending.set(state,{provider:oauth[1],until:Date.now()+600000})
 res.setHeader('Set-Cookie',cookie(state,600,'ayvo_oauth'))
 return send({url:p.auth+'?'+new URLSearchParams({client_id:p.id,response_type:'code',redirect_uri:origin+path+'/callback',state,...p.params})})
 }
 if(method==='POST'&&['/api/app/heartbeat','/api/app/event'].includes(path)){
 // Weiterleitung an die Team-API: der APP_API_KEY bleibt auf dem Server, nur erlaubte Felder gehen raus
 const x=await body(req,4000),event=path.endsWith('event')
 if(event?!['crash','error','ai','security'].includes(x.type):!/^[A-Za-z0-9-]{8,64}$/.test(x.install))fail(400,'Ungültige Meldung')
 const data=event?{type:x.type,ok:x.ok!==false,version:release.version,message:String(x.message||'').slice(0,300)}:{install:x.install,version:release.version,platform:'web'}
 // shortcut: kein Nachsenden, wenn die Team-API nicht erreichbar ist; bei Bedarf eine Warteschlange bauen
 if(env.APP_API_KEY)fetch((env.APP_API_URL||'https://team.ayvo-home.eu/api/app')+(event?'/event':'/heartbeat'),{method:'POST',headers:{authorization:'Bearer '+env.APP_API_KEY,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)}).catch(e=>console.error('Team-API',e.name))
 return send({ok:true})
 }
 if(path==='/api/ai'&&method==='POST'){
 // PrimAI als Chat-KI: nur mit Konto und Limit, Antwort-Stream wird hier zu einem Text zusammengesetzt
 const {messages}=await body(req,256*1024),u=account()
 if(!u)fail(401,'Bitte anmelden.')
 throttle('ai:'+u.id)
 if(!Array.isArray(messages)||!messages.length||messages.length>30||messages.some(m=>!['user','assistant'].includes(m?.role)||typeof m.content!=='string'||m.content.length>12000))fail(400,'Ungültige Anfrage')
 const r=await fetch(env.AI_URL||'https://prim-ai.netlify.app/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:messages.map(m=>({role:m.role,content:m.content}))}),signal:AbortSignal.timeout(90000)})
 if(!r.ok){console.error('PrimAI',r.status);fail(502,'KI gerade nicht erreichbar.')}
 let text=''
 for(const line of (await r.text()).split('\n'))if(line.startsWith('data: {'))try{const e=JSON.parse(line.slice(6));if(e.type==='TEXT_MESSAGE_CONTENT')text+=e.delta||''}catch{}
 if(!text.trim())fail(502,'Leere KI-Antwort.')
 return send({text:text.trim()})
 }
 if(path==='/api/voice'&&method==='POST'){
 // ElevenLabs-Stimme für Ayvo Live: nur mit Konto und Limit, damit niemand die Credits verbraucht
 const {text}=await body(req,8192),u=account()
 if(!u)fail(401,'Bitte anmelden.')
 throttle('voice:'+u.id)
 if(!env.ELEVENLABS_API_KEY)fail(404,'Stimme nicht eingerichtet.')
 if(typeof text!=='string'||!text.trim()||text.length>1500)fail(400,'Text prüfen.')
 const r=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+(env.ELEVENLABS_VOICE_ID||'cjVigY5qzO86Huf0OWal')+'?output_format=mp3_44100_128',{method:'POST',headers:{'xi-api-key':env.ELEVENLABS_API_KEY,'content-type':'application/json'},body:JSON.stringify({text,model_id:env.ELEVENLABS_MODEL||'eleven_flash_v2_5',language_code:'de'}),signal:AbortSignal.timeout(20000)})
 if(!r.ok){console.error('ElevenLabs',r.status);fail(502,'Stimme gerade nicht verfügbar.')}
 res.writeHead(200,{'Content-Type':'audio/mpeg'});return res.end(Buffer.from(await r.arrayBuffer()))
 }
 if(path==='/api/oauth/invite'&&method==='POST'){
 throttle(ip)
 const {invite}=await body(req,4096),ticket=(req.headers.cookie||'').match(/(?:^|; *)ayvo_invite=([a-f0-9]{64})/)?.[1],signup=signups.get(ticket)
 if(!signup||signup.until<Date.now())fail(401,'Zeit abgelaufen. Bitte erneut anmelden.')
 if(!timingSafeEqual(hash(String(invite||'')),hash(env.INVITE_CODE||'')))fail(403,'Einladungscode ungültig.')
 signups.delete(ticket)
 const q=providers[signup.provider],id=one(`SELECT id FROM users WHERE ${q.column}=?`,signup.me.id)?.id??oauthUser(q,signup.me)
 res.setHeader('Set-Cookie',[signIn(id),cookie('',0,'ayvo_invite')])
 return send(view(one('SELECT id,email,name FROM users WHERE id=?',id)))
 }
 if(oauth?.[2]&&method==='GET'){
 let to='/'
 try{
 throttle(ip)
 const q=new URL(req.url,origin).searchParams,state=q.get('state')||'',start=pending.get(state)
 pending.delete(state)
 // Cookie bindet den Rücksprung an den Browser, der ihn gestartet hat
 if(!ready(p)||!q.get('code')||start?.provider!==oauth[1]||start.until<Date.now()||(req.headers.cookie||'').match(/(?:^|; *)ayvo_oauth=([a-f0-9]{64})/)?.[1]!==state)fail(400,p.name+'-Anmeldung abgebrochen. Bitte erneut versuchen.')
 const grant=await fetch(p.token,{method:'POST',body:new URLSearchParams({client_id:p.id,client_secret:p.secret,grant_type:'authorization_code',code:q.get('code'),redirect_uri:origin+'/api/'+oauth[1]+'/callback'}),signal:AbortSignal.timeout(10000)})
 if(!grant.ok)fail(502,p.name+' hat die Anmeldung abgelehnt.')
 const me=p.profile(await (await fetch(p.me,{headers:{authorization:'Bearer '+(await grant.json()).access_token},signal:AbortSignal.timeout(10000)})).json())
 if(typeof me.id!=='string')fail(502,p.name+'-Profil nicht lesbar.')
 let u=one(`SELECT id FROM users WHERE ${p.column}=?`,me.id)
 if(!u){
 if(env.REGISTRATION==='closed')fail(403,'Registrierung ist gesperrt.')
 if(me.verified!==true||typeof me.email!=='string')fail(403,'Bitte zuerst die E-Mail bei '+p.name+' bestätigen.')
 if(one('SELECT 1 AS x FROM users WHERE email=?',me.email.toLowerCase()))fail(409,'Diese E-Mail hat schon ein Konto. Bitte wie bisher anmelden.')
 if(env.INVITE_CODE){
 // Neues Konto: erst nach dem Einladungscode anlegen, Profil solange nur im Speicher
 const ticket=random()
 signups.set(ticket,{provider:oauth[1],me,until:Date.now()+600000})
 res.setHeader('Set-Cookie',[cookie('',0,'ayvo_oauth'),cookie(ticket,600,'ayvo_invite')])
 res.writeHead(302,{Location:'/#invite'});return res.end()
 }
 u={id:oauthUser(p,me)}
 }
 res.setHeader('Set-Cookie',[signIn(u.id),cookie('',0,'ayvo_oauth')])
 }catch(e){
 if(!e.status)console.error('Anmeldefehler',p.name,e.code||e.name)
 to='/#login='+encodeURIComponent(e.status?e.message:p.name+' nicht erreichbar.')
 res.setHeader('Set-Cookie',cookie('',0,'ayvo_oauth'))
 }
 res.writeHead(302,{Location:to});return res.end()
 }
 if(path==='/api/password'&&method==='POST'){
 throttle(ip)
 const {password,current}=await body(req,4096),u=account()
 if(!u)fail(401,'Bitte neu anmelden.')
 if(typeof current!=='string'||typeof password!=='string'||password.length<12||password.length>256)fail(400,'Passwort prüfen.')
 if(busy>=3)fail(503,'Bitte gleich erneut probieren.')
 const old=one('SELECT salt,hash FROM users WHERE id=?',u.id),salt=random()
 busy++
 try{
 if(!timingSafeEqual(await derive(current,old.salt),Buffer.from(old.hash,'hex')))fail(403,'Aktuelles Passwort stimmt nicht.')
 const digest=await derive(password,salt)
 if(!account()||!run('UPDATE users SET salt=?,hash=? WHERE id=? AND hash=?',salt,digest.toString('hex'),u.id,old.hash).changes)fail(409,'Bitte neu anmelden.')
 run('DELETE FROM sessions WHERE uid=? AND token<>?',u.id,token)
 return send({ok:true})
 }finally{busy--}
 }
 if(path==='/api/state'&&method==='PUT'){
 const data=await body(req,cap),u=account()
 if(!u||u.id!==data.uid)fail(401,'Sitzung geändert. Bitte neu anmelden.')
 if(!Number.isSafeInteger(data.rev)||!data.values||typeof data.values!=='object'||Array.isArray(data.values)||Object.entries(data.values).some(([k,v])=>!/^ayvo[_a-z0-9-]{1,90}$/i.test(k)||typeof v!=='string'))fail(400,'Ungültiger Stand')
 const previous=one('SELECT rev FROM states WHERE uid=?',u.id)?.rev||0
 if(previous!==data.rev)fail(409,'Anderer Stand auf dem Server. Bitte neu laden.')
 run('INSERT OR REPLACE INTO states VALUES(?,?,?,?)',u.id,previous+1,JSON.stringify(data.values),Date.now())
 return send({rev:previous+1})
 }
 if(path==='/api/admin'&&method==='GET'){
 throttle(ip)
 if(!env.ADMIN_TOKEN||env.ADMIN_TOKEN.length<32||!timingSafeEqual(hash(req.headers.authorization||''),hash('Bearer '+env.ADMIN_TOKEN)))fail(403,'Adminzugang gesperrt')
 return send({version:release.version,accounts:one('SELECT COUNT(*) n FROM users').n,sessions:one('SELECT COUNT(*) n FROM sessions WHERE expires>?',Date.now()).n,last:one('SELECT max(updated) n FROM states').n,bytes:['','-wal'].reduce((n,x)=>n+(statSync(dir+'/ayvo.sqlite'+x,{throwIfNoEntry:false})?.size||0),0),uptime:Math.round(process.uptime())})
 }
 fail(404,'Nicht gefunden')
 }catch(e){if(!e.status)console.error('Serverfehler',e.code||e.name);send({error:e.status?e.message:'Serverfehler'},e.status||500)}
})
server.listen(port,env.HOST||'127.0.0.1',()=>console.log('Ayvo '+release.version+' · '+origin+' · lauscht auf '+(env.HOST||'127.0.0.1')+':'+port))
process.on('SIGTERM',()=>server.close(()=>{db.close();process.exit()}))
