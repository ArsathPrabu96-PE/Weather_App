// Tiny proxy to avoid exposing OpenWeather API key to client
const http = require('http');
const url = require('url');
const PORT = process.env.PORT || 8080;
const API_KEY = process.env.OPENWEATHER_API_KEY || '';
if(!API_KEY){
  console.warn('Warning: OPENWEATHER_API_KEY not set in environment. Proxy will return 403 for API requests.');
}

const server = http.createServer((req,res)=>{
  const u = url.parse(req.url, true);
  if(u.pathname === '/api/weather'){
    if(!API_KEY){ res.statusCode = 403; res.end('API key not configured on server'); return; }
    // build upstream URL
    const q = u.query || {};
    const upstream = new URL('https://api.openweathermap.org/data/2.5/weather');
    Object.keys(q).forEach(k=> upstream.searchParams.set(k, q[k]));
    upstream.searchParams.set('appid', API_KEY);
    upstream.searchParams.set('units', q.units || 'metric');
    const opts = { method: 'GET' };
    const r = http.get(upstream, (ur)=>{
      res.writeHead(ur.statusCode, ur.headers);
      ur.pipe(res);
    });
    r.on('error', (e)=>{ res.statusCode = 502; res.end('Upstream request failed'); });
    return;
  }
  // default: serve files from current dir (very small static server)
  const path = u.pathname === '/' ? '/index.html' : u.pathname;
  const fs = require('fs');
  const p = __dirname + path;
  fs.stat(p, (err,st)=>{
    if(err || !st.isFile()){ res.statusCode = 404; res.end('Not found'); return; }
    const stream = fs.createReadStream(p);
    res.writeHead(200, {'Content-Type': getContentType(p)});
    stream.pipe(res);
  });
});

function getContentType(p){
  if(p.endsWith('.html')) return 'text/html';
  if(p.endsWith('.js')) return 'application/javascript';
  if(p.endsWith('.css')) return 'text/css';
  if(p.endsWith('.svg')) return 'image/svg+xml';
  if(p.endsWith('.json')) return 'application/json';
  return 'text/plain';
}

server.listen(PORT, ()=> console.log(`Proxy server listening on http://localhost:${PORT}`));
