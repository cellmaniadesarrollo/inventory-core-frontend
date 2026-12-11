const fs = require('fs');
const path = require('path');

const envDir = './src/environments';
if (!fs.existsSync(envDir)) {
  fs.mkdirSync(envDir, { recursive: true });
  console.log(`Directorio creado: ${envDir}`);
}

const apiUrl = process.env.API_URL || 'https://ms.teamcellmania.com';
const realtimeUrl = process.env.REALTIME_URL || 'https://realtime.teamcellmania.com';
const ordenesUrl = process.env.ORDENES_URL || 'https://ordenes.teamcellmania.com';

const build = (production, api, realtime, ordenes) => `export const environment = {
  production: ${production},
  apiUrl: '${api}',
  realtimeUrl: '${realtime}',
  ordenesUrl: '${ordenes}',
};
`;

// 1. Producción (siempre se regenera)
const prodPath = path.join(envDir, 'environment.prod.ts');
fs.writeFileSync(prodPath, build(true, apiUrl, realtimeUrl, ordenesUrl));
console.log(`[OK] ${prodPath} -> api: ${apiUrl} | realtime: ${realtimeUrl} | ordenes: ${ordenesUrl}`);

// 2. Desarrollo (solo si no existe)
const devPath = path.join(envDir, 'environment.ts');
if (!fs.existsSync(devPath)) {
  fs.writeFileSync(
    devPath,
    build(false, 'http://localhost:3000', 'http://localhost:3002', 'http://localhost:4200')
  );
  console.log(`[OK] Creado por primera vez: ${devPath}`);
} else {
  console.log(`[INFO] ${devPath} ya existe, se omite.`);
}