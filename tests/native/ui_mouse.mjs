// Hover without the real mouse. Start the browser with --enable-ui-devtools=9335
// --enable-features=ui-debug-tools-enable-synthetic-events
// uidt.mjs [<class> <index> <type> <x> <y>]...: sends mouse events to views of the interface
setTimeout(()=>{console.log('timeout');process.exit(1)},8000);
const ws=new WebSocket('ws://127.0.0.1:9335/0');await new Promise((r,n)=>{ws.onopen=r;ws.onerror=n});let id=0;const w=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);w.get(m.id)?.(m)};
const send=(method,params={})=>new Promise(r=>{w.set(++id,r);ws.send(JSON.stringify({id,method,params}))});
await send('DOM.enable');const d=await send('DOM.getDocument');const found=[];const names=new Map();
const walk=n=>{const t=n.attributes??[];n.nodeName=t[t.indexOf('name')+1]??n.nodeName;names.set(n.nodeName,(names.get(n.nodeName)??0)+1);found.push(n);(n.children??[]).forEach(walk)};walk(d.result.root);
const a=process.argv.slice(2);if(!a.length)console.log([...names].map(x=>x.join(':')).join(' '));
while(a.length){const [c,i,type,x,y]=a.splice(0,5);const n=found.filter(n=>n.nodeName===c)[+i];if(!n){console.log('no',c);continue}
 const r=await send('DOM.dispatchMouseEvent',{nodeId:n.nodeId,event:{type,x:+x,y:+y,button:/Press|Release/.test(type)?'left':'none',wheelDirection:'none'}});console.log(c,JSON.stringify(r.error??r.result))}
process.exit();
