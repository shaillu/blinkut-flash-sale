const {E,db,log,hmac,same,auth,tx,emit,every,relay,app,crypto}=require('./lib');
const inv=(id,action,body={},cid=crypto.randomUUID())=>fetch(`${E.INVENTORY_URL}/internal/reservations/${id}/${action}`,
  {method:'POST',headers:{'content-type':'application/json','x-internal':E.INTERNAL_SECRET,'x-request-id':cid},
   body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
function mockPay(order_id){           // delayed, signed, sometimes failing
  setTimeout(async()=>{
    const body=JSON.stringify({event_id:crypto.randomUUID(),order_id,status:Math.random()<0.1?'failed':'succeeded'});
    const t=Math.floor(Date.now()/1000);
    await fetch('http://localhost:3000/api/payments/webhook',{method:'POST',body,headers:{'content-type':'application/json',
      'x-signature':`t=${t},v1=${hmac(E.WEBHOOK_SECRET,`${t}.${body}`)}`}}).catch(e=>log('mock_pay_error',{error:e.message}));
  },500+Math.random()*3000);
}
const view=o=>({id:o.id,status:o.status,reservation_id:o.reservation_id});
const a=app();
a.post('/api/checkout',auth,async(req,res)=>{
  const key=req.headers['idempotency-key'], rid=req.body.reservation_id;
  if(!key||!rid) return res.status(400).json({error:'Idempotency-Key and reservation_id required'});
  const find=()=>db.query('SELECT * FROM ord.orders WHERE user_id=$1 AND (idem_key=$2 OR reservation_id=$3)',[req.user,key,rid]);
  const reply=o=>o.reservation_id===rid?res.json(view(o)):res.status(422).json({error:'key reused'});
  let o=(await find()).rows[0]; if(o) return reply(o);
  if(!(await inv(rid,'hold',{user:req.user},req.cid)).ok) return res.status(409).json({error:'reservation unavailable'});
  const id=crypto.randomUUID();
  const created=await tx(async c=>{
    const r=await c.query(`INSERT INTO ord.orders(id,user_id,idem_key,reservation_id,status) VALUES($1,$2,$3,$4,'PENDING')
      ON CONFLICT DO NOTHING`,[id,req.user,key,rid]);
    if(r.rowCount) await emit(c,'ord','order.created',id,{order_id:id},req.cid);
    return r.rowCount;
  });
  if(created) mockPay(id);
  o=(await find()).rows[0];
  o?reply(o):res.status(409).json({error:'conflict'});
});
a.get('/api/orders/:id',auth,async(req,res)=>{
  const {rows:[o]}=await db.query('SELECT * FROM ord.orders WHERE id=$1 AND user_id=$2',[req.params.id,req.user]);
  o?res.json(view(o)):res.sendStatus(404);
});
const set=(c,o,status,cid)=>c.query('UPDATE ord.orders SET status=$2,updated_at=now() WHERE id=$1',[o.id,status])
  .then(()=>emit(c,'ord',`order.${status.toLowerCase()}`,o.id,{order_id:o.id},cid));
a.post('/api/payments/webhook',async(req,res)=>{
  const m=/^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.headers['x-signature']||'');
  if(!m||Math.abs(Date.now()/1000-m[1])>300||!same(m[2],hmac(E.WEBHOOK_SECRET,`${m[1]}.${req.raw}`))) return res.sendStatus(401);
  const {order_id,status}=req.body;
  if(!['succeeded','failed'].includes(status)) return res.sendStatus(400);
  const found=await tx(async c=>{
    const {rows:[o]}=await c.query('SELECT * FROM ord.orders WHERE id=$1 FOR UPDATE',[order_id]);
    if(!o) return false;
    if(o.status==='PENDING') await set(c,o,status==='succeeded'?'PAID':'CANCELLING',req.cid);
    else if(status==='succeeded'&&['CANCELLING','CANCELLED'].includes(o.status)) await set(c,o,'REFUND_REQUIRED',req.cid);
    return true;
  });
  res.sendStatus(found?200:404);
});
// Saga driver: state lives in the DB, so a crash just resumes here.
every(200,async()=>{
  await tx(async c=>{
    const {rows}=await c.query(`SELECT * FROM ord.orders WHERE status='PENDING' AND updated_at<now()-interval '90 seconds' FOR UPDATE SKIP LOCKED LIMIT 100`);
    for(const o of rows) await set(c,o,'CANCELLING');
  });
  const {rows}=await db.query(`SELECT * FROM ord.orders WHERE status IN('PAID','CANCELLING','REFUND_REQUIRED') AND NOT done ORDER BY updated_at LIMIT 100`);
  for(const o of rows){
    const r=await inv(o.reservation_id,o.status==='PAID'?'confirm':'release').catch(()=>({ok:false}));
    if(!r.ok&&r.status!==409) continue;            // retry later
    await tx(async c=>{
      const {rows:[cur]}=await c.query('SELECT * FROM ord.orders WHERE id=$1 FOR UPDATE',[o.id]);
      if(cur.status!==o.status) return;
      if(o.status==='PAID') await set(c,o,r.ok?'CONFIRMED':'REFUND_REQUIRED');
      else if(o.status==='CANCELLING') await set(c,o,'CANCELLED');
      else await c.query('UPDATE ord.orders SET done=true WHERE id=$1',[o.id]); // real refund call goes here
    });
  }
});
relay('ord'); a.listen(3000);

