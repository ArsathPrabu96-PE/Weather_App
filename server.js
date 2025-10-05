// Tiny static file server for development
// Usage: node server.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const port = process.argv[2] || process.env.PORT || 8080;
const root = process.cwd();

const mime = {
  '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.png':'image/png', '.jpg':'image/jpg', '.svg':'image/svg+xml', '.json':'application/json'
};

const server = http.createServer((req,res)=>{
  let p = decodeURIComponent(req.url.split('?')[0]);
  if(p === '/' ) p = '/index.html';
  const file = path.join(root, p);
  fs.stat(file, (err, stats)=>{
    if(err || !stats.isFile()){
      res.statusCode = 404; res.end('Not found'); return;
    }
    const ext = path.extname(file);
    res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(port, ()=>{
  console.log(`Serving ${root} at http://localhost:${port}`);
});
