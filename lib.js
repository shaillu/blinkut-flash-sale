const express=require('express'),{Pool}=require('pg'),Redis=require('ioredis'),crypto=require('crypto'),prom=require('prom-client');
const E=process.env, SERVICE=E.SERVICE;
const db=new Pool({connectionString:E.DATABASE_URL,max:30}), redis=new Redis(E.REDIS_URL);
const log=(msg,o={})=>console.log(JSON.stringify({ts:new Date().toISOString(),service:SERVICE,msg,...o}));
const hmac=(k,v)=>crypto.createHmac('sha256',k).update(v).digest('hex');
const same=(a,b)=>a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const token=id=>`${id}.${hmac(E.AUTH_SECRET,id)}`;
function auth(req,res,next){
  const [id,sig='']=(req.headers.authorization||'').replace('Bearer ','').split('.');
  if(!id||!same(sig,hmac(E.AUTH_SECRET,id))) return res.status(401).json({error:'unauthorized'});
  req.user=id; next();
}
const internal=(req,res,next)=>req.headers['x-internal']===E.INTERNAL_SECRET?next():res.sendStatus(403);
async function tx(fn){
  const c=await db.connect();
  try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}
  catch(e){await c.query('ROLLBACK');throw e} finally{c.release()}
}
const emit=(c,schema,type,key,data,cid)=>c.query(`INSERT INTO ${schema}.outbox(event) VALUES($1)`,
  [{event_id:crypto.randomUUID(),type,key,cid,ts:Date.now(),data}]);
function every(ms,fn){const run=async()=>{try{await fn()}catch(e){log('loop_error',{error:e.message})}setTimeout(run,ms)};run()}
// One publisher per schema (advisory lock) keeps order. Delivery is at-least-once.
const relay=schema=>every(100,()=>tx(async c=>{
  const l=await c.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) ok',[schema]);
  if(!l.rows[0].ok) return;
  const {rows}=await c.query(`SELECT id,event FROM ${schema}.outbox WHERE NOT sent ORDER BY id LIMIT 500`);
  for(const r of rows){await redis.xadd('events','*','e',JSON.stringify(r.event));
    await c.query(`UPDATE ${schema}.outbox SET sent=true WHERE id=$1`,[r.id])}
}));
// Run ONE replica per group to preserve per-product order.
async function consume(group,handle){
  const r=redis.duplicate();
  await r.xgroup('CREATE','events',group,'0','MKSTREAM').catch(()=>{});
  const one=async([id,f])=>{
    try{await handle(JSON.parse(f[1]))}
    catch(e){
      const n=await redis.incr(`fail:${group}:${id}`);
      log('consume_error',{id,error:e.message,attempt:n});
      if(n<5) throw e;
      await redis.xadd('events:dlq','*','e',f[1],'group',group);
    }
    await r.xack('events',group,id);
  };
  every(10,async()=>{
    // own pending entries first (retry / crash recovery), then new ones
    let x=await r.xreadgroup('GROUP',group,'c1','COUNT',100,'STREAMS','events','0');
    if(!x?.[0][1].length) x=await r.xreadgroup('GROUP',group,'c1','COUNT',100,'BLOCK',1000,'STREAMS','events','>');
    for(const m of x?.[0][1]||[]) await one(m);
  });
}
function app(){
  const a=express(); prom.collectDefaultMetrics();
  const h=new prom.Histogram({name:'http_request_seconds',help:'RED',labelNames:['service','route','status']});
  a.use(express.json({verify:(req,_,b)=>req.raw=b}));
  a.use((req,res,next)=>{
    req.cid=req.headers['x-request-id']||crypto.randomUUID(); const end=h.startTimer();
    res.on('finish',()=>{const s=end({service:SERVICE,route:req.route?.path||'other',status:res.statusCode});
      log('http',{cid:req.cid,path:req.path,status:res.statusCode,seconds:s})});
    next();
  });
  a.get('/metrics',async(_,res)=>res.type(prom.register.contentType).send(await prom.register.metrics()));
  return a;
}
module.exports={E,db,redis,log,hmac,same,token,auth,internal,tx,emit,every,relay,consume,app,crypto};
