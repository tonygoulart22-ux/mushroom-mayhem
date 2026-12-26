const fs=require('fs'),path=require('path'),crypto=require('crypto'),express=require('express'),http=require('http'),{Server}=require('socket.io');
const html=fs.readFileSync(path.join(__dirname,'slime-arena.html'),'utf8');
// mesma simulação do navegador, extraída do próprio jogo
const a=html.indexOf('// Simulação compartilhada'),mod={exports:{}};
new Function('module',html.slice(a,html.indexOf('</script>',a)))(mod);const G=mod.exports;
const tag=html.lastIndexOf('<script>',a),page=html.slice(0,tag)+'<script src="/socket.io/socket.io.js"></script>'+html.slice(tag);
const app=express(),srv=http.createServer(app),io=new Server(srv,{maxHttpBufferSize:2048});
app.get('/',(q,r)=>r.type('html').send(page));
const rooms=new Map(),GRACE=+process.env.GRACE_MS||30000,WINS=+process.env.WINS||3;
const COLORS=['#ff4d5e','#2f9bff','#a45cff','#7ddc1f','#ff922b','#ff7ac8','#27d9d9','#ffd93d'],KEYS=['l','r','j','d','dash','pick','drop','rl','fire','walk'];
const str=(v,n)=>String(v??'').replace(/[<>\x00-\x1f]/g,'').trim().slice(0,n);
function code(){let c;do c=Array.from({length:4},()=>'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join('');while(rooms.has(c));return c}
function lobby(R){io.to(R.code).emit('lobby',{code:R.code,phase:R.phase,owner:R.owner,players:R.ps.map(({id,name,color,score,on,ready})=>({id,name,color,score,on,ready}))})}
function round(R){R.round++;R.over=0;R.time=90;R.s=G.create(R.ps,Math.random()*G.MAPS.length|0)}
function start(R){if(R.phase==='play'||R.ps.length<2)return;R.phase='play';R.round=0;for(const p of R.ps){p.score=p.k=0;p.ready=false;p.in={}}round(R);lobby(R)}
function remove(R,p){clearTimeout(p.timer);R.ps=R.ps.filter(q=>q!==p);if(R.s)R.s.ps=R.s.ps.filter(q=>q.id!==p.id);
 if(!R.ps.length)return rooms.delete(R.code);if(R.owner===p.id)R.owner=R.ps[0].id;if(R.phase==='play'&&R.ps.length<2)R.phase='end';lobby(R)}
io.on('connection',so=>{
 let R,P,n=0;const reset=setInterval(()=>n=0,1000);
 so.use((_,next)=>{if(++n<=80)next()});
 const enter=(room,p)=>{R=room;P=p;p.sid=so.id;p.on=true;clearTimeout(p.timer);so.join(R.code);so.emit('joined',{id:p.id,token:p.token,code:R.code});lobby(R)};
 const live=()=>R&&P&&P.sid===so.id&&R.ps.includes(P);
 const leave=()=>{if(live()){so.leave(R.code);remove(R,P)}R=P=null};
 so.on('join',d=>{d=d||{};leave();let room;
  if(d.mode==='join'){room=rooms.get(str(d.code,4).toUpperCase());if(!room)return so.emit('err','Sala não encontrada.');if(room.ps.length>=8)return so.emit('err','Sala cheia.');if(room.phase==='play')return so.emit('err','A partida já começou.')}
  else if(d.mode==='quick')room=[...rooms.values()].filter(r=>r.public&&r.phase!=='play'&&r.ps.length<8).sort((a,b)=>b.ps.length-a.ps.length)[0];
  const p={id:crypto.randomUUID(),token:crypto.randomBytes(24).toString('hex'),name:str(d.name,12)||'Gosma',color:COLORS.includes(d.color)?d.color:COLORS[0],hat:str(d.hat,12),score:0,k:0,ready:false,in:{}};
  if(!room){if(rooms.size>=500)return so.emit('err','Servidor cheio.');room={code:code(),public:d.mode==='quick',owner:p.id,phase:'lobby',ps:[],round:0};rooms.set(room.code,room)}
  room.ps.push(p);enter(room,p)});
 so.on('rejoin',d=>{const room=rooms.get(d?.code),p=room?.ps.find(p=>p.token===d.token);if(!p)return so.emit('gone');
  const old=p.sid!==so.id&&io.sockets.sockets.get(p.sid);enter(room,p);if(old){old.leave(room.code);old.emit('err','Conectado em outra janela.');old.emit('gone')}});
 so.on('input',d=>{if(live()&&d){const i={a:Number.isFinite(d.a)?d.a:0};for(const k of KEYS)i[k]=d[k]===true;P.in=i}});
 so.on('ready',()=>{if(!live()||R.phase==='play')return;P.ready=!P.ready;lobby(R);if(R.ps.every(p=>p.ready&&p.on))start(R)});
 so.on('start',()=>{if(live()&&R.owner===P.id)start(R)});
 so.on('kick',id=>{if(!live()||R.owner!==P.id||id===P.id||R.phase==='play')return;const p=R.ps.find(p=>p.id===id);if(!p)return;
  const s=io.sockets.sockets.get(p.sid);if(s){s.leave(R.code);s.emit('err','Você foi removido da sala.');s.emit('gone')}remove(R,p)});
 so.on('lobby',()=>{if(live()&&R.phase==='end'){R.phase='lobby';lobby(R)}});
 so.on('rooms',cb=>{if(typeof cb==='function')cb([...rooms.values()].filter(r=>r.public&&r.phase!=='play'&&r.ps.length<8).slice(0,20).map(r=>({code:r.code,n:r.ps.length})))});
 so.on('leave',leave);
 so.on('disconnect',()=>{clearInterval(reset);if(!live())return;const room=R,p=P;p.on=false;p.in={};p.ready=false;p.timer=setTimeout(()=>remove(room,p),GRACE);lobby(room)});
});
let tick=0,last=Date.now(),acc=0;
setInterval(()=>{const now=Date.now();acc=Math.min(.25,acc+(now-last)/1000);last=now;
 for(;acc>=1/60;acc-=1/60){tick++;for(const R of rooms.values()){if(R.phase!=='play')continue;const s=R.s;
  G.step(s,Object.fromEntries(R.ps.map(p=>[p.id,p.in])),1/60);R.time-=1/60;
  const alive=s.ps.filter(p=>p.hp>0);
  if(!R.over&&(alive.length<2||R.time<=0)){R.over=3;R.winner=alive.length===1?alive[0].id:null;const w=R.ps.find(p=>p.id===R.winner);if(w)w.score++;for(const q of s.ps){const p=R.ps.find(p=>p.id===q.id);if(p)p.k+=q.k;q.k=0}}
  else if(R.over&&(R.over-=1/60)<=0){if(R.ps.some(p=>p.score>=WINS)||R.round>=15){R.phase='end';lobby(R)}else round(R)}
  if(tick%2===0){io.to(R.code).volatile.emit('state',{map:s.map,t:s.t,plats:s.plats,bullets:s.bullets,drops:s.drops,ps:s.ps.map(({prev,...p})=>p),ev:s.ev,round:R.round,time:R.time,over:!!R.over,winner:R.winner,scores:R.ps.map(p=>[p.name,p.score,p.color,p.k+(s.ps.find(q=>q.id===p.id)?.k||0)])});s.ev=[]}
 }}},1000/60);
srv.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
