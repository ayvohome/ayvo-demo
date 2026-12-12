import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import http from 'node:http'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
test('Konten, Rechte, SQLite, Updates, Backup und Neustart',async t=>{
 // nachgebaute Team-API
 const team=[],teamServer=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;team.push({url:q.url,auth:q.headers.authorization,body:JSON.parse(b)});s.end('{"ok":true}')}).listen(0,'127.0.0.1')
 await once(teamServer,'listening');t.after(()=>teamServer.close())
 const dir=mkdtempSync('./qa-'),port=32000+Math.floor(Math.random()*9000),base='http://127.0.0.1:'+port,admin=randomBytes(32).toString('hex')
 const env={...process.env,PORT:port,ORIGIN:base,DATA_DIR:dir,ADMIN_TOKEN:admin,INVITE_CODE:'test',REGISTRATION:'open',HOST:'127.0.0.1',DISCORD_CLIENT_ID:'1',DISCORD_CLIENT_SECRET:'s',GOOGLE_CLIENT_ID:'g',GOOGLE_CLIENT_SECRET:'s',APP_API_KEY:'k',APP_API_URL:'http://127.0.0.1:'+teamServer.address().port}
 // Discord und Google nachgebaut: Code wird zur Nutzer-ID, E-Mail ist ID@example.org
 const fake='data:text/javascript,'+encodeURIComponent(`const real=fetch;globalThis.fetch=async(u,o)=>{u=String(u);if(u.startsWith('https://prim-ai.netlify.app/'))return new Response(['Hal','lo'].map(d=>'data: '+JSON.stringify({type:'TEXT_MESSAGE_CONTENT',delta:d})).join(String.fromCharCode(10))+String.fromCharCode(10)+'data: [DONE]');if(!['https://discord.com/','https://oauth2.googleapis.com/','https://openidconnect.googleapis.com/'].some(p=>u.startsWith(p)))return real(u,o);if(u.endsWith('/token'))return Response.json({access_token:o.body.get('code')});const id=o.headers.authorization.slice(7);return Response.json({id,sub:id,username:'disco',name:'G',email:id+'@example.org',verified:true,email_verified:true})}`)
 let child
 async function start(){child=spawn(process.execPath,['--import',fake,'server.mjs'],{env,stdio:['ignore','pipe','inherit']});await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Start fehlgeschlagen')})])}
 async function stop(){if(child.exitCode==null){child.kill();await once(child,'exit')}}
 t.after(async()=>{await stop();rmSync(dir,{recursive:true,force:true})})
 await start()
 async function req(path,method='GET',data,cookie='',status=200,extra={}){
 const r=await fetch(base+path,{method,headers:{origin:base,'content-type':'application/json',cookie,connection:'close',...extra},body:JSON.stringify(data)})
 assert.equal(r.status,status,path+' '+method);return r
 }
 const version=(await (await req('/version.json')).json()).version
 const html=await (await req('/')).text()
 assert(html.includes("APP_VERSION='"+version+"'")&&html.includes('ay-bottom')&&html.includes('id="awStart"'))
 for(const x of html.slice(html.indexOf('<body>')).matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(x[1])
 for(const p of ['/admin','/sync.js','/manifest.webmanifest','/icon.svg','/health'])await req(p)
 await req('/data/ayvo.sqlite','GET',undefined,'',404)
 await req('/api/admin','GET',undefined,'',403)
 const a={email:'a@example.org',name:'A',password:'only-test-1234',invite:'test'}
 await req('/api/register','POST',a,'',403,{origin:'https://invalid.example'})
 await req('/api/register','POST',{...a,invite:''},'',403)
 const register=await req('/api/register','POST',a),sid=register.headers.get('set-cookie').split(';')[0]
 assert(register.headers.get('set-cookie').includes('HttpOnly'))
 const uid=(await register.json()).user.id
 const state={uid,rev:0,values:{ayvo_profile:'{"name":"Anna"}',ayvo_v2_state_v1:'{"rooms":[]}',"ayvo29-calendar-301":'[]'}}
 await req('/api/state','PUT',state,'',401)
 await req('/api/state','PUT',state,sid)
 await req('/api/state','PUT',state,sid,409)
 const sid2=(await req('/api/register','POST',{...a,email:'b@example.org'})).headers.get('set-cookie').split(';')[0]
 await req('/api/state','PUT',state,sid2,401)
 assert.deepEqual((await (await req('/api/session','GET',undefined,sid2)).json()).values,{})
 await req('/api/password','POST',{current:a.password,password:a.password+'x'},sid)
 await req('/api/logout','POST',{},sid)
 await req('/api/state','PUT',{...state,rev:1},sid,401)
 await req('/api/login','POST',a,'',401)
 const file=execFileSync(process.execPath,['backup.mjs'],{env,encoding:'utf8'}).trim(),copy=new DatabaseSync(file)
 assert.equal(copy.prepare('SELECT count(*) n FROM sessions').get().n,0)
 assert.equal(copy.prepare('SELECT count(*) n FROM users').get().n,2);copy.close()
 const g=await discord('gg',undefined,'google'),gticket=g.headers.getSetCookie().find(c=>c.startsWith('ayvo_invite=')).split(';')[0]
 assert.equal(g.headers.get('location'),'/#invite')
 const gsid=(await req('/api/oauth/invite','POST',{invite:'test'},gticket)).headers.getSetCookie().find(c=>c.startsWith('ayvo_sid=')).split(';')[0]
 assert.equal((await (await req('/api/session','GET',undefined,gsid)).json()).user.email,'gg@example.org')
 await stop();await start()
 const session=await (await req('/api/login','POST',{...a,password:a.password+'x'})).json()
 assert.deepEqual(session.values,state.values)
 const stats=await (await req('/api/admin','GET',undefined,'',200,{authorization:'Bearer '+admin})).json()
 assert.equal(stats.accounts,3)
 assert.equal((await (await req('/api/session')).json()).discord,true)
 async function discord(code,state,provider='discord'){
 const r=await req('/api/'+provider,'POST',{}),{url}=await r.json()
 const back=await fetch(base+'/api/'+provider+'/callback?code='+code+'&state='+(state??new URL(url).searchParams.get('state')),{redirect:'manual',headers:{cookie:r.headers.get('set-cookie').split(';')[0],connection:'close'}})
 assert.equal(back.status,302);return back
 }
 const cookieOf=(r,name)=>r.headers.getSetCookie().find(c=>c.startsWith(name+'=')).split(';')[0]
 const d=await discord('d'),ticket=cookieOf(d,'ayvo_invite')
 assert.equal(d.headers.get('location'),'/#invite')
 await req('/api/oauth/invite','POST',{invite:'falsch'},ticket,403)
 const dsid=cookieOf(await req('/api/oauth/invite','POST',{invite:'test'},ticket),'ayvo_sid')
 assert.equal((await (await req('/api/session','GET',undefined,dsid)).json()).user.email,'d@example.org')
 await req('/api/oauth/invite','POST',{invite:'test'},ticket,401)
 assert.equal((await discord('d')).headers.get('location'),'/')
 await req('/api/login','POST',{email:'d@example.org',password:'x'.repeat(12)},'',401)
 for(const [code,state] of [['a'],['d','f'.repeat(64)]])assert.match((await discord(code,state)).headers.get('location'),/^\/#login=/)
 await req('/api/voice','POST',{text:'Hallo'},'',401)
 await req('/api/ai','POST',{messages:[{role:'user',content:'Hi'}]},'',401)
 await req('/api/ai','POST',{messages:[{role:'system',content:'Hi'}]},dsid,400)
 assert.equal((await (await req('/api/ai','POST',{messages:[{role:'user',content:'Hi'}]},dsid)).json()).text,'Hallo')
 await req('/api/app/heartbeat','POST',{install:'kurz'},'',400)
 await req('/api/app/event','POST',{type:'boom'},'',400)
 await req('/api/app/heartbeat','POST',{install:'test-install-0001',email:'x@example.org'})
 await req('/api/app/event','POST',{type:'ai',ok:false,message:'m'.repeat(400),name:'Anna'})
 for(let i=0;i<100&&team.length<2;i++)await new Promise(r=>setTimeout(r,20))
 const sent=url=>team.find(x=>x.url===url)
 assert.deepEqual(sent('/heartbeat'),{url:'/heartbeat',auth:'Bearer k',body:{install:'test-install-0001',version,platform:'web'}})
 assert.deepEqual(sent('/event').body,{type:'ai',ok:false,version,message:'m'.repeat(300)})
})
