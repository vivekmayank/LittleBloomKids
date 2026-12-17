import {products} from '../public/products.js';
import {sessionUser} from './account.js';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const hex=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-512',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
function constantEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
const product=id=>Object.hasOwn(products,id)?products[id]:null;
function staging(env){try{const u=new URL(env.STORE_ORIGIN);return env.PAYU_STAGING==='1'&&u.origin===env.STORE_ORIGIN&&u.protocol==='https:'&&u.hostname!=='littlebloom-kids.com'&&u.hostname!=='www.littlebloom-kids.com'&&!u.hostname.endsWith('.littlebloom-kids.com');}catch{return false;}}
const mode=env=>staging(env)&&env.PAYU_MODE==='test'?'test':'live';
function previewAllowed(request,user,env){return staging(env)&&env.STORE_PREVIEW==='1'&&!!env.STORE_PREVIEW_EMAIL&&user?.email?.toLowerCase()===env.STORE_PREVIEW_EMAIL.trim().toLowerCase()&&(!request||new URL(request.url).origin===env.STORE_ORIGIN);}
function config(env){if(!staging(env)||env.PAYU_MODE!=='test'||!env.PAYU_KEY||!env.PAYU_SALT||!env.STORE_ORIGIN)return null;let origin;try{origin=new URL(env.STORE_ORIGIN);if(origin.protocol!=='https:'||origin.origin!==env.STORE_ORIGIN)return null;}catch{return null;}return{key:env.PAYU_KEY,salt:env.PAYU_SALT,origin:origin.origin,action:'https://test.payu.in/_payment',verify:'https://test.payu.in/merchant/postservice.php?form=2'};}
export async function owns(db,user,id,env){const p=product(id);if(!user||!p)return false;if(!p.price)return true;if(previewAllowed(null,user,env)&&await db.prepare("SELECT txnid FROM store_orders WHERE user_id=? AND mode='preview' AND status='preview' AND (product_id=? OR product_id='bundle') LIMIT 1").bind(user.id,id).first())return true;return !!await db.prepare("SELECT txnid FROM store_orders WHERE user_id=? AND mode=? AND status='paid' AND (product_id=? OR product_id='bundle') LIMIT 1").bind(user.id,mode(env),id).first();}
const amountMatches=(value,paise)=>/^\d+(\.\d{1,2})?$/.test(String(value))&&Math.round(Number(value)*100)===paise;
export async function storeAPI(request,db,env){const url=new URL(request.url),route=url.pathname,c=config(env);
 if(!db)return json({error:'Store unavailable.'},503);
 if(route==='/api/store/callback'||route==='/api/store/webhook'){
  if(request.method!=='POST'||!c||url.origin!==c.origin)return json({error:'Unavailable'},503);
  const body=await request.text();if(body.length>16384)return json({error:'Too large'},413);
  const p=Object.fromEntries(new URLSearchParams(body));
  if(!/^[a-f0-9]{32}$/.test(p.txnid||'')||p.key!==c.key)return json({error:'Invalid callback'},400);
  const order=await db.prepare('SELECT * FROM store_orders WHERE txnid=? AND mode=?').bind(p.txnid,'test').first();
  if(!order||!amountMatches(p.amount,order.amount)||p.productinfo!==order.product_id)return json({error:'Order mismatch'},400);
  const vals=[c.salt,p.status,...Array(5).fill(''),p.udf5||'',p.udf4||'',p.udf3||'',p.udf2||'',p.udf1||'',p.email,p.firstname,p.productinfo,p.amount,p.txnid,p.key];
  if(p.additionalCharges||p.additional_charges)return json({error:'Unsupported surcharge callback; review manually'},400);
  if(!constantEqual(await hex(vals.join('|')),p.hash?.toLowerCase()))return json({error:'Invalid signature'},400);
  let confirmed=order.status==='paid';
  if(!confirmed&&p.status==='success'){
   const hash=await hex([c.key,'verify_payment',p.txnid,c.salt].join('|'));
   const res=await fetch(c.verify,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({key:c.key,command:'verify_payment',var1:p.txnid,hash}),signal:AbortSignal.timeout(15000)});
   if(!res.ok)return json({error:'Verification unavailable'},503);
   const data=await res.json(),v=data.transaction_details?.[p.txnid];
   if(Number(data.status)!==1||!v||v.status!=='success'||v.unmappedstatus!=='captured'||!amountMatches(v.amt,order.amount)||!v.mihpayid||String(v.mihpayid)!==String(p.mihpayid))return json({error:'Payment not verified'},503);
   await db.prepare("UPDATE store_orders SET status='paid',payu_id=?,paid_at=? WHERE txnid=? AND status='pending'").bind(String(v.mihpayid),Date.now(),order.txnid).run();confirmed=true;
  }
  if(route.endsWith('/webhook'))return json({received:true});
  return new Response(null,{status:303,headers:{Location:c.origin+'/?payment='+(confirmed?'confirmed':'unconfirmed')+'#pricing','Cache-Control':'no-store'}});
 }
 const user=await sessionUser(request,db);if(!user)return json({error:'Sign in first.'},401);
 if(route==='/api/store/status'&&request.method==='GET'){const id=url.searchParams.get('product');if(!product(id))return json({error:'Unknown product'},404);return json({owned:await owns(db,user,id,env),checkoutEnabled:!!c&&url.origin===c.origin,previewEnabled:previewAllowed(request,user,env)});}
 if(route==='/api/store/preview'&&request.method==='POST'){
  if(!previewAllowed(request,user,env)||request.headers.get('Origin')!==env.STORE_ORIGIN||!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Preview access unavailable'},403);
  const raw=await request.text();if(raw.length>1024)return json({error:'Too large'},413);
  let input;try{input=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}
  const id=input.productId,p=product(id);if(!p?.price)return json({error:'Invalid product'},400);
  if(!await owns(db,user,id,env))await db.prepare("INSERT INTO store_orders(txnid,user_id,product_id,amount,mode,status,created_at) VALUES(?,?,?,?,'preview','preview',?)").bind(crypto.randomUUID().replaceAll('-',''),user.id,id,p.price,Date.now()).run();
  return json({preview:true,charged:false,productId:id});
 }
 if(route!=='/api/store/checkout'||request.method!=='POST')return json({error:'Not found'},404);
 if(!c||url.origin!==c.origin)return json({error:'Checkout not enabled.'},503);
 if(request.headers.get('Origin')!==c.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Request not allowed'},403);
 const raw=await request.text();if(raw.length>2048)return json({error:'Too large'},413);let input;try{input=JSON.parse(raw)}catch{return json({error:'Invalid input'},400)}
 const id=input.productId,p=product(id);if(!p?.price||typeof input.phone!=='string'||!/^\d{10}$/.test(input.phone))return json({error:'Invalid product or phone'},400);
 if(await owns(db,user,id,env))return json({error:'Already purchased'},409);
 const recent=await db.prepare('SELECT COUNT(*) AS n FROM store_orders WHERE user_id=? AND created_at>?').bind(user.id,Date.now()-600000).first();if(recent.n>=5)return json({error:'Too many checkout attempts'},429);
 const txnid=crypto.randomUUID().replaceAll('-',''),amount=(p.price/100).toFixed(2),firstname=user.name.replace(/\|/g,' ').trim().split(/\s+/)[0];
 if(user.email.includes('|')||!firstname)return json({error:'Invalid account details'},400);
 const fields={key:c.key,txnid,amount,productinfo:id,firstname,email:user.email,phone:input.phone,surl:c.origin+'/api/store/callback',furl:c.origin+'/api/store/callback'};
 fields.hash=await hex([fields.key,txnid,amount,id,firstname,user.email,...Array(10).fill(''),c.salt].join('|'));
 await db.prepare("INSERT INTO store_orders(txnid,user_id,product_id,amount,mode,status,created_at) VALUES(?,?,?,?,?,'pending',?)").bind(txnid,user.id,id,p.price,'test',Date.now()).run();
 return json({action:c.action,fields});
}
