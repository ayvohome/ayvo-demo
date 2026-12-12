import {DatabaseSync,backup} from 'node:sqlite'
import {mkdirSync,chmodSync} from 'node:fs'
process.umask(0o077)
const dir=process.env.DATA_DIR||'data'
mkdirSync(dir+'/backups',{recursive:true})
const db=new DatabaseSync(dir+'/ayvo.sqlite',{readOnly:true}),file=dir+'/backups/'+new Date().toISOString().replaceAll(':','-')+'.sqlite'
await backup(db,file);db.close()
const copy=new DatabaseSync(file)
copy.exec('DELETE FROM sessions; VACUUM')
if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Backup prüfen')
copy.close();chmodSync(file,0o600);console.log(file)
