const {E,db,redis,token,auth,internal,tx,emit,every,relay,app,crypto}=require('./lib');
async function move(c,s,p,delta,cid){
  const {rows:[r]}=await c.query(`UPDATE inv.stock SET available=available+$3,version=version+1
    WHERE store_id=$1 AND product_id=$2 AND available+$3>=0 RETURNING available,version`,[s,p,delta]);
  if(r) await emit(c,'inv','stock.changed',`${s}:${p}`,{store_id:s,product_id:p,...r},cid);
  return r;
}
const free=(id,status,cond,cid)=>tx(async c=>{
  const {rows:[r]}=await c.query(`UPDATE inv.reservations SET status=$2 WHERE id=$1 AND ${cond} RETURNING *`,[id,status]);
  if(r) await move(c,r.store_id,r.product_id,r.qty,cid);
});
const a=app(); let inflight=0;
const shed=(res,after)=>res.set('Retry-After',String(after)).status(429).json({error:'busy',retry_after:after});
a.post('/api/cart/reserve',auth,async(req,res)=>{
  const {store_id:s,product_id:p,qty}=req.body;
  if(!s||!p||!Number.isInteger(qty)||qty<1||qty>10) return res.status(400).json({error:'bad request'});
  const sec=Math.floor(Date.now()/1000), uk=`rl:${req.user}:${sec}`, pk=`room:${s}:${p}:${sec}`;
  const [[,u],,[,n]]=await redis.multi().incr(uk).expire(uk,2).incr(pk).expire(pk,2).exec();
  if(u>5||n>+(E.ADMIT_PER_SEC||500)||inflight>=+(E.MAX_INFLIGHT||20)) return shed(res,1+Math.floor(Math.random()*3));
  inflight++;
  try{
    // cheap sold-out check so a dead product does not queue on the row lock
    const q=await db.query('SELECT available FROM inv.stock WHERE store_id=$1 AND product_id=$2',[s,p]);
    if(!q.rows[0]||q.rows[0].available<qty) return res.status(409).json({error:'sold_out'});
    const id=crypto.randomUUID();
    const ok=await tx(async c=>{
      if(!await move(c,s,p,-qty,req.cid)) return false;   // atomic guard: no oversell
      await c.query(`INSERT INTO inv.reservations VALUES($1,$2,$3,$4,$5,'HELD',now()+interval '120 seconds')`,[id,req.user,s,p,qty]);
      return true;
    });
    ok?res.json({reservation_id:id}):res.status(409).json({error:'sold_out'});
  } finally{inflight--}
});
a.post('/internal/reservations/:id/hold',internal,async(req,res)=>{
  const {rowCount}=await db.query(`UPDATE inv.reservations SET status='PAYING',
    expires_at=CASE WHEN status='HELD' THEN now()+interval '180 seconds' ELSE expires_at END
    WHERE id=$1 AND user_id=$2 AND (status='PAYING' OR (status='HELD' AND expires_at>now()))`,[req.params.id,req.body.user]);
  res.sendStatus(rowCount?200:409);
});
a.post('/internal/reservations/:id/confirm',internal,async(req,res)=>{
  const {rowCount}=await db.query(`UPDATE inv.reservations SET status='CONFIRMED' WHERE id=$1 AND status IN('PAYING','CONFIRMED')`,[req.params.id]);
  res.sendStatus(rowCount?200:409);
});
a.post('/internal/reservations/:id/release',internal,async(req,res)=>{
  await free(req.params.id,'RELEASED',`status IN('HELD','PAYING')`,req.cid); res.sendStatus(200);
});
if(E.EVAL==='1') a.post('/api/eval/setup',async(req,res)=>{
  const {store_id:s,product_id:p,stock,users}=req.body;
  await tx(async c=>{
    await c.query(`UPDATE inv.reservations SET status='RELEASED' WHERE store_id=$1 AND product_id=$2 AND status IN('HELD','PAYING')`,[s,p]);
    const {rows:[r]}=await c.query(`INSERT INTO inv.stock VALUES($1,$2,$3,1) ON CONFLICT(store_id,product_id)
      DO UPDATE SET available=$3,version=inv.stock.version+1 RETURNING available,version`,[s,p,stock]);
    await emit(c,'inv','stock.changed',`${s}:${p}`,{store_id:s,product_id:p,...r},req.cid);
  });
  res.json({users:Array.from({length:users},()=>{const id=crypto.randomUUID();return {id,token:token(id)}})});
});
every(1000,async()=>{
  const {rows}=await db.query(`SELECT id FROM inv.reservations WHERE status IN('HELD','PAYING') AND expires_at<now() LIMIT 200`);
  for(const r of rows) await free(r.id,'EXPIRED',`status IN('HELD','PAYING') AND expires_at<now()`);
});
relay('inv'); a.listen(3000);

