import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const offlineDir = path.join(rootDir, 'dist-offline');
const jsPath = path.join(offlineDir, 'bundle.js');
const cssPath = path.join(offlineDir, 'bundle.css');

if (!fs.existsSync(jsPath)) {
  console.error('Ошибка: не найден dist-offline/bundle.js. Сначала выполните vite build --config vite.offline.config.ts');
  process.exit(1);
}

const cssContent = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf-8') : '';
const jsBase64 = fs.readFileSync(jsPath).toString('base64');

const svgFavicon =
  "data:image/svg+xml," +
  "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E" +
  "%3Crect width='64' height='64' rx='14' fill='%232563eb'/%3E" +
  "%3Ctext x='50%25' y='54%25' text-anchor='middle' dominant-baseline='middle' " +
  "font-family='sans-serif' font-weight='bold' font-size='28' fill='white'%3E%D0%9E%D0%A2%3C/text%3E" +
  "%3C/svg%3E";

const html = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ОТ-База — База данных по охране труда</title>
    <link rel="icon" type="image/svg+xml" href="${svgFavicon}" />
    <meta name="theme-color" content="#1e293b" />
    <style>
${cssContent}
    </style>
  </head>
  <body class="bg-slate-100 text-slate-800 antialiased selection:bg-blue-600 selection:text-white font-sans overflow-hidden">
    <div id="root"></div>
    <script src="data:text/javascript;charset=utf-8;base64,${jsBase64}"></script>
  </body>
</html>
`;

const publicDir = path.join(rootDir, 'public');
fs.mkdirSync(publicDir, { recursive: true });
const outPath = path.join(publicDir, 'app.html');
fs.writeFileSync(outPath, html, 'utf-8');
console.log(`public/app.html готов (${html.length} байт)`);
