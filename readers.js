const {E,redis,log,consume,auth,app}=require('./lib');
if(E.SERVICE==='catalog'){
  // version check makes duplicates and replays harmless
  const lua=`local o=redis.call('HGET',KEYS[1],ARGV[1])
    if o and cjson.decode(o).version>=tonumber(ARGV[3]) then return 0 end
    redis.call('HSET',KEYS[1],ARGV[1],cjson.encode({available=tonumber(ARGV[2]),version=tonumber(ARGV[3])}))`;
  consume('catalog',async e=>{const d=e.data;
    if(e.type==='stock.changed') await redis.eval(lua,1,`store:${d.store_id}`,d.product_id,d.available,d.version)});
  const a=app(), cache=new Map();
  a.get('/api/stores/:storeId/products',auth,async(req,res)=>{
    const id=req.params.storeId; let c=cache.get(id);
    if(!c||Date.now()-c.at>500){
      const h=await redis.hgetall(`store:${id}`);
      c={at:Date.now(),body:Object.entries(h).map(([product_id,v])=>({product_id,available:JSON.parse(v).available}))};
      if(c.body.length) cache.set(id,c);
    }
    res.json({products:c.body});
  });
  a.listen(3000);
} else consume('notify',async e=>{
  if(!['order.confirmed','order.cancelled','order.refund_required'].includes(e.type)) return;
  if(await redis.set(`sent:${e.event_id}`,1,'EX',86400,'NX')) log('notify',{cid:e.cid,type:e.type,order:e.data.order_id});
});
