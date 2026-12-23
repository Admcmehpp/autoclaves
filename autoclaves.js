// ===== Módulo Autoclaves: ciclos, itens, indicadores, backup =====
import {signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {doc,getDoc,getDocs,setDoc,addDoc,collection,runTransaction,serverTimestamp,deleteDoc,query,where,orderBy} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {$,LOGO,ME,PERFIL,auth,civil,dataHora,db,dtc,esc,lblDia,msg,norm,now,root,setAviso,sp,tm} from './core.js';
import {TST,cn,bloqTeste,faixaTeste,ligaTeste} from './teste.js';


// Prazos em minutos (alterar aqui, no código)
const CFG={bd:24*60,val:24*60,vaz:24*60,vac:6*60,quente:150,aviso:30,pcdMax:500};
const AUTOS=[{id:'AUTO_1',nome:'AUTO 1',tipo:'VAPOR'},{id:'AUTO_2',nome:'AUTO 2',tipo:'VAPOR'},{id:'AUTO_3',nome:'AUTO 3',tipo:'VAPOR'},{id:'AUTO_4',nome:'AUTO 4',tipo:'PEROXIDO'}];
const TIPOS={VAPOR:{BORRACHA:'Borrachas 121 °C',INSTR:'Instrumental 134 °C',PESADO:'Instrumental pesado 134 °C',VACUO:'Teste de vácuo',BOWIE:'Bowie-Dick',PRE:'Pré-aquecimento'},
 PEROXIDO:{RAPIDO:'Rápido sem lúmen',SEMLUMEN:'Ciclo sem lúmen',COMLUMEN:'Ciclo com lúmen',FLEXIVEL:'Ciclo flexível',VAZAMENTO:'Teste de vazamento'}};
const CARGA={BORRACHA:1,INSTR:1,PESADO:1,RAPIDO:1,SEMLUMEN:1,COMLUMEN:1,FLEXIVEL:1};
// Agente esterilizante VAPROX HC (copo da V-PRO maX 2): vale 14 dias depois de instalado.
// Rendimento (STERIS, consumíveis V-PRO): copo grande PB011 = 15 ciclos padrão (ou 30 Rápidos sem lúmen);
// copo pequeno PB012 = 4 ciclos padrão (ou 8 Rápidos). Lúmen, Sem lúmen e Flexível injetam 4 pulsos de agente;
// o Rápido sem lúmen injeta 2 pulsos (metade). O teste de vazamento não usa agente.
const AG={dias:14,ciclos:15};
const COPOS={15:'Copo grande (PB011) · 15 ciclos padrão ou 30 rápidos',4:'Copo pequeno (PB012) · 4 ciclos padrão ou 8 rápidos'};
const capAg=e=>+e.agCap||AG.ciclos;
const avisoAg=cap=>cap>=10?3:1; // avisa quando restarem 3 ciclos (copo grande) ou 1 ciclo (copo pequeno)
const PESO={RAPIDO:.5,SEMLUMEN:1,COMLUMEN:1,FLEXIVEL:1};
const CICLOS4=[['RAPIDO','Rápido sem lúmen'],['SEMLUMEN','Ciclo sem lúmen'],['COMLUMEN','Ciclo com lúmen'],['FLEXIVEL','Ciclo flexível']];
function pascoa(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mes=Math.floor((h+l-7*m+114)/31),dia=((h+l-7*m+114)%31)+1;return Date.UTC(y,mes-1,dia)/864e5}
// Feriados: nacionais, Curitiba (08/09), Paraná (19/12) e móveis (Carnaval, Sexta-feira Santa, Corpus Christi)
function feriado(d){const t=new Date(d*864e5),y=t.getUTCFullYear(),md=(t.getUTCMonth()+1)*100+t.getUTCDate(),p=pascoa(y);
  return [101,421,501,907,908,1012,1102,1115,1120,1219,1225].includes(md)||[p-48,p-47,p-2,p+60].includes(d)}
const naoUtil=d=>{const w=new Date(d*864e5).getUTCDay();return w===0||w===6||feriado(d)};
const fmtN=x=>String(Math.round(x*2)/2).replace('.',',');
const MOTIVOS={VALIDACAO:'Validação do dia',IMPLANTAVEL:'Carga com implantável',EMERGENCIA:'Carga de emergência',POS_MANUTENCAO:'Pós-manutenção'};
// Peças com número (ex.: fibra laser nº 3): cada peça é uma linha e tem a sua contagem de usos (coleção usos)
const XLSXURL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs';
const refId=r=>String(r||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/[^0-9A-Z_-]+/g,'-').slice(0,40);
const simNao=v=>['sim','s','x','1','true','verdadeiro'].includes(norm(v));
const nomeIt=i=>esc(i.item)+(i.ref?' · nº '+esc(i.ref):'')+(i.tam?' · tam. '+esc(i.tam):'')+opmeTxt(i.opme);
// OPME: o técnico digita o nome completo do paciente, mas o sistema guarda só as iniciais
const PREP=['da','de','do','das','dos','e','d','di','du','del'];
function iniciais(t){
  const w=String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z\s.]/g,' ').split(/[\s.]+/).filter(Boolean);
  if(w.length===1&&w[0].length<=4&&w[0]===w[0].toUpperCase())return w[0].split('').join('.')+'.';
  return w.filter(x=>!PREP.includes(x.toLowerCase())).map(x=>x[0].toUpperCase()+'.').join('').slice(0,16)}
const opmeTxt=o=>o?' · OPME: pac. '+esc(o.pac)+' · '+esc(o.emp)+' · Cir. '+esc(o.cir):'';
const opmeBase=()=>LASTOPME?{...LASTOPME}:{pac:'',emp:'',cir:''};
// O que o técnico informa em cada peça: nº da peça, tamanho ou os dois
const IDENT={'':'Nada (lança só a quantidade)',NUM:'Nº da peça',TAM:'Tamanho',AMBOS:'Nº da peça e tamanho'};
const identOf=c=>c.pedeRef&&c.pedeTam?'AMBOS':c.pedeRef?'NUM':c.pedeTam?'TAM':'';
const porPeca=c=>!!(c.pedeRef||c.pedeTam);
// Planilha: "Nº", "Tamanho", "Nº e tamanho", "Nada" (e "Sim/Não" das versões anteriores) → código; null se não reconhecer
function leIdent(t){const v=norm(t).replace(/[º°.]/g,'').replace(/\s+/g,' ').trim();if(!v||['nada','nao','-'].includes(v))return '';
  const num=v==='sim'||/^(n|no|num|numero)( |$)/.test(v),tam=/(^| )tam(anho)?( |$)/.test(v);return num&&tam?'AMBOS':num?'NUM':tam?'TAM':null}
// Padroniza a escrita dos nomes: "PEÇA venturi" e "pEÇA venturi" viram "Peça Venturi".
// Palavras de ligação ficam minúsculas (de, da, do, e, com...); siglas conhecidas ficam maiúsculas; palavras com número ficam como foram escritas.
const SIGLAS=new Set(['CME','CC','UTI','UTIN','UTIP','UCI','PS','PA','RN','OPME','TQT','PCD','PVC','SNG','SNE','EV','ECG','EEG','USB','LED','CO2','O2','HD','RX','TC','RM','CPAP','BIPAP','VNI','VM','AMBU','PEEP','HPP','SUS','INOX','ORL','GO','CTI','SRPA','EPI','EPIS','DEA','CVC','PICC','PAM','TOT','LMA','VAP','UV','II','III','IV','VI','VII','VIII','IX','XI','XII']);
const LIGA=new Set(['de','da','do','das','dos','e','com','para','em','a','o','as','os','na','no','nas','nos','por','sem','ao','aos','à','às','ou','p/','c/','s/']);
function capPal(w,primeira){
  if(!w)return w;
  if(/\d/.test(w))return w;
  const m=w.match(/^([^A-Za-zÀ-ÿ]*)([A-Za-zÀ-ÿ][\s\S]*?)([^A-Za-zÀ-ÿ]*)$/);if(!m)return w;
  const [,ini,meio,fim]=m,lo=meio.toLocaleLowerCase('pt-BR'),up=meio.toLocaleUpperCase('pt-BR');
  if(SIGLAS.has(up))return ini+up+fim;
  if(!primeira&&!ini&&LIGA.has(lo))return ini+lo+fim;
  return ini+lo.split('-').map(p=>p?p.charAt(0).toLocaleUpperCase('pt-BR')+p.slice(1):p).join('-')+fim}
const padNome=t=>String(t||'').trim().replace(/\s+/g,' ').split(' ').map((w,i)=>capPal(w,i===0)).join(' ');
// Tamanhos: separa por ponto e vírgula, linha ou vírgula (a vírgula entre dois números, como em 3,5, fica no tamanho)
const tamLista=t=>[...new Set((Array.isArray(t)?t.join(';'):String(t||'')).split(/[;\n]|(?<!\d),|,(?!\d)/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean))].slice(0,40);
const temFaixa=c=>Number.isInteger(c.numDe)&&Number.isInteger(c.numAte);
const faixaTxt=c=>temFaixa(c)?c.numDe+' a '+c.numAte:'';
// Embalagens vêm da lista dos Ajustes do módulo Etiquetas (mesmos nomes e prazos de validade)
const EMB_PADRAO=['Papel grau cirúrgico','SMS / TNT','Tecido de algodão','Contêiner rígido'];
async function loadEmbs(){loadInteg();try{const g=await getDoc(doc(db,'etq_config','geral'));const l=g.exists()&&Array.isArray(g.data().emb)?g.data().emb.map(e=>String(e.nome||'').trim()).filter(Boolean):[];EMBS=l.length?l:EMB_PADRAO.slice()}catch(e){EMBS=EMB_PADRAO.slice()}}
const embOpts=v=>`<option value="">— não padronizada (técnico escolhe) —</option>${[...EMBS,...(v&&!EMBS.includes(v)?[v]:[])].map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}`;
const infoCad=c=>[c.emb?'Embalagem: '+c.emb:'',c.opme?'OPME':'',c.pedeRef?'pede nº da peça'+(temFaixa(c)?' ('+faixaTxt(c)+')':''):'',c.pedeTam?'pede tamanho'+(tamLista(c.tamanhos).length?' ('+tamLista(c.tamanhos).join('; ')+')':''):'',c.obs?'Obs.: '+c.obs:''].filter(Boolean).join(' · ');
// Lê "0-20", "0 a 20" ou "0 até 20" → [0,20]
function leFaixa(t){t=String(t||'').trim();if(!t)return null;const m=t.match(/^(\d{1,6})\s*(?:-|a|até|ate)\s*(\d{1,6})$/i);if(!m)return false;const a=+m[1],b=+m[2];return a<=b?[a,b]:false}

const L=(ts,min)=>ts?Math.round((ts.toMillis()+min*6e4-now())/6e4):null;
const fmt=m=>{const a=Math.abs(m),h=Math.floor(a/60),mm=a%60;return(m<0?'vencido há ':'')+h+'h'+(mm<10?'0':'')+mm};

async function loadEst(){for(const a of AUTOS){const s=await getDoc(doc(db,cn('estado'),a.id));EST[a.id]=s.exists()?s.data():{}}
  try{const q=await getDocs(query(collection(db,cn('paradas')),where('status','==','ABERTA')));PAR={};q.docs.forEach(d=>{const x=d.data();PAR[x.autoclave]={id:d.id,...x}})}catch(e){}}
const KC='cmeCat',semTs=x=>Object.fromEntries(Object.entries(x).filter(([k,v])=>!(v&&typeof v.toMillis==='function')));
async function sincCat(force){
  let ver=0,loc=null;
  try{ver=(await getDoc(doc(db,'config','catver'))).data().v||0}catch(e){}
  try{loc=JSON.parse(localStorage.getItem(KC)||'null')}catch(e){}
  if(!force&&loc&&loc.v===ver&&Date.now()-loc.t<12*36e5&&Array.isArray(loc.cat)){CAT=loc.cat;CATP=loc.catp||[];return}
  const c=await getDocs(collection(db,'catalogo')),tds=c.docs.map(d=>({codigo:d.id,...d.data()}));
  CAT=tds.filter(x=>x.ativo!==false);CATP=tds.filter(x=>x.status==='PENDENTE');
  try{localStorage.setItem(KC,JSON.stringify({v:ver,t:Date.now(),cat:CAT.map(semTs),catp:CATP.map(semTs)}))}catch(e){}}
async function bumpCat(){try{await setDoc(doc(db,'config','catver'),{v:Date.now()})}catch(e){}}
const mesChave=ms=>{const d=new Date(civil(ms)*864e5);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')};
const mesAntChave=()=>{const d=new Date(civil(now())*864e5);return mesChave(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)+3*36e5)};
async function contaAb(){
  if(!ME||ME.perfil==='OPERADOR'){PAB=0;return}
  try{PAB=(await getDocs(query(collection(db,cn('abortos')),where('status','==','PENDENTE')))).docs.length}catch(e){PAB=0}
  try{const b=await getDoc(doc(db,'config','backup')),ult=b.exists()?(b.data().mes||''):'',nec=mesAntChave();BKPFALTA=ult<nec?nec.slice(5)+'/'+nec.slice(0,4):''}catch(e){BKPFALTA=''}
  avisoN2();
}
function avisoN2(){
  const a=$('abAviso');if(!a)return;const t=[];
  if(ME&&ME.perfil!=='OPERADOR'){
    if(PAB)t.push('Há '+PAB+' ciclo(s) abortado(s) aguardando a sua revisão. Abra a aba Indicadores, seção "Ciclos abortados".');
    if(BKPFALTA)t.push('Falta fazer o backup de '+BKPFALTA+'. Abra Indicadores e clique em "Backup do mês anterior".');
    if(CATP.length)t.push('Há '+CATP.length+' item(ns) aguardando aprovação de cadastro. Abra a aba Cadastro.')}
  a.style.display=t.length?'block':'none';a.textContent=t.join(' ')}

function chip(n,m,pend){let c='',t,g;
  if(m==null){c=pend?'er':'';t=pend?'Não realizado':'Sem registro';g=pend?'✖':'–'}
  else if(m<=0){c='er';t=fmt(m);g='✖'}else if(m<=CFG.aviso){c='wr';t='vence em '+fmt(m);g='!'}else{c='ok';t='restam '+fmt(m);g='✔'}
  return `<div class="chip ${c}"><b>${n}</b><span>${g} ${t}</span></div>`}
function painel(){
  const e=EST[A.id]||{},v=A.tipo==='VAPOR',bd=L(e.tBowie,CFG.bd),vl=L(e.tVal,CFG.val);let h='';
  if(v)h+=chip('Bowie-Dick (24 h)',bd,true);if(!v)h+=chip('Teste de vazamento (24 h)',L(e.tVaz,CFG.vaz),true);h+=chip('Validação com biológico (24 h)',vl,true);
  if(v)h+=chip('Máquina aquecida (2h30)',L(e.tQuente,CFG.quente),false)+chip('Teste de vácuo (6 h)',L(e.tVac,CFG.vac),false);
  if(v){const u=e.pcd||0,r=CFG.pcdMax-u;h+=`<div class="chip ${u>=CFG.pcdMax?'er':r<=50?'wr':'ok'}"><b>PCD (reusos)</b><span>${u>=CFG.pcdMax?'✖ Vencido: troca necessária':(r<=50?'! ':'✔ ')+u+'/'+CFG.pcdMax+' · restam '+r}</span></div>`}
  if(!v){const g=agStat(e);h+=`<div class="chip ${g.c}"><b>Agente esterilizante</b><span>${g.g} ${g.txt}</span></div>`;const at=$('agTxt');if(at)at.textContent=g.det||'Nenhum agente registrado. Registre a troca para começar a contar a validade e os ciclos.'}
  $('chips').innerHTML=h;
  {const pr=$('parAviso'),p=PAR[A.nome];if(pr){pr.style.display=p?'block':'none';pr.textContent=p?'MÁQUINA PARADA desde '+dataHora(p.inicio&&p.inicio.toMillis?p.inicio.toMillis():now())+' ('+p.motivo+'). Quando voltar a operar, use "Máquina liberada" em Ocorrências.':''}}
  const pa=$('pcdAviso');if(pa){const venc=v&&(e.pcd||0)>=CFG.pcdMax;pa.style.display=venc?'block':'none';
    if(!v){const g=agStat(e);pa.style.display=g.nivel?'block':'none';pa.textContent=g.nivel?g.msg:''}else pa.textContent=venc?'PCD VENCIDO ('+CFG.pcdMax+' reusos). Não use este PCD. Só o enfermeiro (nível 2) ou o administrador cadastra o novo PCD, pelo botão "Trocar PCD". Enquanto isso, as cargas ficam bloqueadas.':''}
  const av=[];if(v&&bd>0&&bd<=CFG.aviso)av.push('O Bowie-Dick vence em '+fmt(bd));if(vl>0&&vl<=CFG.aviso)av.push('A validação com biológico vence em '+fmt(vl));{const vz=L(e.tVaz,CFG.vaz);if(!v&&vz>0&&vz<=CFG.aviso)av.push('O teste de vazamento vence em '+fmt(vz))}
  const b=$('balao');b.style.display=av.length?'block':'none';
  b.textContent=av.length?'ATENÇÃO! '+av.join(' e ')+'. Se o ciclo não for realizado, o equipamento será bloqueado para novas cargas.':'';
}

function render(){
  VIEW='';
  $('usr').textContent=ME.nome+' · '+(PERFIL[ME.perfil]||ME.perfil);$('sair').className='';
  const e=EST[A.id]||{},v=A.tipo==='VAPOR',t=TIPOS[A.tipo];
  const op=Object.keys(t).map(k=>`<option value="${k}">${t[k]}</option>`).join(''),mo=Object.keys(MOTIVOS).map(k=>`<option value="${k}">${MOTIVOS[k]}</option>`).join('');
  root.innerHTML=`${tabsHtml()}
  <div id="chips"></div><div id="pcdAviso"></div><div id="balao"></div><div id="abAviso" class="aviso"></div><div id="parAviso" class="aviso"></div>
  ${v?'':`<div class="card" id="agCard"><h2>Agente esterilizante (V-PRO)</h2><div id="agTxt"></div><p class="mut" style="font-size:13px;margin:6px 0">Cada ciclo desconta do copo: Lúmen, Sem lúmen e Flexível = 1 ciclo; Rápido sem lúmen = ½ ciclo; teste de vazamento = não desconta. Os ciclos da Engenharia clínica e da Contingência também descontam.</p><label for="agCap">Copo que será instalado na troca</label><select id="agCap" style="max-width:420px">${Object.keys(COPOS).sort((a,b)=>b-a).map(k=>`<option value="${k}">${COPOS[k]}</option>`).join('')}</select><br><button type="button" class="btn" id="trocaAg" style="margin-top:8px">Registrar troca do agente</button></div>`}
  <details class="card" id="ocCard"><summary>Ocorrências: ciclo abortado e máquina parada</summary>
   <h3>Sinalizar ciclo abortado</h3><p style="margin:0 0 6px;color:var(--mut);font-size:13px">Use quando a máquina abortar um ciclo que já foi salvo. O enfermeiro revisa e confirma. O material do lote entra na conta de desperdício.</p>
   <div class="g"><div><label for="abl">Lote do ciclo (${A.nome})</label><input id="abl" inputmode="numeric" value="${e.lote||''}"></div>
   <div><label for="abm">Motivo</label><select id="abm"><option>Alarme ou falha da máquina</option><option>Falta de energia</option><option>Falta de insumo (água ou agente)</option><option>Carga úmida ou mal posicionada</option><option>Outro</option></select></div></div>
   <button class="btn" id="abbtn" type="button" style="margin-top:8px;background:#b3261e">Sinalizar ciclo abortado</button>
   <h3>Máquina parada</h3>${PAR[A.nome]?`<p style="margin:0 0 6px"><b>${A.nome} está registrada como PARADA</b> desde ${dataHora(PAR[A.nome].inicio&&PAR[A.nome].inicio.toMillis?PAR[A.nome].inicio.toMillis():now())} (${esc(PAR[A.nome].motivo)}).</p><button class="btn" id="parFim" type="button">Máquina liberada (voltou a operar)</button>`:`<div class="g"><div><label for="pm">Motivo da parada</label><select id="pm"><option>Manutenção preventiva</option><option>Manutenção corretiva (quebra)</option><option>Aguardando Engenharia clínica</option><option>Falta de insumo</option><option>Outro</option></select></div></div><button class="btn" id="parIni" type="button" style="margin-top:8px">Registrar máquina parada</button>`}
  </details>
  <div class="card"><h2>Identificação do ciclo</h2><div class="g">
   <div><label for="tipo">1 · Tipo de ciclo</label><select id="tipo"><option value="">Escolha o ciclo…</option>${op}</select></div>
   <div><label for="mat">2 · Matrícula do operador (digite ou bipe)</label><input id="mat" autocomplete="off" inputmode="numeric"><div id="nomeOp"></div></div>
   <div><label for="lote">Lote (próximo: ${(e.lote||0)+1})</label><input id="lote" value="${(e.lote||0)+1}" inputmode="numeric" ${ME.perfil==='ADMIN'?'':'readonly style="background:var(--bg2,#eef1f5);cursor:not-allowed" title="Lote automático: segue a sequência da máquina"'}>${ME.perfil==='ADMIN'?'<div style="font-size:12px;color:var(--mut);margin-top:3px">Administrador: pode lançar qualquer lote (fora da sequência). O sistema não deixa repetir um lote já salvo.</div>':'<div style="font-size:12px;color:var(--mut);margin-top:3px">Lote automático, na sequência da máquina. Só o administrador altera.</div>'}</div>
   <div><label for="exe">Executor</label><select id="exe"><option value="CME">CME</option><option value="ENGENHARIA">Engenharia clínica</option><option value="CONTINGENCIA">Contingência (outro hospital)</option></select></div>
   <div id="hospBox" class="h"><label for="hosp">Hospital atendido (opcional)</label><input id="hosp" maxlength="60" autocomplete="off"></div>
   <div><label for="turno">Turno (automático${ME.perfil==='OPERADOR'?'':'; você pode corrigir'})</label><select id="turno" ${ME.perfil==='OPERADOR'?'disabled':''}>${TURNOS.map(x=>`<option ${x===turnoAuto()?'selected':''}>${x}</option>`).join('')}</select></div>
   ${ME.perfil==='ADMIN'?'<div><label for="retro">Lançamento retroativo (só administrador): data e hora em que o ciclo foi feito</label><input id="retro" type="datetime-local"><div style="font-size:12px;color:var(--mut);margin-top:3px">Deixe em branco para um ciclo de agora. Use o lote e o turno da folha. Não vale mais de 7 dias atrás.</div></div>':''}
   ${v?`<div id="pcdBox"><label for="pcd">Nº do reuso do PCD (preenchido pelo sistema)</label><input id="pcd" value="${(e.pcd||0)+1}" readonly>${ME.perfil!=='OPERADOR'?'<button type="button" class="btn" id="trocaPcd" style="margin-top:6px;padding:6px 10px;font-size:13px">Trocar PCD (cadastrar novo)</button>':''}</div>`:''}
  </div></div>
  <div class="card" id="bioCard"><h2>Biológico</h2><div id="avisoBio" class="aviso"></div><div class="g">
   <div><label for="bio">Foi utilizado biológico?</label><select id="bio"><option>Não</option><option>Sim</option></select></div>
   <div class="h" id="b1"><label for="mb">Motivo do biológico</label><select id="mb">${mo}</select></div>
   <div class="h" id="b2"><label for="lb">Lote do biológico</label><input id="lb"></div>
   <div><label for="imp">Carga com implantável?</label><select id="imp"><option>Não</option><option>Sim</option></select></div></div></div>
  <div class="card" id="semMat" style="display:none"><b>Ciclo sem material.</b> Não há itens, PCD nem biológico neste ciclo. Escolha o turno e salve.</div>
  <div class="card" id="itensCard"><h2 style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">Itens do ciclo${INTEG.botao!==false?'<button type="button" class="btn sec mini" id="etqBtn" title="Emitir etiquetas sem sair do lançamento">🏷️ Etiquetas</button>':''}</h2><div id="etqPux"></div><div style="display:flex;gap:10px;align-items:flex-end"><div style="flex:1"><label for="scan">3 · Item (bipe a etiqueta ou digite código/nome e tecle Enter)</label><input id="scan" autocomplete="off" list="cat" placeholder="Nº do cadastro, código de barras/QR ou nome"></div><div><button type="button" class="btn sec lupa" id="lupa" title="Consultar todos os itens cadastrados" aria-label="Consultar todos os itens cadastrados">🔍+</button></div><div style="width:96px"><label for="sq">4 · Quantidade</label><input id="sq" type="number" min="1" max="999" value="1" inputmode="numeric" style="font-size:18px;font-weight:700;text-align:center"></div></div>
   <div id="busca" class="busca" style="display:none"></div>
   <div id="previa"></div><div id="ultimo"></div>
   <datalist id="cat">${[...CAT,...CATP].map(c=>`<option value="${esc(c.item)}">`).join('')}</datalist>
   <div id="sugest" style="margin-top:6px"></div>
   <div style="margin-top:6px"><button type="button" class="btn sec" id="abreNovo" style="padding:6px 10px;font-size:13px">Item não está na lista? Solicitar cadastro</button></div>
   <div id="novoItem" class="card" style="display:none;margin:8px 0 0;background:var(--in)"><b>Solicitar cadastro de item</b><p style="margin:4px 0 8px;color:var(--mut);font-size:13px">O item entra neste ciclo agora. O enfermeiro revisa e aprova o cadastro depois; você não precisa esperar.</p>
    <div class="g"><div><label for="ni_n">Nome do item</label><input id="ni_n" autocomplete="off" maxlength="80"></div><div><label for="ni_s">Setor</label>${SETORES.length?`<select id="ni_s"><option value="">Selecione…</option>${SETORES.map(x=>`<option>${esc(x)}</option>`).join('')}</select>`:`<input id="ni_s" maxlength="40">`}</div></div>
    <div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="btn" id="enviaNovo">Solicitar cadastro e lançar</button><button type="button" class="btn sec" id="fechaNovo">Cancelar</button></div><div id="msgNovo" style="margin-top:6px"></div></div><table id="lista"></table><div id="tot" style="margin-top:6px;font-weight:600"></div></div>
  <div class="card h" id="lib"><label for="just">Justificativa de liberação (enfermeiro ou administrador)</label><input id="just"></div>
  <div class="acao"><div id="msg"></div><button class="btn" id="salvar">Salvar ciclo</button></div>
  <div class="card"><h2>Reimprimir ciclo</h2><label for="rl">Número do lote da ${A.nome}</label><div style="display:flex;gap:8px"><input id="rl" inputmode="numeric" style="max-width:180px"><button class="btn sec" id="reimp" type="button">Reimprimir</button></div></div>
  ${ME.perfil==='ADMIN'?`<details class="card" id="admBox" style="margin-top:14px"><summary>Administração do módulo</summary>
   <h3>Setores (usados no cadastro de itens e nos indicadores)</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><input id="sn" placeholder="Ex.: Centro Cirúrgico" style="max-width:260px"><button class="btn" id="adds" type="button">Adicionar setor</button></div><div id="slist" style="margin-top:8px"></div><div id="msg5"></div>
   <h3>Impressão</h3><label style="display:flex;gap:8px;align-items:center;font-weight:500;color:var(--tx)"><input type="checkbox" id="vbio" ${IMPCFG.versoBio?'checked':''} style="width:auto;min-height:0"> Imprimir a 2ª página (verso) para colar a etiqueta com o resultado do biológico</label><div id="msg8" class="mut" style="font-size:13px;margin-top:4px">${IMPCFG.versoBio?'Ligado: ciclos com biológico saem com a 2ª página.':'Desligado: ciclos com biológico saem só com a 1ª página.'}</div>
   <h3>Empresas de OPME (aparecem na lista para o técnico)</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><input id="en" placeholder="Nome da empresa" maxlength="60" style="max-width:260px"><button class="btn" id="adde" type="button">Adicionar empresa</button></div><div id="elist" style="margin-top:8px"></div><div id="msg7"></div>
   ${lotesHtml()}
</details>`:''}`;
  painel();lista();avisoN2();
  bindTabs();
  $('bio').onchange=()=>{if($('bio').value==='Não'&&itens.some(i=>i.bio)){$('bio').value='Sim';alert('Este ciclo tem item que exige biológico. O biológico não pode ser retirado.')}const s=$('bio').value==='Sim';$('b1').className=$('b2').className=s?'':'h'};
  $('mat').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();nome()}});$('mat').addEventListener('change',nome);
  $('scan').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();addItem($('scan').value.trim());$('scan').value=''}});
  $('scan').addEventListener('input',()=>{PEND=null;previa()});$('sq').addEventListener('input',previa);
  ligaQtd($('sq'),()=>PEND,c=>{PEND=null;poe(c,qtdSq())},()=>$('scan').focus(),t=>{$('previa').innerHTML='<b style="color:var(--er)">'+esc(t)+'</b>'});
  $('lupa').onclick=()=>abreBusca($('busca'),[...CAT,...CATP],c=>escolhe(c),c=>A.tipo==='PEROXIDO'&&!(c.ciclos||[]).includes($('tipo').value)&&c.status!=='PENDENTE'?'não liberado para este ciclo da AUTO 4':'');
  const vaiMat=()=>{if(!$('tipo').value)return;const ok=$('nomeOp').textContent&&!$('nomeOp').className;if(!ok)return $('mat').focus();proxCampo()};
  $('tipo').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();vaiMat()}});
  $('tipo').onchange=()=>{atualiza();vaiMat();puxaEtq()};$('exe').onchange=atualiza;atualiza();$('abreNovo').onclick=()=>abreNovo('');$('fechaNovo').onclick=()=>{$('novoItem').style.display='none'};$('enviaNovo').onclick=solicitaItem;$('sugest').onclick=ev=>{const b=ev.target.closest('button[data-cod]');if(b){const c=[...CAT,...CATP].find(y=>String(y.codigo)===b.dataset.cod);if(c)escolhe(c)}};
  $('salvar').onclick=salvar;$('reimp').onclick=reimprimir;if($('trocaPcd'))$('trocaPcd').onclick=trocarPcd;if($('trocaAg'))$('trocaAg').onclick=trocarAgente;$('abbtn').onclick=sinalizarAborto;if($('parIni'))$('parIni').onclick=iniciaParada;if($('parFim'))$('parFim').onclick=fimParada;
    if($('vbio'))$('vbio').onchange=salvaVerso;
    if($('lxs'))$('lxs').onclick=salvaLotes;
    if($('adde')){$('adde').onclick=addEmp;listaEmp();$('elist').onclick=ev=>{const b=ev.target.closest('button[data-e]');if(b)tiraEmp(b.dataset.e)}}
    if($('adds')){$('adds').onclick=addSetor;listaSetores();$('slist').onclick=ev=>{const b=ev.target.closest('button[data-s]');if(b)tiraSetor(b.dataset.s)}}
  PEND=null;$('tipo').focus();{const b=$('etqBtn');if(b)b.onclick=abreEtq}puxaEtq();
}
function checaBio(){
  const ex=itens.filter(i=>i.bio),a=$('avisoBio');if(!a)return;
  a.style.display=ex.length?'block':'none';
  a.textContent=ex.length?'Este ciclo tem item que exige biológico: '+ex.map(i=>i.item).join(', ')+'. Informe o lote do biológico.':'';
  if(ex.length){if($('bio').value!=='Sim'){$('bio').value='Sim';$('mb').value='IMPLANTAVEL'}$('b1').className=$('b2').className='';$('imp').value='Sim'}
}
function atualiza(){
  const semTipo=!$('tipo').value,cont=$('exe').value==='CONTINGENCIA',carga=!!CARGA[$('tipo').value]&&$('exe').value!=='ENGENHARIA'&&!cont;
  ['bioCard','itensCard','pcdBox'].forEach(id=>{const e=$(id);if(e)e.style.display=carga?'':'none'});
  $('hospBox').className=cont?'':'h';
  $('semMat').style.display=carga||semTipo?'none':'';
  $('semMat').innerHTML=cont?'<b>Contingência (ajuda a outro hospital).</b> Fica registrado o tipo de ciclo, mas não há itens, PCD nem biológico e o ciclo <b>não entra nos indicadores da CME</b>. Escolha um ciclo de carga e o turno e salve.':'<b>Ciclo sem material.</b> Não há itens, PCD nem biológico neste ciclo. Escolha o turno e salve.';
  if(!carga){$('bio').value='Não';$('imp').value='Não';$('b1').className=$('b2').className='h';itens=[];lista()}
}
async function nome(){const m=$('mat').value.trim();if(!m)return;const s=await getDoc(doc(db,'colaboradores',m)).catch(()=>null),x=$('nomeOp'),ok=s&&s.exists()&&s.data().ativo!==false;
  x.className=ok?'':'e';x.textContent=ok?s.data().nome:'Matrícula não cadastrada';if(ok)proxCampo()}
// Depois da matrícula: ciclo com material vai para o item; sem material vai para o botão salvar; sem ciclo volta para o ciclo
function proxCampo(){if(!$('tipo').value)return $('tipo').focus();const ic=$('itensCard');if(ic&&ic.style.display!=='none')$('scan').focus();else $('salvar').focus()}
// Item escolhido: o cursor vai para a quantidade; Enter na quantidade lança e volta para o próximo item
let PEND=null;
function escolhe(c,tam){PEND=c;PTAM=tam||'';$('sugest').innerHTML='';const b=$('busca');if(b)b.style.display='none';$('scan').value='';
  $('previa').innerHTML=`→ <b>${esc(c.item)}</b>${PTAM?' · <b>tamanho '+esc(PTAM)+'</b>':''} · ${esc(c.setor||'sem setor')} · <b>digite a quantidade e tecle Enter</b>${infoCad(c)?'<br><span style="color:var(--wr);font-weight:600">'+esc(infoCad(c))+'</span>':''}`;
  const q=$('sq');q.value=1;q.focus();q.select()}
function achaItem(v){
  const pool=[...CAT,...CATP],n=norm(v),cand=[v],z=v.replace(/^0+(?=\d)/,'');if(z!==v)cand.push(z);
  const mt=v.match(/(?:cod(?:igo)?|id|item)\s*[=:]\s*([\w-]+)/i);if(mt)cand.push(mt[1]);
  if(/[\/=?&#|;]/.test(v)){const u=v.split(/[\/=?&#|;:\s]+/).filter(Boolean).pop();if(u&&u!==v)cand.push(u)}
  for(const k of cand){const c=pool.find(x=>String(x.codigo)===k);if(c)return[c]}
  const ex=pool.filter(x=>norm(x.item)===n);if(ex.length)return ex;
  if(n.length>=3)return pool.filter(x=>norm(x.item).includes(n)).slice(0,8);
  return[]}
const qtdSq=()=>{const e=$('sq'),v=Math.floor(+(e&&e.value)||1);return Math.max(1,Math.min(999,v))};
function previa(){
  const p=$('previa');if(!p)return;if(PEND)return;const v=($('scan').value||'').trim();if(v.length<2){p.textContent='';return}
  const r=achaItem(v),q=qtdSq();
  p.innerHTML=r.length===1?`→ <b>${esc(r[0].item)}</b> · ${esc(r[0].setor||'sem setor')} · quantidade a lançar: <span class="big">${q}</span>${infoCad(r[0])?'<br><span style="color:var(--wr);font-weight:600">'+esc(infoCad(r[0]))+'</span>':''}`:r.length>1?r.length+' itens parecidos. Continue digitando ou tecle Enter para escolher.':'Nenhum item encontrado. Tecle Enter para solicitar o cadastro.'}
function poe(c,q){
  q=q||qtdSq();
  if(q>=30&&!confirm('Lançar '+q+' unidades de "'+c.item+'"?\n\nConfira se a quantidade está certa.'))return;
  const pend=c.status==='PENDENTE';
  if(porPeca(c)&&!pend){
    for(let k=0;k<q;k++)itens.push({item:c.item,setor:c.setor||'',qtd:1,bio:c.bio===true,cad:!!c.codigo,pend:false,cod:String(c.codigo),ciclos:c.ciclos||null,lumen:c.lumen===true,pedeRef:!!c.pedeRef,pedeTam:!!c.pedeTam,tamanhos:tamLista(c.tamanhos),numDe:temFaixa(c)?c.numDe:null,numAte:temFaixa(c)?c.numAte:null,ref:'',tam:PTAM&&tamLista(c.tamanhos).includes(PTAM)?PTAM:'',...(c.opme?{opme:opmeBase()}:{})});
    PTAM='';ULT=c.item;$('sq').value=1;$('previa').textContent='';$('sugest').innerHTML='';$('novoItem').style.display='none';lista();
    $('ultimo').innerHTML=`✔ <b>${esc(c.item)}</b> · ${q} peça(s). <b>Informe ${c.pedeRef&&c.pedeTam?'o número e o tamanho':c.pedeRef?'o número':'o tamanho'} de cada peça</b> na lista abaixo${c.pedeRef&&temFaixa(c)?' (nº de '+faixaTxt(c)+')':''}.${c.obs?'<br>Obs.: '+esc(c.obs):''}`;
    const vz=[...document.querySelectorAll('#lista .arf,#lista .atm')].find(x=>!x.value);if(vz)vz.focus();return}
  let f=c.opme&&!pend?null:itens.find(i=>i.item===c.item&&!i.opme);if(f)f.qtd=(+f.qtd||0)+q;else{f={item:c.item,setor:c.setor||'',qtd:q,bio:c.bio===true,cad:!pend&&!!c.codigo,pend,cod:c.codigo,ciclos:c.ciclos||null,lumen:c.lumen===true,...(c.opme&&!pend?{opme:opmeBase()}:{})};itens.push(f)}
  if(f.opme){setTimeout(()=>{const e=[...document.querySelectorAll('#lista .opac')].find(x=>!x.value);if(e)e.focus()},0)}
  ULT=c.item;$('sq').value=1;$('previa').textContent='';$('sugest').innerHTML='';$('novoItem').style.display='none';lista();
  $('ultimo').innerHTML=`✔ <b>${esc(c.item)}</b> · lançado <span class="big">+${q}</span> · total deste item no ciclo: <span class="big">${f.qtd}</span>${c.obs?'<br>Obs.: '+esc(c.obs):''}`;
  $('scan').focus()}
function addItem(v){if(!v)return;$('sugest').innerHTML='';$('previa').textContent='';
  const ct=comTam(v);if(ct)return escolhe(ct.c,ct.tam);
  const r=achaItem(v);
  if(r.length===1)return escolhe(r[0]);
  if(r.length>1){$('sugest').innerHTML='<div style="font-size:13px;color:var(--mut);margin-bottom:4px">Vários itens encontrados. Toque no correto:</div>'+r.map(c=>`<button type="button" class="btn sec" data-cod="${esc(c.codigo)}" style="margin:0 6px 6px 0;padding:6px 10px;font-size:13px">${esc(c.codigo)} · ${esc(c.item)}${c.status==='PENDENTE'?' (aguardando aprovação)':''}</button>`).join('');return}
  abreNovo(v)}
function abreNovo(v){
  $('novoItem').style.display='';$('ni_n').value=(/^\d+$/.test(v)||v.length>60)?'':v;
  $('msgNovo').textContent=v?'"'+v.slice(0,40)+'" não foi encontrado. Confira o nome e o setor e envie a solicitação.':'';$('ni_n').focus()}
async function criaComNumero(d){
  const mx=[...CAT,...CATP,...(CADS||[])].reduce((m,c)=>/^\d+$/.test(String(c.codigo))?Math.max(m,+c.codigo):m,0);let n;
  await runTransaction(db,async tx=>{
    const sr=doc(db,'config','seq'),sn=await tx.get(sr);n=Math.max(sn.exists()?(+sn.data().n||0):0,mx)+1;
    const cr=doc(db,'catalogo',String(n));if((await tx.get(cr)).exists())throw new Error('Esse número acabou de ser usado. Tente de novo.');
    tx.set(sr,{n});tx.set(cr,d)});
  bumpCat();return n}
async function solicitaItem(){if(bloqTeste())return;
  const x=$('msgNovo'),nm=padNome($('ni_n').value),st=$('ni_s').value.trim();
  if(nm.length<2)return x.textContent='Informe o nome do item.';
  if(!st)return x.textContent='Escolha o setor.';
  await sincCat();
  const ja=[...CAT,...CATP].find(y=>norm(y.item)===norm(nm));
  if(ja){poe(ja);return msg('Este item já existe (nº '+ja.codigo+'). Foi lançado no ciclo.','o')}
  x.textContent='Enviando…';
  try{
    const d={item:nm,setor:st,valor:null,bio:false,lumen:false,ciclos:[],status:'PENDENTE',ativo:false,solicitadoPor:ME.mat,solicitadoEm:serverTimestamp()};
    const n=await criaComNumero(d);const c={codigo:String(n),...d};CATP.push(c);
    try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'SOLICITACAO_ITEM',detalhe:n+' · '+nm})}catch(e){}
    poe(c);const dl=$('cat');if(dl)dl.innerHTML+=`<option value="${esc(nm)}">`;
    msg('Solicitação nº '+n+' enviada ao enfermeiro. O item já está neste ciclo; pode continuar.','o');
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}}
// ---------- Integração com as Etiquetas ----------
// Botão "🏷️ Etiquetas" (emitir sem sair do lançamento) e itens etiquetados que entram sozinhos no lançamento do lote.
// Liga/desliga em Etiquetas → Ajustes → Integração. 1 etiqueta = 1 unidade.
let INTEG={botao:true,lanca:true},REMOV=new Set(),PTAM='';
async function loadInteg(){try{const g=await getDoc(doc(db,'etq_config','geral'));INTEG={botao:true,lanca:true,...((g.exists()&&g.data().integra)||{})}}catch(e){}}
// "ambu p" = item AMBU com tamanho P
function comTam(v){const tk=String(v||'').trim().split(/\s+/),pool=[...CAT,...CATP];if(tk.length<2)return null;
  for(let k=1;k<=Math.min(3,tk.length-1);k++){const nome=norm(tk.slice(0,tk.length-k).join(' ')),tz=norm(tk.slice(tk.length-k).join(' '));
    const c=pool.filter(x=>x.pedeTam&&tamLista(x.tamanhos).length&&(norm(x.item)===nome||(nome.length>=3&&norm(x.item).includes(nome)))).map(x=>({c:x,t:tamLista(x.tamanhos).find(t=>norm(t)===tz)})).filter(x=>x.t);
    if(c.length===1)return{c:c[0].c,tam:c[0].t};const ex=c.filter(x=>norm(x.c.item)===nome);if(ex.length===1)return{c:ex[0].c,tam:ex[0].t}}
  return null}
const jaPuxado=id=>REMOV.has(id)||itens.some(i=>(i.etqIds||[]).includes(id));
async function abreEtq(){
  const frag=document.createDocumentFragment();while(root.firstChild)frag.appendChild(root.firstChild);
  const volta=()=>{root.innerHTML='';root.appendChild(frag);loadEst().then(()=>{try{painel()}catch(e){}puxaEtq()}).catch(()=>{})};
  try{const E=await import('./etiquetas.js');await E.abrir({...{de:'auto',maq:A.id},voltar:volta})}
  catch(e){volta();msg('Não foi possível abrir as etiquetas: '+(e.message||e))}}

function addEtq(c,q,tam,id){const pend=c.status==='PENDENTE';
  if(porPeca(c)&&!pend){for(let k=0;k<q;k++)itens.push({item:c.item,setor:c.setor||'',qtd:1,bio:c.bio===true,cad:!!c.codigo,pend:false,cod:String(c.codigo),ciclos:c.ciclos||null,lumen:c.lumen===true,pedeRef:!!c.pedeRef,pedeTam:!!c.pedeTam,tamanhos:tamLista(c.tamanhos),numDe:temFaixa(c)?c.numDe:null,numAte:temFaixa(c)?c.numAte:null,ref:'',tam:tam&&tamLista(c.tamanhos).includes(tam)?tam:'',etqIds:[id],...(c.opme?{opme:opmeBase()}:{})});return}
  let f=c.opme&&!pend?null:itens.find(i=>i.item===c.item&&!i.opme);
  if(f){f.qtd=(+f.qtd||0)+q;f.etqIds=[...(f.etqIds||[]),id]}else itens.push({item:c.item,setor:c.setor||'',qtd:q,bio:c.bio===true,cad:!pend&&!!c.codigo,pend,cod:c.codigo,ciclos:c.ciclos||null,lumen:c.lumen===true,etqIds:[id],...(c.opme&&!pend?{opme:opmeBase()}:{})})}
let PUXANDO=false;
async function puxaEtq(){
  if(INTEG.lanca===false||VIEW||PUXANDO||!$('itensCard')||$('itensCard').style.display==='none'||!$('lote'))return;
  const maq=A.id,lote=Math.floor(num0($('lote').value));if(!lote)return;PUXANDO=true;
  try{const q=await getDocs(query(collection(db,cn('etq_emitidas')),where('lvM','==',maq),where('lvL','==',lote)));
    if(A.id!==maq||VIEW||!$('itensCard'))return;
    const novos=q.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.status!=='CANCELADA'&&r.tipo==='CME'&&!jaPuxado(r.id));if(!novos.length)return;
    const ok=[],sem=[];
    for(const r of novos){const c=[...CAT,...CATP].find(x=>String(x.codigo)===String(r.cod));if(!c){sem.push(r.item||r.id);continue}
      const n=(r.codes||[r.id]).length;addEtq(c,n,r.tam||'',r.id);ok.push(n+'× '+(r.item||'')+(r.tam?' '+r.tam:''))}
    lista();const b=$('etqPux');
    if(b)b.innerHTML=(ok.length?`<div class="etqpux">🏷️ Entraram das etiquetas do lote ${lote}: <b>${esc(ok.join(' · '))}</b>. Revise e salve o ciclo.</div>`:'')+(sem.length?`<div class="etqpux er">Etiqueta de material que não está no cadastro: ${esc(sem.join(', '))}. Lance à mão.</div>`:'');
  }catch(e){}finally{PUXANDO=false}}
const num0=v=>{const x=parseFloat(String(v||'').replace(',','.'));return isNaN(x)?0:x};

// ---------- Quantidade rápida e consulta de itens (lupa) ----------
// Enter na quantidade lança o item escolhido. Se chegar um código bipado no campo de quantidade (o leitor digita muito rápido),
// não usa como quantidade: avisa para informar a quantidade do item anterior primeiro.
function ligaQtd(el,pend,lanca,semPend,aviso){let t0=0;
  el.addEventListener('keydown',x=>{
    if(x.key!=='Enter'){if(!t0||el.value===''||el.selectionStart===0)t0=Date.now();return}
    x.preventDefault();const c=pend();const dt=Date.now()-t0;t0=0;
    if(!c)return semPend();
    const raw=String(el.value||'').trim();
    if(raw.length>=3&&dt<120){el.value=1;el.select();return aviso('Parece que você bipou outro item. Primeiro informe a quantidade de "'+c.item+'" e tecle Enter.')}
    if(!/^\d+$/.test(raw)||+raw<1){el.select();return aviso('Informe a quantidade de "'+c.item+'" (número a partir de 1) e tecle Enter.')}
    if(+raw>999){el.select();return aviso('Quantidade máxima por lançamento: 999.')}
    lanca(c)})}
function abreBusca(box,pool,pega,bloq){
  if(box.style.display!=='none'){box.style.display='none';return}
  box.style.display='';
  box.innerHTML=`<div style="display:flex;gap:8px;align-items:center"><input id="bq" autocomplete="off" placeholder="Procure por nome, nº ou setor" style="flex:1"><button type="button" class="btn sec" id="bqx" style="padding:6px 12px">Fechar</button></div><div class="bl" id="bl"></div>`;
  const lst=pool.slice().sort((a,b)=>String(a.item).localeCompare(String(b.item),'pt-BR'));
  const desenha=()=>{const q=norm($('bq').value),f=lst.filter(c=>!q||norm(c.item).includes(q)||String(c.codigo).includes(q)||norm((c.setores||[c.setor]).join(' ')).includes(q)),m=f.slice(0,200);
    $('bl').innerHTML=(m.length?m.map(c=>{const b=bloq?bloq(c):'';return `<button type="button" data-cod="${esc(c.codigo)}" class="${b?'nb':''}"><b>${esc(c.item)}</b><span>nº ${esc(c.codigo)} · ${esc((c.setores||[c.setor]).filter(Boolean).join(', ')||'sem setor')}${c.status==='PENDENTE'?' · aguardando aprovação':''}${b?' · '+esc(b):''}</span></button>`}).join(''):'<p class="mut" style="margin:8px">Nenhum item encontrado.</p>')+(f.length>200?`<p class="mut" style="margin:8px">Mostrando 200 de ${f.length}. Digite para filtrar.</p>`:'')};
  $('bq').oninput=desenha;desenha();$('bq').focus();
  $('bq').addEventListener('keydown',x=>{if(x.key==='Escape'){box.style.display='none'}});
  $('bqx').onclick=()=>{box.style.display='none'};
  $('bl').onclick=ev=>{const b=ev.target.closest('button[data-cod]');if(!b)return;const c=pool.find(y=>String(y.codigo)===b.dataset.cod);if(c){box.style.display='none';pega(c)}}}
const faixaLin=i=>i.numDe!=null&&i.numAte!=null?`<span class="mut" style="font-size:13px">de ${i.numDe} a ${i.numAte}</span>`:'';
function opmeCel(i,k){
  if(!i.opme)return '';const o=i.opme,st='min-height:36px;padding:6px 8px';
  const emp=EMPRESAS.length?`<select class="oemp" data-k="${k}" style="width:190px;${st}"><option value="">Empresa…</option>${[...new Set([...EMPRESAS,...(o.emp&&!EMPRESAS.includes(o.emp)?[o.emp]:[])])].map(e=>`<option ${e===o.emp?'selected':''}>${esc(e)}</option>`).join('')}</select>`:`<input class="oemp" data-k="${k}" value="${esc(o.emp)}" placeholder="Empresa" maxlength="60" autocomplete="off" style="width:170px;${st}">`;
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><input class="opac" data-k="${k}" value="${esc(o.pac)}" placeholder="Paciente: nome completo (fica só as iniciais)" maxlength="120" autocomplete="off" style="width:260px;${st}">${emp}<input class="ocir" data-k="${k}" value="${esc(o.cir)}" placeholder="Cirurgião" maxlength="60" autocomplete="off" style="width:180px;${st}"></div>`}
function lista(){let n=0;$('lista').innerHTML=itens.length?'<tr><th>Item</th><th>Setor</th><th>Qtd / nº da peça</th><th></th></tr>'+itens.map((i,k)=>{n+=+i.qtd||0;
  const tamCel=i.pedeTam?((i.tamanhos||[]).length?`<select class="atm" data-k="${k}" style="width:130px;min-height:36px"><option value="">tamanho…</option>${i.tamanhos.map(t=>`<option ${t===i.tam?'selected':''}>${esc(t)}</option>`).join('')}</select>`:`<input class="atm" data-k="${k}" value="${esc(i.tam)}" placeholder="tamanho" maxlength="20" autocomplete="off" style="width:110px;min-height:36px">`):'';
  const cel=porPeca(i)?(i.pedeRef?`<input class="arf" data-k="${k}" value="${esc(i.ref)}" placeholder="nº da peça" maxlength="30" autocomplete="off" style="width:130px;min-height:36px"> `:'')+tamCel+' '+(i.pedeRef?faixaLin(i):''):`<input type="number" min="1" value="${i.qtd}" data-k="${k}" class="q">`;
  return `<tr class="${i.item===ULT?'ult':''}"><td>${esc(i.item)}${i.opme?' <span class="tag" style="background:#5b2a86;color:#fff">OPME</span>':''}${i.etqIds?' <span class="tag" style="background:#e0a000;color:#1d1200">🏷️ etiqueta</span>':''}${i.pend?' <span class="tag" style="background:#8a5a00">aguardando aprovação do cadastro</span>':''}${i.bio?' <span class="tag">exige biológico</span>':''}${i.lumen&&A.tipo!=='VAPOR'?' <span class="tag">com lúmen</span>':''}${opmeCel(i,k)}</td><td>${esc(i.setor)}</td><td>${cel}</td><td><button class="x" data-d="${k}" aria-label="Remover">×</button></td></tr>`}).join(''):'';
  $('tot').textContent='Total de itens: '+n;checaBio();
  document.querySelectorAll('.q').forEach(i=>i.onchange=()=>{const v=Math.floor(+i.value);if(!(v>=1))itens[+i.dataset.k].qtd=1;else itens[+i.dataset.k].qtd=Math.min(v,999);if(v>=30&&!confirm('Confirma '+v+' unidades de "'+itens[+i.dataset.k].item+'"?'))itens[+i.dataset.k].qtd=1;ULT=itens[+i.dataset.k].item;lista();$('ultimo').innerHTML='Quantidade de <b>'+esc(itens[+i.dataset.k].item)+'</b> corrigida para <span class="big">'+itens[+i.dataset.k].qtd+'</span>'});
  document.querySelectorAll('#lista .atm').forEach(i=>{i.onchange=()=>setTam(+i.dataset.k,i.value);if(i.tagName==='INPUT')i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur()}}});
  document.querySelectorAll('#lista .arf').forEach(i=>{i.onchange=()=>setRef(+i.dataset.k,i.value);i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur()}}});
  document.querySelectorAll('#lista .opac').forEach(i=>{i.onchange=()=>{const it=itens[+i.dataset.k];if(!it)return;it.opme.pac=iniciais(i.value);i.value=it.opme.pac;LASTOPME={...it.opme}};i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur()}}});
  document.querySelectorAll('#lista .oemp,#lista .ocir').forEach(i=>{i.onchange=()=>{const it=itens[+i.dataset.k];if(!it)return;it.opme[i.classList.contains('oemp')?'emp':'cir']=padNome(i.value);if(i.tagName==='INPUT')i.value=it.opme[i.classList.contains('oemp')?'emp':'cir'];LASTOPME={...it.opme}}});
  document.querySelectorAll('#lista .x').forEach(b=>b.onclick=()=>{const t=itens[+b.dataset.d];if(t&&t.etqIds&&!itens.some((o,j)=>j!==+b.dataset.d&&o.etqIds&&o.etqIds.some(x=>t.etqIds.includes(x))))t.etqIds.forEach(x=>REMOV.add(x));itens.splice(+b.dataset.d,1);lista()})}
function proxVazio(){const nx=[...document.querySelectorAll('#lista .arf,#lista .atm')].find(x=>!x.value);if(nx)nx.focus();else if($('scan'))$('scan').focus()}
function setTam(k,v){const it=itens[k];if(!it)return;it.tam=String(v||'').trim().replace(/\s+/g,' ').slice(0,20);lista();proxVazio()}
function setRef(k,v){
  const it=itens[k];if(!it)return;v=String(v||'').trim().slice(0,30);it.ref=v;
  if(v&&it.numDe!=null&&it.numAte!=null){const n=Number(v);if(!/^\d+$/.test(v)||n<it.numDe||n>it.numAte){it.ref='';lista();return msg('Número inválido para '+it.item+': use de '+it.numDe+' a '+it.numAte+'.')}it.ref=String(n)}
  if(it.ref&&itens.some((o,j)=>j!==k&&o.pedeRef&&o.cod===it.cod&&refId(o.ref)===refId(it.ref))){const r=it.ref;it.ref='';lista();return msg('O nº '+r+' de '+it.item+' já está neste ciclo.')}
  lista();
  proxVazio()}
function validar(p,e,vapor){
  const E=m=>{throw new Error(m)},eng=p.executor==='ENGENHARIA',cont=p.executor==='CONTINGENCIA',carga=!!CARGA[p.tipo]&&!eng,mat=carga&&!cont;
  if(cont&&!CARGA[p.tipo])E('Contingência vale só para ciclos de carga. Escolha o tipo de ciclo de carga ou mude o executor.');
  const its=p.itens.filter(i=>+i.qtd>0),total=its.reduce((s,i)=>s+ +i.qtd,0);
  const bio=p.bio==='Sim',val=bio&&p.motivoBio==='VALIDACAO',pode=ME.perfil!=='OPERADOR',prox=(e.lote||0)+1;
  const retro=p.retro||0;
  if(retro){if(ME.perfil!=='ADMIN')E('Só o administrador faz lançamento retroativo.');
    if(!(retro<=now()))E('A data e hora do lançamento retroativo não pode estar no futuro.');
    if(retro<now()-7*864e5)E('Lançamento retroativo só vale para os últimos 7 dias.');
    if(!/^\d+$/.test(p.lote)||+p.lote<1)E('Lote incorreto. Informe o número do lote da folha.')}
  else if(ME.perfil==='ADMIN'){if(!/^\d+$/.test(p.lote)||+p.lote<1)E('Lote incorreto. Informe um número de lote.')}
  else if(!/^\d+$/.test(p.lote)||+p.lote!==prox)E('Lote incorreto. O próximo lote é '+prox+'.');
  const foraSeq=!retro&&ME.perfil==='ADMIN'&&/^\d+$/.test(p.lote)&&+p.lote!==prox;
  if(!p.turno)E('Informe o turno.');
  if(!TIPOS[A.tipo][p.tipo])E('Tipo de ciclo inválido.');
  if(!mat&&(total||bio||p.pcd))E('Este ciclo não usa itens, PCD nem biológico.');
  if(mat&&!total&&!val)E('Lance ao menos um item (ou marque validação do dia sem carga).');
  if(mat&&p.imp&&!bio)E('Carga com implantável exige biológico.');
  const ex=its.filter(i=>i.bio);if(ex.length&&!bio)E('BIOLÓGICO OBRIGATÓRIO: '+ex.map(i=>i.item).join(', ')+' exige biológico. Marque "Foi utilizado biológico? Sim" e informe o lote do biológico.');
  if(!vapor&&mat){for(const i of its){
    if(i.pend)continue;
    if(!i.cad)E('ITEM NÃO CADASTRADO: '+String(i.item).replace('[NÃO CADASTRADO] ','')+'. Só itens cadastrados e liberados podem ir na AUTO 4. Chame o administrador para cadastrar o item e os ciclos permitidos.');
    const pm=i.ciclos||[];if(!pm.includes(p.tipo))E('ITEM NÃO LIBERADO PARA ESTE CICLO: '+i.item+' não pode ir em "'+TIPOS[A.tipo][p.tipo]+'". '+(pm.length?'Ciclos permitidos: '+pm.map(k=>TIPOS[A.tipo][k]).join(', ')+'.':'Este item não está liberado para a AUTO 4.'))}}
  if(bio){if(!MOTIVOS[p.motivoBio])E('Informe o motivo do biológico.');if(!p.loteBio)E('Informe o lote do biológico.')}
  let pcd=null;
  if(vapor&&carga&&total){pcd=+p.pcd;const pp=(e.pcd||0)+1;
    if(pp>CFG.pcdMax)E('PCD VENCIDO: já foram usados '+CFG.pcdMax+' reusos. Chame um enfermeiro (nível 2) ou o administrador para cadastrar um novo PCD.');
    if(pcd!==pp)E('PCD incorreto. O próximo reuso é '+pp+'. Atualize a página e tente de novo.')}
  else if(p.pcd)E('PCD não se aplica a este ciclo.');
  const bloq=[],bd=L(e.tBowie,CFG.bd),vl=L(e.tVal,CFG.val),vz=L(e.tVaz,CFG.vaz),aud=[];
  if(!retro){
  if(vapor&&(carga||val)&&(bd==null||bd<=0))bloq.push('Bowie-Dick vencido ou não realizado');
  if(!vapor&&carga&&(vz==null||vz<=0))bloq.push('Teste de vazamento vencido ou não realizado (obrigatório a cada 24 h)');
  if(carga&&!val&&(vl==null||vl<=0))bloq.push('Validação com biológico vencida ou não realizada');}
  if(foraSeq)aud.push(['LOTE_FORA_SEQUENCIA','Administrador lançou o lote '+p.lote+' (o próximo da sequência era '+prox+')'+(+p.lote>prox?'; a numeração segue a partir do '+(+p.lote+1):'; a numeração não muda')]);
  if(retro)aud.push(['RETROATIVO','Lançamento retroativo de '+dataHora(retro)+' | lote '+p.lote+' | '+TIPOS[A.tipo][p.tipo]+(p.just?' | '+p.just:'')]);
  if(!retro&&val&&vapor&&e.cargaAposBowie)E('Já houve carga depois do último Bowie-Dick. Use outro motivo para o biológico.');
  if(bloq.length){if(!pode||!p.just)E('BLOQUEADO: '+bloq.join('; ')+(pode?'. Informe a justificativa de liberação.':'. Chame um enfermeiro para liberar.'));aud.push(['LIBERACAO',bloq.join('; ')+' | '+p.just])}
  const q=L(e.tQuente,CFG.quente);
  if(!retro&&vapor&&carga&&q!=null&&q<0){if(!p.ciente)E('CIENTE');aud.push(['SEM_PREAQUECIMENTO','Carga com máquina parada há mais de 2h30'])}
  return{its,total,pcd,carga,bio,val,eng,cont,aud};
}

async function salvar(){
  if(!$('tipo').value){msg('Escolha o tipo de ciclo.');return $('tipo').focus()}
  const rtv=$('retro')?$('retro').value:'',rt=rtv?new Date(rtv).getTime():0;
  if(rtv&&!(rt>0))return msg('Data e hora do retroativo inválidas.');
  if(rt&&!confirm('LANÇAMENTO RETROATIVO\n\nO ciclo será registrado com a data e hora '+dataHora(rt)+'.\nConfira o lote e o turno.\n\nOK = lançar\nCancelar = voltar'))return;
  if(ME.perfil==='ADMIN'){const px=(+(EST[A.id]||{}).lote||0)+1,lv=+($('lote').value||'').trim();
    if(/^\d+$/.test(($('lote').value||'').trim())&&lv!==px&&!confirm('LOTE FORA DA SEQUÊNCIA\n\nO próximo lote da '+A.nome+' é '+px+' e você vai lançar o lote '+lv+'.\n'+(lv>px?'Depois deste, a numeração segue a partir do '+(lv+1)+'.':'A numeração continua no '+px+' (não volta).')+'\nFica registrado na auditoria.\n\nOK = lançar\nCancelar = voltar'))return}
  if(!rt){const pr=PAR[A.nome];if(pr&&!confirm('Esta autoclave está registrada como PARADA ('+pr.motivo+').\n\nRegistrar o ciclo mesmo assim?'))return}
  const v=A.tipo==='VAPOR',tipo=$('tipo').value,eng=$('exe').value==='ENGENHARIA',carga=!!CARGA[tipo]&&!eng,e0=EST[A.id]||{},q=L(e0.tQuente,CFG.quente);
  let ciente=false;
  if(!rt&&v&&carga&&q!=null&&q<0){
    if(!confirm('ATENÇÃO! O equipamento está parado há mais de 2h30. Realize o ciclo de pré-aquecimento antes da carga. Sem esse ciclo, o equipamento pode abortar e todo o material pode ser perdido.\n\nOK = prosseguir mesmo assim\nCancelar = voltar'))return;ciente=true}
  const tot=itens.reduce((x,i)=>x+(+i.qtd||0),0);
  const p={mat:$('mat').value.trim(),lote:$('lote').value.trim(),tipo,executor:$('exe').value,turno:(ME.perfil==='OPERADOR'?turnoAuto():$('turno').value),pcd:($('pcd')&&carga&&tot>0)?$('pcd').value.trim():'',
    hosp:($('hosp').value||'').trim(),bio:$('bio').value,motivoBio:$('mb').value,loteBio:$('lb').value.trim(),imp:$('imp').value==='Sim',itens,ciente,just:$('just').value.trim(),retro:rt};
  const pc=(CARGA[tipo]&&!eng&&$('exe').value!=='CONTINGENCIA')?itens.filter(i=>porPeca(i)&&+i.qtd>0):[],sem=pc.filter(i=>(i.pedeRef&&!i.ref)||(i.pedeTam&&!i.tam));
  if(sem.length)return msg('Informe o número e/ou o tamanho de cada peça: '+[...new Set(sem.map(i=>i.item))].join(', ')+'.');
  const opf=(CARGA[tipo]&&!eng&&$('exe').value!=='CONTINGENCIA')?itens.filter(i=>i.opme&&+i.qtd>0&&(!i.opme.pac||!i.opme.emp||!i.opme.cir)):[];
  if(opf.length)return msg('OPME: preencha paciente, empresa e cirurgião de: '+[...new Set(opf.map(i=>i.item))].join(', ')+'.');
  if(!v&&PESO[tipo]){const ea=EST[A.id]||{};if(ea.agVence){const rest=capAg(ea)-(ea.agUso||0);
    if(rest<PESO[tipo]&&!confirm('Pelo sistema, o agente esterilizante não tem o suficiente para este ciclo: o ciclo usa '+fmtN(PESO[tipo])+' e resta '+fmtN(Math.max(0,rest))+'.\n\nSe o copo já foi trocado na máquina, clique em Cancelar e use "Registrar troca do agente" antes.\n\nSalvar mesmo assim?'))return msg('Ciclo não salvo. Registre a troca do agente e salve de novo.')}}
  msg('Salvando…','o');let r;
  try{
    await runTransaction(db,async tx=>{
      const er=doc(db,cn('estado'),A.id),es=await tx.get(er),cs=await tx.get(doc(db,'colaboradores',p.mat));
      if(!cs.exists()||cs.data().ativo===false)throw new Error('Matrícula do operador não cadastrada.');
      const e=es.exists()?es.data():{};r=validar(p,e,v);
      const cr=doc(db,cn('ciclos'),A.id+'_'+String(p.lote).padStart(6,'0'));
      if((p.retro||ME.perfil==='ADMIN')&&(await tx.get(cr)).exists())throw new Error('O lote '+p.lote+' da '+A.nome+' já está registrado no sistema. Confira o número na folha.');
      const rt=p.retro,tsx=rt?new Date(rt):serverTimestamp(),mais=k=>!rt||!e[k]||rt>e[k].toMillis();
      const n={lote:Math.max(+p.lote,e.lote||0),atualizadoEm:serverTimestamp()};
      if(r.pcd)n.pcd=r.pcd;
      if(tipo==='BOWIE'&&mais('tBowie')){n.tBowie=tsx;if(!rt)n.cargaAposBowie=false}
      if(tipo==='VACUO'&&mais('tVac'))n.tVac=tsx;
      if(tipo==='VAZAMENTO'&&!v&&mais('tVaz'))n.tVaz=tsx;
      if(r.bio&&r.val&&mais('tVal'))n.tVal=tsx;
      if(r.carga&&(!rt||!e.tBowie||rt>=e.tBowie.toMillis()))n.cargaAposBowie=true;
      if(!v&&PESO[tipo])n.agUso=(e.agUso||0)+PESO[tipo];
      if(!r.eng&&['BORRACHA','INSTR','PESADO','PRE'].includes(tipo)&&mais('tQuente'))n.tQuente=tsx;
      tx.set(er,n,{merge:true});
      tx.set(cr,{autoclave:A.nome,lote:+p.lote,tipo,executor:p.executor,turno:p.turno,matricula:p.mat,operador:cs.data().nome,
        registradoPor:ME.mat,pcd:r.pcd||null,pcdId:r.pcd?(e.pcdId||''):'',bio:r.bio?'Sim':'Não',motivoBio:r.bio?p.motivoBio:'',loteBio:r.bio?p.loteBio:'',implantavel:p.imp,agente:v?'':(e.agId||''),
        itens:r.its.map(i=>({item:i.item,setor:i.setor,qtd:+i.qtd,bio:!!i.bio,lumen:!!i.lumen,...(i.pend?{pend:true,cod:String(i.cod||'')}:{}),...(porPeca(i)?{cod:String(i.cod),...(i.pedeRef?{ref:i.ref}:{}),...(i.pedeTam?{tam:i.tam}:{})}:{}),...(i.opme?{opme:{pac:i.opme.pac,emp:i.opme.emp,cir:i.opme.cir}}:{})})),hospital:r.cont?p.hosp:'',total:r.total,liberacao:p.just||'',semPre:!!p.ciente,criadoEm:tsx,...(rt?{retro:true,registradoEm:serverTimestamp()}:{})});
    });
    for(const[a,d]of r.aud)await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:A.nome,lote:+p.lote,matricula:ME.mat,acao:a,detalhe:d});
    const sn=await getDoc(doc(db,cn('ciclos'),A.id+'_'+String(p.lote).padStart(6,'0')));
    await loadEst();itens=[];LASTOPME=null;render();if(!v)publicaAlerta();
    msg('Ciclo salvo.'+(r.pcd&&r.pcd>=CFG.pcdMax-50?' Atenção: PCD no uso '+r.pcd+' de '+CFG.pcdMax+'.'+(r.pcd>=CFG.pcdMax?' Foi o último reuso: troque o PCD antes da próxima carga.':''):''),'o');
    if(sn.exists())imprimir(sn.data(),false);
    if(p.mat!==ME.mat&&!p.retro){setAviso('Ciclo salvo. A matrícula do ciclo ('+p.mat+') era diferente da matrícula que estava logada ('+ME.mat+'); por isso o sistema saiu. Entre com a sua matrícula.');setTimeout(()=>signOut(auth),1500)}
  }catch(err){
    const t=String(err.message||err);if(t==='CIENTE')return msg('Confirme a ciência do alerta de 2h30 para salvar.');
    if(t.includes('BLOQUEADO')&&ME.perfil!=='OPERADOR')$('lib').className='card';
    if(ME.perfil!=='ADMIN'&&t.startsWith('Lote incorreto'))loadEst().then(()=>{const l=$('lote');if(l){l.value=(+(EST[A.id]||{}).lote||0)+1}}).catch(()=>{});
    msg(t.includes('permission')?'Sem permissão para salvar. Entre novamente.':t.startsWith('Lote incorreto')&&ME.perfil!=='ADMIN'?'Outro ciclo foi salvo nesta máquina enquanto você preenchia. O lote foi atualizado para o próximo: confira com o número da máquina e salve de novo.':t)}
}

async function trocarPcd(){
  if(ME.perfil==='OPERADOR')return;
  const e=EST[A.id]||{},u=e.pcd||0;
  const id=prompt('Cadastrar novo PCD na '+A.nome+'.\nUso atual do PCD: '+u+' de '+CFG.pcdMax+'.\n\nInforme o lote/identificação do NOVO PCD (como está na embalagem):');
  if(id===null)return;const idn=id.trim();if(!idn)return msg('Informe o lote/identificação do novo PCD.');
  const dup=AUTOS.find(x=>x.id!==A.id&&String((EST[x.id]||{}).pcdId||'').toLowerCase()===idn.toLowerCase());
  if(dup)return msg('Esse PCD ('+idn+') já está cadastrado na '+dup.nome+'. Cada autoclave usa o seu PCD.');
  const c=prompt('Quantos reusos esse PCD já tem?\nDigite 0 se for novo.','0');if(c===null)return;
  const n=Number(c.trim());if(!Number.isInteger(n)||n<0||n>=CFG.pcdMax)return msg('Informe um número inteiro de 0 a '+(CFG.pcdMax-1)+'.');
  if(u<CFG.pcdMax&&u>0&&!confirm('O PCD atual ainda tem '+(CFG.pcdMax-u)+' reusos. Trocar mesmo assim?'))return;
  try{
    await runTransaction(db,async tx=>{
      const er=doc(db,cn('estado'),A.id),s0=await tx.get(er),d0=s0.exists()?s0.data():{},antes=d0.pcd||0,dur=d0.pcdTrocaEm&&d0.pcdTrocaEm.toMillis?Math.round((now()-d0.pcdTrocaEm.toMillis())/864e5*10)/10:null;
      tx.set(er,{pcd:n,pcdId:idn,pcdTrocaEm:serverTimestamp(),pcdTrocaPor:ME.mat,atualizadoEm:serverTimestamp()},{merge:true});
      tx.set(doc(collection(db,cn('auditoria'))),{criadoEm:serverTimestamp(),autoclave:A.nome,matricula:ME.mat,acao:'TROCA_PCD',detalhe:'PCD anterior com '+antes+' reusos; novo PCD: '+idn+' (começa em '+n+' reusos)'});
      tx.set(doc(collection(db,cn('trocas'))),{tipo:'PCD',autoclave:A.nome,em:serverTimestamp(),por:ME.mat,pcdAnterior:d0.pcdId||'',reusosAnterior:antes,pcdNovo:idn,reusosNovo:n,duracaoDias:dur});
    });
    await loadEst();render();msg('Novo PCD cadastrado. Próximo reuso: '+(n+1)+'.','o');
  }catch(err){msg('Não foi possível trocar o PCD: '+(err.code||err.message))}
}

const cab=(t,r)=>`<div class="hd"><img class="logo" src="${LOGO}" alt="Complexo Pequeno Príncipe"><div><h1>CME · Central de Material e Esterilização</h1>${t}${r?' &nbsp; <b>REIMPRESSÃO (2ª via)</b>':''}</div></div>`;

const TURNOS=['Dia 1','Noite 1','Dia 2','Noite 2'];
// Escala: os dois grupos se alternam a cada dia, sem reiniciar na virada do mês.
// Âncora: 20/12/2026 é dia do grupo 1 (Dia 1 07h-19h, depois Noite 1 19h-07h).
const ANCORA=Date.UTC(2026,11,20)/864e5;
function turnoAuto(ms){
  const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms??now())).forEach(x=>{p[x.type]=+x.value});
  const h=p.hour,dia=Date.UTC(p.year,p.month-1,p.day)/864e5,base=h>=7?dia:dia-1;
  const g=(((base-ANCORA)%2)+2)%2===0?1:2;
  return(h>=7&&h<19?'Dia ':'Noite ')+g;
}
const fdt=ts=>{const d=ts&&ts.toDate?ts.toDate():new Date();return d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})};
const cb=(on,t)=>`<span class="op"><span class="cb">${on?'☒':'☐'}</span> ${esc(t)}</span>`;
function folha(c,reimp){
  if(c.tipo==='BOWIE'||!CARGA[c.tipo]||c.executor==='ENGENHARIA'||c.executor==='CONTINGENCIA')return folhaSimples(c,reimp);
  const au=AUTOS.find(a=>a.nome===c.autoclave)||AUTOS[0],vapor=au.tipo==='VAPOR',t=TIPOS[au.tipo],bio=c.bio==='Sim';
  const its=c.itens||[],setores={};
  its.forEach(i=>{const k=i.setor||'Sem setor';(setores[k]=setores[k]||[]).push(i)});
  const nomes=Object.keys(setores);
  const blocos=nomes.map(k=>`<div class="setor"><table><tr><th colspan="2">${esc(k)}</th></tr>${setores[k].map(i=>`<tr><td>${nomeIt(i)}</td><td style="width:11mm;text-align:center">${esc(i.qtd)}</td></tr>`).join('')}</table></div>`).join('');
  const rs=nomes.map(k=>[k,setores[k].reduce((x,i)=>x+(+i.qtd||0),0)]);let resumo='';
  for(let i=0;i<rs.length;i+=2){const a=rs[i],b=rs[i+1];resumo+=`<tr><td>${esc(a[0])}</td><td style="text-align:center;width:14mm">${a[1]}</td>${b?`<td>${esc(b[0])}</td><td style="text-align:center;width:14mm">${b[1]}</td>`:'<td></td><td></td>'}</tr>`}
  const reg=String(c.autoclave).replace(' ','_')+'_'+String(c.lote).padStart(6,'0');
  const verso=bio&&IMPCFG.versoBio?`<div class="verso"><h2>Verso: resultado do biológico</h2><table>
    <tr><td><b>Autoclave:</b> ${esc(c.autoclave)}</td><td><b>Lote do ciclo:</b> ${esc(c.lote)}</td></tr>
    <tr><td colspan="2"><b>Data/hora do registro:</b> ${fdt(c.criadoEm)}</td></tr>
    <tr><td><b>Motivo:</b> ${esc(MOTIVOS[c.motivoBio]||c.motivoBio)}</td><td><b>Lote do biológico:</b> ${esc(c.loteBio)}</td></tr></table>
    <div class="etq">Cole aqui a etiqueta da incubadora com o resultado do biológico</div>
    <div class="rod"><span>Form. CME 08 · verso</span><span>Reg.: ${esc(reg)}</span></div></div>`:'';
  return `<div class="wrap"><div class="L">
   <table><tr><td colspan="2">${cab(vapor?'Autoclave de Vapor':'Autoclave de Peróxido de Hidrogênio',reimp)}</td></tr>
   <tr><td><b>Autoclave:</b> ${esc(c.autoclave)}</td><td><b>Lote:</b> <span style="font-size:14px"><b>${esc(c.lote)}</b></span></td></tr>
   <tr><td colspan="2"><b>Data/hora do registro:</b> ${fdt(c.criadoEm)}</td></tr>
   <tr><td colspan="2"><b>Tipo de ciclo:</b><div class="tipos">${Object.keys(t).map(k=>cb(c.tipo===k,t[k])).join('')}${cb(c.executor==='ENGENHARIA','Engenharia clínica')}</div></td></tr>
   <tr><td><b>Foi utilizado biológico?</b> ${cb(bio,'Sim')} ${cb(!bio,'Não')}${bio?'<br>Motivo: '+esc(MOTIVOS[c.motivoBio]||c.motivoBio)+'<br>Lote do biológico: <b>'+esc(c.loteBio)+'</b>':''}${c.implantavel?'<br>'+cb(true,'Carga com implantável'):''}</td>
   <td><b>Turno:</b><div class="tipos">${TURNOS.map(x=>cb(c.turno===x,x)).join('')}</div>${vapor?'<br><b>Nº do reuso do PCD:</b> <span style="font-size:14px"><b>'+esc(c.pcd||'—')+'</b></span>'+(c.pcdId?' (PCD '+esc(c.pcdId)+')':''):(c.agente?'<br><b>Lote do agente esterilizante:</b> '+esc(c.agente):'')}</td></tr>
   <tr><td colspan="2"><b>Operador:</b> ${esc(c.matricula)} · ${esc(c.operador)}</td></tr></table>
   ${nomes.length?'<div class="cols" style="margin-top:2mm">'+blocos+'</div>':'<div class="box" style="font-weight:normal">Ciclo sem itens.</div>'}
   <table style="margin-top:2mm"><tr><th colspan="4">Relatório do ciclo</th></tr>
    <tr><td>Tipo de ciclo</td><td colspan="3">${esc(t[c.tipo]||c.tipo)}${c.executor==='ENGENHARIA'?' (Engenharia clínica)':''}</td></tr>
    <tr><td>Turno</td><td colspan="3">${esc(c.turno)}</td></tr>
    <tr><th colspan="4">Quantidade por setor</th></tr>${resumo}
    <tr><td colspan="3"><b>Total de itens</b></td><td style="text-align:center"><b>${esc(c.total||0)}</b></td></tr></table>
   ${c.liberacao?'<div class="box" style="font-weight:normal">Liberação de bloqueio: '+esc(c.liberacao)+'</div>':''}
   <div class="box" style="height:14mm">INTEGRADOR</div>
   <div style="display:grid;grid-template-columns:1fr 1fr"><div class="box" style="height:13mm">BIOLÓGICO +</div><div class="box" style="height:13mm;border-left:0">BIOLÓGICO −</div></div>
   <div class="box" style="height:15mm">Carimbo + Assinatura Técnico/Auxiliar:<br><span style="font-weight:normal">${esc(c.operador)} · mat. ${esc(c.matricula)}</span></div>
   <div class="box" style="height:15mm">Carimbo + Assinatura Enfermeiro:</div>
  <div class="rod"><span>Form. CME 08</span><span>Elaboração: Matheus Rocha</span><span>Aprovação: Doris Bordini</span><span>Revisão: 0 · 02/07/2026</span><span>Reg.: ${esc(reg)}</span></div>
  </div><div class="lado"><div class="imp">GRAMPEAR AQUI</div></div></div>${verso}`;
}
function folhaSimples(c,reimp){
  const reg=String(c.autoclave).replace(' ','_')+'_'+String(c.lote).padStart(6,'0');
  const au=AUTOS.find(x=>x.nome===c.autoclave)||AUTOS[0],bowie=c.tipo==='BOWIE';
  const nome=(TIPOS[au.tipo][c.tipo]||c.tipo)+(c.executor==='ENGENHARIA'?' (Engenharia clínica)':'')+(c.executor==='CONTINGENCIA'?' (Contingência'+(c.hospital?' - '+c.hospital:'')+')':'');
  return `<div class="bd"><div class="bdL"><table>
   <tr><td colspan="3">${cab(au.tipo==='VAPOR'?'Autoclave de Vapor':'Autoclave de Peróxido de Hidrogênio',reimp)}</td></tr>
   <tr><td><b>Autoclave:</b> ${esc(c.autoclave)}</td><td><b>Lote:</b> <span style="font-size:14px"><b>${esc(c.lote)}</b></span></td><td><b>Turno:</b> ${esc(c.turno)}</td></tr>
   <tr><td colspan="3"><b>Data/hora do registro:</b> ${fdt(c.criadoEm)}</td></tr>
   <tr><td colspan="3"><b>Tipo de ciclo:</b> ${esc(nome)}</td></tr>
   <tr><td colspan="3"><b>Operador:</b> ${esc(c.matricula)} · ${esc(c.operador)}</td></tr></table>
   ${bowie?'<div class="bdbox" style="margin-top:4mm">BOWIE-DICK<br>grampear aqui</div>':''}
   <div class="box" style="height:20mm;margin-top:${bowie?3:4}mm">Carimbo + Assinatura Técnico/Auxiliar:<br><span style="font-weight:normal">${esc(c.operador)} · mat. ${esc(c.matricula)}</span></div>
   <div class="box" style="height:20mm;margin-top:3mm">Carimbo + Assinatura Enfermeiro:</div>
   <div class="rod"><span>Form. CME 08</span><span>Reg.: ${esc(reg)}</span></div></div>
   <div class="fita">GRAMPEAR AQUI</div></div>`;
}
function imprimir(c,reimp){let f=$('folha');if(!f){f=document.createElement('div');f.id='folha';document.body.appendChild(f)}f.innerHTML=folha(c,reimp);f.classList.toggle('tst',TST());try{if(window.ajustaFolha)window.ajustaFolha(f)}catch(e){}setTimeout(()=>window.print(),200)}
async function reimprimir(){
  const n=($('rl').value||'').trim();if(!/^\d+$/.test(n))return msg('Informe o número do lote para reimprimir.');
  try{const sn=await getDoc(doc(db,cn('ciclos'),A.id+'_'+n.padStart(6,'0')));
    if(!sn.exists())return msg('Lote '+n+' não encontrado na '+A.nome+'.');
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:A.nome,lote:+n,matricula:ME.mat,acao:'REIMPRESSAO',detalhe:'Reimpressão do ciclo'});
    imprimir(sn.data(),true)}catch(e){msg('Não foi possível reimprimir: '+(e.code||e.message))}
}

const STATUS={APROVADO:['ok','Aprovado'],PENDENTE:['pe','Pendente'],RECUSADO:['re','Recusado']};
const stOf=c=>c.status||'APROVADO';
const CURTO={RAPIDO:'Rápido',SEMLUMEN:'Sem lúmen',COMLUMEN:'Com lúmen',FLEXIVEL:'Flexível'};
function tabsHtml(){setTimeout(()=>ligaTeste(()=>abrir()),0);return `${faixaTeste()}<div id="tabs">${AUTOS.map(a=>`<button class="${!VIEW&&a.id===A.id?'on':''}" data-a="${a.id}">${a.nome}<small>${a.tipo==='VAPOR'?'Vapor':'Peróxido de hidrogênio'}</small></button>`).join('')}${ME.perfil!=='OPERADOR'?`<button class="${VIEW==='CAD'?'on':''}" data-a="CAD">Cadastro<small>Itens e aprovações</small></button><button class="${VIEW==='IND'?'on':''}" data-a="IND">Indicadores<small>Painel e Excel</small></button>`:''}</div>`}
function bindTabs(){document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{if(b.dataset.a==='CAD'){VIEW='CAD';return renderCad()}if(b.dataset.a==='IND')return renderInd();VIEW='';A=AUTOS.find(a=>a.id===b.dataset.a);itens=[];render()})}
function formItem(adm){return `<div class="g"><div><label for="ic">Nº / código (vazio = próximo número)</label><input id="ic" placeholder="automático"></div><div><label for="in">Descrição</label><input id="in"></div><div><label for="is">Setor</label>${SETORES.length?`<select id="is"><option value="">Selecione…</option>${SETORES.map(x=>`<option>${esc(x)}</option>`).join('')}</select>`:`<input id="is">`}</div><div><label for="iv">Valor unitário em R$ (opcional)</label><input id="iv" inputmode="decimal" placeholder="0,00"></div><div><label for="ib">Exige biológico?</label><select id="ib"><option>Não</option><option>Sim</option></select></div><div><label for="il">Tem lúmen?</label><select id="il"><option>Não</option><option>Sim</option></select></div><div><label for="iemb">Embalagem padrão (vai para a etiqueta)</label><select id="iemb">${embOpts('')}</select></div><div><label for="iopme">Material de OPME?</label><select id="iopme"><option>Não</option><option>Sim</option></select></div><div><label for="iref">Ao lançar, o técnico informa</label><select id="iref">${Object.keys(IDENT).map(k=>`<option value="${k}">${IDENT[k]}</option>`).join('')}</select></div><div><label for="nde">Números das peças: de</label><input id="nde" inputmode="numeric" autocomplete="off" placeholder="ex.: 0"></div><div><label for="nate">até</label><input id="nate" inputmode="numeric" autocomplete="off" placeholder="ex.: 20"></div><div><label for="itam">Tamanhos que existem (opcional, separe com ;)</label><input id="itam" maxlength="200" autocomplete="off" placeholder="ex.: 3,0; 3,5; 4,0"></div></div><div style="margin-top:8px"><label for="iobs">Observação (aparece para o técnico ao lançar o item)</label><input id="iobs" maxlength="200" autocomplete="off"></div><div style="margin-top:8px"><label>Ciclos da AUTO 4 em que este item pode ir (você decide; deixe tudo desmarcado se ele não vai na AUTO 4)</label>${CICLOS4.map(c=>`<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 0 0"><input type="checkbox" class="ck4" value="${c[0]}"> ${c[1]}</label>`).join('')}</div><button class="btn" id="addi" style="margin-top:8px">${adm?'Cadastrar item':'Enviar solicitação'}</button><div id="msg2" style="margin-top:8px"></div>`}
async function renderCad(){
  VIEW='CAD';const adm=ME.perfil!=='OPERADOR';
  try{CADS=(await getDocs(collection(db,'catalogo'))).docs.map(d=>({codigo:d.id,...d.data()}))}catch(e){CADS=[]}
  CATP=CADS.filter(c=>c.status==='PENDENTE');
  CADS.sort((a,b)=>(stOf(a)==='PENDENTE'?0:1)-(stOf(b)==='PENDENTE'?0:1)||String(a.item).localeCompare(String(b.item),'pt-BR'));
  const np=CADS.filter(c=>stOf(c)==='PENDENTE').length;
  root.innerHTML=`${tabsHtml()}
  <div class="card"><h2>Itens cadastrados</h2>
   ${adm&&np?`<div class="aviso" style="display:block">Há ${np} solicitação(ões) de cadastro aguardando aprovação.</div>`:''}
   <div class="g"><div><label for="fm">Mostrar</label><select id="fm"><option value="ULT">Últimos 5 cadastrados</option><option value="TODOS">Todos</option></select></div><div><label for="fs">Status</label><select id="fs"><option value="TODOS">Todos</option>${Object.keys(STATUS).map(k=>`<option value="${k}">${STATUS[k][1]}</option>`).join('')}</select></div>
   <div><label for="fb">Buscar (código, item ou setor)</label><input id="fb" autocomplete="off"></div></div>
   <div id="a_delbar" style="margin-top:8px"></div><div class="tw"><table id="tcad"></table></div><div id="mais" style="margin-top:6px"></div><div id="msgc" style="margin-top:8px"></div></div>
  <div class="card" id="fcad"><h2>Cadastrar item</h2><p style="margin:0 0 8px;color:var(--mut)">Deixe o código vazio para o sistema dar o próximo número. Os técnicos também solicitam itens na tela do ciclo: eles aparecem aqui como <b>Pendente</b> para você revisar, ajustar e aprovar.</p>${formItem(adm)}</div>
  <div class="card"><h2>Planilha: cadastrar vários itens ou exportar o cadastro</h2><p class="mut" style="margin:0 0 8px">1) Baixe o modelo em Excel. 2) Preencha uma linha por item (a aba "Listas" do modelo mostra os setores e os ciclos da AUTO 4). 3) Envie o arquivo: o sistema mostra um resumo e só importa depois que você confirmar. Linha com o mesmo código de um item existente atualiza esse item.</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn sec" id="a_exp" type="button">Exportar cadastro (Excel)</button><button class="btn sec" id="a_mod" type="button">Baixar modelo</button><input type="file" id="a_arq" accept=".xlsx,.xls,.csv" style="max-width:340px"></div><div id="a_imp" style="margin-top:8px;white-space:pre-line"></div></div>`;
  bindTabs();$('fs').value=FS;$('fb').value=FB;tabela();
  $('fm').value=MOSTRA;$('fm').onchange=()=>{MOSTRA=$('fm').value;tabela()};
  $('fs').onchange=()=>{FS=$('fs').value;tabela()};$('fb').oninput=()=>{FB=$('fb').value;tabela()};
  $('addi').onclick=addCat;$('a_mod').onclick=baixaModelo;$('a_exp').onclick=exportaCad;$('a_arq').onchange=lePlanilha;
  $('nde').oninput=$('nate').oninput=()=>{if(($('nde').value.trim()||$('nate').value.trim())&&!/NUM|AMBOS/.test($('iref').value))$('iref').value=$('iref').value==='TAM'?'AMBOS':'NUM'};
  $('itam').oninput=()=>{if($('itam').value.trim()&&!/TAM|AMBOS/.test($('iref').value))$('iref').value=$('iref').value==='NUM'?'AMBOS':'TAM'};
  $('il').onchange=()=>{const l=$('il').value==='Sim';document.querySelectorAll('.ck4').forEach(k=>{k.checked=l?k.value==='COMLUMEN':true})};
  $('tcad').onchange=ev=>{const k=ev.target;if(k.id==='a_sall'){LVIS.forEach(c=>k.checked?SEL.add(c):SEL.delete(c));tabela();return}if(k.classList.contains('a_sel')){k.checked?SEL.add(k.dataset.c):SEL.delete(k.dataset.c);barraSel()}};
  $('a_delbar').onclick=ev=>{const b=ev.target.closest('button[data-sel]');if(!b)return;if(b.dataset.sel==='apaga')apagaItens([...SEL]);else{SEL.clear();tabela()}};
  $('tcad').onclick=ev=>{const b=ev.target.closest('button[data-ac]');if(!b)return;const c=b.dataset.c;
    if(b.dataset.ac==='del')return apagaItens([c]);
    if(b.dataset.ac==='ok')decidir(c,'APROVADO');else if(b.dataset.ac==='no')decidir(c,'RECUSADO');else editar(c)};
}
const dtCad=c=>Math.max(tm(c.decididoEm),tm(c.solicitadoEm),tm(c.criadoEm));
function tabela(){
  const q=FB.trim().toLowerCase(),adm=ME.perfil!=='OPERADOR';
  let l=CADS.filter(c=>(FS==='TODOS'||stOf(c)===FS)&&(!q||[c.codigo,c.item,c.setor].some(v=>String(v||'').toLowerCase().includes(q))));
  // Sem busca e sem filtro de status: mostra só os 5 últimos cadastrados (a escolha "Todos" mostra tudo)
  const totF=l.length,cortou=MOSTRA==='ULT'&&!q&&FS==='TODOS'&&totF>5;
  if(cortou)l=l.slice().sort((x,y)=>dtCad(y)-dtCad(x)).slice(0,5);
  LVIS=l.map(c=>c.codigo);
  $('tcad').innerHTML=l.length?'<tr><th><input type="checkbox" id="a_sall" title="Selecionar todos da lista" aria-label="Selecionar todos da lista" style="width:auto;min-height:0;margin:0"></th><th>Código</th><th>Item</th><th>Setor</th><th>Biológico</th><th>Lúmen</th><th>Valor</th><th>Ciclos AUTO 4</th><th>Status</th>'+(adm?'<th></th>':'')+'</tr>'+l.map(c=>{
    const st=stOf(c),sd=STATUS[st];
    let o='';if(c.solicitadoPor)o+='Solicitado por '+esc(c.solicitadoPor)+(dtc(c.solicitadoEm)?' em '+dtc(c.solicitadoEm):'');
    if(c.decididoPor)o+=(o?'<br>':'')+(st==='RECUSADO'?'Recusado':(c.solicitadoPor?'Solicitação aprovada':'Cadastrado'))+' por '+esc(c.decididoPor)+(dtc(c.decididoEm)?' em '+dtc(c.decididoEm):'');
    if(st==='RECUSADO'&&c.motivoRecusa)o+='<br>Motivo: '+esc(c.motivoRecusa);
    const bt=adm?(st==='PENDENTE'?`<button class="btn mini" data-ac="ok" data-c="${esc(c.codigo)}">Aprovar</button><button class="btn mini sec" data-ac="no" data-c="${esc(c.codigo)}">Recusar</button><button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Revisar</button>`:`<button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Editar</button>`):'';
    return `<tr><td><input type="checkbox" class="a_sel" data-c="${esc(c.codigo)}" aria-label="Selecionar ${esc(c.item)}" ${SEL.has(c.codigo)?'checked':''} style="width:auto;min-height:0;margin:0"></td><td>${esc(c.codigo)}</td><td>${esc(c.item)}${infoCad(c)?'<span class="sub">'+esc(infoCad(c))+'</span>':''}</td><td>${esc(c.setor)}</td><td>${c.bio?'Sim':'Não'}</td><td>${c.lumen?'Sim':'Não'}</td><td>${c.valor!=null?'R$ '+Number(c.valor).toFixed(2).replace('.',','):'—'}</td><td>${(c.ciclos||[]).map(k=>CURTO[k]||k).join(', ')||'—'}</td><td><span class="st ${sd[0]}">${sd[1]}</span>${o?`<span class="sub">${o}</span>`:''}</td>${adm?`<td>${bt}<button class="btn mini sec" data-ac="del" data-c="${esc(c.codigo)}" style="color:var(--er);border-color:var(--er)">Apagar</button></td>`:''}</tr>`}).join(''):'<tr><td>Nenhum item encontrado.</td></tr>';
;{const mi=$('mais');if(mi)mi.innerHTML=cortou?`<span class="mut">Mostrando os 5 últimos cadastrados de ${totF} itens. Para ver todos, escolha <b>Mostrar: Todos</b> ou busque pelo nome.</span> <button class="btn mini sec" type="button" id="vtodos">Ver todos</button>`:'';if($('vtodos'))$('vtodos').onclick=()=>{MOSTRA='TODOS';$('fm').value='TODOS';tabela()}};barraSel()}
function editar(cod){
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  $('ic').value=c.codigo;$('in').value=c.item||'';
  if($('is').tagName==='SELECT'&&c.setor&&![...$('is').options].some(o=>o.value===c.setor)){const o=document.createElement('option');o.textContent=c.setor;$('is').appendChild(o)}
  $('is').value=c.setor||'';$('iv').value=c.valor!=null?String(c.valor).replace('.',','):'';$('ib').value=c.bio?'Sim':'Não';$('il').value=c.lumen?'Sim':'Não';
  document.querySelectorAll('.ck4').forEach(k=>{k.checked=(c.ciclos||[]).includes(k.value)});
  $('iemb').innerHTML=embOpts(c.emb||'');$('iemb').value=c.emb||'';$('iopme').value=c.opme?'Sim':'Não';$('iref').value=identOf(c);$('itam').value=(c.tamanhos||[]).join('; ');$('nde').value=temFaixa(c)?c.numDe:'';$('nate').value=temFaixa(c)?c.numAte:'';$('iobs').value=c.obs||'';
  $('msg2').textContent=stOf(c)==='PENDENTE'?'Revise os dados e clique em "Cadastrar item" para aprovar com os ajustes.':'Altere o que precisar e clique em "Cadastrar item".';
  $('fcad').scrollIntoView({behavior:'smooth'});
}
async function addCat(){if(bloqTeste())return;
  const adm=ME.perfil!=='OPERADOR',x=$('msg2'),i=padNome($('in').value),s=$('is').value.trim();if(i)$('in').value=i;let c=$('ic').value.trim();
  if(!i)return x.textContent='Informe a descrição do item.';
  if(!s)return x.textContent='Escolha o setor.';
  if(c&&c.includes('/'))return x.textContent='O código não pode ter "/".';
  const idt=$('iref').value,pedeRef=/NUM|AMBOS/.test(idt),pedeTam=/TAM|AMBOS/.test(idt),tamanhos=pedeTam?tamLista($('itam').value):[],da=$('nde').value.trim(),ate=$('nate').value.trim(),obs=$('iobs').value.trim().replace(/\s+/g,' ').slice(0,200);let numDe=null,numAte=null;
  if(da||ate){if(!/^\d+$/.test(da)||!/^\d+$/.test(ate)||+da>+ate)return x.textContent='Números das peças: preencha "de" e "até" com números inteiros (ex.: de 0 até 20), ou deixe os dois vazios.';if(!pedeRef)return x.textContent='Para usar a faixa de números, escolha "Nº da peça" ou "Nº da peça e tamanho".';numDe=+da;numAte=+ate}
  const ex=CADS.find(y=>y.codigo===c);
    const vl=parseFloat(String($('iv').value).replace(/\./g,'').replace(',','.')),d={item:i,setor:s,valor:isNaN(vl)?null:vl,bio:$('ib').value==='Sim',lumen:$('il').value==='Sim',ciclos:[...document.querySelectorAll('.ck4:checked')].map(k=>k.value),opme:$('iopme').value==='Sim',emb:$('iemb').value,obs,pedeRef,pedeTam,tamanhos,numDe,numAte};
  try{
    const full={...d,status:'APROVADO',ativo:true,decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:''};
    if(!c)c=String(await criaComNumero(full));else{await setDoc(doc(db,'catalogo',c),full,{merge:true});bumpCat()}
    {const n={codigo:c,...d},k=CAT.findIndex(y=>y.codigo===c);if(k>=0)CAT[k]=n;else CAT.push(n);CATP=CATP.filter(y=>y.codigo!==c)}
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:adm?'CADASTRO_ITEM':'SOLICITACAO_ITEM',detalhe:c+' · '+i});
    const m='Item nº '+c+' cadastrado e aprovado.'+(d.ciclos.length?' Liberado na AUTO 4 para: '+d.ciclos.map(k=>TIPOS.PEROXIDO[k]).join(', ')+'.':' Não liberado para a AUTO 4.');
    await renderCad();$('msg2').textContent=m;
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}
}
async function decidir(cod,st){if(bloqTeste())return;
  if(ME.perfil==='OPERADOR')return;let mot='';
  if(st==='RECUSADO'){const r=prompt('Motivo da recusa (opcional):');if(r===null)return;mot=r.trim()}
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  try{
    await setDoc(doc(db,'catalogo',cod),{status:st,ativo:st==='APROVADO',decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:mot},{merge:true});bumpCat();
    if(st==='APROVADO'){const n={codigo:cod,item:c.item,setor:c.setor,valor:c.valor,bio:c.bio,lumen:c.lumen,ciclos:c.ciclos,opme:!!c.opme,obs:c.obs||'',pedeRef:!!c.pedeRef,pedeTam:!!c.pedeTam,tamanhos:tamLista(c.tamanhos),numDe:temFaixa(c)?c.numDe:null,numAte:temFaixa(c)?c.numAte:null},k=CAT.findIndex(y=>y.codigo===cod);if(k>=0)CAT[k]=n;else CAT.push(n)}
    CATP=CATP.filter(y=>y.codigo!==cod);
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:st==='APROVADO'?'APROVACAO_ITEM':'RECUSA_ITEM',detalhe:cod+' · '+c.item+(mot?' | '+mot:'')});
    await renderCad();$('msgc').textContent=st==='APROVADO'?'Solicitação aprovada.':'Solicitação recusada.';
  }catch(e){$('msgc').textContent='Erro: '+(e.code||e.message)}
}

// ===== Apagar itens do cadastro (um ou vários) — só enfermeiro (nível 2) e administrador =====
let SEL=new Set(),LVIS=[];
function barraSel(){
  const b=$('a_delbar');if(!b)return;[...SEL].forEach(c=>{if(!CADS.some(y=>y.codigo===c))SEL.delete(c)});
  const all=$('a_sall');if(all)all.checked=LVIS.length>0&&LVIS.every(c=>SEL.has(c));
  b.innerHTML=SEL.size?`<div class="aviso" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0"><span>${SEL.size} item(ns) selecionado(s)</span><button class="btn mini" data-sel="apaga" type="button" style="background:#b3261e">Apagar selecionados</button><button class="btn mini sec" data-sel="limpa" type="button">Limpar seleção</button></div>`:''}
async function apagaItens(cods){if(bloqTeste())return;
  if(ME.perfil==='OPERADOR')return;
  const l=cods.map(c=>CADS.find(y=>y.codigo===c)).filter(Boolean),x=$('msgc');if(!l.length)return;
  const nomes=l.slice(0,15).map(c=>'nº '+c.codigo+' · '+c.item).join('\n')+(l.length>15?'\n… e mais '+(l.length-15):'');
  if(!confirm('APAGAR '+l.length+' item(ns) do cadastro?\n\n'+nomes+'\n\nO item some da lista e não pode mais ser lançado. Os ciclos que já usaram o item continuam no histórico com o nome dele. Não dá para desfazer.'))return;
  let ok=0;const er=[];
  for(const[j,c]of l.entries()){x.textContent='Apagando '+(j+1)+' de '+l.length+'…';
    try{await deleteDoc(doc(db,'catalogo',c.codigo));SEL.delete(c.codigo);ok++}catch(e){er.push(c.codigo+' ('+(e.code||e.message)+')')}}
  try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'ITEM_APAGADO',detalhe:l.map(c=>c.codigo+' · '+c.item).join('; ').slice(0,900)})}catch(e){}
  await bumpCat();try{await sincCat(true)}catch(e){}
  await renderCad();$('msgc').textContent=ok+' item(ns) apagado(s).'+(er.length?' Não consegui apagar: '+er.join(', ')+'.':'')}
// ===== Exportar o cadastro de itens (Excel) — mesmo formato do modelo de importação + situação =====
const IDLBL={'':'Nada',NUM:'Nº',TAM:'Tamanho',AMBOS:'Nº e tamanho'};
async function exportaCad(){
  const x=$('a_imp');x.textContent='Gerando o arquivo…';
  try{
    const l=(await getDocs(collection(db,'catalogo'))).docs.map(d=>({codigo:d.id,...d.data()})).sort((a,b)=>String(a.item).localeCompare(String(b.item),'pt-BR'));
    const sn=v=>v?'Sim':'Não',cic=c=>(c.ciclos||[]).map(k=>(CICLOS4.find(z=>z[0]===k)||[k,k])[1]).join('; ');
    const rows=[[...COLS,'Situação','Solicitado por','Cadastrado/decidido por']];
    l.forEach(c=>rows.push([c.codigo,c.item||'',c.setor||'',typeof c.valor==='number'?c.valor:'',sn(c.bio),sn(c.lumen),sn(c.opme),cic(c),c.obs||'',IDLBL[identOf(c)],temFaixa(c)?c.numDe+'-'+c.numAte:'',(c.tamanhos||[]).join('; '),c.emb||'',(STATUS[stOf(c)]||[0,stOf(c)])[1],c.solicitadoPor||'',c.decididoPor||'']));
    const X=await import(XLSXURL),wb=X.utils.book_new();
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),'Itens');
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['Setores'],...SETORES.map(v=>[v]),[],['Embalagens'],...EMBS.map(v=>[v]),[],['Empresas de OPME'],...EMPRESAS.map(v=>[v]),[],['Ciclos da AUTO 4'],...CICLOS4.map(c=>[c[1]])]),'Listas');
    X.writeFile(wb,'Cadastro itens autoclaves '+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-')+'.xlsx');
    try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'EXPORTACAO_CADASTRO',detalhe:l.length+' item(ns)'})}catch(e){}
    x.textContent='Cadastro exportado: '+l.length+' item(ns). O arquivo pode ser enviado de volta pelo botão de importar (as colunas extras são ignoradas).';
  }catch(e){x.textContent='Não consegui exportar: '+(e.message||e)}}
// ===== Cadastro de vários itens por planilha (Excel) =====
const COLS=['Código (opcional)','Descrição','Setor','Valor unitário R$ (opcional)','Exige biológico (Sim/Não)','Tem lúmen (Sim/Não)','OPME (Sim/Não)','Ciclos da AUTO 4 (separe com ;)','Observação','Informar ao lançar (Nada / Nº / Tamanho / Nº e tamanho)','Números das peças (ex.: 0-20)','Tamanhos (separe com ;)','Embalagem padrão (vazio = não padronizada)'];
let IMP=[];
async function baixaModelo(){
  try{const X=await import(XLSXURL),wb=X.utils.book_new(),st=SETORES[0]||'Centro Cirúrgico';
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([COLS,['','Fibra laser',st,'','Não','Sim','Não','Ciclo com lúmen','Conferir a ponta','Nº','1-10','',EMBS[0]||''],['','Caixa de instrumental',st,'350,00','Não','Não','Não','','','Nada','','',EMBS[3]||EMBS[0]||''],['','Placa de OPME',st,'','Sim','Não','Sim','','','Nº e tamanho','0-20','3,0; 3,5; 4,0','']]),'Itens');
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['Ciclos da AUTO 4'],...CICLOS4.map(c=>[c[1]]),[],['Setores'],...SETORES.map(x=>[x]),[],['Embalagens'],...EMBS.map(x=>[x])]),'Listas');
    X.writeFile(wb,'Modelo itens autoclaves.xlsx')}
  catch(e){$('a_imp').textContent='Não consegui gerar o modelo: '+(e.message||e)}}
async function lePlanilha(){
  const f=$('a_arq').files[0],x=$('a_imp');if(!f)return;x.textContent='Lendo o arquivo…';IMP=[];
  try{
    const X=await import(XLSXURL),wb=X.read(await f.arrayBuffer()),rows=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
    const cab=(rows[0]||[]).map(h=>norm(h)),col=k=>cab.findIndex(h=>h.startsWith(k));
    const ci={cod:col('codigo'),item:col('descricao'),setor:col('setor'),valor:col('valor'),bio:col('exige bio'),lumen:col('tem lumen'),opme:col('opme'),cic:col('ciclos'),obs:col('observacao'),ref:col('informar')>=0?col('informar'):col('pede'),tam:col('tamanhos'),fx:col('numeros'),emb:col('embalagem')};
    if(ci.item<0)return x.textContent='Não encontrei a coluna "Descrição" na primeira linha. Use o modelo.';
    const erros=[],vistos=new Set();
    rows.slice(1).forEach((r,j)=>{
      const g=k=>ci[k]<0?'':String(r[ci[k]]??'').trim(),lin=j+2,item=padNome(g('item')),setor=padNome(g('setor')),cod=g('cod').replace(/\s+/g,'');
      if(!item&&!setor&&!cod)return;
      const e=[];if(!item)e.push('sem descrição');if(!setor)e.push('sem setor');
      const cic=[];g('cic').split(/[;\n]/).map(v=>v.trim()).filter(Boolean).forEach(v=>{const m=CICLOS4.find(c=>norm(c[1])===norm(v)||norm(CURTO[c[0]])===norm(v)||norm(c[0])===norm(v));if(m){if(!cic.includes(m[0]))cic.push(m[0])}else e.push('ciclo da AUTO 4 "'+v+'" não existe')});
      const vs=g('valor');let valor=null;if(vs){valor=parseFloat(vs.replace(/R\$|\s/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.'));if(isNaN(valor)){e.push('valor inválido');valor=null}}
      const id=leIdent(g('ref')),pedeRef=!!id&&/NUM|AMBOS/.test(id),pedeTam=!!id&&/TAM|AMBOS/.test(id),tamanhos=pedeTam?tamLista(g('tam')):[],fx=leFaixa(g('fx'));
      if(id===null)e.push('coluna "Informar ao lançar" com valor desconhecido: '+g('ref'));
      if(fx===false)e.push('números das peças inválidos (use ex.: 0-20)');else if(fx&&!pedeRef)e.push('números das peças exigem "Nº" ou "Nº e tamanho"');
      let emb=g('emb');if(emb){const m=EMBS.find(v=>norm(v)===norm(emb));if(m)emb=m;else e.push('embalagem "'+emb+'" não está na lista dos Ajustes das Etiquetas')}
      if(cod&&cod.includes('/'))e.push('código com "/"');
      const k=cod||'#'+norm(item);if(vistos.has(k))e.push('repetido na planilha');vistos.add(k);
      if(e.length)return erros.push('Linha '+lin+' ('+(item||'?')+'): '+e.join(', '));
      const ex=cod?CADS.find(c=>c.codigo===cod):null,dup=!cod?CADS.find(c=>norm(c.item)===norm(item)&&stOf(c)!=='RECUSADO'):null;
      IMP.push({lin,cod,item,setor,valor,bio:simNao(g('bio')),lumen:simNao(g('lumen')),opme:simNao(g('opme')),ciclos:cic,obs:g('obs').replace(/\s+/g,' ').slice(0,200),pedeRef,pedeTam,tamanhos,numDe:fx?fx[0]:null,numAte:fx?fx[1]:null,emb,embCol:ci.emb>=0,acao:ex?'ATUALIZA':dup?'PULA':'NOVO',dup})});
    const nv=IMP.filter(i=>i.acao==='NOVO').length,at=IMP.filter(i=>i.acao==='ATUALIZA').length,pl=IMP.filter(i=>i.acao==='PULA');
    const fora=[...new Set(IMP.filter(i=>i.acao!=='PULA').map(i=>i.setor).filter(v=>SETORES.length&&!SETORES.some(y=>norm(y)===norm(v))))];
    let t='Arquivo: '+f.name+'\nItens novos: '+nv+'\nItens que serão atualizados (mesmo código): '+at;
    if(pl.length)t+='\nJá existem com a mesma descrição (não serão importados): '+pl.length+'\n  '+pl.map(i=>i.item+' (nº '+i.dup.codigo+')').join('\n  ');
    if(fora.length)t+='\nSetores que não estão na lista (serão aceitos como estão): '+fora.join(', ');
    if(erros.length)t+='\n\nLinhas com erro (não serão importadas; corrija e envie de novo):\n  '+erros.join('\n  ');
    x.innerHTML=esc(t)+(nv+at?`<br><button class="btn" id="a_impok" type="button" style="margin-top:8px">Importar ${nv+at} item(ns)</button>`:'');
    if($('a_impok'))$('a_impok').onclick=importa;
  }catch(e){x.textContent='Não consegui ler o arquivo: '+(e.message||e)}}
async function importa(){if(bloqTeste())return;
  const l=IMP.filter(i=>i.acao!=='PULA'),x=$('a_imp');if(!l.length||!confirm('Importar '+l.length+' item(ns) já aprovados?'))return;
  let ok=0;const er=[];
  for(const[j,i]of l.entries()){x.textContent='Importando '+(j+1)+' de '+l.length+'…';
    const d={item:i.item,setor:i.setor,valor:i.valor,bio:i.bio,lumen:i.lumen,opme:i.opme,ciclos:i.ciclos,obs:i.obs,pedeRef:i.pedeRef,pedeTam:i.pedeTam,tamanhos:i.tamanhos,numDe:i.numDe,numAte:i.numAte,...(i.embCol||!i.cod?{emb:i.emb||''}:{}),status:'APROVADO',ativo:true,decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:''};
    try{if(i.cod){await setDoc(doc(db,'catalogo',i.cod),d,{merge:true});bumpCat()}else{const n=await criaComNumero(d);CADS.push({codigo:String(n),...d})}ok++}
    catch(e){er.push('Linha '+i.lin+' ('+i.item+'): '+(e.code||e.message))}}
  try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'IMPORTACAO_ITENS',detalhe:ok+' item(ns) pela planilha'})}catch(e){}
  IMP=[];await sincCat(true);await renderCad();$('a_imp').textContent='Importados: '+ok+' item(ns).'+(er.length?'\nNão importados:\n'+er.join('\n'):'')}

// ===== Indicadores =====
const ATIPOS={...TIPOS.VAPOR,...TIPOS.PEROXIDO};
function periodo(){
  const hoje=civil(now()),t=new Date(hoje*864e5),Y=t.getUTCFullYear(),M=t.getUTCMonth();
  if(IND.per==='HOJE')return[sp(hoje),sp(hoje+1)];
  if(IND.per==='7D')return[sp(hoje-6),sp(hoje+1)];
  if(IND.per==='MES')return[sp(Date.UTC(Y,M,1)/864e5),sp(hoje+1)];
  if(IND.per==='MESANT')return[sp(Date.UTC(Y,M-1,1)/864e5),sp(Date.UTC(Y,M,1)/864e5)];
  return[sp(Date.parse(IND.de)/864e5),sp(Date.parse(IND.ate)/864e5+1)];
}
const resItem=i=>{if(!i.pend)return{setor:i.setor||'Sem setor',item:i.item,ok:true};const c=(IND.cat||{})[i.cod];
  if(c&&c.status==='APROVADO'&&c.ativo!==false)return{setor:c.setor||'Sem setor',item:c.item||i.item,ok:true};return{setor:'Aguardando aprovação',item:i.item,ok:false}};
function calc(rows,ini,fim){
  const dias=Math.max(1,Math.round((fim-ini)/864e5)),R={dias,n:rows.length};
  const cg=r=>!!CARGA[r.tipo]&&r.executor!=='ENGENHARIA',tot=r=>+r.total||0;
  R.cargas=rows.filter(cg);R.itens=R.cargas.reduce((s,r)=>s+tot(r),0);
  R.porAuto=AUTOS.map(a=>{const x=rows.filter(r=>r.autoclave===a.nome),c=x.filter(cg);return{nome:a.nome,ciclos:x.length,cargas:c.length,itens:c.reduce((s,r)=>s+tot(r),0)}});
  R.porTurno=TURNOS.map(t=>[t,rows.filter(r=>r.turno===t).length]);
  R.itensTurno=TURNOS.map(t=>[t,R.cargas.filter(r=>r.turno===t).reduce((s,r)=>s+tot(r),0)]);
  {const ss={};R.cargas.forEach(r=>(r.itens||[]).forEach(i=>{const k=resItem(i).setor;ss[k]=(ss[k]||0)+(+i.qtd||0)}));R.itensSetor=Object.entries(ss).sort((a,b)=>b[1]-a[1])}
  const tp={};rows.forEach(r=>{const k=(ATIPOS[r.tipo]||r.tipo)+(r.executor==='ENGENHARIA'?' (Engenharia)':'');tp[k]=(tp[k]||0)+1});
  R.porTipo=Object.entries(tp).sort((a,b)=>b[1]-a[1]);
  const sr={};rows.forEach(r=>{const d=civil(r.ms),k=dias>31?(new Date(d*864e5).getUTCFullYear()*12+new Date(d*864e5).getUTCMonth()):d;sr[k]=(sr[k]||0)+1});
  R.serie=Object.keys(sr).map(Number).sort((a,b)=>a-b).map(k=>[dias>31?String(k%12+1).padStart(2,'0')+'/'+Math.floor(k/12):lblDia(k),sr[k]]);
  const it={};R.pendItens=0;R.cargas.forEach(r=>(r.itens||[]).forEach(i=>{const z=resItem(i);if(!z.ok){R.pendItens+=(+i.qtd||0);return}it[z.item]=(it[z.item]||0)+(+i.qtd||0)}));
  R.top=Object.entries(it).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const dc=rs=>new Set(rs.map(r=>civil(r.ms))).size;
  R.conf=AUTOS.map(a=>{const x=rows.filter(r=>r.autoclave===a.nome),v=a.tipo==='VAPOR',bd=x.filter(r=>r.tipo==='BOWIE'),vl=x.filter(r=>r.bio==='Sim'&&r.motivoBio==='VALIDACAO'),vc=x.filter(r=>r.tipo==='VACUO');
    return{nome:a.nome,vapor:v,bowie:bd.length,diasBowie:dc(bd),val:vl.length,diasVal:dc(vl),vacuo:vc.length,diasVac:dc(vc),pre:x.filter(r=>r.tipo==='PRE').length}});
  R.lib=rows.filter(r=>r.liberacao);R.semPre=rows.filter(r=>r.semPre).length;R.eng=rows.filter(r=>r.executor==='ENGENHARIA').length;R.semMat=rows.length-R.cargas.length;
  const bio=rows.filter(r=>r.bio==='Sim'),cb=R.cargas.filter(r=>r.bio==='Sim').length;
  R.bio={n:bio.length,pct:R.cargas.length?Math.round(100*cb/R.cargas.length):0,
    porMotivo:Object.keys(MOTIVOS).map(k=>[MOTIVOS[k],bio.filter(r=>r.motivoBio===k).length]),
    porAuto:AUTOS.map(a=>[a.nome,bio.filter(r=>r.autoclave===a.nome).length]),porTurno:TURNOS.map(t=>[t,bio.filter(r=>r.turno===t).length]),
    imp:R.cargas.filter(r=>r.implantavel===true||r.implantavel==='Sim').length,exigem:R.cargas.filter(r=>(r.itens||[]).some(i=>i.bio)).length};
  R.ins=AUTOS.map(a=>{const x=rows.filter(r=>r.autoclave===a.nome);
    if(a.tipo==='VAPOR'){const c=x.filter(r=>r.pcd);return{nome:a.nome,vapor:true,usos:c.length,lotes:[...new Set(c.map(r=>r.pcdId).filter(Boolean))]}}
    return{nome:a.nome,vapor:false,usos:x.filter(cg).length,lotes:[...new Set(x.map(r=>r.agente).filter(Boolean))]}});
  return R;
}
const pc=(a,b)=>b?Math.round(100*a/b)+'%':'—';
const kp=(t,v)=>`<div class="kpi"><b>${t}</b><span>${v}</span></div>`;
const bars=l=>{const mx=Math.max(1,...l.map(x=>x[1]));return l.length?l.map(x=>`<div class="bar"><em>${esc(x[0])}</em><i style="width:${Math.max(2,Math.round(240*x[1]/mx))}px"></i><b>${x[1]}</b></div>`).join(''):'<p class="mut">Sem dados no período.</p>'};
const tb=(h,rs)=>`<div class="tw"><table><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr>${rs.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;
function indHtml(R){
  const D=R.dias,cf=R.conf.map(a=>[a.nome,a.vapor?`${a.diasBowie}/${D} dias (${pc(a.diasBowie,D)}) · ${a.bowie} ciclo(s)`:'—',`${a.diasVal}/${D} dias (${pc(a.diasVal,D)}) · ${a.val} biológico(s)`,a.vapor?`${a.vacuo} teste(s) em ${a.diasVac}/${D} dias`:'—',a.vapor?a.pre:'—']);
  const e4=EST.AUTO_4||{};
  return `<div class="kpis">${kp('Ciclos',R.n)}${kp('Cargas com material',R.cargas.length)}${kp('Itens processados',R.itens)}${kp('Biológicos',R.bio.n)}${kp('Liberações de bloqueio',R.lib.length)}${kp('Ciclos abortados',IND.X.ab.conf)}${kp('Máquina parada',fmtH(IND.X.pa.total))}</div>
  <div class="card"><h2>Produção</h2><h3>Por autoclave</h3>${tb(['Autoclave','Ciclos','Cargas com material','Itens'],R.porAuto.map(a=>[a.nome,a.ciclos,a.cargas,a.itens]))}
   <h3>${D>31?'Ciclos por mês':'Ciclos por dia'}</h3>${bars(R.serie)}<h3>Itens produzidos por turno</h3>${bars(R.itensTurno)}<h3>Itens produzidos por setor</h3>${bars(R.itensSetor)}${R.pendItens?`<p class="mut">${R.pendItens} item(ns) lançado(s) ainda sem cadastro aprovado aparecem em "Aguardando aprovação". Depois que o enfermeiro aprovar, entram no setor correto e em "Itens mais processados".</p>`:''}<h3>Ciclos por turno</h3>${bars(R.porTurno)}<h3>Ciclos por tipo</h3>${bars(R.porTipo)}<h3>Itens mais processados</h3>${bars(R.top)}</div>
  <div class="card"><h2>Conformidade dos controles</h2><div class="kpis">${kp('Cargas sem pré-aquecimento',R.semPre)}${kp('Ciclos sem material',R.semMat)}${kp('Ciclos da Engenharia clínica',R.eng)}</div>
   ${tb(['Autoclave','Bowie-Dick','Validação com biológico','Teste de vácuo','Pré-aquecimentos'],cf)}
   <p class="mut">"Dias" conta em quantos dias do período houve pelo menos um registro. Cargas sem pré-aquecimento só é contado nos ciclos salvos depois desta versão.</p>
   <h3>Liberações de bloqueio${R.lib.length>15?' (últimas 15)':''}</h3>${R.lib.length?tb(['Data','Autoclave','Lote','Operador','Justificativa'],R.lib.slice(-15).reverse().map(r=>[dataHora(r.ms),esc(r.autoclave),r.lote,esc(r.operador),esc(r.liberacao)])):'<p class="mut">Nenhuma liberação no período.</p>'}</div>
  <div class="card"><h2>Biológicos e implantáveis</h2><div class="kpis">${kp('Biológicos usados',R.bio.n)}${kp('Cargas com biológico',R.bio.pct+'%')}${kp('Cargas com implantável',R.bio.imp)}${kp('Cargas com item que exige biológico',R.bio.exigem)}</div>
   <h3>Por motivo</h3>${bars(R.bio.porMotivo)}<h3>Por autoclave</h3>${bars(R.bio.porAuto)}<h3>Por turno</h3>${bars(R.bio.porTurno)}</div>
  <div class="card"><h2>Insumos</h2>${tb(['Autoclave','Cargas no período','Lotes usados no período','Situação atual'],R.ins.map(a=>{const e=EST[AUTOS.find(x=>x.nome===a.nome).id]||{};
    return[a.nome,a.usos,a.lotes.length?esc(a.lotes.join(', ')):'—',a.vapor?'PCD: '+(e.pcd||0)+'/'+CFG.pcdMax+' reusos'+(e.pcdId?' (lote '+esc(e.pcdId)+')':''):'Agente: '+(e4.agVence?esc(agStat(e4).det):'não registrado')]}))}
   <p class="mut">Vapor: PCD; AUTO 4: agente esterilizante (lote do copo).</p></div>${contHtml()}${indX()}`;
}
async function renderInd(){
  VIEW='IND';
  root.innerHTML=`${tabsHtml()}<div class="card"><h2>Indicadores</h2><div class="g">
   <div><label for="ip">Período</label><select id="ip"><option value="HOJE">Hoje</option><option value="7D">Últimos 7 dias</option><option value="MES">Mês atual</option><option value="MESANT">Mês anterior</option><option value="PERS">Personalizado</option></select></div>
   <div class="h" id="id1"><label for="ide">De</label><input type="date" id="ide"></div><div class="h" id="id2"><label for="iat">Até</label><input type="date" id="iat"></div>
   <div><label for="ia">Autoclave</label><select id="ia"><option value="TODAS">Todas</option>${AUTOS.map(a=>`<option>${a.nome}</option>`).join('')}</select></div></div>
   <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" id="iatu">Atualizar</button><button class="btn sec" id="ixls">Baixar Excel</button><button class="btn sec" id="ibkp">Backup do mês anterior</button></div><p class="mut" style="margin:8px 0 0">Backup: baixa o Excel completo do mês passado (todas as autoclaves) e registra que foi feito. Guarde o arquivo numa pasta da rede ou do Drive da CME.</p><div id="imsg" style="margin-top:8px"></div></div><div id="ires"></div>`;
  bindTabs();$('ip').value=IND.per;$('ia').value=IND.auto;$('ide').value=IND.de;$('iat').value=IND.ate;
  const vis=()=>{$('id1').className=$('id2').className=$('ip').value==='PERS'?'':'h'};vis();
  $('ip').onchange=()=>{IND.per=$('ip').value;vis();if(IND.per!=='PERS')atualizaInd()};
  $('ia').onchange=()=>{IND.auto=$('ia').value;mostraInd()};
  $('ibkp').onclick=fazBackup;
  $('ide').onchange=()=>IND.de=$('ide').value;$('iat').onchange=()=>IND.ate=$('iat').value;
  $('iatu').onclick=atualizaInd;$('ixls').onclick=baixarExcel;
  $('ires').onclick=ev=>{const b=ev.target.closest('button[data-ab]');if(b)revisaAb(b.dataset.id,b.dataset.ab)};
  await atualizaInd();
}
async function atualizaInd(){
  const m=$('imsg');if(!m)return;
  if(IND.per==='PERS'){IND.de=$('ide').value;IND.ate=$('iat').value;
    if(!IND.de||!IND.ate)return m.textContent='Informe as duas datas.';
    if(IND.de>IND.ate)return m.textContent='A data inicial é depois da final.';
    if((Date.parse(IND.ate)-Date.parse(IND.de))/864e5>366)return m.textContent='Escolha no máximo 1 ano.'}
  const[ini,fim]=periodo();m.textContent='Carregando…';
  try{
    const sn=await getDocs(query(collection(db,cn('ciclos')),where('criadoEm','>=',new Date(ini)),where('criadoEm','<',new Date(fim)),orderBy('criadoEm')));
    {const tds=sn.docs.map(d=>{const x=d.data();return{...x,id:d.id,ms:x.criadoEm&&x.criadoEm.toMillis?x.criadoEm.toMillis():0}});IND.rows=tds.filter(r=>r.executor!=='CONTINGENCIA');IND.cont=tds.filter(r=>r.executor==='CONTINGENCIA')}
    IND.cat={};try{await sincCat();[...CAT,...CATP].forEach(c=>{IND.cat[c.codigo]=c})}catch(e){}
    await loadEst();
    const le=async q=>{try{return(await getDocs(q)).docs.map(d=>({id:d.id,...d.data()}))}catch(e){IND.semPerm=true;return[]}};IND.semPerm=false;
    IND.ab=await le(query(collection(db,cn('abortos')),where('cicloEm','>=',new Date(ini)),where('cicloEm','<',new Date(fim)),orderBy('cicloEm')));
    IND.pa=await le(query(collection(db,cn('paradas')),where('inicio','>=',new Date(ini-45*864e5)),where('inicio','<',new Date(fim)),orderBy('inicio')));
    IND.tr=await le(query(collection(db,cn('trocas')),orderBy('em')));
  }catch(e){return m.textContent='Não foi possível carregar: '+(e.code||e.message)}
  IND.ini=ini;IND.fim=fim;mostraInd();
}
function mostraInd(){
  const m=$('imsg'),ini=IND.ini,fim=IND.fim;
  IND.f=IND.auto==='TODAS'?IND.rows:IND.rows.filter(r=>r.autoclave===IND.auto);
  IND.cf=IND.auto==='TODAS'?(IND.cont||[]):(IND.cont||[]).filter(r=>r.autoclave===IND.auto);
  IND.R=calc(IND.f,ini,fim);IND.X=calcX();
  IND.txt=lblDia(civil(ini))+' a '+lblDia(civil(fim-1))+' · '+(IND.auto==='TODAS'?'todas as autoclaves':IND.auto);
  m.textContent='Período: '+IND.txt+' · '+IND.f.length+' ciclo(s)'+(IND.semPerm?' · ATENÇÃO: publique as regras novas do Firebase para ver abortados, paradas e trocas de PCD':'');
  $('ires').innerHTML=indHtml(IND.R);
}
function resumoAoA(R){
  const L=[['Indicadores da CME'],['Período',IND.txt],[],['Produção'],['Ciclos',R.n],['Cargas com material',R.cargas.length],['Itens processados',R.itens],[],['Autoclave','Ciclos','Cargas com material','Itens']];
  R.porAuto.forEach(a=>L.push([a.nome,a.ciclos,a.cargas,a.itens]));
  L.push([],['Itens produzidos por turno']);R.itensTurno.forEach(x=>L.push(x));L.push([],['Itens produzidos por setor']);R.itensSetor.forEach(x=>L.push(x));L.push([],['Ciclos por turno']);R.porTurno.forEach(x=>L.push(x));L.push([],['Ciclos por tipo']);R.porTipo.forEach(x=>L.push(x));L.push([],['Itens mais processados']);R.top.forEach(x=>L.push(x));
  L.push([],['Conformidade'],['Autoclave','Bowie-Dick (ciclos)','Dias com Bowie-Dick','Validação (biológicos)','Dias com validação','Testes de vácuo','Dias com teste de vácuo','Pré-aquecimentos']);
  R.conf.forEach(a=>L.push([a.nome,a.bowie,a.diasBowie,a.val,a.diasVal,a.vacuo,a.diasVac,a.pre]));
  L.push(['Dias no período',R.dias],['Liberações de bloqueio',R.lib.length],['Cargas sem pré-aquecimento',R.semPre],['Ciclos sem material',R.semMat],['Ciclos da Engenharia clínica',R.eng]);
  L.push([],['Biológicos e implantáveis'],['Biológicos usados',R.bio.n],['% das cargas com biológico',R.bio.pct],['Cargas com implantável',R.bio.imp],['Cargas com item que exige biológico',R.bio.exigem]);
  R.bio.porMotivo.forEach(x=>L.push(['Motivo: '+x[0],x[1]]));
  L.push([],['Contingência (fora dos números acima)'],['Ciclos de contingência no período',(IND.cf||[]).length]);
  L.push([],['Insumos'],['Autoclave','Cargas','Lotes usados']);R.ins.forEach(a=>L.push([a.nome,a.usos,a.lotes.join(', ')]));
  const X=IND.X;L.push([],['Ciclos abortados'],['Sinalizados',X.ab.n],['Aguardando revisão',X.ab.pend],['Confirmados',X.ab.conf],['Recusados',X.ab.rec],['Peças perdidas (confirmados)',X.ab.pecas],['Valor perdido estimado (R$)',Math.round(X.ab.valor*100)/100],['Peças sem valor cadastrado',X.ab.semValor]);
  L.push([],['Máquina parada'],['Tempo total parado (h)',Math.round(X.pa.total*10)/10]);X.pa.porAuto.forEach(a=>L.push([a.nome,a.n+' parada(s)',Math.round(a.h*10)/10+' h',a.pct+'%']));
  L.push([],['Troca de PCD'],['Autoclave','Trocas no período','Trocas registradas','Duração média (dias)','Reusos médios']);X.tr.forEach(a=>L.push([a.nome,a.noPeriodo,a.total,a.mediaDias==null?'':Math.round(a.mediaDias*10)/10,a.mediaReusos==null?'':Math.round(a.mediaReusos)]));
  return L;
}
const abAoA=()=>[['Data do ciclo','Autoclave','Lote','Tipo','Motivo','Situação','Sinalizado por','Revisado por','Peças','Itens']].concat(IND.X.ab.lista.map(a=>[dataHora(tm(a.cicloEm)),a.autoclave,a.lote,ATIPOS[a.tipo]||a.tipo,a.motivo,(STAB[a.status]||[])[1]||a.status,a.sinalizadoPor,a.revisadoPor||'',a.total||0,(a.itens||[]).map(i=>i.item+' x'+i.qtd).join('; ')]));
const paAoA=()=>[['Autoclave','Início','Fim','Horas no período','Motivo','Situação']].concat(IND.X.pa.lista.map(p=>[p.autoclave,dataHora(p.i),p.aberta?'':dataHora(p.f),Math.round(p.h*100)/100,p.motivo,p.aberta?'Em andamento':'Encerrada']));
const trAoA=()=>[['Autoclave','Data da troca','PCD anterior','Reusos do anterior','PCD novo','Duração do anterior (dias)','Registrado por']].concat(IND.X.tr.flatMap(a=>a.lista.map(t=>[a.nome,dataHora(tm(t.em)).slice(0,10),t.pcdAnterior||'',t.reusosAnterior??'',t.pcdNovo||'',t.duracaoDias??'',t.por||''])));
async function fazBackup(){
  const m=$('imsg');if(!confirm('Baixar o backup do mês anterior (todas as autoclaves)?'))return;
  IND.per='MESANT';IND.auto='TODAS';$('ip').value='MESANT';$('ia').value='TODAS';IND.bkp=true;
  try{await atualizaInd();if(!IND.R)return;
    if(!IND.rows.length&&!(IND.cont||[]).length){await gravaBackup();m.textContent='Não houve ciclos no mês anterior. Backup registrado, sem arquivo.';return}
    await baixarExcel()}finally{IND.bkp=false}}
async function gravaBackup(){
  const mes=mesChave(IND.ini+3*36e5);
  try{await setDoc(doc(db,'config','backup'),{mes,por:ME.mat,em:serverTimestamp()});BKPFALTA='';avisoN2();$('imsg').textContent+=' Backup de '+mes.slice(5)+'/'+mes.slice(0,4)+' registrado.'}
  catch(e){$('imsg').textContent+=' O arquivo foi gerado, mas não consegui registrar o backup: '+(e.code||e.message)}}
async function baixarExcel(){
  const R=IND.R,m=$('imsg');if(!R)return;
  const rows=IND.f,cic=[['Data/hora','Autoclave','Lote','Tipo','Executor','Turno','Matrícula','Operador','Reuso do PCD','Lote do PCD','Lote do agente','Biológico','Motivo do biológico','Lote do biológico','Implantável','Total de itens','Liberação (justificativa)','Sem pré-aquecimento']];
  const ite=[['Data/hora','Autoclave','Lote','Tipo','Item','Setor','Qtd','Exige biológico','Nº da peça','Tamanho','OPME: paciente (iniciais)','OPME: empresa','OPME: cirurgião']];
  rows.forEach(r=>{cic.push([dataHora(r.ms),r.autoclave,r.lote,ATIPOS[r.tipo]||r.tipo,r.executor==='ENGENHARIA'?'Engenharia clínica':'CME',r.turno,r.matricula,r.operador,r.pcd||'',r.pcdId||'',r.agente||'',r.bio||'',r.motivoBio?(MOTIVOS[r.motivoBio]||r.motivoBio):'',r.loteBio||'',(r.implantavel===true||r.implantavel==='Sim')?'Sim':'Não',r.total||0,r.liberacao||'',r.semPre?'Sim':'']);
    (r.itens||[]).forEach(i=>{const z=resItem(i);ite.push([dataHora(r.ms),r.autoclave,r.lote,ATIPOS[r.tipo]||r.tipo,z.item,z.setor,i.qtd,i.bio?'Sim':'Não',i.ref||'',i.tam||'',i.opme?i.opme.pac:'',i.opme?i.opme.emp:'',i.opme?i.opme.cir:''])})});
  const nome=(IND.bkp?'Backup CME ':'Indicadores CME ')+lblDia(civil(IND.ini))+' a '+lblDia(civil(IND.fim-1)),baixa=(blob,ext)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=nome.replace(/\//g,'-')+ext;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000)};
  m.textContent='Gerando arquivo…';
  try{
    const X=await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs'),wb=X.utils.book_new();
    [['Resumo',resumoAoA(R)],['Ciclos',cic],['Itens',ite],['Contingência',[['Data/hora','Autoclave','Lote','Tipo','Hospital','Turno','Matrícula','Operador']].concat((IND.cf||[]).map(r=>[dataHora(r.ms),r.autoclave,r.lote,ATIPOS[r.tipo]||r.tipo,r.hospital||'',r.turno,r.matricula,r.operador]))],['Abortados',abAoA()],['Paradas',paAoA()],['Trocas PCD',trAoA()]].forEach(([n,a])=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(a),n));
    baixa(new Blob([X.write(wb,{bookType:'xlsx',type:'array'})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'.xlsx');
    m.textContent='Excel gerado (abas Resumo, Ciclos e Itens).';
    if(IND.bkp)await gravaBackup();
  }catch(e){
    // Sem acesso à biblioteca (rede do hospital): baixa só os ciclos em CSV, que o Excel abre
    const csv='\ufeff'+cic.map(l=>l.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
    baixa(new Blob([csv],{type:'text/csv;charset=utf-8'}),'.csv');
    m.textContent='Não consegui carregar o gerador de Excel. Baixei os ciclos em CSV, que abre no Excel.';
  }
}

// ===== Setores, ocorrências (abortado, parada) =====
// ===== Numeração dos lotes (administrador): continuar a numeração que a máquina já tinha =====
function lotesHtml(){
  return `<h3>Numeração dos lotes</h3><p class="mut" style="font-size:13px;margin:0 0 6px">Use para continuar a numeração que as máquinas já tinham. Informe o número do <b>próximo</b> lote de cada uma; o sistema segue a partir dele.</p>
   <div class="g">${AUTOS.map(m=>`<div><label for="lx_${m.id}">${m.nome} · próximo lote</label><input id="lx_${m.id}" inputmode="numeric" autocomplete="off" value="${(+(EST[m.id]||{}).lote||0)+1}"></div>`).join('')}</div>
   <button class="btn" id="lxs" type="button" style="margin-top:8px">Salvar numeração</button><div id="lxm" style="margin-top:6px"></div>`}
async function salvaLotes(){
  const x=$('lxm'),mud=[];
  for(const m of AUTOS){
    const t=($('lx_'+m.id).value||'').trim(),cur=(+(EST[m.id]||{}).lote||0)+1,nm=m.nome;
    if(!/^\d{1,7}$/.test(t)||+t<1)return x.textContent=nm+': digite um número inteiro (ex.: 2350).';
    if(+t!==cur)mud.push({m,nm,de:cur,para:+t})}
  if(!mud.length)return x.textContent='Nada mudou.';
  x.textContent='Conferindo…';
  try{
    for(const c of mud)if(c.para<c.de){
      const q=(await getDocs(query(collection(db,cn('ciclos')),where('lote','>=',c.para)))).docs.map(d=>d.data()).filter(d=>d.autoclave===c.m.nome);
      if(q.length){const mx=Math.max(...q.map(d=>+d.lote));return x.textContent=c.nm+': já existem ciclos salvos com lote '+c.para+' ou maior (até o lote '+mx+'). Use um número a partir de '+(mx+1)+'.'}}
    if(!confirm('Mudar a numeração dos lotes?\n\n'+mud.map(c=>c.nm+': próximo lote '+c.de+' → '+c.para).join('\n')))return x.textContent='';
    for(const c of mud){await setDoc(doc(db,cn('estado'),c.m.id),{lote:c.para-1,atualizadoEm:serverTimestamp()},{merge:true});
      await (t=>addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'AJUSTE_LOTE',detalhe:t}).catch(()=>{}))(c.nm+': próximo lote '+c.de+' → '+c.para)}
    await loadEst();render();
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}}
async function salvaVerso(){if(bloqTeste())return;
  const on=$('vbio').checked,x=$('msg8');
  try{await setDoc(doc(db,'config','impressao'),{versoBio:on,por:ME.mat,em:serverTimestamp()},{merge:true});IMPCFG.versoBio=on;
    x.textContent=on?'Ligado: ciclos com biológico saem com a 2ª página.':'Desligado: ciclos com biológico saem só com a 1ª página.';
    try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'VERSO_BIOLOGICO',detalhe:on?'ligado':'desligado'})}catch(e){}}
  catch(e){$('vbio').checked=!on;x.textContent='Erro: '+(e.code||e.message)}}
function listaEmp(){const b=$('elist');if(b)b.innerHTML=EMPRESAS.length?EMPRESAS.map(x=>`<span class="tag" style="background:var(--in);color:var(--tx);margin:0 6px 6px 0">${esc(x)} <button type="button" data-e="${esc(x)}" aria-label="Remover ${esc(x)}" style="background:none;border:0;color:var(--er);cursor:pointer;font-size:18px">×</button></span>`).join(''):'<span class="mut">Nenhuma empresa cadastrada. Enquanto a lista estiver vazia, o técnico digita o nome da empresa.</span>'}
async function gravaEmp(l,t){try{await setDoc(doc(db,'config','empresas'),{lista:l});EMPRESAS=l;listaEmp();$('msg7').textContent=t;try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'EMPRESAS_OPME',detalhe:t})}catch(e){}}catch(e){$('msg7').textContent='Erro: '+(e.code||e.message)}}
async function addEmp(){if(bloqTeste())return;const n=padNome($('en').value);if(!n)return $('msg7').textContent='Informe o nome da empresa.';
  if(EMPRESAS.some(y=>norm(y)===norm(n)))return $('msg7').textContent='Essa empresa já existe.';$('en').value='';await gravaEmp([...EMPRESAS,n].sort((a,b)=>a.localeCompare(b,'pt-BR')),'Empresa "'+n+'" adicionada.')}
async function tiraEmp(n){if(bloqTeste())return;if(!confirm('Remover a empresa "'+n+'" da lista?'))return;await gravaEmp(EMPRESAS.filter(y=>y!==n),'Empresa "'+n+'" removida.')}
function listaSetores(){const b=$('slist');if(b)b.innerHTML=SETORES.length?SETORES.map(x=>`<span class="tag" style="background:var(--in);color:var(--tx);margin:0 6px 6px 0">${esc(x)} <button class="x" data-s="${esc(x)}" aria-label="Remover">×</button></span>`).join(''):'<span class="mut">Nenhum setor cadastrado. Enquanto a lista estiver vazia, o setor do item é digitado à mão.</span>'}
async function addSetor(){if(bloqTeste())return;const n=padNome($('sn').value),x=$('msg5');if(!n)return x.textContent='Informe o nome do setor.';
  if(SETORES.some(y=>y.toLowerCase()===n.toLowerCase()))return x.textContent='Esse setor já existe.';
  const l=[...SETORES,n].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  try{await setDoc(doc(db,'config','setores'),{lista:l});SETORES=l;$('sn').value='';listaSetores();x.textContent='Setor adicionado.'}catch(e){x.textContent='Erro: '+(e.code||e.message)}}
async function tiraSetor(n){if(bloqTeste())return;if(!confirm('Remover o setor "'+n+'" da lista? Os itens já cadastrados continuam com esse nome.'))return;
  const l=SETORES.filter(y=>y!==n);try{await setDoc(doc(db,'config','setores'),{lista:l});SETORES=l;listaSetores()}catch(e){$('msg5').textContent='Erro: '+(e.code||e.message)}}
const fmtH=h=>{const m=Math.round(h*60);return Math.floor(m/60)+'h'+String(m%60).padStart(2,'0')};
const STAB={PENDENTE:['pe','Aguardando revisão'],CONFIRMADO:['ok','Confirmado'],RECUSADO:['re','Recusado']};
async function sinalizarAborto(){
  const l=$('abl').value.trim(),mo=$('abm').value;if(!/^\d+$/.test(l))return msg('Informe o número do lote.');
  const id=A.id+'_'+String(l).padStart(6,'0');
  try{
    const cs=await getDoc(doc(db,cn('ciclos'),id));if(!cs.exists())return msg('Lote '+l+' não encontrado na '+A.nome+'.');
    const as=await getDoc(doc(db,cn('abortos'),id));if(as.exists())return msg('Este ciclo já foi sinalizado ('+((STAB[as.data().status]||[])[1]||'').toLowerCase()+').');
    if(!confirm('Sinalizar o lote '+l+' da '+A.nome+' como ABORTADO?\n\nMotivo: '+mo+'\nO enfermeiro vai revisar.'))return;
    const c=cs.data();
    await setDoc(doc(db,cn('abortos'),id),{autoclave:A.nome,lote:+l,cicloId:id,tipo:c.tipo,turno:c.turno||'',cicloEm:c.criadoEm,itens:(c.itens||[]).map(i=>({item:i.item,setor:i.setor||'',qtd:+i.qtd||0})),total:c.total||0,motivo:mo,status:'PENDENTE',sinalizadoPor:ME.mat,sinalizadoEm:serverTimestamp()});
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:A.nome,lote:+l,matricula:ME.mat,acao:'CICLO_ABORTADO_SINALIZADO',detalhe:mo});
    msg('Ciclo sinalizado como abortado. Aguardando a revisão do enfermeiro.','o');
  }catch(err){msg('Não foi possível sinalizar: '+(err.code||err.message))}
}
async function iniciaParada(){
  const mo=$('pm').value;if(PAR[A.nome])return msg('Esta autoclave já está registrada como parada.');
  if(!confirm('Registrar a '+A.nome+' como PARADA agora?\n\nMotivo: '+mo))return;
  try{
    await addDoc(collection(db,cn('paradas')),{autoclave:A.nome,motivo:mo,inicio:serverTimestamp(),status:'ABERTA',iniciadoPor:ME.mat});
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:A.nome,matricula:ME.mat,acao:'MAQUINA_PARADA',detalhe:mo});
    await loadEst();render();msg('Parada registrada. Use "Máquina liberada" quando ela voltar a operar.','o');
  }catch(err){msg('Não foi possível registrar: '+(err.code||err.message))}
}
async function fimParada(){
  const p=PAR[A.nome];if(!p)return;if(!confirm('Registrar que a '+A.nome+' voltou a operar?'))return;
  try{
    await setDoc(doc(db,cn('paradas'),p.id),{fim:serverTimestamp(),status:'ENCERRADA',encerradoPor:ME.mat},{merge:true});
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:A.nome,matricula:ME.mat,acao:'MAQUINA_LIBERADA',detalhe:p.motivo});
    await loadEst();render();msg('Máquina liberada.','o');
  }catch(err){msg('Não foi possível registrar: '+(err.code||err.message))}
}
async function revisaAb(id,acao){
  if(ME.perfil==='OPERADOR')return;let obs='';
  if(acao==='no'){const r=prompt('Motivo da recusa (opcional):');if(r===null)return;obs=r.trim()}
  try{
    await setDoc(doc(db,cn('abortos'),id),{status:acao==='ok'?'CONFIRMADO':'RECUSADO',revisadoPor:ME.mat,revisadoEm:serverTimestamp(),obsRevisao:obs},{merge:true});
    await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:acao==='ok'?'ABORTO_CONFIRMADO':'ABORTO_RECUSADO',detalhe:id+(obs?' | '+obs:'')});
    await atualizaInd();contaAb();
  }catch(e){$('imsg').textContent='Erro: '+(e.code||e.message)}
}
function calcX(){
  const ini=IND.ini,fim=IND.fim,au=IND.auto,agora=now(),X={},fa=l=>au==='TODAS'?l:l.filter(r=>r.autoclave===au);
  const ab=fa(IND.ab||[]),st=k=>ab.filter(a=>a.status===k),conf=st('CONFIRMADO');
  const itm={},stor={};let pecas=0,val=0,semVal=0;
  conf.forEach(a=>(a.itens||[]).forEach(i=>{const q=+i.qtd||0,sk=i.setor||'Sem setor';pecas+=q;itm[i.item]=(itm[i.item]||0)+q;stor[sk]=(stor[sk]||0)+q;
    const c=CAT.find(x=>x.item===i.item);if(c&&c.valor!=null)val+=q*c.valor;else semVal+=q}));
  X.ab={n:ab.length,pend:st('PENDENTE').length,conf:conf.length,rec:st('RECUSADO').length,lista:ab,pecas,valor:val,semValor:semVal,
    porAuto:AUTOS.map(a=>[a.nome,conf.filter(x=>x.autoclave===a.nome).length]),itens:Object.entries(itm).sort((a,b)=>b[1]-a[1]).slice(0,10),setores:Object.entries(stor).sort((a,b)=>b[1]-a[1])};
  const el=Math.max(1,(Math.min(agora,fim)-ini)/36e5);
  const pa=fa(IND.pa||[]).map(p=>{const i=tm(p.inicio),f=p.fim?tm(p.fim):agora;return{...p,i,f,h:Math.max(0,(Math.min(f,fim)-Math.max(i,ini))/36e5),aberta:p.status==='ABERTA'}}).filter(p=>p.h>0);
  const mot={};pa.forEach(p=>{mot[p.motivo]=(mot[p.motivo]||0)+p.h});
  X.pa={lista:pa,total:pa.reduce((s,p)=>s+p.h,0),el,porMotivo:Object.entries(mot).sort((a,b)=>b[1]-a[1]).map(x=>[x[0],Math.round(x[1]*10)/10]),
    porAuto:AUTOS.map(a=>{const x=pa.filter(p=>p.autoclave===a.nome),h=x.reduce((s,p)=>s+p.h,0);return{nome:a.nome,n:x.length,h,pct:Math.round(1000*h/el)/10}})};
  const tr=(IND.tr||[]).filter(t=>t.tipo==='PCD'),med=v=>v.length?v.reduce((s,x)=>s+x,0)/v.length:null;
  X.tr=AUTOS.filter(a=>a.tipo==='VAPOR'&&(au==='TODAS'||a.nome===au)).map(a=>{const x=tr.filter(t=>t.autoclave===a.nome),d=x.map(t=>t.duracaoDias).filter(v=>v!=null),r=x.map(t=>t.reusosAnterior).filter(v=>v!=null);
    return{nome:a.nome,total:x.length,noPeriodo:x.filter(t=>tm(t.em)>=ini&&tm(t.em)<fim).length,mediaDias:med(d),nDur:d.length,mediaReusos:med(r),ultima:x.length?tm(x[x.length-1].em):0,lista:x}});
  return X;
}
function contHtml(){
  const L=IND.cf||[],cnt=(f)=>{const o={};L.forEach(r=>{const k=f(r)||'—';o[k]=(o[k]||0)+1});return Object.entries(o).sort((a,b)=>b[1]-a[1])};
  const mes=r=>{const t=new Date(civil(r.ms)*864e5);return String(t.getUTCMonth()+1).padStart(2,'0')+'/'+t.getUTCFullYear()};
  return `<div class="card"><h2>Contingência (ajuda a outro hospital)</h2><div class="kpis">${kp('Ciclos de contingência no período',L.length)}</div>
   <p class="mut">Estes ciclos <b>não entram</b> nos números acima (produção, itens, biológicos, PCD e agente) nem nos controles da CME.</p>
   ${L.length?`<h3>Por mês</h3>${bars(cnt(mes).sort((a,b)=>{const p=x=>x[0].split('/').reverse().join('');return p(a)<p(b)?-1:1}))}<h3>Por tipo de ciclo</h3>${bars(cnt(r=>ATIPOS[r.tipo]||r.tipo))}<h3>Por autoclave</h3>${bars(cnt(r=>r.autoclave))}<h3>Por hospital</h3>${bars(cnt(r=>r.hospital||'Não informado'))}`:'<p class="mut">Nenhum ciclo de contingência no período.</p>'}</div>`}
function indX(){
  const X=IND.X,A_=X.ab,P=X.pa,rs=v=>v==null?'—':(Math.round(v*10)/10+'').replace('.',',');
  const brl=v=>'R$ '+v.toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
  const lab=a=>a.status==='PENDENTE'&&ME.perfil!=='OPERADOR'?`<button class="btn mini" data-ab="ok" data-id="${esc(a.id)}">Confirmar</button><button class="btn mini sec" data-ab="no" data-id="${esc(a.id)}">Recusar</button>`:'';
  return `<div class="card"><h2>Ciclos abortados</h2><div class="kpis">${kp('Sinalizados',A_.n)}${kp('Aguardando revisão',A_.pend)}${kp('Confirmados',A_.conf)}${kp('Recusados',A_.rec)}${kp('Peças perdidas (confirmados)',A_.pecas)}${kp('Valor perdido estimado',brl(A_.valor))}</div>
   ${A_.semValor?`<p class="mut">${A_.semValor} peça(s) sem valor cadastrado não entraram no valor. Cadastre o valor unitário do item na aba Cadastro.</p>`:'<p class="mut">O valor usa o preço unitário cadastrado em cada item. Só contam os ciclos confirmados pelo enfermeiro.</p>'}
   <h3>Confirmados por autoclave</h3>${bars(A_.porAuto)}<h3>O que estava dentro (confirmados)</h3>${bars(A_.itens)}<h3>Por setor (confirmados)</h3>${bars(A_.setores)}
   <h3>Sinalizações do período</h3>${A_.lista.length?tb(['Data do ciclo','Autoclave','Lote','Tipo','Motivo','Sinalizado por','Situação',''],A_.lista.map(a=>[dataHora(tm(a.cicloEm)),esc(a.autoclave),a.lote,esc(ATIPOS[a.tipo]||a.tipo),esc(a.motivo),esc(a.sinalizadoPor),`<span class="st ${STAB[a.status][0]}">${STAB[a.status][1]}</span>${a.revisadoPor?`<span class="sub">por ${esc(a.revisadoPor)}${a.obsRevisao?' · '+esc(a.obsRevisao):''}</span>`:''}`,lab(a)])):'<p class="mut">Nenhuma sinalização no período.</p>'}</div>
  <div class="card"><h2>Tempo de máquina parada</h2><div class="kpis">${kp('Tempo total parado',fmtH(P.total))}${kp('Paradas registradas',P.lista.length)}</div>
   ${tb(['Autoclave','Paradas','Tempo parado','% do período'],P.porAuto.map(a=>[a.nome,a.n,fmtH(a.h),rs(a.pct)+'%']))}
   <h3>Horas por motivo</h3>${bars(P.porMotivo)}
   <h3>Registros</h3>${P.lista.length?tb(['Autoclave','Início','Fim','Duração no período','Motivo'],P.lista.slice().reverse().slice(0,20).map(p=>[esc(p.autoclave),dataHora(p.i),p.aberta?'<b>em andamento</b>':dataHora(p.f),fmtH(p.h),esc(p.motivo)])):'<p class="mut">Nenhuma parada no período.</p>'}
   <p class="mut">Conta o tempo entre "Registrar máquina parada" e "Máquina liberada". Se a parada começou antes do período, só entra a parte dentro dele.</p></div>
  <div class="card"><h2>Troca de PCD por autoclave</h2>${tb(['Autoclave','Trocas no período','Trocas registradas','Duração média de cada PCD','Reusos médios por PCD','Última troca'],X.tr.map(a=>[a.nome,a.noPeriodo,a.total,a.mediaDias==null?'—':rs(a.mediaDias)+' dias ('+a.nDur+' troca(s))',a.mediaReusos==null?'—':Math.round(a.mediaReusos),a.ultima?dataHora(a.ultima).slice(0,10):'—']))}
   <p class="mut">Duração = dias entre uma troca de PCD e a seguinte. Só é calculada a partir da segunda troca registrada nesta versão do sistema. Reusos = quantos reusos o PCD tinha quando foi trocado.</p></div>`;
}
function agStat(e){
  if(!e.agVence)return{nivel:1,c:'wr',g:'!',txt:'não registrado',msg:'Agente esterilizante não registrado. Use "Registrar troca do agente" para controlar validade e ciclos.',det:''};
  const cap=capAg(e),uso=e.agUso||0,rest=Math.max(0,cap-uso),vd=civil(e.agVence),ant=naoUtil(vd)?2:1,dt=dataHora(e.agVence);
  const porPrazo=now()>=e.agVence,porCiclo=uso>=cap,r=fmtN(rest);
  const det='Lote do agente: '+(e.agId||'—')+' · '+(cap===4?'copo pequeno':'copo grande')+' · vence em '+dt+' · usados '+fmtN(uso)+' de '+cap+' ciclos padrão. Restam '+r+' ciclos padrão (Lúmen, Sem lúmen ou Flexível) ou '+fmtN(rest*2)+' Rápidos sem lúmen.';
  if(porPrazo||porCiclo)return{nivel:2,c:'er',g:'✖',txt:'vencido: trocar',msg:'AGENTE ESTERILIZANTE VENCIDO ('+(porPrazo?'prazo de '+AG.dias+' dias':cap+' ciclos')+' esgotado). O equipamento descarta o que sobrou e pede agente novo. Troque o agente e registre a troca.',det};
  const avPrazo=civil(now())>=vd-ant,avCiclo=rest<=avisoAg(cap);
  if(avPrazo||avCiclo)return{nivel:1,c:'wr',g:'!',txt:'vence '+dt.slice(0,5)+' · restam '+r,msg:'ATENÇÃO: o agente esterilizante está perto do vencimento (vence em '+dt+'; restam '+r+' ciclos). Providencie um agente novo.',det};
  return{nivel:0,c:'ok',g:'✔',txt:'vence '+dt.slice(0,5)+' · restam '+r,det};
}
async function trocarAgente(){
  const e=EST[A.id]||{},g=agStat(e);
  const cap=+(($('agCap')||{}).value)||AG.ciclos;
  const id=prompt('Registrar troca do agente esterilizante da '+A.nome+'.\n'+COPOS[cap]+'\n\nInforme o lote do NOVO agente (como está na embalagem):');
  if(id===null)return;const idn=id.trim();if(!idn)return msg('Informe o lote do novo agente.');
  if(e.agVence&&g.nivel<2&&!confirm('O agente atual ainda está no prazo ('+g.det+'). Registrar a troca mesmo assim?'))return;
  const t=now(),venc=t+AG.dias*864e5;
  try{
    await runTransaction(db,async tx=>{
      tx.set(doc(db,cn('estado'),A.id),{agId:idn,agIni:t,agVence:venc,agUso:0,agCap:cap,agTrocaPor:ME.mat,atualizadoEm:serverTimestamp()},{merge:true});
      tx.set(doc(collection(db,cn('auditoria'))),{criadoEm:serverTimestamp(),autoclave:A.nome,matricula:ME.mat,acao:'TROCA_AGENTE',detalhe:'Agente anterior: '+(e.agId||'—')+' com '+fmtN(e.agUso||0)+' ciclos; novo agente: '+idn+' ('+(cap===4?'copo pequeno, 4':'copo grande, 15')+' ciclos; vence em '+dataHora(venc)+')'});
    });
    await loadEst();render();publicaAlerta();msg('Troca registrada. Novo agente vence em '+dataHora(venc)+'.','o');
  }catch(err){msg('Não foi possível registrar a troca: '+(err.code||err.message))}
}
// Resumo público (sem dados de pessoas) lido pelo script de e-mail
async function publicaAlerta(){
  try{const e=EST.AUTO_4||{};if(!e.agVence)return;const uso=e.agUso||0,vd=civil(e.agVence),ant=naoUtil(vd)?2:1;
    await setDoc(doc(db,cn('alertas'),'auto4'),{lote:e.agId||'',venceMs:e.agVence,venceTxt:dataHora(e.agVence),venceDia:vd,avisoDia:vd-ant,uso,cap:capAg(e),restantes:Math.max(0,capAg(e)-uso),avisoCiclos:avisoAg(capAg(e)),atualizadoEm:serverTimestamp()})}catch(err){}
}
setInterval(async()=>{if(ME&&!VIEW){try{await loadEst();painel();contaAb();puxaEtq()}catch(e){}}},60000);

let EMBS=[],IMPCFG={},EMPRESAS=[],LASTOPME=null,CAT=[],EST={},A=AUTOS[0],itens=[],SETORES=[],CATP=[],PAR={},PAB=0,BKPFALTA='',ULT='',VIEW='',IND={per:'MES',de:'',ate:'',auto:'TODAS',rows:[],R:null,ini:0,fim:0},CADS=[],FS='TODOS',MOSTRA='ULT',FB='';

// ===== Entrada do módulo (chamada pela base) =====
export async function abrir(){
  VIEW='';itens=[];A=AUTOS[0];
  await sincCat();
  try{const st=await getDoc(doc(db,'config','setores'));SETORES=st.exists()?(st.data().lista||[]):[]}catch(e){}
  try{const si=await getDoc(doc(db,'config','impressao'));IMPCFG=si.exists()?si.data():{}}catch(e){IMPCFG={}}
  try{const se=await getDoc(doc(db,'config','empresas'));EMPRESAS=se.exists()?(se.data().lista||[]):[]}catch(e){}
  await loadEmbs();
  LASTOPME=null;
  await loadEst();render();contaAb();
}

