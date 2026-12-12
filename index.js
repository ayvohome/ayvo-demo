// Startdatei für Hoster, die index.js erwarten. Lädt .env, falls vorhanden.
try{process.loadEnvFile()}catch(e){if(e.code!=='ENOENT')throw e}
// Pterodactyl-Hoster geben den zugewiesenen Port als SERVER_PORT vor; ohne 0.0.0.0 erreicht ihr Proxy den Server nicht
if(process.env.SERVER_PORT){process.env.PORT??=process.env.SERVER_PORT;process.env.HOST??='0.0.0.0'}
await import('./server.mjs')
