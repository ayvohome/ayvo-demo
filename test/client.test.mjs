import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const page=readFileSync('public/index.html','utf8'),sync=readFileSync('public/sync.js','utf8')
test('Client laden, Konto synchronisieren, Demo isolieren',async()=>{
 const source=page.split('id="ayvo-app-source">')[1].split('</script>')[0]
 new vm.Script(source)
 for(const guest of [true,false]){
 const user={id:7,name:'Demo',email:'demo@example.org'}
 const store={ayvo_profile:JSON.stringify(user)}
 let mounted=false,request
 const elements={'ayvo-app-source':{textContent:source}}
 const document={addEventListener(){},getElementById:id=>elements[id]??={reset(){},email:{focus(){}},querySelectorAll:()=>[]},createElement:()=>({}),head:{append:m=>{assert.equal(m.type,'module');mounted=true}}}
 const window={addEventListener(){}}
 vm.runInNewContext(sync,{window,document,location:{hash:''},clearTimeout,setTimeout,AbortSignal,fetch:async(url,params)=>{
 if(url==='/api/session')return {ok:true,json:async()=>guest?{user:null}:{user,values:store,rev:4}}
 request=JSON.parse(params.body);return {ok:true,json:async()=>({rev:5})}
 }})
 await window.ayLogin()
 if(guest)elements.demoLogin.onclick()
 assert(mounted)
 const storage=window.ayStore
 assert.equal(storage.getItem('ayvo_profile'),guest?null:store.ayvo_profile)
 storage.setItem('ayvo_v2_state_v1','{"rooms":[]}')
 await window.aySync.flush()
 if(guest)assert(!request)
 else{assert.equal(request.uid,7);assert.equal(request.rev,4);assert.equal(request.values.ayvo_v2_state_v1,'{"rooms":[]}')}
 }
})
