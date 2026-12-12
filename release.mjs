import {readFileSync as read,writeFileSync as write} from 'node:fs'
const [version,...notes]=process.argv.slice(2)
const pkg=JSON.parse(read('package.json')),previous=pkg.version
if(!/^\d+\.\d+\.\d+$/.test(version)||version.localeCompare(previous,'en',{numeric:true})<=0||!notes.length)throw Error('npm run release -- 3.4.1 "Hinweis zur Änderung"')
let html=read('public/index.html','utf8')
for(const key of ['const ba="','tb="',"const APP_VERSION='"]){
 if(!html.includes(key+previous))throw Error('Versionen stimmen nicht überein')
 html=html.replace(key+previous,key+version)
}
pkg.version=version
write('public/index.html',html)
write('package.json',JSON.stringify(pkg,null,2))
write('public/version.json',JSON.stringify({version,notes,date:new Date().toISOString().slice(0,10)},null,2))
console.log('Version '+version+' vorbereitet. Tests ausführen und neu deployen.')
