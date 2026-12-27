import http from 'k6/http';
import {sleep} from 'k6';
import {Counter} from 'k6/metrics';
const BASE=__ENV.BASE||'http://localhost:8080', STOCK=100;
const reserved=new Counter('reserved');
http.setResponseCallback(http.expectedStatuses({min:200,max:299},409,429));
export const options={scenarios:{hammer:{executor:'shared-iterations',vus:500,iterations:3000}},
  thresholds:{reserved:[`count==${STOCK}`],http_req_failed:['rate<0.01']}};
const json={'content-type':'application/json'};
export function setup(){return http.post(`${BASE}/api/eval/setup`,JSON.stringify({store_id:'s1',product_id:'p1',stock:STOCK,users:3000}),{headers:json}).json()}
export default function(d){
  const u=d.users[(__VU*7919+__ITER)%d.users.length];
  const h={...json,Authorization:`Bearer ${u.token}`};
  for(let i=0;i<5;i++){
    const r=http.post(`${BASE}/api/cart/reserve`,JSON.stringify({store_id:'s1',product_id:'p1',qty:1}),{headers:h});
    if(r.status===429){sleep(Number(r.headers['Retry-After']));continue}
    if(r.status===200){reserved.add(1);
      http.post(`${BASE}/api/checkout`,JSON.stringify({reservation_id:r.json('reservation_id')}),{headers:{...h,'Idempotency-Key':r.json('reservation_id')}})}
    break;
  }
}
