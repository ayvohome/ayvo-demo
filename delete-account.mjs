import {DatabaseSync} from 'node:sqlite'
const email=process.argv[2]?.toLowerCase()
if(!email||process.argv[3]!=='--confirm')throw Error('E-Mail und --confirm nötig')
const db=new DatabaseSync((process.env.DATA_DIR||'data')+'/ayvo.sqlite')
db.exec('PRAGMA foreign_keys=ON;PRAGMA secure_delete=ON;PRAGMA busy_timeout=5000;')
console.log('Gelöschte Konten:',db.prepare('DELETE FROM users WHERE email=?').run(email).changes)
db.close()
