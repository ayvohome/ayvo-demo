// Startdatei für Hoster, die index.js erwarten. Lädt .env, falls vorhanden.
try{process.loadEnvFile()}catch(e){if(e.code!=='ENOENT')throw e}
await import('./server.mjs')
