// ===== Módulo Etiquetas: etiquetas do preparo (autoclaves) e da desinfecção / termodesinfecção =====
// Grava só nas coleções etq_emitidas, etq_contador, etq_config e etq_acido (preparos do ácido peracético).
// Dos dados que já existem, este módulo só LÊ: catalogo e config/catver (itens das autoclaves),
// estado (lote das autoclaves), termo_estado (lote da termodesinfectora), ciclos (conferência) e colaboradores (nome).
// Economia do plano gratuito: 2 gravações por emissão (contador + registro); catálogo e ajustes ficam guardados
// no aparelho; o histórico é lido só por dia; o QR Code leva os dados dentro (a consulta não lê a nuvem).
// Sem internet ou com a cota do dia esgotada, a etiqueta sai do mesmo jeito e o registro sobe depois.
import {doc,getDoc,getDocs,setDoc,addDoc,updateDoc,collection,runTransaction,serverTimestamp,query,where,orderBy,limit} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {$,ME,civil,dataHora,db,esc,norm,now,root} from './core.js';
import {TST,cn,bloqTeste,faixaTeste,ligaTeste} from './teste.js';

// ---------- Ajustes fixos (altere aqui, no código) ----------
const C={get emit(){return cn('etq_emitidas')},get cont(){return cn('etq_contador')},cfg:'etq_config',get acido(){return cn('etq_acido')}};
const AUTOS=[{id:'AUTO_1',nome:'AUTO 1',met:'Vapor'},{id:'AUTO_2',nome:'AUTO 2',met:'Vapor'},{id:'AUTO_3',nome:'AUTO 3',met:'Vapor'},{id:'AUTO_4',nome:'AUTO 4',met:'Peróxido de hidrogênio'}];
const TERMOS=[{id:'TERMO_01',nome:'Termo 01'},{id:'TERMO_02',nome:'Termo 02'},{id:'MANUAL',nome:'Limpeza manual'}];
const TAMS=['100 × 60','100 × 50','100 × 40','80 × 50','70 × 30','60 × 40','50 × 30','50 × 25','40 × 25','33 × 22','33 × 20'];
const LIMITE_GRAV=20000; // gravações por dia no plano gratuito (Spark)
// Valores iniciais: são exemplos. O enfermeiro ajusta em "Ajustes" conforme o protocolo da instituição.
const DEF={
  head:'CME · MATERIAL ESTERILIZADO',qr:true,autoImp:true,useVal:true,url:'',
  emb:[{nome:'Papel grau cirúrgico',dias:30},{nome:'SMS / TNT',dias:30},{nome:'Tecido de algodão',dias:7},{nome:'Contêiner rígido',dias:30}],
  // ind = lado da faixa do indicador químico (rosa) que NÃO pode receber impressão: esq, dir, cima, baixo ou '' (sem faixa); indMm = largura da faixa
  cme:{lw:100,lh:60,mgX:3,mgY:1,offX:0,offY:0,ind:'esq',indMm:7},
  // Integração com Autoclaves e Termo: botao = botão "Etiquetas" dentro dos módulos; lanca = etiqueta emitida entra sozinha no lançamento do próximo ciclo
  integra:{botao:true,lanca:true},
  tinta:'forte', // preto da impressão: normal, forte ou extra (engrossa só as letras; QR e código de barras ficam exatos)
  des:{lw:'',lh:'',mgX:'',mgY:'',offX:'',offY:'',cols:1,gapX:0,pw:'',ini:'',fill:true,
    mets:['Química — ácido peracético','Química — hipoclorito de sódio','Química — álcool 70%'],dias:7},
  ter:{mets:['Termodesinfectora — ciclo instrumental','Termodesinfectora — ciclo assistência ventilatória','Termodesinfectora — ciclo utensílios'],dias:30},
  // Validade de cada método de desinfecção/termodesinfecção: n + unidade (h = horas, d = dias, m = meses). Método sem prazo usa os dias padrão.
  valMet:{'Química — ácido peracético':{n:2,u:'h'},'Química — álcool 70%':{n:7,u:'d'}},
  acido:{dias:14,aviso:2} // ácido peracético: validade da solução depois da diluição (dias) e aviso de troca (horas antes de vencer)
};
const LIBS={qr:'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',bar:'https://cdnjs.cloudflare.com/ajax/libs/jsbarcode/3.11.6/JsBarcode.all.min.js'};

// ---------- Estado da tela ----------
let VIEW='EMITIR',CFG=clone(DEF),PREF={},CAT=[],CATP=[],EST={},TEST=null,SEL=null,ULT=null,DULT=null,HIST=[],HDIA='',CIC={},TIMER=0,ACIDO=null,ACTIMER=0,EMBP=[],EMBVER=false,STAM='',DSEL=null,DTAM='',TCAT=[],EMB=null;
const NOMES={};

function clone(o){return JSON.parse(JSON.stringify(o))}
const n2=()=>!!ME&&ME.perfil!=='OPERADOR';
const pad=n=>String(n).padStart(2,'0');
const num=v=>{const x=parseFloat(String(v??'').replace(',','.'));return isNaN(x)?NaN:x};
const fD=ms=>ms?new Date(ms).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
const fDT=ms=>ms?dataHora(ms):'';
const dk=ms=>{const t=new Date(civil(ms)*864e5),Y=t.getUTCFullYear(),M=pad(t.getUTCMonth()+1),D=pad(t.getUTCDate());return{dia:`${Y}-${M}-${D}`,k:`${String(Y).slice(2)}${M}${D}`}};
const localInput=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`};
const isoDate=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const diasAte=ms=>civil(ms)-civil(now());
const situacao=r=>{if(r.status==='CANCELADA')return['Cancelada','re'];if(!r.val)return['Registrada','ok'];if(r.valH){const f=r.val-now();return f<=0?['Vencida','re']:f<=6*36e5?['Vence às '+fDT(r.val).slice(-5),'pe']:['Válida','ok']}const n=diasAte(r.val);return n<0?['Vencida','re']:n<=3?[n===0?'Vence hoje':'Vence em '+n+' d','pe']:['Válida','ok']};
const say=(t,c='e')=>{const x=$('msg');if(x){x.className=c;x.textContent=t}};
const lines=t=>String(t||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);

// ---------- Estilo próprio do módulo ----------
function css(){
  if($('etqCss'))return;const s=document.createElement('style');s.id='etqCss';
  s.textContent=`.etq-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:14px;align-items:start}
.etq-grid>.etq-side{position:sticky;top:8px}@media(max-width:820px){.etq-grid{grid-template-columns:1fr}.etq-grid>.etq-side{position:static}}
.etq-prev{background:repeating-linear-gradient(45deg,var(--in) 0 8px,var(--bg) 8px 16px);border:1px dashed var(--bd);border-radius:10px;padding:14px;margin-top:8px}
.etq-prev svg{display:block;width:100%;height:auto;background:#fff;border-radius:4px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.etq-sel{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--okb);border-left:5px solid var(--ok);font-weight:600}
.etq-sel small{display:block;font-weight:500;color:var(--mut)}
.etq-row{display:flex;gap:6px;align-items:stretch}.etq-row input{flex:1;min-width:0}.etq-row .btn{padding:8px 14px;font-size:15px}
.etq-big{font-size:20px!important;font-weight:800!important;text-align:center}
.etq-ok{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--okb);color:var(--ok);font-weight:700}
.etq-wr{margin:0 0 12px;padding:10px 12px;border-radius:10px;background:var(--wrb);color:var(--wr);font-weight:600;border-left:5px solid #e0a000}
.etq-emb{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 12px;padding:10px;border-radius:12px;background:#fff7e0;border:1px solid #e0a000;font-weight:700}
.etq-st{display:flex;gap:4px;align-items:stretch}.etq-st input{flex:1;min-width:0;text-align:center}.etq-st button{min-width:40px;padding:0 8px;border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--tx);font-weight:800;font-size:16px;cursor:pointer}.etq-st button:hover{border-color:var(--ac)}.etq-un{align-self:center;font-size:13px;color:var(--mut);min-width:22px}
.etq-pad{margin:10px 0;padding:10px;border:1px solid var(--bd);border-radius:12px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center}.etq-padt{width:100%;font-weight:700;font-size:14px}.etq-padg{display:grid;grid-template-columns:repeat(3,46px);grid-template-rows:repeat(3,40px);gap:4px}.etq-padg button{border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--tx);font-size:18px;cursor:pointer}.etq-padg button:hover{border-color:var(--ac);background:var(--in)}.etq-padg .z0{font-size:13px;font-weight:800}.etq-padv{font-weight:700;color:var(--ac);font-size:14px;flex:1;min-width:180px}
.etq-zb{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:14px;align-items:start}.etq-zbd{background:#eef1f5;border-radius:10px;padding:10px;position:sticky;top:10px;z-index:2}.etq-zbd svg{display:block;max-width:100%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.15)}@media(max-width:760px){.etq-zb{grid-template-columns:1fr}}
.etq-vbox{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--bg2,#f1f4f8);font-size:14px}
.etq-cond{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin-top:8px}.etq-cond div{padding:6px 8px;border-radius:8px;font-size:13px;border:1px solid var(--bd)}.etq-cond b{display:block}.etq-cond .ok{background:var(--okb);color:var(--ok)}.etq-cond .er{background:#fde7e6;color:#b3261e;border-color:#b3261e}
.etq-actab{width:100%;border-collapse:collapse}.etq-actab td{padding:4px 6px;border-bottom:1px solid var(--bd)}.etq-actab td:first-child{color:var(--mut);width:45%}
.etq-note{font-size:13px;color:var(--mut);margin:6px 0 0}
.etq-ta{width:100%;font:inherit;padding:8px;border:1.5px solid var(--bd);border-radius:10px;background:var(--in);color:var(--tx);min-height:96px}
.etq-chk{display:flex;gap:10px;align-items:center;margin:8px 0;font-weight:600}.etq-chk input{width:20px;height:20px;min-height:0}
.etq-uso td,.etq-uso th{font-size:14px}
.etq-cod{font-family:Consolas,'Courier New',monospace;white-space:nowrap;font-size:13px}`;
  document.head.appendChild(s)}

// ---------- Bibliotecas de QR Code e código de barras ----------
let LIBP=null;
function libs(){
  if(LIBP)return LIBP;
  const one=u=>new Promise((ok,er)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=()=>er(new Error('Não foi possível carregar '+u));document.head.appendChild(s)});
  LIBP=Promise.all([window.qrcode?1:one(LIBS.qr),window.JsBarcode?1:one(LIBS.bar)]).catch(e=>{LIBP=null;throw e});
  return LIBP}

// ---------- Ajustes (1 leitura ao abrir; cópia no aparelho) ----------
const KCFG='etqCfg';
function mescla(base,x){const o=clone(base);if(!x||typeof x!=='object')return o;
  for(const k of Object.keys(x)){if(k!=='valMet'&&x[k]&&typeof x[k]==='object'&&!Array.isArray(x[k])&&o[k]&&typeof o[k]==='object'&&!Array.isArray(o[k]))o[k]={...o[k],...x[k]};else o[k]=x[k]}return o}
async function carregaCfg(){await carregaCfg0();CFG.useVal=true}
async function carregaCfg0(){
  let loc=null;try{loc=JSON.parse(localStorage.getItem(KCFG)||'null')}catch(e){}
  if(loc){CFG=mescla(DEF,loc.cfg);PREF=loc.pref||{}}
  try{
    const [g,m]=await Promise.all([getDoc(doc(db,C.cfg,'geral')),getDoc(doc(db,C.cfg,'materiais'))]);
    CFG=mescla(DEF,g.exists()?g.data():null);PREF=m.exists()?(m.data()||{}):{};
    try{localStorage.setItem(KCFG,JSON.stringify({cfg:CFG,pref:PREF}))}catch(e){}
  }catch(e){}
}
function guardaLocal(){try{localStorage.setItem(KCFG,JSON.stringify({cfg:CFG,pref:PREF}))}catch(e){}}

// ---------- Catálogo de itens (o mesmo das autoclaves, com a mesma cópia no aparelho) ----------
const KC='cmeCat',semTs=x=>Object.fromEntries(Object.entries(x).filter(([k,v])=>!(v&&typeof v.toMillis==='function')));
async function sincCat(force){
  let ver=0,loc=null;
  try{ver=(await getDoc(doc(db,'config','catver'))).data().v||0}catch(e){}
  try{loc=JSON.parse(localStorage.getItem(KC)||'null')}catch(e){}
  if(!force&&loc&&loc.v===ver&&Date.now()-loc.t<12*36e5&&Array.isArray(loc.cat)){CAT=loc.cat;CATP=loc.catp||[];return}
  const c=await getDocs(collection(db,'catalogo')),tds=c.docs.map(d=>({codigo:d.id,...d.data()}));
  CAT=tds.filter(x=>x.ativo!==false);CATP=tds.filter(x=>x.status==='PENDENTE');
  try{localStorage.setItem(KC,JSON.stringify({v:ver,t:Date.now(),cat:CAT.map(semTs),catp:CATP.map(semTs)}))}catch(e){}}
function achaItem(v){
  v=String(v||'').trim();if(!v)return[];
  const pool=[...CAT,...CATP.filter(p=>!CAT.some(c=>c.codigo===p.codigo))],n=norm(v),cand=[v],z=v.replace(/^0+(?=\d)/,'');if(z!==v)cand.push(z);
  const mt=v.match(/(?:cod(?:igo)?|id|item)\s*[=:]\s*([\w-]+)/i);if(mt)cand.push(mt[1]);
  if(/[\/=?&#|;]/.test(v)){const u=v.split(/[\/=?&#|;:\s]+/).filter(Boolean).pop();if(u&&u!==v)cand.push(u)}
  for(const k of cand){const c=pool.find(x=>String(x.codigo)===k);if(c)return[c]}
  const ex=pool.filter(x=>norm(x.item)===n);if(ex.length)return ex;
  if(n.length>=3)return pool.filter(x=>norm(x.item).includes(n)).slice(0,8);
  return[]}

// "ambu p" = item AMBU com tamanho P: separa o fim do texto e confere nos tamanhos cadastrados do item
function comTam(pool,v){const tk=String(v||'').trim().split(/\s+/);if(tk.length<2)return null;
  for(let k=1;k<=Math.min(3,tk.length-1);k++){const nome=norm(tk.slice(0,tk.length-k).join(' ')),tz=norm(tk.slice(tk.length-k).join(' '));
    const c=pool.filter(x=>x.pedeTam&&(x.tamanhos||[]).length&&(norm(x.item)===nome||(nome.length>=3&&norm(x.item).includes(nome)))).map(x=>({c:x,t:tamsDe(x).find(t=>norm(t)===tz)})).filter(x=>x.t);
    if(c.length===1)return{c:c[0].c,tam:c[0].t};const ex=c.filter(x=>norm(x.c.item)===nome);if(ex.length===1)return{c:ex[0].c,tam:ex[0].t}}
  return null}
const tamsDe=c=>[...new Set((Array.isArray(c.tamanhos)?c.tamanhos.join(';'):String(c.tamanhos||'')).split(/[;\n]|(?<!\d),|,(?!\d)/).map(x=>x.trim()).filter(Boolean))];
const nomeTam=r=>(r.item||'')+(r.tam?' · '+r.tam:'');
// Catálogo da Termo (para escolher o material da etiqueta de desinfecção e de termodesinfecção)
async function sincTCat(){const KT='etqTCat';let ver=0,loc=null;
  try{ver=(await getDoc(doc(db,'termo_config','catver'))).data().v||0}catch(e){}
  try{loc=JSON.parse(localStorage.getItem(KT)||'null')}catch(e){}
  if(loc&&loc.v===ver&&Date.now()-loc.t<12*36e5&&Array.isArray(loc.cat)){TCAT=loc.cat;return}
  try{const q=await getDocs(collection(db,'termo_itens'));TCAT=q.docs.map(d=>({codigo:d.id,...d.data()})).filter(x=>x.ativo!==false&&x.status!=='PENDENTE');
    try{localStorage.setItem(KT,JSON.stringify({v:ver,t:Date.now(),cat:TCAT.map(semTs)}))}catch(e){}}catch(e){}}
function achaT(v){v=String(v||'').trim();if(!v)return[];const n=norm(v),c=TCAT.find(x=>String(x.codigo)===v);if(c)return[c];
  const ex=TCAT.filter(x=>norm(x.item)===n);if(ex.length)return ex;return n.length>=3?TCAT.filter(x=>norm(x.item).includes(n)).slice(0,8):[]}

// ---------- Lotes ----------
async function loadEst(){await Promise.all(AUTOS.map(async a=>{try{const s=await getDoc(doc(db,cn('estado'),a.id));EST[a.id]=s.exists()?s.data():{}}catch(e){EST[a.id]=EST[a.id]||{}}}))}
async function loadTermo(){TEST={};await Promise.all(TERMOS.map(async m=>{try{const s=await getDoc(doc(db,cn('termo_estado'),m.id));TEST[m.id]=s.exists()?s.data():{}}catch(e){TEST[m.id]={}}}))}
// O lote da etiqueta é o PRÓXIMO ciclo da autoclave (a etiqueta sai antes do ciclo).
// Fica guardado no aparelho para as várias caixas da mesma carga; se o ciclo já foi salvo, avança sozinho.
const KL='etqLote';
const lotesLoc=()=>{try{return JSON.parse(localStorage.getItem(KL)||'{}')}catch(e){return{}}};
function loteSug(a){const prox=(+(EST[a]||{}).lote||0)+1,l=lotesLoc()[a];return l&&+l>=prox?+l:prox}
function guardaLote(a,v){const l=lotesLoc();l[a]=+v;try{localStorage.setItem(KL,JSON.stringify(l))}catch(e){}}
let AUTO=(()=>{try{return localStorage.getItem('etqAuto')||AUTOS[0].id}catch(e){return AUTOS[0].id}})();

// ---------- Nomes ----------
async function nomeDe(m){m=String(m||'').trim();if(!m)return'';if(ME&&m===ME.mat)return ME.nome;if(NOMES[m]!==undefined)return NOMES[m];
  try{const s=await getDoc(doc(db,'colaboradores',m));NOMES[m]=s.exists()&&s.data().ativo!==false?(s.data().nome||''):''}catch(e){NOMES[m]=''}return NOMES[m]}

// ---------- Tamanho da etiqueta ----------
function tam(k,cf){
  cf=cf||CFG;const c=cf.cme,d=cf.des,u=(v,b)=>{const x=num(v);return isNaN(x)?b:x};
  const W=u(c.lw,100),H=u(c.lh,60),base={W,H,mgX:u(c.mgX,3),mgY:u(c.mgY,1),offX:u(c.offX,0),offY:u(c.offY,0),cols:1,gapX:0,pw:0,ini:NaN,fill:false,ind:'',indMm:0};
  const pc=(v)=>{const x=u(v,100);return Math.max(50,Math.min(160,x))/100};
  if(k!=='des')return{...base,fk:pc(c.fonte),fd:pc(c.fonteD),ind:['esq','dir','cima','baixo'].includes(c.ind)?c.ind:'',indMm:Math.max(0,u(c.indMm,0))};
  const dW=u(d.lw,NaN),dH=u(d.lh,NaN),own=!isNaN(dW)&&!isNaN(dH);
  return{W:own?dW:W,H:own?dH:H,mgX:u(d.mgX,base.mgX),mgY:u(d.mgY,base.mgY),offX:u(d.offX,base.offX),offY:u(d.offY,base.offY),
    cols:Math.max(1,Math.min(3,Math.round(u(d.cols,1)))),gapX:u(d.gapX,0),pw:u(d.pw,0),ini:u(d.ini,NaN),fill:d.fill!==false,ind:'',indMm:0,fk:pc(d.fonte),fd:pc(d.fonteD)}}
// Área onde pode imprimir: tira as margens e a faixa do indicador
function area(sz){let x0=sz.mgX,y0=sz.mgY,w=sz.W-2*sz.mgX,h=sz.H-2*sz.mgY;const m=sz.indMm||0;
  if(m>0){if(sz.ind==='esq'){x0+=m;w-=m}else if(sz.ind==='dir')w-=m;else if(sz.ind==='cima'){y0+=m;h-=m}else if(sz.ind==='baixo')h-=m}
  return{x0,y0,w:Math.max(5,w),h:Math.max(5,h)}}
// Preto da impressão: engrossa o contorno das letras (não mexe no QR nem no código de barras)
const TINTA={normal:0,forte:.07,extra:.13};

// ---------- Desenho da etiqueta (SVG em milímetros: nítido na impressora térmica) ----------
const SANS='Arial,Helvetica,sans-serif',MONO='Consolas,"Courier New",monospace';
const f2=x=>(+x).toFixed(2);
let FK=1,FD=1; // tamanho das letras e do destaque da etiqueta que está sendo desenhada
const usaFonte=sz=>{FK=sz&&sz.fk||1;FD=sz&&sz.fd||1};
function T(x,y,t,fs,wt,maxW,anchor,fam){t=String(t??'');fam=fam||SANS;fs*=FK;
  const est=t.length*fs*(fam===MONO?0.6:0.54)*(wt>=700?1.06:1),fit=maxW&&est>maxW?` textLength="${f2(maxW)}" lengthAdjust="spacingAndGlyphs"`:'';
  return `<text x="${f2(x)}" y="${f2(y)}" font-size="${f2(fs)}" font-weight="${wt||400}" font-family='${fam}' text-anchor="${anchor||'start'}"${fit}>${esc(t)}</text>`}
function quebra(t,fs,maxW,max){const w=String(t||'').split(/\s+/).filter(Boolean),out=[];let l='';const cw=fs*0.57;
  for(const p of w){const tt=l?l+' '+p:p;if(tt.length*cw<=maxW||!l)l=tt;else{out.push(l);l=p}}if(l)out.push(l);
  if(out.length>max){const r=out.slice(0,max);r[max-1]=out.slice(max-1).join(' ');return r}return out}
const b64=s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const base=()=>(CFG.url||'').trim()||(location.origin+location.pathname);
function qrTexto(r){const d={c:r.code,i:r.item,o:r.cod,s:r.setor||'',a:r.auto,l:r.lote,m:r.met,e:r.est,v:r.val||0,...(r.valH?{h:1}:{}),b:r.emb,p:r.pecas||0,r:r.resp};
  return base()+'?cod='+encodeURIComponent(r.cod||'')+'#e='+b64(JSON.stringify(d))}
function qrSvg(text,x,y,size){
  if(!window.qrcode)return `<rect x="${f2(x)}" y="${f2(y)}" width="${f2(size)}" height="${f2(size)}" fill="none" stroke="#000" stroke-width=".3"/>`;
  const q=window.qrcode(0,'L');q.addData(text,'Byte');q.make();const n=q.getModuleCount(),c=size/n;let p='';
  for(let r=0;r<n;r++){let s=-1;for(let k=0;k<=n;k++){const dk=k<n&&q.isDark(r,k);if(dk&&s<0)s=k;if(!dk&&s>=0){p+=`M${f2(x+s*c)} ${f2(y+r*c)}h${f2((k-s)*c)}v${f2(c)}h${f2(-(k-s)*c)}z`;s=-1}}}
  return `<path d="${p}" fill="#000" shape-rendering="crispEdges"/>`}
function barSvg(v,x,y,w,h){
  if(!window.JsBarcode||!v)return '';const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
  try{window.JsBarcode(el,String(v),{format:'CODE128',displayValue:false,margin:0,height:60,width:2,background:'#ffffff'})}catch(e){return ''}
  const bw=parseFloat(el.getAttribute('width'))||200,bh=parseFloat(el.getAttribute('height'))||60;
  return `<svg x="${f2(x)}" y="${f2(y)}" width="${f2(w)}" height="${f2(h)}" viewBox="0 0 ${bw} ${bh}" preserveAspectRatio="none" shape-rendering="crispEdges">${el.innerHTML}</svg>`}
function moldura(inner,sz,prev){
  const tk=TINTA[CFG.tinta]??TINTA.forte,m=sz.indMm||0;
  let ind='';if(prev&&m>0&&sz.ind){const r={esq:[0,0,m,sz.H],dir:[sz.W-m,0,m,sz.H],cima:[0,0,sz.W,m],baixo:[0,sz.H-m,sz.W,m]}[sz.ind];
    if(r)ind=`<rect x="${f2(r[0])}" y="${f2(r[1])}" width="${f2(r[2])}" height="${f2(r[3])}" fill="#f7b6c8"/><text x="${f2(r[0]+r[2]/2)}" y="${f2(r[1]+r[3]/2)}" font-size="${f2(Math.min(2.6,Math.max(r[2],r[3])/12))}" font-family="${SANS}" fill="#a3324f" text-anchor="middle" dominant-baseline="middle"${r[2]<r[3]?` transform="rotate(-90 ${f2(r[0]+r[2]/2)} ${f2(r[1]+r[3]/2)})"`:''}>indicador: não imprime</text>`}
  return `<svg xmlns="http://www.w3.org/2000/svg" ${prev?'width="100%"':`width="${sz.W}mm" height="${sz.H}mm"`} viewBox="0 0 ${sz.W} ${sz.H}">${tk?`<style>text{stroke:#000;stroke-width:${tk}px;stroke-linejoin:round;paint-order:stroke}</style>`:''}<rect width="${sz.W}" height="${sz.H}" fill="#fff"/>${ind}<g transform="translate(${f2(sz.offX)} ${f2(sz.offY)})" fill="#000">${inner}</g></svg>`}
// Linhas "rótulo: valor" que se ajustam ao espaço que sobrar
function linhas(rows,x,y,w,yMax,s,mx){
  let o='';if(!rows.length)return o;const rh=Math.min((mx||4.7)*s,(yMax-y)/rows.length),fv=rh*0.74,fl=rh*0.56,lw=Math.min(w*0.34,19*s);
  rows.forEach((r,i)=>{const yy=y+rh*(i+0.82),big=r[2];o+=T(x,yy,r[0],fl,400,lw-1);o+=T(x+lw,yy,r[1],big?fv*1.12*FD/FK:fv,big?800:700,w-lw)});return o}
function lblCME(r,sz){
  const{x0,y0,w,h}=area(sz),s=Math.min(w/94,h/58);let o='';usaFonte(sz);
  const hy=y0+3.9*s;o+=T(x0,hy,TST()?'TESTE · NÃO USAR':CFG.head,3.3*s,700,w*0.6);o+=T(x0+w,hy,r.code||'PRÉVIA',3.3*s,700,w*0.38,'end',MONO);
  o+=`<rect x="${f2(x0)}" y="${f2(hy+1.1*s)}" width="${f2(w)}" height="${f2(.5*s)}"/>`;
  const top=hy+2.4*s,qs=CFG.qr?Math.min(h*0.5,w*0.3):0,tw=w-(qs?qs+2*s:0);
  if(qs){o+=qrSvg(qrTexto(r),x0+w-qs,top,qs);o+=T(x0+w-qs/2,top+qs+2.6*s,'Consulta',2.2*s,400,qs,'middle')}
  const nfs=4.9*s*FD,nl=quebra(nomeTam(r)||'— escolha o material —',nfs,tw,2);let y=top+nfs*0.95;
  nl.forEach((l,i)=>{o+=T(x0,y+i*nfs*1.08,l,nfs/FK,800,tw)});y+=(nl.length-1)*nfs*1.08+1.4*s;
  const bh=6.4*s,by=y0+h-bh-2.7*s;
  const rows=[['Processo',fDT(r.est)]];
  if(CFG.useVal&&r.val)rows.push(['Validade',fD(r.val),1]);
  rows.push(['Autoclave',(r.auto||'—')+' · Lote '+(r.lote||'—'),1],['Método',r.met||'—'],['Embalagem',(r.emb||'—')+(r.pecas?' · '+r.pecas+' pç':'')],['Responsável',r.resp||'—']);
  o+=linhas(rows,x0,y,tw,by-1*s,s);
  if(r.cod){o+=barSvg(r.cod,x0,by,Math.min(tw*0.62,48*s),bh);o+=T(x0,by+bh+2.4*s,'Item nº '+r.cod+(r.setor?' · '+r.setor:''),2.3*s,400,tw)}
  return o}
function lblDES(r,sz){
  const{x0,y0,w,h}=area(sz);usaFonte(sz);if(h<=26||w<=40)return lblDESmini(r,sz);
  const s=Math.min(w/74,h/44),ter=r.tipo==='TER';let o='';
  const hy=y0+3.9*s,pn=ter?'TERMODESINFECÇÃO':'DESINFECÇÃO';
  o+=T(x0+w,hy,pn,3.3*s,800,w*0.62,'end');o+=T(x0,hy,TST()?'TESTE · NÃO USAR':(CFG.head.split('·')[0]||'CME').trim(),3.3*s,700,w*0.34);
  o+=`<rect x="${f2(x0)}" y="${f2(hy+1.1*s)}" width="${f2(w)}" height="${f2(.5*s)}"/>`;
  const top=hy+2.6*s,mfs=4.4*s,ml=quebra(r.met||'— método —',mfs,w,2);let y=top+mfs*0.95;
  ml.forEach((l,i)=>{o+=T(x0,y+i*mfs*1.08,l,mfs,800,w)});y+=(ml.length-1)*mfs*1.08+1.4*s;
  const cy=y0+h-1.4*s;
  const rows=[...(r.item?[['Material',nomeTam(r),1]]:[]),[ter?'Termodesinf.':'Desinfecção',fDT(r.est)],['Válido até',valTxt(r)||'—',1]];
  if(ter)rows.push(['Lote',(r.auto?r.auto+' · ':'')+(r.lote||'—'),1]);
  rows.push(['Responsável',r.resp||'—']);
  if(r.acido){const a=r.acido;rows.push(['Ác. peracético','Lote '+(a.lote||'—')+' · aberto '+fD(a.abertura)],['Diluição',fDT(a.diluicao)+' · '+(a.resp||'')],['Val. solução',fDT(a.validade),1])}
  o+=linhas(rows,x0,y,w,cy-3.4*s,s,6.2);
  o+=T(x0+w,cy,r.code||'PRÉVIA',2.8*s,700,w*0.6,'end',MONO);
  return o}
// Etiqueta pequena da desinfecção/termo (ex.: 33 × 20 mm): divisão das linhas em mm sobre 18 mm de altura útil
// Cabeçalho 2,3 (+ linha 0,16) · Data 2,7 · Validade 4,3 · Método 2,6 · Responsável (e Lote, na Termo) 5,3
const metCurto=m=>String(m||'').replace(/^(Química|Termodesinfectora)\s*[—-]\s*/i,'').replace(/^ciclo\s+/i,'').replace(/^./,c=>c.toUpperCase());
const fDc=ms=>{const t=fDT(ms);return t.slice(0,6)+t.slice(8,10)+t.slice(10)}; // 23/12/26 12:09
function lblDESmini(r,sz){
  const{x0,y0,w,h}=area(sz),k=h/18,ter=r.tipo==='TER',ac=r.acido;let o='',y=y0;
  const L=(alt)=>{const a=y;y+=alt*k;return a};
  // cabeçalho
  let a=L(2.3);o+=T(x0,a+1.85*k,TST()?'TESTE':(ter?'TERMO':'DESINF.'),2.05*k,800,w*0.42);o+=T(x0+w,a+1.85*k,r.code||'PRÉVIA',1.75*k,700,w*0.56,'end',MONO);
  o+=`<rect x="${f2(x0)}" y="${f2(y+0.08*k)}" width="${f2(w)}" height="${f2(Math.max(.16,.2*k))}"/>`;y+=0.3*k;
  // data
  a=L(2.7);o+=T(x0,a+2.15*k,(r.item?fDc(r.est)+' · '+(ac?'Ác. peracético':metCurto(r.met)):(ter?'Termo ':'Desinf. ')+fDc(r.est)),2.2*k,700,w);
  // validade (grande)
  a=L(4.3);const vt=r.val?(r.valH?fDc(r.val):fD(r.val)):'—';o+=T(x0,a+3.05*k,'VAL.',1.75*k,800,w*0.2);o+=T(x0+w*0.21,a+3.45*k,vt,3.6*k*FD/FK,900,w*0.79);
  // método
  a=L(2.6);o+=T(x0,a+2.05*k,r.item?nomeTam(r):ac?'Ác. peracético · L.'+(ac.lote||'—'):metCurto(r.met)||'—',2.15*k,800,w);
  // responsável (+ lote da termo ou dados da diluição do ácido)
  a=L(5.3);o+=T(x0,a+2.15*k,'Resp. '+(r.resp||'—'),2.15*k,700,w);
  const l2=ter?'Lote '+(r.auto?r.auto+' · ':'')+(r.lote||'—'):ac?'Dil. '+fDc(ac.diluicao)+' · Sol. '+fD(ac.validade).slice(0,5):'';
  if(l2)o+=T(x0,a+4.75*k,l2,2.15*k,ter?800:700,w);
  return o}
function lblFixa(c,sz){
  const{x0,y0,w,h}=area(sz),s=Math.min(w/94,h/58);let o='';usaFonte(sz);
  const hy=y0+3.9*s;o+=T(x0,hy,'CME · ETIQUETA FIXA DO MATERIAL',3.1*s,700,w);
  o+=`<rect x="${f2(x0)}" y="${f2(hy+1.1*s)}" width="${f2(w)}" height="${f2(.5*s)}"/>`;
  const nfs=5.6*s*FD,nl=quebra(c.item,nfs,w,2);let y=hy+2.6*s+nfs*0.95;
  nl.forEach((l,i)=>{o+=T(x0,y+i*nfs*1.08,l,nfs/FK,800,w)});y+=(nl.length-1)*nfs*1.08+4*s;
  if(c.setor)o+=T(x0,y,'Setor: '+c.setor,3.2*s,600,w);
  const bh=Math.min(15*s,h*0.3),by=y0+h-bh-4.4*s;o+=barSvg(c.codigo,x0,by,Math.min(w*0.8,70*s),bh);
  o+=T(x0,by+bh+3.6*s,'Nº '+c.codigo,3.4*s,700,w,'start',MONO);return o}

// ---------- Impressão (janela própria, no tamanho exato da etiqueta) ----------
function imprime(svgs,sz){
  if(!svgs.length)return;const cols=sz.cols||1,tot=cols*sz.W+(cols-1)*(sz.gapX||0),pw=sz.pw||tot,ini=isNaN(sz.ini)?Math.max(0,(pw-tot)/2):sz.ini,pg=[];
  for(let i=0;i<svgs.length;i+=cols)pg.push(svgs.slice(i,i+cols));
  const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>@page{size:${pw}mm ${sz.H}mm;margin:0}html,body{margin:0;padding:0;background:#fff}
.pg{position:relative;width:${pw}mm;height:${sz.H}mm;overflow:hidden;break-after:page;page-break-after:always}.pg:last-child{break-after:auto;page-break-after:auto}.pg svg{position:absolute;top:0}</style></head><body>${
    pg.map(p=>`<div class="pg">${p.map((s,i)=>s.replace('<svg ',`<svg style="left:${f2(ini+i*(sz.W+(sz.gapX||0)))}mm" `)).join('')}</div>`).join('')}</body></html>`;
  const f=document.createElement('iframe');f.setAttribute('aria-hidden','true');f.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  f.onload=()=>{setTimeout(()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(e){say('Não foi possível abrir a impressão: '+e.message)}setTimeout(()=>f.remove(),60000)},250)};
  f.srcdoc=html;document.body.appendChild(f)}
// Um registro de emissão vira uma etiqueta por código
const porCodigo=r=>(r.codes||[r.id]).map(code=>({...r,code}));
function svgsDe(r){
  if(r.tipo==='CME'){const sz=tam('cme');return{sz,svgs:porCodigo(r).map(x=>moldura(lblCME(x,sz),sz))}}
  const sz=tam('des'),svgs=porCodigo(r).map(x=>moldura(lblDES(x,sz),sz));
  if(sz.cols>1&&sz.fill)while(svgs.length%sz.cols)svgs.push(svgs[svgs.length-1]);
  return{sz,svgs}}
async function imprimeReg(r){try{await libs()}catch(e){say(e.message);return}const{sz,svgs}=svgsDe(r);imprime(svgs,sz)}

// ---------- Gravação: contador do dia + registro (2 gravações) ou fila no aparelho ----------
const KF='etqFila';
const fila=()=>{try{return JSON.parse(localStorage.getItem(KF)||'[]')}catch(e){return[]}};
const guardaFila=l=>{try{localStorage.setItem(KF,JSON.stringify(l))}catch(e){}};
function dev(){let d='';try{d=localStorage.getItem('etqDev')||''}catch(e){}
  if(!d){const L='ABCDEFGHJKLMNPQRSTUVWXYZ';d=L[Math.floor(Math.random()*24)]+L[Math.floor(Math.random()*24)];try{localStorage.setItem('etqDev',d)}catch(e){}}return d}
function seqLocal(k){let o={};try{o=JSON.parse(localStorage.getItem('etqSeqL')||'{}')}catch(e){}const n=(o[k]||0)+1;o={[k]:n};try{localStorage.setItem('etqSeqL',JSON.stringify(o))}catch(e){}return n}
const comTempo=(p,ms)=>Promise.race([p,new Promise((_,er)=>setTimeout(()=>er(Object.assign(new Error('sem resposta da nuvem'),{code:'timeout'})),ms))]);
async function grava(tipo,dados,n){
  const t=now(),d=dk(t),lm=tipo==='DES'?'MANUAL':(dados.autoId||''),ll=tipo==='DES'?(+dados.loteMan||0):(+dados.lote||0);
  // lvM / lvL: máquina e lote do livro (Autoclaves ou Termo) em que o material entra sozinho, se a integração estiver ligada
  const rec={...dados,tipo,dia:d.dia,n,por:ME.mat,status:'OK',emMs:t,...(dados.item&&lm&&ll?{lvM:lm,lvL:ll}:{})};
  if(navigator.onLine!==false){
    try{
      const codes=await comTempo(runTransaction(db,async tx=>{
        const cr=doc(db,C.cont,tipo+'_'+d.k),cs=await tx.get(cr),x=cs.exists()?cs.data():{},ant=+x.n||0,codes=[];
        for(let i=1;i<=n;i++)codes.push(tipo+'-'+d.k+'-'+String(ant+i).padStart(4,'0'));
        tx.set(cr,{n:ant+n,em:(+x.em||0)+1,dia:d.dia,tipo,atualizadoEm:serverTimestamp()},{merge:true});
        tx.set(doc(db,C.emit,codes[0]),{...rec,codes,criadoEm:serverTimestamp()});
        return codes}),12000);
      return{...rec,codes,id:codes[0]};
    }catch(e){if(e.code==='permission-denied')throw e}
  }
  // Plano B: sem internet ou cota esgotada. A etiqueta sai com código do aparelho e o registro sobe depois.
  const D=dev(),codes=[];for(let i=0;i<n;i++)codes.push(tipo+'-'+d.k+'-'+D+String(seqLocal(tipo+d.k+D)).padStart(3,'0'));
  const r={...rec,codes,id:codes[0],offline:true};const l=fila();l.push(r);guardaFila(l);return r}
let ENVIANDO=false;
async function enviaFila(aviso){
  const l=fila();if(!l.length||ENVIANDO)return 0;if(navigator.onLine===false)return 0;ENVIANDO=true;let ok=0;const resta=[];
  for(const r of l){try{const{id,...x}=r;await comTempo(setDoc(doc(db,C.emit,id),{...x,offline:true,enviadoPor:ME.mat,criadoEm:serverTimestamp()}),10000);ok++}catch(e){resta.push(r)}}
  guardaFila(resta);ENVIANDO=false;
  if(aviso)say(ok?`${ok} registro(s) enviado(s) para a nuvem.`+(resta.length?` ${resta.length} continuam no aparelho.`:''):'Ainda sem conexão com a nuvem. Os registros continuam guardados neste aparelho.',ok?'o':'e');
  const b=$('filaAv');if(b)b.outerHTML=avisoFila();
  return ok}
const avisoFila=()=>{const n=fila().length;return n?`<div class="etq-wr" id="filaAv">${n} emissão(ões) feita(s) sem conexão estão guardadas neste aparelho e ainda não subiram para a nuvem. <button class="btn sec mini" type="button" id="filaBtn">Enviar agora</button></div>`:'<div id="filaAv"></div>'};
function ligaFila(){const b=$('filaBtn');if(b)b.onclick=async()=>{await enviaFila(true);ligaFila()}}

// ---------- Tela ----------
function tabs(){setTimeout(()=>ligaTeste(()=>abrir()),0);
  const t=[['EMITIR','Preparo','Etiqueta da autoclave'],['DESINF','Desinfecção','Desinfecção e termodesinfecção'],['HIST','Histórico','Consultar e reimprimir']];
  if(n2())t.push(['AJUSTES','Ajustes','Tamanho, validade e uso do plano']);
  const vb=EMB?`<div class="etq-emb"><button type="button" class="btn" id="etqVolta">← Voltar para o lançamento ${EMB.de==='auto'?'da '+esc((AUTOS.find(a=>a.id===EMB.maq)||{}).nome||''):EMB.man?'da limpeza manual':'da '+esc((TERMOS.find(a=>a.id===EMB.maq)||{}).nome||'')}</button><span>🏷️ Etiquetas ${CFG.integra&&CFG.integra.lanca!==false?'· o que você emitir aqui já entra no lançamento':''}</span></div>`:'';
  return `${vb}${faixaTeste()}<div id="tabs">${t.map(([k,a,b])=>`<button type="button" data-v="${k}" class="${VIEW===k?'on':''}">${a}<small>${b}</small></button>`).join('')}</div>${avisoAcido()}${avisoEmb()}${avisoFila()}`}
function render(){
  root.innerHTML=tabs()+'<div id="etqBody"></div>';
  document.querySelectorAll('#tabs button[data-v]').forEach(b=>b.onclick=()=>{VIEW=b.dataset.v;render()});
  ligaFila();ligaEmb();{const v=$('etqVolta');if(v)v.onclick=()=>{const f=EMB&&EMB.voltar;EMB=null;clearInterval(TIMER);clearInterval(ACTIMER);if(f)f()}}
  ({EMITIR:vEmitir,DESINF:vDesinf,HIST:vHist,AJUSTES:vAjustes}[VIEW]||vEmitir)();
}

// ---------- Condições da autoclave (mesmos cards do módulo Autoclaves): sem aquecimento, Bowie-Dick, vazamento,
// validação com biológico, PCD, agente e máquina parada. Bloqueia a etiqueta; só o enfermeiro/administrador libera, com justificativa.
const REQ={bd:24*60,val:24*60,vaz:24*60,quente:150,pcd:500,agCiclos:15};
let PARQ={};
const tms=t=>t==null?null:t.toMillis?t.toMillis():typeof t==='number'?t:t.seconds?t.seconds*1e3:null;
async function loadPar(){try{const q=await getDocs(query(collection(db,cn('paradas')),where('status','==','ABERTA')));PARQ={};q.docs.forEach(d=>{const x=d.data();PARQ[x.autoclave]=x})}catch(e){}}
function condMaq(id){
  const a=AUTOS.find(x=>x.id===id)||AUTOS[0],e=EST[a.id]||{},v=a.met==='Vapor',it=[];
  const ck=(nome,t,min,msg)=>{const ms=tms(t),r=ms==null?null:ms+min*6e4-now();it.push({nome,ok:r!=null&&r>0,txt:r==null?'não realizado':r>0?'restam '+fHM(r):'vencido',msg})};
  if(PARQ[a.nome])it.push({nome:'Máquina',ok:false,txt:'PARADA',msg:a.nome+' está registrada como PARADA ('+(PARQ[a.nome].motivo||'sem motivo')+'). Use "Máquina liberada" no módulo Autoclaves'});
  if(v){ck('Bowie-Dick (24 h)',e.tBowie,REQ.bd,'Bowie-Dick vencido ou não realizado: faça o Bowie-Dick e lance no módulo Autoclaves');
    ck('Aquecimento (2h30)',e.tQuente,REQ.quente,'Máquina sem aquecimento (sem ciclo há mais de 2h30): faça o pré-aquecimento e lance no módulo Autoclaves')}
  else ck('Teste de vazamento (24 h)',e.tVaz,REQ.vaz,'Teste de vazamento vencido ou não realizado: faça o teste e lance no módulo Autoclaves');
  ck('Biológico (24 h)',e.tVal,REQ.val,'Validação com biológico vencida ou não realizada: faça a validação e lance no módulo Autoclaves');
  if(v){const u=+e.pcd||0;it.push({nome:'PCD',ok:u<REQ.pcd,txt:u+'/'+REQ.pcd,msg:'PCD vencido ('+REQ.pcd+' reusos): o enfermeiro cadastra o novo PCD no módulo Autoclaves'})}
  else if(e.agVence){const vm=tms(e.agVence),cap=+e.agCap||REQ.agCiclos,u=+e.agUso||0,ok=vm>now()&&u<cap;
    it.push({nome:'Agente esterilizante',ok,txt:vm<=now()?'vencido':u>=cap?'sem ciclos':'vence '+fD(vm),msg:'Agente esterilizante vencido ou sem ciclos: registre a troca do agente no módulo Autoclaves'})}
  return it}
function condHtml(id){const it=condMaq(id),b=it.filter(x=>!x.ok),a=(AUTOS.find(x=>x.id===id)||{}).nome||'';
  return `<div class="etq-cond">${it.map(x=>`<div class="${x.ok?'ok':'er'}"><b>${esc(x.nome)}</b>${x.ok?'✔':'✖'} ${esc(x.txt)}</div>`).join('')}</div>`+
   (b.length?`<div class="etq-wr" style="margin-top:8px;background:#b3261e;color:#fff;border-color:#b3261e;font-weight:700">${esc(a)} BLOQUEADA para etiquetas: ${esc(b.map(x=>x.msg).join('; '))}. Depois de lançar, a etiqueta é liberada.</div>`:'')}
function mostraCond(){const x=$('e_cond');if(x)x.innerHTML=condHtml($('e_auto')?$('e_auto').value:AUTO)}

// ---------- Embalagem padrão do item (cadastro do módulo Autoclaves) e troca com justificativa ----------
const embPad=()=>SEL&&SEL.emb&&CFG.emb.some(x=>x.nome===SEL.emb)?SEL.emb:'';
function mostraEmb(){const b=$('e_embbox');if(!b)return;const pd=embPad(),v=$('e_emb').value;
  if(!SEL){b.style.display='none';return}b.style.display='';
  const troca=pd&&v&&v!==pd;$('e_embjw').style.display=troca?'':'none';
  $('e_embinfo').innerHTML=pd?(troca?`<span style="color:var(--er);font-weight:700">Embalagem padrão deste item: ${esc(pd)}. Você escolheu ${esc(v)}: justifique a troca.</span>`:`Embalagem padrão deste item: <b>${esc(pd)}</b>.`):'Embalagem deste item ainda não padronizada no cadastro: escolha a embalagem usada.'}
async function loadEmbPend(){if(!n2()){EMBP=[];return}try{const q=await getDocs(query(collection(db,C.emit),where('embPend','==',true)));EMBP=q.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.emMs||0)-(a.emMs||0))}catch(e){EMBP=[]}}
function avisoEmb(){if(!n2()||!EMBP.length)return'<div id="embAv" style="display:none"></div>';
  return `<div class="etq-wr" id="embAv"><b>${EMBP.length} troca(s) de embalagem aguardando a ciência do enfermeiro.</b> <button class="btn sec mini" type="button" id="embVer">${EMBVER?'Fechar':'Ver e dar ciência'}</button>
   ${EMBVER?`<div class="tw" style="margin-top:8px"><table class="etq-actab"><tr><td><b>Data</b></td><td><b>Material</b></td><td><b>Padrão → usada</b></td><td><b>Justificativa</b></td><td><b>Técnico</b></td><td></td></tr>${EMBP.map(r=>`<tr><td>${esc(fDT(r.emMs))}</td><td>${esc(r.item)}${r.cod?' <span class="etq-note">nº '+esc(r.cod)+'</span>':''}<div class="etq-note">${esc((r.codes||[r.id])[0])}${r.auto?' · '+esc(r.auto)+' lote '+esc(r.lote):''}</div></td><td>${esc(r.embTroca.de)} → <b>${esc(r.embTroca.para)}</b></td><td>${esc(r.embTroca.just)}</td><td>${esc(r.embTroca.tec||r.resp||'')}</td><td><button class="btn mini" type="button" data-emb="${esc(r.id)}">Ciente</button></td></tr>`).join('')}</table></div>
   <button class="btn sec mini" type="button" id="embTodas" style="margin-top:6px">Ciente de todas</button>`:''}</div>`}
function ligaEmb(){const v=$('embVer');if(!v)return;v.onclick=()=>{EMBVER=!EMBVER;atualizaEmbAv()};
  document.querySelectorAll('#embAv button[data-emb]').forEach(b=>b.onclick=()=>cienteEmb([b.dataset.emb]));
  const t=$('embTodas');if(t)t.onclick=()=>{if(confirm('Dar ciência de '+EMBP.length+' troca(s) de embalagem?'))cienteEmb(EMBP.map(r=>r.id))}}
function atualizaEmbAv(){const a=$('embAv');if(a){a.outerHTML=avisoEmb();ligaEmb()}}
async function cienteEmb(ids){let er='';
  for(const id of ids){try{await updateDoc(doc(db,C.emit,id),{embPend:false,embCiente:{mat:ME.mat,nome:ME.nome},embCienteEm:serverTimestamp()});EMBP=EMBP.filter(r=>r.id!==id)}catch(e){er=e.code==='permission-denied'?'sem permissão (publique as regras novas do Firebase).':(e.code||e.message)}}
  if(!EMBP.length)EMBVER=false;atualizaEmbAv();say(er?'Não foi possível registrar a ciência: '+er:'Ciência registrada.',er?'e':'o')}

// ===== Preparo (autoclave) =====
function formCME(){
  const a=AUTOS.find(x=>x.id===$('e_auto').value)||AUTOS[0],est=$('e_dt').value?new Date($('e_dt').value).getTime():now();
  const e=CFG.emb.find(x=>x.nome===$('e_emb').value),val=CFG.useVal&&e?est+(+e.dias||0)*864e5:null;
  const pad=embPad(),troca=!!(pad&&$('e_emb').value&&$('e_emb').value!==pad);
  return{...(pad?{embPad:pad}:{}),...(troca?{embTroca:{de:pad,para:$('e_emb').value,just:($('e_embj').value||'').trim().replace(/\s+/g,' ').slice(0,200),tec:$('e_nome').dataset.nome||'',mat:$('e_mat').value.trim()},embPend:true}:{}),
    item:SEL?SEL.item:'',...(SEL&&STAM?{tam:STAM}:{}),cod:SEL?String(SEL.codigo):'',setor:SEL?(SEL.setor||''):'',pecas:Math.max(0,Math.floor(+$('e_pec').value||0)),emb:$('e_emb').value,
    autoId:a.id,auto:a.nome,met:a.met,lote:Math.max(0,Math.floor(+$('e_lote').value||0)),est,val,dias:e?+e.dias:0,resp:$('e_nome').dataset.nome||'',respMat:$('e_mat').value.trim()}}
function vEmitir(){
  const pool=[...CAT,...CATP];
  $('etqBody').innerHTML=`<div class="etq-grid"><div>
   <div class="card"><h2>1 · Material</h2>
    <label for="e_scan">Bipe a etiqueta fixa da caixa, digite o nº do cadastro ou o nome e tecle Enter</label>
    <input id="e_scan" autocomplete="off" list="e_cat" placeholder="Nº do cadastro, código de barras/QR ou nome">
    <datalist id="e_cat">${pool.map(c=>`<option value="${esc(c.item)}">`).join('')}</datalist>
    <div id="e_sug" style="margin-top:6px"></div><div id="e_sel"></div>
    <div class="g" style="margin-top:4px">
     <div><label for="e_pec">Peças</label><input id="e_pec" type="number" min="0" inputmode="numeric" placeholder="Opcional"></div>
     <div><label for="e_emb">Embalagem</label><select id="e_emb"><option value="">— escolha a embalagem —</option>${CFG.emb.map(x=>`<option value="${esc(x.nome)}">${esc(x.nome)} · ${+x.dias} dias</option>`).join('')}</select></div>
     <div><label for="e_qtd">Etiquetas</label><input id="e_qtd" type="number" min="1" max="20" value="1" inputmode="numeric"></div>
    </div><div id="e_embbox" style="display:none;margin-top:8px"><div id="e_embinfo" class="etq-note" style="margin:0 0 4px"></div><div id="e_embjw" style="display:none"><label for="e_embj">Justificativa da troca de embalagem (vai para o enfermeiro)</label><input id="e_embj" maxlength="200" autocomplete="off" placeholder="Ex.: falta de contêiner, caixa danificada"></div></div><div id="e_vbox" class="etq-vbox"></div><p class="etq-note">Caixa ou kit: normalmente 1 etiqueta. Avulso: até 20 de uma vez, cada uma com código próprio.</p></div>
   <div class="card"><h2>2 · Esterilização</h2><div class="g">
     <div><label for="e_auto">Autoclave</label><select id="e_auto">${AUTOS.map(a=>`<option value="${a.id}" ${a.id===AUTO?'selected':''}>${a.nome} · ${a.met}</option>`).join('')}</select></div>
     <div><label for="e_lote">Lote da carga</label><div class="etq-row"><button class="btn sec" type="button" id="e_lm" aria-label="Lote anterior">−</button><input id="e_lote" class="etq-big" inputmode="numeric"><button class="btn sec" type="button" id="e_lp" aria-label="Próximo lote">+1</button></div></div>
     <div><label for="e_dt">Data e hora</label><input id="e_dt" type="datetime-local"></div>
     <div><label for="e_mat">Matrícula de quem preparou</label><input id="e_mat" inputmode="numeric" autocomplete="off" value="${esc(ME.mat)}"><div id="e_nome" class="etq-note" data-nome="${esc(ME.nome)}">${esc(ME.nome)}</div></div>
    </div><p class="etq-note" id="e_lnote"></p><div id="e_val" class="etq-note" style="font-weight:700"></div>
    <h3 style="margin:10px 0 0">Condições da autoclave</h3><div id="e_cond"></div></div>
  </div><div class="etq-side">
   <div class="card"><h2>3 · Prévia da etiqueta</h2><div class="etq-prev" id="e_prev"></div><p class="etq-note" id="e_sz"></p></div>
   <div class="acao" style="position:static;border:0;background:none;padding:0"><div id="msg"></div><button class="btn" type="button" id="e_emit" style="width:100%">Emitir e imprimir</button></div>
   <div id="e_ult"></div>
   <div class="card" id="e_fixa" style="display:none"><h2>Etiqueta fixa do material</h2><p class="etq-note" style="margin-top:0">Cole na caixa ou no kit. Na próxima vez, é só bipar. Não grava nada na nuvem.</p><button class="btn sec" type="button" id="e_fixaBtn" style="margin-top:8px">Imprimir etiqueta fixa</button></div>
  </div></div>`;
  $('e_dt').value=localInput(now());setLote();
  const sc=$('e_scan');
  sc.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();escolhe(sc.value)}});
  sc.addEventListener('change',()=>{const r=achaItem(sc.value);if(r.length===1&&norm(r[0].item)===norm(sc.value))escolhe(sc.value)});
  $('e_auto').onchange=()=>{AUTO=$('e_auto').value;try{localStorage.setItem('etqAuto',AUTO)}catch(e){}setLote();mostraCond();prev();Promise.all([loadEst(),loadPar()]).then(()=>{if($('e_auto')&&$('e_auto').value===AUTO){mostraCond();notaLote()}})};
  $('e_lp').onclick=()=>{$('e_lote').value=(+$('e_lote').value||0)+1;guardaLote(AUTO,$('e_lote').value);notaLote();prev()};
  $('e_lm').onclick=()=>{const v=Math.max(1,(+$('e_lote').value||1)-1);$('e_lote').value=v;guardaLote(AUTO,v);notaLote();prev()};
  $('e_lote').oninput=()=>{guardaLote(AUTO,$('e_lote').value);notaLote();prev()};
  ['e_pec','e_emb','e_qtd','e_dt'].forEach(i=>$(i).addEventListener('input',prev));$('e_emb').addEventListener('change',prev);
  $('e_mat').addEventListener('change',async()=>{const m=$('e_mat').value.trim(),n=await nomeDe(m),x=$('e_nome');x.dataset.nome=n;x.textContent=n||'Matrícula não cadastrada';x.style.color=n?'':'var(--er)';prev()});
  $('e_mat').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();$('e_mat').dispatchEvent(new Event('change'));sc.focus()}});
  $('e_emit').onclick=emiteCME;
  $('e_fixaBtn').onclick=async()=>{if(!SEL)return;try{await libs()}catch(e){return say(e.message)}const sz=tam('cme');imprime([moldura(lblFixa(SEL,sz),sz)],sz)};
  mostraSel();mostraUlt();mostraCond();prev();libs().then(prev).catch(e=>say('Sem QR Code e código de barras: '+e.message+'. Confira a internet.'));
  sc.focus()}
function setLote(){$('e_lote').value=loteSug(AUTO);notaLote()}
function notaLote(){const p=(+(EST[AUTO]||{}).lote||0)+1,v=+$('e_lote').value||0,a=(AUTOS.find(x=>x.id===AUTO)||{}).nome;
  $('e_lnote').innerHTML=v===p?`Próximo ciclo da ${esc(a)} no sistema: <b>lote ${p}</b>. Use o mesmo lote para todas as caixas desta carga; o +1 avança para a próxima carga.`:
   v>p?`<span style="color:var(--wr)">Lote ${v} está à frente do próximo ciclo da ${esc(a)} (${p}). Confira se é a carga certa.</span>`:
   `<span style="color:var(--er)">Atenção: o lote ${v} da ${esc(a)} já foi usado em um ciclo salvo. O próximo é o ${p}.</span>`;
  const b=$('e_emit');if(b)b.textContent=`Emitir e imprimir · ${a} · lote ${v||'—'}`}
function escolhe(v){
  const ct=comTam([...CAT,...CATP],v),r=ct?[ct.c]:achaItem(v),sg=$('e_sug');sg.innerHTML='';STAM=ct?ct.tam:'';
  if(r.length===1){SEL=r[0];$('e_scan').value='';const p=PREF[SEL.codigo]||{};$('e_pec').value=p.pecas||'';const pd=embPad();$('e_emb').value=pd?pd:(p.emb&&CFG.emb.some(x=>x.nome===p.emb)?p.emb:'');$('e_embj').value='';$('e_qtd').value=1;mostraSel();prev();$('e_emit').focus();return}
  if(r.length>1){sg.innerHTML='<div class="etq-note" style="margin-bottom:4px">Vários itens encontrados. Toque no correto:</div>'+r.map(c=>`<button type="button" class="btn sec mini" data-cod="${esc(c.codigo)}">${esc(c.codigo)} · ${esc(c.item)}</button>`).join('');
    sg.querySelectorAll('button[data-cod]').forEach(b=>b.onclick=()=>escolhe(b.dataset.cod));return}
  say('Item não encontrado. Se ele ainda não existe, peça o cadastro no módulo Autoclaves (o número sai na hora) e volte aqui.')}
function mostraSel(){const x=$('e_sel');if(!x)return;
  x.innerHTML=SEL?`<div class="etq-sel">${esc(SEL.item)}${STAM?' · <b>tamanho '+esc(STAM)+'</b>':''}<small>Nº ${esc(SEL.codigo)}${SEL.setor?' · '+esc(SEL.setor):''}${SEL.status==='PENDENTE'?' · aguardando aprovação do enfermeiro':''}${SEL.obs?' · Obs.: '+esc(SEL.obs):''}</small></div>`:'';
  const f=$('e_fixa');if(f)f.style.display=SEL?'':'none'}
function prev(){const p=$('e_prev');if(!p)return;mostraEmb();const r=formCME(),sz=tam('cme');p.innerHTML=moldura(lblCME(r,sz),sz,true);
  $('e_sz').textContent=`${String(sz.W).replace('.',',')} × ${String(sz.H).replace('.',',')} mm · preto e branco, para impressora térmica`;
  $('e_val').textContent='';const vb=$('e_vbox');if(vb)vb.innerHTML=r.val?`<span>Processo: <b>${esc(fDT(r.est))}</b></span><span>Validade: <b>${esc(fD(r.val))}</b> (${r.dias} dias · ${esc(r.emb)})</span>`:'<span style="color:var(--er)">Escolha a embalagem: a validade é calculada sozinha.</span>'}
function mostraUlt(){const x=$('e_ult');if(!x)return;if(!ULT){x.innerHTML='';return}
  const r=ULT;x.innerHTML=`<div class="etq-ok">✔ ${r.codes.length>1?r.codes.length+' etiquetas emitidas: '+esc(r.codes[0])+' a '+esc(r.codes[r.codes.length-1].slice(-4)):'Etiqueta '+esc(r.codes[0])+' emitida'}<br><span style="font-weight:500">${esc(r.item)} · ${esc(r.auto)} · lote ${esc(r.lote)}${r.offline?' · <b>guardada no aparelho (sobe depois)</b>':''}</span><div style="margin-top:6px"><button class="btn sec mini" type="button" id="e_reimp">Imprimir de novo</button></div></div>`;
  $('e_reimp').onclick=()=>imprimeReg(ULT)}
let EMITINDO=false;
async function emiteCME(){
  if(EMITINDO)return;const r=formCME(),n=Math.max(1,Math.min(20,Math.floor(+$('e_qtd').value||1)));
  if(!SEL){say('Bipe ou escolha o material.');$('e_scan').focus();return}
  if(!r.lote){say('Informe o lote da carga.');$('e_lote').focus();return}
  if(!r.resp){say('Informe a matrícula de quem preparou.');$('e_mat').focus();return}
  if(!r.emb||!r.val){say('Escolha a embalagem: a validade é calculada por ela.');$('e_emb').focus();return}
  if(r.embTroca&&r.embTroca.just.length<5){say('Este item tem embalagem padrão '+r.embTroca.de+'. Para usar '+r.embTroca.para+', escreva a justificativa da troca.');$('e_embj').focus();return}
  say('Conferindo as condições da autoclave…','o');await Promise.all([loadEst(),loadPar()]);mostraCond();
  const bl=condMaq(r.autoId).filter(x=>!x.ok);
  if(bl.length){const txt=r.auto+' BLOQUEADA: '+bl.map(x=>x.msg).join('; ')+'.';
    if(!n2()){say(txt+' Depois de lançar no módulo Autoclaves, tente de novo. Em caso de necessidade, chame o enfermeiro.');return}
    const j=prompt(txt+'\n\nComo enfermeiro/administrador, você pode liberar esta etiqueta. Informe a justificativa (fica registrada):','');
    if(!j||!j.trim()){say(txt);return}
    r.liberacao={por:ME.mat,nome:ME.nome,just:j.trim().slice(0,300),motivos:bl.map(x=>x.nome)}}
  else say('');
  const p=(+(EST[r.autoId]||{}).lote||0)+1;
  if(r.lote<p&&!confirm(`O lote ${r.lote} da ${r.auto} já foi usado em um ciclo salvo. O próximo ciclo é o ${p}.\n\nEmitir mesmo assim com o lote ${r.lote}?`))return;
  if(n>=6&&!confirm(`Emitir ${n} etiquetas de "${r.item}"?`))return;
  EMITINDO=true;$('e_emit').disabled=true;say('Emitindo…','o');
  try{
    const{dias,...dados}=r;const reg=await grava('CME',dados,n);ULT=reg;guardaLote(r.autoId,r.lote);
    // guarda embalagem e peças preferidas do item (1 gravação só quando muda)
    const pf=PREF[r.cod]||{};if(r.cod&&(pf.emb!==r.emb||(+pf.pecas||0)!==r.pecas)){PREF[r.cod]={emb:r.emb,pecas:r.pecas};guardaLocal();setDoc(doc(db,C.cfg,'materiais'),{[r.cod]:{emb:r.emb,pecas:r.pecas}},{merge:true}).catch(()=>{})}
    if(r.embTroca&&!reg.offline&&n2()){EMBP.unshift({id:reg.id,...reg});atualizaEmbAv()}
    say(reg.offline?'Sem conexão com a nuvem: etiqueta emitida com código deste aparelho. O registro sobe sozinho quando a conexão voltar.':'Etiqueta emitida.',reg.offline?'e':'o');
    SEL=null;mostraSel();mostraUlt();$('e_pec').value='';$('e_emb').value='';$('e_embj').value='';$('e_qtd').value=1;$('e_dt').value=localInput(now());prev();
    const fa=$('filaAv');if(fa){fa.outerHTML=avisoFila();ligaFila()}
    if(CFG.autoImp!==false)await imprimeReg(reg);
  }catch(e){say('Não foi possível emitir: '+(e.code==='permission-denied'?'sem permissão. As regras do Firestore do módulo Etiquetas foram publicadas?':(e.code||e.message)))}
  finally{EMITINDO=false;const b=$('e_emit');if(b)b.disabled=false;const s=$('e_scan');if(s)s.focus()}}

// ---------- Ácido peracético: preparo em uso (lote, abertura do frasco, diluição, responsável, validade) ----------
const ehPer=m=>norm(m).includes('peracet');
const fHM=ms=>{const m=Math.max(0,Math.round(ms/6e4)),h=Math.floor(m/60);return h?h+'h'+pad(m%60):m+' min'};
async function loadAcido(){try{const q=await getDocs(query(collection(db,C.acido),orderBy('diluicao','desc'),limit(1)));ACIDO=q.empty?null:{id:q.docs[0].id,...q.docs[0].data()}}catch(e){}}
function acStat(){
  if(!ACIDO)return{nivel:3,c:'er',txt:'Nenhum preparo de ácido peracético registrado. Registre o preparo em Desinfecção antes de emitir etiquetas do ácido.'};
  const f=ACIDO.validade-now(),av=(+CFG.acido.aviso||2)*36e5;
  if(f<=0)return{nivel:2,c:'er',txt:'ÁCIDO PERACÉTICO VENCIDO desde '+fDT(ACIDO.validade)+' (lote '+ACIDO.lote+'). É necessário trocar a solução e registrar o novo preparo. Etiquetas do ácido estão bloqueadas.'};
  if(f<=av)return{nivel:1,c:'er',txt:'ATENÇÃO: o ácido peracético vence em '+fHM(f)+' ('+fDT(ACIDO.validade)+', lote '+ACIDO.lote+'). É necessário trocar a solução e registrar o novo preparo.'};
  return{nivel:0,c:'ok',txt:'Ácido peracético em uso: lote '+ACIDO.lote+' · vence '+fDT(ACIDO.validade)+' (faltam '+fHM(f)+').'}}
// Faixa de aviso no topo do módulo: só aparece faltando 2 horas ou menos (ou vencido)
const avisoAcido=()=>{const g=acStat();return g.nivel===1||g.nivel===2?`<div class="etq-wr" id="acAv" role="alert" style="background:#b3261e;color:#fff;border-color:#b3261e;font-weight:700">${esc(g.txt)}</div>`:'<div id="acAv" style="display:none"></div>'};
function atualizaAcidoUI(){const a=$('acAv');if(a)a.outerHTML=avisoAcido();const b=$('ac_box');if(b)b.innerHTML=acBoxHtml();ligaAcBox()}
function acBoxHtml(){
  const g=acStat(),a=ACIDO;
  return `<h2>Ácido peracético em uso</h2>
   ${a?`<table class="etq-actab"><tr><td>Lote do produto</td><td><b>${esc(a.lote)}</b></td></tr><tr><td>Abertura do frasco</td><td>${esc(fD(a.abertura))}</td></tr><tr><td>Diluição</td><td>${esc(fDT(a.diluicao))}</td></tr><tr><td>Responsável pelo preparo</td><td>${esc(a.resp||'')} (mat. ${esc(a.respMat||'')})</td></tr><tr><td>Validade da solução</td><td><b>${esc(fDT(a.validade))}</b></td></tr></table>`:''}
   <div class="${g.nivel===0?'etq-ok':'etq-wr'}" style="margin-top:8px;${g.nivel&&g.nivel<3?'background:#b3261e;color:#fff;border-color:#b3261e;font-weight:700':''}">${esc(g.txt)}</div>
   <button class="btn ${g.nivel?'':'sec'} mini" type="button" id="ac_novo" style="margin-top:8px">Registrar novo preparo</button>
   <div id="ac_form" style="display:none;margin-top:10px"><div class="g">
     <div><label for="ac_lote">Lote do produto</label><input id="ac_lote" maxlength="30" autocomplete="off"></div>
     <div><label for="ac_abre">Data de abertura do frasco</label><input id="ac_abre" type="date"></div>
     <div><label for="ac_dil">Data e hora da diluição</label><input id="ac_dil" type="datetime-local"></div>
     <div><label for="ac_val">Validade da solução (diluição + ${+CFG.acido.dias||14} dias)</label><input id="ac_val" type="datetime-local"></div>
     <div><label for="ac_mat">Matrícula de quem fez o preparo</label><input id="ac_mat" inputmode="numeric" autocomplete="off" value="${esc(ME.mat)}"><div id="ac_nome" class="etq-note" data-nome="${esc(ME.nome)}">${esc(ME.nome)}</div></div>
    </div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" type="button" id="ac_salvar">Salvar preparo</button><button class="btn sec" type="button" id="ac_cancela">Cancelar</button></div><div id="ac_msg" class="etq-note"></div></div>`}
function ligaAcBox(){
  const nb=$('ac_novo');if(!nb)return;
  nb.onclick=()=>{$('ac_form').style.display='';const t=now();$('ac_abre').value=isoDate(t);$('ac_dil').value=localInput(t);$('ac_val').value=localInput(t+(+CFG.acido.dias||14)*864e5);$('ac_lote').focus()};
  $('ac_cancela').onclick=()=>{$('ac_form').style.display='none'};
  $('ac_dil').addEventListener('input',()=>{const d=$('ac_dil').value?new Date($('ac_dil').value).getTime():0;if(d)$('ac_val').value=localInput(d+(+CFG.acido.dias||14)*864e5)});
  $('ac_mat').addEventListener('change',async()=>{const m=$('ac_mat').value.trim(),n=await nomeDe(m),x=$('ac_nome');x.dataset.nome=n;x.textContent=n||'Matrícula não cadastrada';x.style.color=n?'':'var(--er)'});
  $('ac_mat').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();$('ac_mat').dispatchEvent(new Event('change'))}});
  $('ac_salvar').onclick=salvaAcido}
async function salvaAcido(){
  const x=$('ac_msg'),lote=$('ac_lote').value.trim().replace(/\s+/g,' '),ab=$('ac_abre').value,dl=$('ac_dil').value,vl=$('ac_val').value,mat=$('ac_mat').value.trim(),resp=$('ac_nome').dataset.nome||'';
  if(!lote)return x.textContent='Informe o lote do produto.';
  if(!ab)return x.textContent='Informe a data de abertura do frasco.';
  if(!dl)return x.textContent='Informe a data e a hora da diluição.';
  if(!resp)return x.textContent='Informe a matrícula de quem fez o preparo.';
  const abertura=new Date(ab+'T12:00').getTime(),diluicao=new Date(dl).getTime(),validade=vl?new Date(vl).getTime():diluicao+(+CFG.acido.dias||14)*864e5;
  if(diluicao>now()+5*6e4)return x.textContent='A diluição não pode estar no futuro.';
  if(isoDate(abertura)>isoDate(diluicao))return x.textContent='A abertura do frasco não pode ser depois da diluição.';
  if(validade<=diluicao)return x.textContent='A validade precisa ser depois da diluição.';
  if(validade<=now()&&!confirm('Esse preparo já está vencido ('+fDT(validade)+'). Salvar mesmo assim?'))return;
  if(!confirm('Registrar o preparo do ácido peracético?\n\nLote: '+lote+'\nAbertura do frasco: '+fD(abertura)+'\nDiluição: '+fDT(diluicao)+'\nResponsável: '+resp+'\nValidade da solução: '+fDT(validade)))return;
  x.textContent='Salvando…';
  try{const d={lote,abertura,diluicao,validade,resp,respMat:mat,registradoPor:ME.mat,criadoEm:serverTimestamp()};
    const r=await addDoc(collection(db,C.acido),d);ACIDO={id:r.id,...d};atualizaAcidoUI();prevD();say('Preparo do ácido peracético registrado.','o')}
  catch(e){x.textContent='Não foi possível salvar: '+(e.code==='permission-denied'?'sem permissão (publique as regras novas do Firebase).':(e.code||e.message))}}

// ===== Desinfecção e termodesinfecção =====
const ehTer=m=>CFG.ter.mets.includes(m);
// ---------- Validade individual de cada método (horas, dias ou meses) ----------
const UN={h:['hora','horas'],d:['dia','dias'],m:['mês','meses']};
const valDe=m=>{const v=(CFG.valMet||{})[m];return v&&+v.n>0&&UN[v.u]?{n:+v.n,u:v.u}:{n:+(ehTer(m)?CFG.ter.dias:CFG.des.dias)||0,u:'d'}};
const txtVal=v=>v.n+' '+UN[v.u][v.n===1?0:1];
function somaVal(b,v){if(v.u==='h')return b+v.n*36e5;if(v.u==='d')return b+v.n*864e5;const d=new Date(b),dia=d.getDate();d.setMonth(d.getMonth()+v.n);if(d.getDate()!==dia)d.setDate(0);return d.getTime()}
const fAs=ms=>{const t=fDT(ms);return t.slice(0,10)+' às '+t.slice(-5)};
const valTxt=r=>!r.val?'':r.valH?fAs(r.val):fD(r.val);
// Lê "Nome do método ; 2 horas" (ou 7 dias, 2 meses). Sem "; prazo" usa os dias padrão.
function lerMets(txt,rot){const mets=[],val={};
  lines(txt).forEach(l=>{const[a,b]=l.split(/\s*[;|]\s*/);const nome=(a||'').trim().replace(/\s+/g,' ');if(!nome)return;
    if(b&&b.trim()){const m=norm(b).match(/^(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|hora|horas|d|dia|dias|m|mes|meses)$/);
      if(!m)throw new Error(rot+': prazo inválido em "'+l+'". Use, por exemplo: '+nome+' ; 2 horas (ou 7 dias, 2 meses).');
      const n=+m[1].replace(',','.'),u=m[2][0]==='h'?'h':m[2][0]==='d'?'d':'m';if(!(n>0)||(u!=='h'&&!Number.isInteger(n)))throw new Error(rot+': prazo inválido em "'+l+'".');val[nome]={n,u}}
    if(!mets.includes(nome))mets.push(nome)});
  return{mets,val}}
const metsTxt=l=>l.map(m=>{const v=(CFG.valMet||{})[m];return v&&UN[v.u]?m+' ; '+txtVal(v):m}).join('\n');
function formDES(){
  const met=$('d_met').value,ter=ehTer(met),est=$('d_dt').value?new Date($('d_dt').value).getTime():now(),v=$('d_val').value,vm=valDe(met);
  const mq=ter?(TERMOS.find(x=>x.id===$('d_maq').value)||TERMOS[0]):null;
  return{tipo:ter?'TER':'DES',met,est,val:v?new Date(v).getTime():null,valH:vm.u==='h',valMet:txtVal(vm),resp:$('d_nome').dataset.nome||'',respMat:$('d_mat').value.trim(),
    autoId:mq?mq.id:'',auto:mq?mq.nome:'',lote:ter?Math.max(0,Math.floor(+$('d_lote').value||0)):0,item:DSEL?DSEL.item:'',cod:DSEL?String(DSEL.codigo):'',...(DSEL?{setor:DSEL.setor||'',...(DTAM?{tam:DTAM}:{})}:{}),
    ...(!ter?{loteMan:(+((TEST&&TEST.MANUAL)||{}).lote||0)+1}:{}),
    ...(ehPer(met)&&ACIDO?{acido:{id:ACIDO.id,lote:ACIDO.lote,abertura:ACIDO.abertura,diluicao:ACIDO.diluicao,validade:ACIDO.validade,resp:ACIDO.resp,respMat:ACIDO.respMat}}:{})}}
async function vDesinf(){
  const last=(()=>{try{return JSON.parse(localStorage.getItem('etqDesUlt')||'{}')}catch(e){return{}}})();
  const sel=CFG.des.mets.concat(CFG.ter.mets).includes(last.met)?last.met:CFG.des.mets[0];
  $('etqBody').innerHTML=`<div class="etq-grid"><div>
   <div class="card"><h2>1 · Dados da etiqueta</h2><div class="g">
     <div style="grid-column:1/-1"><label for="d_met">Método</label><select id="d_met"><optgroup label="Desinfecção">${CFG.des.mets.map(m=>`<option ${m===sel?'selected':''}>${esc(m)}</option>`).join('')}</optgroup><optgroup label="Termodesinfecção (pede o lote)">${CFG.ter.mets.map(m=>`<option ${m===sel?'selected':''}>${esc(m)}</option>`).join('')}</optgroup></select></div>
     <div><label for="d_dt">Data</label><input id="d_dt" type="datetime-local"></div>
     <div><label for="d_val">Válido até (pela validade do método)</label><input id="d_val" type="datetime-local"><div id="d_vinfo" class="etq-note"></div></div>
     <div style="grid-column:1/-1"><label for="d_item">Material (bipe ou digite o nome; ex.: ambu p)</label><input id="d_item" autocomplete="off" list="d_cat" placeholder="Nº do cadastro da Termo ou nome do material"><datalist id="d_cat">${TCAT.map(c=>`<option value="${esc(c.item)}"></option>`).join('')}</datalist><div id="d_isel" class="etq-note"></div><div id="d_isug"></div></div>
     <div><label for="d_qtd">Etiquetas (1 etiqueta = 1 unidade no ciclo)</label><input id="d_qtd" type="number" min="1" max="200" value="1" inputmode="numeric"></div>
     <div><label for="d_mat">Matrícula do responsável</label><input id="d_mat" inputmode="numeric" autocomplete="off" value="${esc(ME.mat)}"><div id="d_nome" class="etq-note" data-nome="${esc(ME.nome)}">${esc(ME.nome)}</div></div>
    </div>
    <div class="g" id="d_terBox" style="display:none">
     <div><label for="d_maq">Termodesinfectora</label><select id="d_maq">${TERMOS.map(m=>`<option value="${m.id}" ${m.id===last.maq?'selected':''}>${m.nome}</option>`).join('')}</select></div>
     <div><label for="d_lote">Lote do ciclo</label><input id="d_lote" class="etq-big" inputmode="numeric"></div>
    </div><p class="etq-note" id="d_lnote"></p></div>
   <div class="card" id="ac_box" style="display:none"></div>
  </div><div class="etq-side">
   <div class="card"><h2>2 · Prévia</h2><div class="etq-prev" id="d_prev"></div><p class="etq-note" id="d_sz"></p></div>
   <div><div id="msg"></div><button class="btn" type="button" id="d_emit" style="width:100%">Emitir e imprimir</button></div>
   <div id="d_ult"></div>
  </div></div>`;
  $('d_dt').value=localInput(now());let toque=false;
  const valPad=()=>{const met=$('d_met').value,vm=valDe(met);$('d_vinfo').textContent='Validade deste método: '+txtVal(vm)+(toque?' · você alterou a data':'');if(toque)return;const b=$('d_dt').value?new Date($('d_dt').value).getTime():now();$('d_val').value=localInput(somaVal(b,vm))};
  const terUi=async()=>{const t=ehTer($('d_met').value);$('d_terBox').style.display=t?'':'none';
    const pe=ehPer($('d_met').value),bx=$('ac_box');bx.style.display=pe?'':'none';if(pe&&!bx.innerHTML){bx.innerHTML=acBoxHtml();ligaAcBox()}
    if(t){if(!TEST){$('d_lnote').textContent='Buscando o último lote da termodesinfectora…';await loadTermo()}
      const e=TEST[$('d_maq').value]||{},nm=(TERMOS.find(x=>x.id===$('d_maq').value)||{}).nome,lv=CFG.integra&&CFG.integra.lanca!==false;
      if(lv){$('d_lote').value=(+e.lote||0)+1;$('d_lnote').textContent=`Próximo ciclo da ${nm}: lote ${(+e.lote||0)+1}. O material entra sozinho no lançamento deste lote, na Termo.`}
      else{$('d_lote').value=e.lote||'';$('d_lnote').textContent=e.lote?`Último ciclo salvo da ${nm}: lote ${e.lote}. Confira se é o ciclo deste material.`:'Informe o lote do ciclo da termodesinfectora.'}}
    else $('d_lnote').textContent=CFG.integra&&CFG.integra.lanca!==false&&!ehPer('')?`Desinfecção: o material entra na Limpeza manual da Termo (lote manual ${(+((TEST&&TEST.MANUAL)||{}).lote||0)+1}).`:'';prevD()};
  $('d_met').onchange=()=>{toque=false;valPad();terUi()};$('d_maq').onchange=terUi;
  $('d_dt').addEventListener('input',()=>{valPad();prevD()});$('d_val').addEventListener('input',()=>{toque=true;valPad();prevD()});
  ['d_qtd','d_lote'].forEach(i=>$(i).addEventListener('input',prevD));
  $('d_mat').addEventListener('change',async()=>{const m=$('d_mat').value.trim(),n=await nomeDe(m),x=$('d_nome');x.dataset.nome=n;x.textContent=n||'Matrícula não cadastrada';x.style.color=n?'':'var(--er)';prevD()});
  $('d_mat').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();$('d_mat').dispatchEvent(new Event('change'))}});
  $('d_emit').onclick=emiteDES;
  const mostraD=()=>{const x=$('d_isel');x.innerHTML=DSEL?`✔ <b>${esc(DSEL.item)}</b>${DTAM?' · <b>tamanho '+esc(DTAM)+'</b>':''} · nº ${esc(DSEL.codigo)}${(DSEL.setores||[]).length>1?' · o setor é escolhido no lançamento':DSEL.setor?' · '+esc(DSEL.setor):''}`:(CFG.integra&&CFG.integra.lanca!==false?'Sem material, a etiqueta sai normalmente, mas <b>não entra no lançamento</b> da Termo.':'');prevD()};
  const pegaD=v=>{const sg=$('d_isug');sg.innerHTML='';const ct=comTam(TCAT,v),r=ct?[ct.c]:achaT(v);
    if(r.length===1){DSEL=r[0];DTAM=ct?ct.tam:'';$('d_item').value='';mostraD();$('d_qtd').focus();$('d_qtd').select();return}
    if(r.length>1){sg.innerHTML=r.map(c=>`<button type="button" class="btn sec mini" data-c="${esc(c.codigo)}" style="margin:4px 6px 0 0">${esc(c.item)}</button>`).join('');sg.querySelectorAll('button').forEach(b=>b.onclick=()=>pegaD(b.dataset.c));return}
    say('Material não encontrado no cadastro da Termo. Confira o nome ou peça o cadastro na Termo.')};
  $('d_item').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();const v=$('d_item').value.trim();if(v)pegaD(v)}});
  $('d_item').addEventListener('change',()=>{const v=$('d_item').value.trim();if(v&&TCAT.some(c=>c.item===v))pegaD(v)});
  if(!TCAT.length)sincTCat().then(()=>{const dl=$('d_cat');if(dl)dl.innerHTML=TCAT.map(c=>`<option value="${esc(c.item)}"></option>`).join('')});
  if(EMB&&EMB.de==='termo'){const pr=(EMB.prog||'');const m=CFG.ter.mets.find(x=>norm(metCurto(x))===norm(pr));if(EMB.man){const dm=CFG.des.mets[0];if(dm)$('d_met').value=$('d_met').value&&!ehTer($('d_met').value)?$('d_met').value:dm}else if(m)$('d_met').value=m;else if(!ehTer($('d_met').value)&&CFG.ter.mets[0])$('d_met').value=CFG.ter.mets[0];
    if(!EMB.man&&$('d_maq'))$('d_maq').value=EMB.maq}
  mostraD();
  if(!TEST)await loadTermo();
  valPad();await terUi();mostraUltD();libs().then(prevD).catch(()=>{})}
function prevD(){const p=$('d_prev');if(!p)return;const r=formDES(),sz=tam('des');p.innerHTML=moldura(lblDES(r,sz),sz,true);
  const fm=x=>String(x).replace('.',',');$('d_sz').textContent=`${fm(sz.W)} × ${fm(sz.H)} mm`+(sz.cols>1?` · ${sz.cols} etiquetas lado a lado no rolo`+(sz.fill?' (completa a linha com cópias)':''):'')}
function mostraUltD(){const x=$('d_ult');if(!x)return;if(!DULT){x.innerHTML='';return}const r=DULT;
  x.innerHTML=`<div class="etq-ok">✔ ${r.codes.length>1?r.codes.length+' etiquetas: '+esc(r.codes[0])+' a '+esc(r.codes[r.codes.length-1].slice(-4)):'Etiqueta '+esc(r.codes[0])}${r.offline?' · <b>guardada no aparelho</b>':''}<div style="margin-top:6px"><button class="btn sec mini" type="button" id="d_reimp">Imprimir de novo</button></div></div>`;
  $('d_reimp').onclick=()=>imprimeReg(DULT)}
async function emiteDES(){
  if(EMITINDO)return;const r=formDES(),n=Math.max(1,Math.min(200,Math.floor(+$('d_qtd').value||1)));
  if(!r.met)return say('Escolha o método.');if(!r.val){say('Informe a validade.');return $('d_val').focus()}
  if(r.val<=r.est){say('A validade precisa ser depois da data da desinfecção.');return $('d_val').focus()}
  if(!r.resp){say('Informe a matrícula do responsável.');return $('d_mat').focus()}
  if(r.tipo==='TER'&&!r.lote){say('Termodesinfecção: informe o lote do ciclo.');return $('d_lote').focus()}
  if(ehPer(r.met)){const g=acStat();if(g.nivel>=2){atualizaAcidoUI();return say(g.txt)}if(g.nivel===1&&!confirm(g.txt+'\n\nEmitir mesmo assim?'))return}
  if(n>=30&&!confirm(`Emitir ${n} etiquetas de "${r.met}"?`))return;
  EMITINDO=true;$('d_emit').disabled=true;say('Emitindo…','o');
  try{const{tipo,...dados}=r;const reg=await grava(tipo,dados,n);DULT=reg;
    try{localStorage.setItem('etqDesUlt',JSON.stringify({met:r.met,maq:r.autoId}))}catch(e){}
    say(reg.offline?'Sem conexão com a nuvem: etiquetas emitidas com código deste aparelho. O registro sobe depois.':'Etiqueta(s) emitida(s).',reg.offline?'e':'o');
    mostraUltD();$('d_qtd').value=1;DSEL=null;DTAM='';{const x=$('d_isel');if(x)x.innerHTML=''}const fa=$('filaAv');if(fa){fa.outerHTML=avisoFila();ligaFila()}
    if(CFG.autoImp!==false)await imprimeReg(reg);
  }catch(e){say('Não foi possível emitir: '+(e.code==='permission-denied'?'sem permissão. As regras do Firestore do módulo Etiquetas foram publicadas?':(e.code||e.message)))}
  finally{EMITINDO=false;const b=$('d_emit');if(b)b.disabled=false}}

// ===== Histórico (lê só o dia escolhido) =====
const TIPON={CME:'Preparo',DES:'Desinfecção',TER:'Termodesinfecção'};
function vHist(){
  if(!HDIA)HDIA=dk(now()).dia;
  $('etqBody').innerHTML=`<div class="card"><h2>Histórico e rastreabilidade</h2>
   <div class="g"><div><label for="h_dia">Dia da emissão</label><input id="h_dia" type="date" value="${HDIA}"></div>
    <div><label for="h_cod">Buscar código (bipe o QR ou digite)</label><input id="h_cod" autocomplete="off" placeholder="Ex.: CME-261221-0007"></div>
    <div><label for="h_f">Filtrar na lista</label><input id="h_f" autocomplete="off" placeholder="Material, lote, responsável"></div></div>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn sec mini" type="button" id="h_ciclos">Conferir se os ciclos foram salvos</button><button class="btn sec mini" type="button" id="h_csv">Exportar o dia (CSV)</button></div>
   <div id="msg" style="margin-top:8px"></div><div class="tw" id="h_tab"></div>
   <p class="etq-note">A lista lê só o dia escolhido, para economizar o plano gratuito. Toque em "Imprimir" para reimprimir.</p></div>`;
  $('h_dia').onchange=()=>{HDIA=$('h_dia').value;CIC={};carregaHist()};
  $('h_f').oninput=desenhaHist;
  $('h_cod').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();buscaCod($('h_cod').value)}});
  $('h_ciclos').onclick=confereCiclos;$('h_csv').onclick=csv;
  carregaHist()}
async function carregaHist(){
  const t=$('h_tab');if(!t)return;t.textContent='Carregando…';
  try{const q=await getDocs(query(collection(db,C.emit),where('dia','==',HDIA)));HIST=q.docs.map(d=>({id:d.id,...d.data()}))}
  catch(e){HIST=[];say('Não foi possível ler o histórico: '+(e.code||e.message))}
  fila().filter(r=>r.dia===HDIA).forEach(r=>{if(!HIST.some(h=>h.id===r.id))HIST.push({...r,_local:true})});
  HIST.sort((a,b)=>(b.emMs||0)-(a.emMs||0));desenhaHist()}
async function buscaCod(v){
  v=String(v||'').trim();if(!v)return;
  if(v.includes('#e=')){try{const j=JSON.parse(decodeURIComponent(escape(atob(v.split('#e=')[1].replace(/-/g,'+').replace(/_/g,'/')))));v=j.c||v}catch(e){}}
  v=v.toUpperCase().replace(/\s+/g,'');
  const m=v.match(/^(CME|DES|TER)-(\d{2})(\d{2})(\d{2})-/);
  if(m){HDIA=`20${m[2]}-${m[3]}-${m[4]}`;$('h_dia').value=HDIA}
  $('h_tab').textContent='Buscando…';
  try{const q=await getDocs(query(collection(db,C.emit),where('codes','array-contains',v)));HIST=q.docs.map(d=>({id:d.id,...d.data()}))}catch(e){HIST=[]}
  fila().filter(r=>(r.codes||[]).includes(v)).forEach(r=>HIST.push({...r,_local:true}));
  $('h_f').value='';desenhaHist();
  if(!HIST.length)say('Nenhuma etiqueta com o código '+v+'.');else say('Etiqueta encontrada.','o')}
function desenhaHist(){
  const t=$('h_tab');if(!t)return;const f=norm($('h_f').value);
  const l=HIST.filter(r=>!f||norm([r.item,r.met,r.auto,r.lote,r.resp,(r.codes||[]).join(' ')].join(' ')).includes(f));
  const nEt=l.reduce((a,r)=>a+(r.status==='CANCELADA'?0:(r.codes||[]).length),0);
  t.innerHTML=`<table><tr><th>Código</th><th>Tipo</th><th>Material / método</th><th>Lote</th><th>Validade</th><th>Responsável</th><th>Situação</th><th></th></tr>${l.length?l.map(r=>{const[st,cl]=situacao(r),cs=r.codes||[r.id],k=(r.autoId||'')+'_'+r.lote,ci=r.tipo==='CME'?CIC[k]:undefined;
    return `<tr><td class="etq-cod">${esc(cs[0])}${cs.length>1?'<span class="sub">a '+esc(cs[cs.length-1].slice(-4))+' ('+cs.length+')</span>':''}${r._local?'<span class="sub" style="color:var(--wr)">só neste aparelho</span>':''}</td>
     <td>${TIPON[r.tipo]||esc(r.tipo)}<span class="sub">${fDT(r.emMs)}</span></td><td>${esc(r.tipo==='CME'?r.item:r.met)}${r.tipo==='CME'&&r.emb?'<span class="sub">'+esc(r.emb)+(r.pecas?' · '+r.pecas+' pç':'')+'</span>':''}${r.embTroca?'<span class="sub" style="color:var(--er)">Troca de embalagem ('+esc(r.embTroca.de)+' → '+esc(r.embTroca.para)+'): '+esc(r.embTroca.just)+(r.embCiente?' · ciente: '+esc(r.embCiente.nome):' · aguardando ciência')+'</span>':''}</td>
     <td>${r.lote?esc(r.auto)+' · '+esc(r.lote):'—'}${ci===true?'<span class="sub" style="color:var(--ok)">ciclo salvo</span>':ci===false?'<span class="sub" style="color:var(--er)">ciclo não encontrado</span>':''}</td>
     <td>${r.val?esc(valTxt(r)):'—'}</td><td>${esc(r.resp)}</td><td><span class="st ${cl}">${st}</span>${r.motivo?'<span class="sub">'+esc(r.motivo)+'</span>':''}</td>
     <td><button class="btn sec mini" type="button" style="display:block;width:100%" data-imp="${esc(r.id)}">Imprimir</button>${n2()&&r.status!=='CANCELADA'&&!r._local?`<button class="btn sec mini" type="button" style="display:block;width:100%" data-can="${esc(r.id)}">Cancelar</button>`:''}</td></tr>`}).join(''):'<tr><td colspan="8">Nenhuma etiqueta neste dia.</td></tr>'}</table><div class="etq-note">${l.length} emissão(ões) · ${nEt} etiqueta(s).</div>`;
  t.querySelectorAll('button[data-imp]').forEach(b=>b.onclick=()=>{const r=HIST.find(x=>x.id===b.dataset.imp);if(r)imprimeReg(r)});
  t.querySelectorAll('button[data-can]').forEach(b=>b.onclick=()=>cancela(b.dataset.can))}
async function cancela(id){
  const r=HIST.find(x=>x.id===id);if(!r||!n2())return;
  const m=prompt(`Cancelar ${(r.codes||[id]).length} etiqueta(s) a partir de ${id}?\n\nO registro continua no histórico, marcado como cancelado. Informe o motivo:`,'');if(m===null)return;
  if(!m.trim())return say('Informe o motivo do cancelamento.');
  try{await updateDoc(doc(db,C.emit,id),{status:'CANCELADA',motivo:m.trim().slice(0,120),canceladoPor:ME.mat,canceladoEm:serverTimestamp()});r.status='CANCELADA';r.motivo=m.trim();desenhaHist();say('Etiqueta cancelada.','o')}
  catch(e){say('Não foi possível cancelar: '+(e.code||e.message))}}
async function confereCiclos(){
  const ks=[...new Set(HIST.filter(r=>r.tipo==='CME'&&r.autoId&&r.lote&&CIC[r.autoId+'_'+r.lote]===undefined).map(r=>r.autoId+'_'+r.lote))];
  if(!ks.length){desenhaHist();return say('Nada novo para conferir neste dia.','o')}
  say(`Conferindo ${ks.length} lote(s)…`,'o');
  await Promise.all(ks.map(async k=>{const[a,b,l]=k.split('_');try{const s=await getDoc(doc(db,cn('ciclos'),a+'_'+b+'_'+String(l).padStart(6,'0')));CIC[k]=s.exists()}catch(e){}}));
  desenhaHist();const sem=ks.filter(k=>CIC[k]===false).length;
  say(sem?`${sem} lote(s) com etiqueta ainda sem ciclo salvo. Pode ser uma carga que ainda está na autoclave.`:'Todos os lotes conferidos têm ciclo salvo.',sem?'e':'o')}
function csv(){
  if(!HIST.length)return say('Nada para exportar neste dia.');
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"',L=[['Código','Tipo','Material','Nº do item','Método','Embalagem','Peças','Máquina','Lote','Data','Validade','Responsável','Matrícula','Situação','Embalagem padrão','Justificativa da troca de embalagem','Ciência do enfermeiro','Ácido: lote','Ácido: abertura do frasco','Ácido: diluição','Ácido: responsável pelo preparo','Ácido: validade da solução'].map(q).join(';')];
  HIST.forEach(r=>(r.codes||[r.id]).forEach(c=>L.push([c,TIPON[r.tipo]||r.tipo,r.item,r.cod,r.met,r.emb,r.pecas||'',r.auto,r.lote||'',fDT(r.est),valTxt(r),r.resp,r.respMat,situacao(r)[0],r.embPad||'',r.embTroca?r.embTroca.just:'',r.embTroca?(r.embCiente?r.embCiente.nome+' ('+r.embCiente.mat+')':'pendente'):'',...(r.acido?[r.acido.lote,fD(r.acido.abertura),fDT(r.acido.diluicao),r.acido.resp,fDT(r.acido.validade)]:['','','','',''])].map(q).join(';'))));
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+L.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download=`etiquetas-${HDIA}.csv`;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}

// ===== Ajustes (enfermeiro e administrador) =====
function vAjustes(){
  if(!n2()){VIEW='EMITIR';return render()}
  const c=CFG.cme,d=CFG.des,f=v=>v===''||v==null?'':String(v).replace('.',',');
  const pre=(id,w,h)=>`<select id="${id}"><option value="">Personalizado</option>${TAMS.map(t=>`<option ${t===`${w} × ${h}`?'selected':''}>${t}</option>`).join('')}</select>`;
  $('etqBody').innerHTML=`<div class="card"><h2>Etiqueta do preparo (autoclave)</h2>
    <label class="etq-chk"><input type="checkbox" id="a_imp" ${CFG.autoImp!==false?'checked':''}> Imprimir assim que emitir</label>
    <label class="etq-chk"><input type="checkbox" id="a_qr" ${CFG.qr?'checked':''}> Mostrar QR Code de consulta</label>
    <p class="etq-note" style="margin:4px 0">A data do processo e a validade sempre saem na etiqueta. A validade é calculada pela embalagem (lista abaixo).</p>
    <div class="g"><div><label for="a_head">Cabeçalho</label><input id="a_head" maxlength="40" value="${esc(CFG.head)}"></div>
</div>
    <h3>Embalagens e validade</h3><p class="etq-note" style="margin-top:0">Uma por linha: nome ; dias. Ex.: Papel grau cirúrgico ; 30. Os prazos iniciais são exemplos: use os do protocolo validado da instituição.</p>
    <textarea id="a_emb" class="etq-ta">${esc(CFG.emb.map(e=>e.nome+' ; '+e.dias).join('\n'))}</textarea>
    <label for="a_url">Endereço usado no QR Code (deixe vazio para o automático)</label><input id="a_url" inputmode="url" value="${esc(CFG.url||'')}" placeholder="${esc(location.origin+location.pathname)}"></div>
   <div class="card"><h2>Desinfecção e termodesinfecção</h2><div class="g">
     <div style="grid-column:1/-1"><p class="etq-note" style="margin:0">Um método por linha, com a validade depois do ponto e vírgula: <b>nome ; 2 horas</b>, <b>nome ; 7 dias</b> ou <b>nome ; 2 meses</b>. Sem prazo na linha, usa a validade padrão (dias). Use os prazos do protocolo validado da instituição.</p></div>
     <div><label for="a_dm">Métodos de desinfecção e validade de cada um</label><textarea id="a_dm" class="etq-ta">${esc(metsTxt(d.mets))}</textarea></div>
     <div><label for="a_tm">Métodos de termodesinfecção (pedem o lote) e validade de cada um</label><textarea id="a_tm" class="etq-ta">${esc(metsTxt(CFG.ter.mets))}</textarea></div>
     <div><label for="a_dd">Validade padrão da desinfecção (dias), para método sem prazo</label><input id="a_dd" inputmode="numeric" value="${esc(d.dias)}"></div><div><label for="a_td">Validade padrão da termodesinfecção (dias), para método sem prazo</label><input id="a_td" inputmode="numeric" value="${esc(CFG.ter.dias)}"></div>
     <div><label for="a_acd">Ácido peracético: validade da solução após a diluição (dias)</label><input id="a_acd" inputmode="numeric" value="${esc(CFG.acido.dias)}"></div><div><label for="a_aca">Ácido peracético: avisar a troca quantas horas antes</label><input id="a_aca" inputmode="numeric" value="${esc(CFG.acido.aviso)}"></div></div>
    </div>
   <div class="card"><h2>Integração com Autoclaves e Termo</h2>
    <label class="etq-chk"><input type="checkbox" id="a_ib" ${!CFG.integra||CFG.integra.botao!==false?'checked':''}> Mostrar o botão <b>"🏷️ Etiquetas"</b> dentro da Autoclave e da Termo (emitir sem sair do lançamento)</label>
    <label class="etq-chk"><input type="checkbox" id="a_il" ${!CFG.integra||CFG.integra.lanca!==false?'checked':''}> Etiqueta emitida <b>entra sozinha no lançamento</b> do próximo ciclo (preparo → Autoclave; termo → Termo; desinfecção → Limpeza manual da Termo)</label>
    <p class="etq-note" style="margin:0">1 etiqueta = 1 unidade no ciclo. No lançamento, o técnico só revisa o setor e salva. Na desinfecção e na termo, escolha o material na etiqueta para ele entrar no ciclo.</p></div>
   <div class="card"><h2>Impressora Zebra e tamanho das etiquetas</h2>
    <p class="etq-note" style="margin-top:0">Todas as medidas em milímetros. O desenho mostra, em tamanho proporcional, o que cada número muda. Depois de mexer, use <b>Imprimir teste de alinhamento</b> e confira na etiqueta real antes de salvar.</p>
    <div class="g"><div><label for="a_tinta">Preto da impressão</label><select id="a_tinta">${[['normal','Normal'],['forte','Forte (recomendado para ribbon de cera)'],['extra','Extra forte']].map(([v,t])=>`<option value="${v}" ${(CFG.tinta||'forte')===v?'selected':''}>${t}</option>`).join('')}</select><div class="etq-note">Engrossa só as letras. QR Code e código de barras continuam exatos para a leitura.</div></div></div>

    <h3 style="margin-top:14px">1 · Etiqueta do preparo (autoclave)</h3>
    <div class="etq-zb"><div class="etq-zbd" id="z_cme"></div><div>
     <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><button type="button" class="btn sec mini" id="z_mcme">Modelo pronto: Zebra 100 × 60 com indicador à esquerda</button></div>
     <div class="g">
      <div><label for="a_lp">Tamanhos comuns</label>${pre('a_lp',c.lw,c.lh)}</div><div></div>
      <div><label for="a_lw">Largura da etiqueta</label><input id="a_lw" inputmode="decimal" value="${f(c.lw)}"></div><div><label for="a_lh">Altura da etiqueta</label><input id="a_lh" inputmode="decimal" value="${f(c.lh)}"></div>
      <div><label for="a_ind">Faixa do indicador (rosa) — lado</label><select id="a_ind">${[['','Sem faixa'],['esq','Esquerda'],['dir','Direita'],['cima','Em cima'],['baixo','Embaixo']].map(([v,t])=>`<option value="${v}" ${(c.ind||'')===v?'selected':''}>${t}</option>`).join('')}</select></div>
      <div><label for="a_indmm">Faixa do indicador — largura</label><input id="a_indmm" inputmode="decimal" value="${f(c.indMm)}"><div class="etq-note">Meça da borda da etiqueta até o fim do rosa e do texto ISO.</div></div>
      <div><label for="a_mx">Margem nas laterais</label><input id="a_mx" inputmode="decimal" value="${f(c.mgX)}"></div><div><label for="a_my">Margem em cima e embaixo</label><input id="a_my" inputmode="decimal" value="${f(c.mgY)}"></div>
      <div><label for="a_fk">Tamanho das letras (%)</label><input id="a_fk" inputmode="numeric" value="${+(c.fonte)||100}"></div><div><label for="a_fd">Tamanho do destaque (%) — nome e validade</label><input id="a_fd" inputmode="numeric" value="${+(c.fonteD)||100}"></div>
      <div><label for="a_ox">Mover: direita (+) / esquerda (−)</label><input id="a_ox" inputmode="decimal" value="${f(c.offX)}"></div><div><label for="a_oy">Mover: baixo (+) / cima (−)</label><input id="a_oy" inputmode="decimal" value="${f(c.offY)}"></div></div>
     <p class="etq-note">Letras: confira no desenho se nada ficou encavalado. Se uma palavra não couber, o sistema aperta só aquela linha.</p>
     <div class="etq-pad" data-ox="a_ox" data-oy="a_oy"><div class="etq-padt">Mover a impressão (cada clique = 0,5 mm)</div>
      <div class="etq-padg"><span></span><button type="button" data-d="u" aria-label="Mover para cima">▲</button><span></span><button type="button" data-d="l" aria-label="Mover para a esquerda">◀</button><button type="button" data-d="0" class="z0" title="Voltar ao centro (zerar)">0</button><button type="button" data-d="r" aria-label="Mover para a direita">▶</button><span></span><button type="button" data-d="d" aria-label="Mover para baixo">▼</button><span></span></div>
      <div class="etq-padv" id="z_c_padv"></div></div>
     <button type="button" class="btn sec mini" id="z_tcme">Imprimir teste de alinhamento (preparo)</button></div></div>

    <h3 style="margin-top:18px">2 · Etiqueta da desinfecção e da termo</h3>
    <div class="etq-zb"><div class="etq-zbd" id="z_des"></div><div>
     <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><button type="button" class="btn sec mini" id="z_mdes">Modelo pronto: Zebra 33 × 20 · 3 colunas iguais</button></div>
     <div class="g">
      <div><label for="a_dlp">Tamanhos comuns</label>${pre('a_dlp',d.lw,d.lh)}</div><div></div>
      <div><label for="a_dw">Largura de cada etiqueta</label><input id="a_dw" inputmode="decimal" value="${f(d.lw)}" placeholder="igual ao preparo"></div><div><label for="a_dh">Altura de cada etiqueta</label><input id="a_dh" inputmode="decimal" value="${f(d.lh)}" placeholder="igual ao preparo"></div>
      <div><label for="a_dmx">Margem nas laterais</label><input id="a_dmx" inputmode="decimal" value="${f(d.mgX)}" placeholder="igual ao preparo"></div><div><label for="a_dmy">Margem em cima e embaixo</label><input id="a_dmy" inputmode="decimal" value="${f(d.mgY)}" placeholder="igual ao preparo"></div>
      <div><label for="a_dc">Etiquetas lado a lado no rolo</label><select id="a_dc">${[1,2,3].map(n=>`<option value="${n}" ${+d.cols===n?'selected':''}>${n===1?'1 (uma por linha)':n+' colunas'}</option>`).join('')}</select></div>
      <div><label for="a_dg">Espaço entre as etiquetas</label><input id="a_dg" inputmode="decimal" value="${f(d.gapX)}"></div>
      <div><label for="a_dp">Largura total do papel (rolo)</label><input id="a_dp" inputmode="decimal" value="${f(d.pw)}" placeholder="automática"><div class="etq-note">A largura do papel de fundo, de uma borda à outra.</div></div>
      <div><label for="a_di">Onde começa a 1ª etiqueta</label><input id="a_di" inputmode="decimal" value="${f(d.ini)}" placeholder="centralizar"><div class="etq-note">Distância da borda esquerda do papel. Vazio = centraliza.</div></div>
      <div><label for="a_dfk">Tamanho das letras (%)</label><input id="a_dfk" inputmode="numeric" value="${+(d.fonte)||100}"></div><div><label for="a_dfd">Tamanho do destaque (%) — validade</label><input id="a_dfd" inputmode="numeric" value="${+(d.fonteD)||100}"></div>
      <div><label for="a_dox">Mover: direita (+) / esquerda (−)</label><input id="a_dox" inputmode="decimal" value="${f(d.offX)}" placeholder="igual ao preparo"></div><div><label for="a_doy">Mover: baixo (+) / cima (−)</label><input id="a_doy" inputmode="decimal" value="${f(d.offY)}" placeholder="igual ao preparo"></div></div>
     <label class="etq-chk"><input type="checkbox" id="a_df" ${d.fill!==false?'checked':''}> Sempre preencher a fileira com etiquetas iguais (1 emissão = 3 etiquetas iguais lado a lado)</label>
     <div class="etq-pad" data-ox="a_dox" data-oy="a_doy"><div class="etq-padt">Mover a impressão (cada clique = 0,5 mm)</div>
      <div class="etq-padg"><span></span><button type="button" data-d="u" aria-label="Mover para cima">▲</button><span></span><button type="button" data-d="l" aria-label="Mover para a esquerda">◀</button><button type="button" data-d="0" class="z0" title="Voltar ao centro (zerar)">0</button><button type="button" data-d="r" aria-label="Mover para a direita">▶</button><span></span><button type="button" data-d="d" aria-label="Mover para baixo">▼</button><span></span></div>
      <div class="etq-padv" id="z_d_padv"></div></div>
     <button type="button" class="btn sec mini" id="z_tdes">Imprimir teste de alinhamento (desinfecção)</button></div></div>

    <details style="margin-top:14px"><summary><b>Como configurar a Zebra (fazer uma vez em cada computador)</b></summary><ol class="etq-note" style="line-height:1.6">
     <li>No Windows, abra <b>Impressoras</b> → a Zebra → <b>Preferências de impressão</b> → <b>Papel/Estoque</b> (Stock). Crie um tamanho com a medida da etiqueta: <b>100 × 60</b> para o preparo; para a desinfecção, a <b>largura total do rolo × 20</b> (ex.: 106 × 20).</li>
     <li>Em <b>Opções</b>: método <b>Transferência térmica</b> (ribbon de cera). <b>Escurecimento (Darkness)</b> entre 20 e 25 e <b>velocidade</b> de 2 a 3 pol/s: ribbon de cera fica mais preto com velocidade baixa.</li>
     <li>Na janela de impressão do Chrome, escolha a Zebra e, em <b>Mais configurações</b>: Tamanho do papel = o tamanho criado, <b>Margens = Nenhuma</b>, <b>Escala = Padrão</b> (nunca "Ajustar"), e desmarque <b>Cabeçalhos e rodapés</b>.</li>
     <li>Imprima o <b>teste de alinhamento</b>. A moldura tem que cair na borda da etiqueta. Se sair deslocada, ajuste o "mover" ou o "onde começa a 1ª etiqueta" e imprima o teste de novo.</li>
     <li>A folha A4 dos ciclos vai para a impressora comum: confira a impressora escolhida antes de imprimir, porque o Chrome lembra da última usada.</li></ol></details>
   </div>
   <div id="msg"></div><button class="btn" type="button" id="a_salvar" style="width:100%;margin-bottom:14px">Salvar ajustes</button>
   <div class="card"><h2>Uso do plano gratuito</h2><p class="etq-note" style="margin-top:0">Mostra só o que o módulo Etiquetas gravou (cada emissão = 2 gravações). O plano gratuito permite ${LIMITE_GRAV.toLocaleString('pt-BR')} gravações por dia, somando todos os módulos. O número exato de tudo fica no console do Firebase → Firestore → Uso.</p>
    <button class="btn sec mini" type="button" id="a_uso">Ver os últimos 7 dias</button><div class="tw" id="a_usoT"></div></div>
   <div class="card"><h2>Limpeza a cada 6 meses</h2><p class="etq-note" style="margin-top:0">Antes de limpar, exporte cada dia pelo Histórico (CSV). A exclusão dos registros antigos é feita pelo administrador no console do Firebase, junto com a limpeza dos ciclos.</p></div>`;
  const liga=(sel,w,h)=>$(sel).onchange=()=>{const v=$(sel).value;if(v){const[a,b]=v.split('×').map(s=>s.trim());$(w).value=a;$(h).value=b}else{$(w).value='';$(h).value=''}};
  liga('a_lp','a_lw','a_lh');liga('a_dlp','a_dw','a_dh');
  const ids=['a_fk','a_fd','a_dfk','a_dfd','a_lw','a_lh','a_ind','a_indmm','a_mx','a_my','a_ox','a_oy','a_tinta','a_dw','a_dh','a_dmx','a_dmy','a_dc','a_dg','a_dp','a_di','a_dox','a_doy','a_df','a_lp','a_dlp'];
  ids.forEach(i=>{const e=$(i);if(e){e.addEventListener('input',desenhaZ);e.addEventListener('change',desenhaZ)}});
  const poe=(o)=>{Object.entries(o).forEach(([i,v])=>{const e=$(i);if(!e)return;if(e.type==='checkbox')e.checked=!!v;else e.value=String(v).replace('.',',')});desenhaZ();say('Modelo preenchido. Imprima o teste de alinhamento e, se estiver certo, clique em Salvar ajustes.','o')};
  $('z_mcme').onclick=()=>poe({a_lp:'100 × 60',a_lw:100,a_lh:60,a_ind:'esq',a_indmm:7,a_mx:2,a_my:1.5,a_ox:0,a_oy:0,a_fk:100,a_fd:100});
  $('z_mdes').onclick=()=>poe({a_dlp:'33 × 20',a_dw:33,a_dh:20,a_dmx:1,a_dmy:1,a_dc:3,a_dg:2,a_dp:106,a_di:'',a_dox:0,a_doy:0,a_df:true,a_dfk:100,a_dfd:100});
  $('z_tcme').onclick=async()=>{try{await libs()}catch(e){}const sz=tam('cme',cfgTela());imprime([moldura(lblCal(sz,'PREPARO'),sz)],sz)};
  $('z_tdes').onclick=async()=>{try{await libs()}catch(e){}const sz=tam('des',cfgTela());imprime(Array.from({length:sz.cols},(_,i)=>moldura(lblCal(sz,'COL. '+(i+1)),sz)),sz)};
  passos();desenhaZ();
  $('a_salvar').onclick=salvaAjustes;$('a_uso').onclick=uso}
// Botões − / + ao lado de cada número e setas para mover (o valor aparece na hora e o desenho acompanha)
const PASSO={a_lw:[.5,10,150],a_lh:[.5,10,150],a_indmm:[.5,0,40],a_mx:[.5,0,20],a_my:[.5,0,20],a_ox:[.5,-20,20],a_oy:[.5,-20,20],a_fk:[5,50,160,'%'],a_fd:[5,50,160,'%'],
  a_dw:[.5,10,150],a_dh:[.5,10,150],a_dmx:[.5,0,20],a_dmy:[.5,0,20],a_dg:[.5,0,30],a_dp:[1,20,300],a_di:[.5,0,100],a_dox:[.5,-20,20],a_doy:[.5,-20,20],a_dfk:[5,50,160,'%'],a_dfd:[5,50,160,'%']};
const fmv=x=>String(Math.round(x*100)/100).replace('.',',');
function passo(id,d){const e=$(id);if(!e)return;const[st,mn,mx]=PASSO[id];let v=num(e.value);if(isNaN(v))v=num(e.placeholder);if(isNaN(v))v=id.match(/fk|fd/)?100:0;
  v=Math.max(mn,Math.min(mx,Math.round((v+d*st)/st)*st));e.value=fmv(v);e.dispatchEvent(new Event('input',{bubbles:true}))}
function passos(){
  Object.keys(PASSO).forEach(id=>{const e=$(id);if(!e||e.dataset.st)return;e.dataset.st='1';const[st,mn,mx,un]=PASSO[id];
    const w=document.createElement('div');w.className='etq-st';e.parentNode.insertBefore(w,e);
    const b=(t,d,al)=>{const x=document.createElement('button');x.type='button';x.textContent=t;x.setAttribute('aria-label',al);x.onclick=()=>passo(id,d);return x};
    const fonte=un==='%';w.appendChild(b(fonte?'A−':'−',-1,'Diminuir'));w.appendChild(e);w.appendChild(b(fonte?'A+':'+',1,'Aumentar'));
    const u=document.createElement('span');u.className='etq-un';u.textContent=un||'mm';w.appendChild(u);
    e.addEventListener('change',()=>{const v=num(e.value);if(e.value.trim()!==''&&!isNaN(v)&&(v<mn||v>mx)){e.value=fmv(Math.max(mn,Math.min(mx,v)));
      say(mn===0&&v<0?'A margem não pode ser negativa. Para levar a impressão para a esquerda ou para cima, use as setas de "Mover a impressão".':'Valor ajustado para o limite: entre '+fmv(mn)+' e '+fmv(mx)+'.','e');e.dispatchEvent(new Event('input',{bubbles:true}))}})});
  document.querySelectorAll('.etq-pad').forEach(p=>{const ox=p.dataset.ox,oy=p.dataset.oy,vv=p.querySelector('.etq-padv');
    const mostra=()=>{const x=num($(ox).value)||0,y=num($(oy).value)||0;vv.textContent=(x?fmv(Math.abs(x))+' mm para a '+(x>0?'direita':'esquerda'):'sem mover na horizontal')+' · '+(y?fmv(Math.abs(y))+' mm para '+(y>0?'baixo':'cima'):'sem mover na vertical')};
    p.querySelectorAll('button[data-d]').forEach(b=>b.onclick=()=>{const d=b.dataset.d;
      if(d==='0'){$(ox).value='0';$(oy).value='0';$(ox).dispatchEvent(new Event('input',{bubbles:true}))}
      else if(d==='l'||d==='r')passo(ox,d==='r'?1:-1);else passo(oy,d==='d'?1:-1);mostra()});
    [ox,oy].forEach(i=>$(i).addEventListener('input',mostra));mostra()})}
// Configuração como está na tela (antes de salvar), para o desenho e para o teste
function cfgTela(){const g=i=>($(i)?$(i).value.trim():''),n=v=>v===''?'':num(v);
  return{...CFG,tinta:g('a_tinta')||CFG.tinta,
    cme:{...CFG.cme,lw:n(g('a_lw')),lh:n(g('a_lh')),mgX:n(g('a_mx')),mgY:n(g('a_my')),offX:n(g('a_ox')),offY:n(g('a_oy')),ind:g('a_ind'),indMm:n(g('a_indmm')),fonte:n(g('a_fk')),fonteD:n(g('a_fd'))},
    des:{...CFG.des,lw:n(g('a_dw')),lh:n(g('a_dh')),mgX:n(g('a_dmx')),mgY:n(g('a_dmy')),offX:n(g('a_dox')),offY:n(g('a_doy')),cols:+g('a_dc')||1,gapX:n(g('a_dg'))||0,pw:n(g('a_dp')),ini:n(g('a_di')),fill:$('a_df')?$('a_df').checked:true,fonte:n(g('a_dfk')),fonteD:n(g('a_dfd'))}}}
const AMOSTRA={cme:()=>({tipo:'CME',item:'Cateterismo Vesical',cod:'123',setor:'Centro Cirúrgico',est:now(),val:now()+90*864e5,auto:'AUTO 1',lote:32531,met:'Vapor',emb:'SMS / TNT',pecas:124,resp:'Kauan Chaves',code:'CME-261223-0001'}),
  des:()=>({tipo:'TER',met:'Termodesinfectora — ciclo Anestesia',est:now(),val:now()+30*864e5,auto:'Termo 01',lote:17695,resp:'Kauan Chaves',code:'TER-261223-0001'})};
function desenhaZ(){const zc=$('z_cme'),zd=$('z_des');if(!zc||!zd)return;
  const old=CFG.tinta;const cf=cfgTela();CFG.tinta=cf.tinta;
  try{
    const sc=tam('cme',cf),a=area(sc);
    zc.innerHTML=guias(moldura(lblCME(AMOSTRA.cme(),sc),sc,true),sc,a)+`<div class="etq-note">Etiqueta ${fm(sc.W)} × ${fm(sc.H)} mm · área de impressão ${fm(a.w)} × ${fm(a.h)} mm${sc.indMm&&sc.ind?' · faixa do indicador: '+fm(sc.indMm)+' mm':''}</div>`;
    const sd=tam('des',cf),ad=area(sd),tot=sd.cols*sd.W+(sd.cols-1)*sd.gapX,pw=sd.pw||tot,ini=isNaN(sd.ini)?Math.max(0,(pw-tot)/2):sd.ini,one=moldura(lblDES(AMOSTRA.des(),sd),sd,false);
    let lab='';for(let i=0;i<sd.cols;i++){const x=ini+i*(sd.W+sd.gapX);lab+=`<rect x="${f2(x)}" y="0" width="${f2(sd.W)}" height="${f2(sd.H)}" rx="1.2" fill="#fff" stroke="#e07b00" stroke-width=".35"/>`+one.replace('<svg ',`<svg x="${f2(x)}" y="0" `).replace(/width="[\d.]+mm" height="[\d.]+mm"/,`width="${f2(sd.W)}" height="${f2(sd.H)}"`)+`<rect x="${f2(x+ad.x0)}" y="${f2(ad.y0)}" width="${f2(ad.w)}" height="${f2(ad.h)}" fill="none" stroke="#1565c0" stroke-width=".15" stroke-dasharray=".6 .5"/>`}
    const fora=ini+tot>pw+0.01;
    zd.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="-1 -1 ${f2(pw+2)} ${f2(sd.H+2)}"><rect x="0" y="0" width="${f2(pw)}" height="${f2(sd.H)}" fill="#d9dde3"/>${lab}</svg>`+
      `<div class="etq-note">Papel de ${fm(pw)} mm · ${sd.cols} etiqueta(s) de ${fm(sd.W)} × ${fm(sd.H)} mm · 1ª começa a ${fm(ini)} mm · espaço de ${fm(sd.gapX)} mm · área de impressão ${fm(ad.w)} × ${fm(ad.h)} mm</div>`+
      (fora?'<div class="etq-wr" style="margin-top:6px">As etiquetas passam da largura do papel. Diminua o espaço ou o início, ou aumente a largura do papel.</div>':'');
  }catch(e){zc.textContent='Confira os números.'}
  CFG.tinta=old}
const fm=x=>String(Math.round(x*100)/100).replace('.',',');
// Desenho da área de impressão (linha azul tracejada), só na tela de ajustes
function guias(svg,sz,a){return svg.replace('</svg>',`<rect x="${f2(a.x0)}" y="${f2(a.y0)}" width="${f2(a.w)}" height="${f2(a.h)}" fill="none" stroke="#1565c0" stroke-width=".25" stroke-dasharray="1 .8"/></svg>`)}
// Teste de alinhamento: moldura na borda da etiqueta, área de impressão e cruz no centro
function lblCal(sz,nome){FK=1;FD=1;const a=area(sz),W=sz.W,H=sz.H,e=Math.min(.35,W/80);let o='';
  o+=`<rect x="${f2(e/2+.3)}" y="${f2(e/2+.3)}" width="${f2(W-e-.6)}" height="${f2(H-e-.6)}" fill="none" stroke="#000" stroke-width="${f2(e)}"/>`;
  o+=`<rect x="${f2(a.x0)}" y="${f2(a.y0)}" width="${f2(a.w)}" height="${f2(a.h)}" fill="none" stroke="#000" stroke-width="${f2(e*.6)}" stroke-dasharray="1 .8"/>`;
  o+=`<path d="M${f2(W/2-2)} ${f2(H/2)}h4M${f2(W/2)} ${f2(H/2-2)}v4" stroke="#000" stroke-width="${f2(e*.7)}"/>`;
  const fs=Math.max(1.6,Math.min(3.2,a.h/6));o+=T(a.x0+.6,a.y0+fs+.4,nome+' '+fm(W)+'×'+fm(H),fs,800,a.w-1.2);
  if(a.h>12)o+=T(a.x0+.6,a.y0+a.h-.8,'Moldura na borda = alinhado',fs*.7,700,a.w-1.2);
  return o}
async function salvaAjustes(){if(bloqTeste())return;
  const g=i=>$(i).value.trim(),nn=(i,min,max,opt)=>{const v=g(i);if(v===''&&opt)return'';const x=num(v);const nome=(document.querySelector(`label[for="${i}"]`)||{}).textContent;if(isNaN(x))throw new Error('Confira o campo "'+nome+'": use só números.');
  if(x<min)throw new Error(min===0&&x<0?'O campo "'+nome+'" não pode ser negativo. Para levar a impressão para a esquerda ou para cima, use as setas de "Mover a impressão".':'O campo "'+nome+'" precisa ser no mínimo '+String(min).replace('.',',')+'.');
  if(x>max)throw new Error('O campo "'+nome+'" pode ser no máximo '+String(max).replace('.',',')+'.');return x};
  try{
    const emb=lines(g('a_emb')).map(l=>{const[a,b]=l.split(/[;|]/);const dd=Math.round(num(b));if(!a||!a.trim()||isNaN(dd)||dd<0||dd>3650)throw new Error('Embalagem inválida: "'+l+'". Use: nome ; dias');return{nome:a.trim().slice(0,40),dias:dd}});
    if(!emb.length)throw new Error('Mantenha ao menos uma embalagem.');
    const LD=lerMets(g('a_dm'),'Desinfecção'),LT=lerMets(g('a_tm'),'Termodesinfecção'),dm=LD.mets,tm=LT.mets;if(!dm.length)throw new Error('Mantenha ao menos um método de desinfecção.');
    const vmet={...LD.val,...LT.val};
    const dW=nn('a_dw',20,150,true),dH=nn('a_dh',10,150,true);if((dW==='')!==(dH===''))throw new Error('Na desinfecção, preencha largura e altura, ou deixe as duas vazias.');
    const novo={integra:{botao:$('a_ib').checked,lanca:$('a_il').checked},head:g('a_head')||DEF.head,qr:$('a_qr').checked,autoImp:$('a_imp').checked,useVal:true,url:g('a_url'),emb,
      tinta:['normal','forte','extra'].includes(g('a_tinta'))?g('a_tinta'):'forte',
      cme:{lw:nn('a_lw',20,150),lh:nn('a_lh',10,150),mgX:nn('a_mx',0,20),mgY:nn('a_my',0,20),offX:nn('a_ox',-20,20),offY:nn('a_oy',-20,20),ind:['esq','dir','cima','baixo'].includes(g('a_ind'))?g('a_ind'):'',indMm:g('a_ind')?nn('a_indmm',0,40):0,fonte:nn('a_fk',50,160),fonteD:nn('a_fd',50,160)},
      des:{lw:dW,lh:dH,mgX:nn('a_dmx',0,20,true),mgY:nn('a_dmy',0,20,true),offX:nn('a_dox',-20,20,true),offY:nn('a_doy',-20,20,true),cols:+$('a_dc').value,gapX:nn('a_dg',0,30,true)||0,pw:nn('a_dp',20,300,true),ini:nn('a_di',0,100,true),fonte:nn('a_dfk',50,160),fonteD:nn('a_dfd',50,160),fill:$('a_df').checked,mets:dm,dias:Math.round(nn('a_dd',0,3650))},
      ter:{mets:tm,dias:Math.round(nn('a_td',0,3650))},valMet:vmet,acido:{dias:Math.round(nn('a_acd',1,365)),aviso:nn('a_aca',0,72)},porUlt:ME.mat};
    say('Salvando…','o');await setDoc(doc(db,C.cfg,'geral'),novo);CFG=mescla(DEF,novo);guardaLocal();say('Ajustes salvos. Valem para todos os computadores na próxima vez que o módulo for aberto.','o');
  }catch(e){say(e.code?'Não foi possível salvar: '+e.code:e.message)}}
async function uso(){
  const t=$('a_usoT');t.textContent='Lendo…';const dias=[];for(let i=0;i<7;i++)dias.push(dk(now()-i*864e5));
  const rows=await Promise.all(dias.map(async d=>{const r={dia:d.dia,em:0,et:0};await Promise.all(['CME','DES','TER'].map(async k=>{try{const s=await getDoc(doc(db,C.cont,k+'_'+d.k));if(s.exists()){r.em+=+s.data().em||0;r.et+=+s.data().n||0}}catch(e){}}));return r}));
  t.innerHTML=`<table class="etq-uso"><tr><th>Dia</th><th>Emissões</th><th>Etiquetas</th><th>Gravações (aprox.)</th><th>% do limite diário</th></tr>${rows.map(r=>{const gv=r.em*2,p=gv/LIMITE_GRAV*100;
    return `<tr><td>${r.dia.split('-').reverse().join('/')}</td><td>${r.em}</td><td>${r.et}</td><td>${gv}</td><td style="font-weight:700;color:${p>=70?'var(--er)':p>=40?'var(--wr)':'var(--ok)'}">${p.toFixed(1).replace('.',',')}%</td></tr>`}).join('')}</table>`}

// ---------- Entrada do módulo ----------
// opts (quando aberto pelo botão "Etiquetas" dentro da Autoclave ou da Termo): {de:'auto'|'termo', maq, prog, man, voltar}
export async function abrir(opts){
  EMB=opts&&opts.voltar?opts:null;
  css();VIEW=EMB&&EMB.de==='termo'?'DESINF':'EMITIR';SEL=null;STAM='';DSEL=null;DTAM='';TEST=null;
  if(EMB&&EMB.de==='auto'){AUTO=EMB.maq;try{localStorage.setItem('etqAuto',AUTO)}catch(e){}}root.innerHTML='<div class="card">Carregando etiquetas…</div>';
  await Promise.all([carregaCfg(),sincCat().catch(()=>{}),sincTCat(),loadEst(),loadAcido(),loadPar(),loadEmbPend()]);
  render();enviaFila();
  clearInterval(TIMER);TIMER=setInterval(()=>{if(!$('etqBody')){clearInterval(TIMER);return}enviaFila();if($('e_cond'))Promise.all([loadEst(),loadPar()]).then(mostraCond)},120000);
  clearInterval(ACTIMER);ACTIMER=setInterval(()=>{if(!$('etqBody')){clearInterval(ACTIMER);return}const a=$('acAv');if(a)a.outerHTML=avisoAcido();mostraCond();const b=$('ac_box');if(b&&b.innerHTML&&$('ac_form')&&$('ac_form').style.display==='none'){b.innerHTML=acBoxHtml();ligaAcBox()}},60000);
}
