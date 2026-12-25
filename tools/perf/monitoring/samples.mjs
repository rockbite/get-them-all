// Private Compose endpoint. Expired samples make Prometheus mark the target down.
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
http.createServer(async(req,res)=>{
 const name=req.url.slice(1);
 if(!['redis','postgres'].includes(name)){res.writeHead(404).end();return}
 try{
  const path='/samples/'+name;
  if(Date.now()-(await stat(path)).mtimeMs>12000)throw Error('stale');
  res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'}).end(await readFile(path));
 }catch{res.writeHead(503).end()}
}).listen(8080);
