import {appendFileSync,readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
const domain=process.argv[2]
if(!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain||''))throw Error('node setup.mjs ayvo.example.org')
const token=()=>randomBytes(32).toString('hex')
if(readFileSync('.env',{encoding:'utf8',flag:'a+'}).includes('DOMAIN='))throw Error('.env ist schon eingerichtet')
appendFileSync('.env','DOMAIN='+domain.toLowerCase()+'\nADMIN_TOKEN='+token()+'\nINVITE_CODE='+token()+'\nREGISTRATION=open\n',{mode:0o600})
console.log('Konfiguration in .env angelegt. Zugangscodes dort nachsehen.')
