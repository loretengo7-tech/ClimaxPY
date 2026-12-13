// Servidor de pruebas: archivos estáticos + reglas de proxy de _redirects (como Netlify).
const http = require('http'), fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const ROOT = process.argv[2], PORT = +process.argv[3] || 8099;
const rules = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  for (const [from, to] of rules) {
    const m = from.endsWith('*') ? u.pathname.startsWith(from.slice(0, -1)) : u.pathname === from;
    if (!m) continue;
    const target = (from.endsWith('*') ? to.replace(':splat', u.pathname.slice(from.length - 1)) : to) + u.search;
    const body = []; req.on('data', c => body.push(c)); return req.on('end', () => execFile('curl', ['-s', '-m', '60', '-w', '\n%{http_code}', ...(req.method === 'POST' ? ['--data-binary', Buffer.concat(body).toString()] : []), target], { maxBuffer: 2e7 }, (err, out) => {
      if (err) { res.writeHead(502); return res.end('proxy error'); }
      const i = out.lastIndexOf('\n'), code = +out.slice(i + 1) || 502;
      res.writeHead(code, { 'content-type': target.includes('metar') ? 'application/json' : 'text/html; charset=utf-8' });
      res.end(out.slice(0, i));
    }));
  }
  let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, data) => { if (e) { res.writeHead(404); return res.end('404'); } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
}).listen(PORT, () => console.log('listo', PORT));
