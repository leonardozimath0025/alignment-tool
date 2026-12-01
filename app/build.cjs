// Assemble the app: artifact.html (content for the Artifact wrapper) and wheel-alignment.html (standalone page).
const fs = require('fs');
const css = fs.readFileSync('app.css', 'utf8'), body = fs.readFileSync('app.body.html', 'utf8');
const js = ['core.js', 'sim.js', 'proc.js', 'app.js'].map(f => fs.readFileSync(f, 'utf8')).join('\n;\n');
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const fonts = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">';
const content = `<title>Wheel Alignment</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n${fonts}\n<style>\n${css}\n</style>\n${body}\n<script>\n${safeJs}\n</script>\n`;
fs.writeFileSync('artifact.html', content);
const standalone = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Alignment"><meta name="theme-color" content="#0b0c0c">\n${content.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '')}</head><body></body></html>`;
// keep markup inside body for the standalone file
const sa = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Alignment">\n<title>Wheel Alignment</title>\n${fonts}\n<style>\n${css}\nbody{padding-top:env(safe-area-inset-top,0px)}\n</style></head><body>\n${body}\n<script>\n${safeJs}\n</script>\n</body></html>\n`;
void standalone;
fs.writeFileSync('wheel-alignment.html', sa);
fs.writeFileSync('../index.html', sa); // the page GitHub Pages serves
console.log('artifact.html', content.length, 'bytes; wheel-alignment.html', sa.length, 'bytes');
