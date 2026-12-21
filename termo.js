// ===== Módulo Termodesinfectora: ciclos, limpeza manual, itens por programa, setores, falhas, Engenharia clínica, indicadores =====
// Grava só nas coleções termo_ciclos, termo_estado, termo_itens, termo_config e termo_auditoria.
// Dos dados que já existem, este módulo só LÊ: colaboradores (nome do operador) e config/setores
// (lista de setores das autoclaves, usada só enquanto a Termodesinfectora não tiver a lista própria).
import {signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {doc,getDoc,getDocs,setDoc,addDoc,collection,runTransaction,serverTimestamp,query,where,orderBy} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {$,LOGO,ME,auth,civil,dataHora,db,dtc,esc,lblDia,msg,norm,now,root,setAviso,sp,tm} from './core.js';

// ---------- Ajustes (altere aqui, no código) ----------
const MAQS=[{id:'TERMO_01',nome:'Termo 01'},{id:'TERMO_02',nome:'Termo 02'}];
// Limpeza manual: não usa a máquina e tem numeração de lote própria (Manual 1, 2, 3…)
const MANUAL={id:'MANUAL',nome:'Manual'};
const PROG_MANUAL='Limpeza e Desinfecção - Manual';
const LOCAIS=[...MAQS,MANUAL];
const FORM='Form. CME · Termodesinfectora'; // troque pelo código oficial do formulário
// Programas usados enquanto o administrador não salvar a lista própria (em "Administração do módulo")
const PROG_PADRAO=['Instrumental - Coluna','Anestesia','Secagem','Limpeza e Desinfecção'];
const PROG_TESTE='Ciclo de teste (manutenção)'; // aparece só quando o executor é a Engenharia clínica
const FALHAS=['Alarme ou falha da máquina','Parâmetro fora do padrão (temperatura, tempo ou A0)','Falta de energia','Falta de água ou de insumo','Carga mal posicionada','Outro'];
// Faixas só para pegar erro de digitação (não é critério de aprovação do ciclo)
const FAIXA={temp:[20,100,'Temperatura','°C'],tempo:[0.5,180,'Tempo de exposição','min'],a0:[0,999999,'A0','']};
const TURNOS=['Dia 1','Noite 1','Dia 2','Noite 2'];
const ANCORA=Date.UTC(2026,11,20)/864e5; // mesma escala das autoclaves: 20/12/2026 é dia do grupo 1
const C={ciclos:'termo_ciclos',estado:'termo_estado',itens:'termo_itens',config:'termo_config',aud:'termo_auditoria'};

// ---------- Estado da tela ----------
let M=MAQS[0],VIEW='',EST={},CAB=null,FMAN=false,CAT=[],CATP=[],CADS=[],SETORES=[],SETPROPRIO=false,PROGS=[],itens=[],ULT='',FS='TODOS',FB='',PFALHA=0;
let IND={per:'MES',de:'',ate:'',maq:'TODAS',rows:[],ini:0,fim:0,R:null,cat:{}};

const n2=()=>!!ME&&ME.perfil!=='OPERADOR';
const adm=()=>!!ME&&ME.perfil==='ADMIN';
const idCiclo=(m,l)=>m.id+'_'+String(l).padStart(6,'0');
const fmtNum=v=>v==null||v===''?'':String(v).replace('.',',');
const ehManual=c=>c&&(c.maqId===MANUAL.id||c.programa===PROG_MANUAL);
const progsCad=()=>[...PROGS,PROG_MANUAL]; // programas que podem ser marcados no cadastro do item
// Item pode ir neste programa? (item aguardando aprovação passa; o enfermeiro confere na aprovação)
const liberado=(i,prog)=>i.pend||(i.progs||[]).includes(prog);
// Lê número digitado: aceita vírgula ou ponto como decimal; no A0 ignora ponto de milhar (3.000 = 3000)
function num(v,inteiro){
  let t=String(v??'').trim();if(!t)return null;
  if(inteiro)t=t.replace(/[.\s]/g,'').replace(',','.');else t=t.replace(',','.');
  if(!/^\d+(\.\d+)?$/.test(t))return NaN;return Number(t)}
function turnoAuto(ms){
  const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms??now())).forEach(x=>{p[x.type]=+x.value});
  const h=p.hour,dia=Date.UTC(p.year,p.month-1,p.day)/864e5,base=h>=7?dia:dia-1;
  const g=(((base-ANCORA)%2)+2)%2===0?1:2;
  return(h>=7&&h<19?'Dia ':'Noite ')+g}
const fdt=ts=>{const d=ts&&ts.toDate?ts.toDate():new Date();return d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})};
const aud=(acao,detalhe,extra)=>addDoc(collection(db,C.aud),{criadoEm:serverTimestamp(),matricula:ME.mat,acao,detalhe:String(detalhe||''),...(extra||{})}).catch(()=>{});
const erro=e=>{const t=String((e&&(e.code||e.message))||e);return /permission/i.test(t)?'Sem permissão. Confira se as regras novas do Firebase foram publicadas e entre novamente.':t};
const selSetor=(id,extra)=>SETORES.length?`<select id="${id}"><option value="">Selecione…</option>${SETORES.map(x=>`<option>${esc(x)}</option>`).join('')}${extra||''}</select>`:`<input id="${id}" maxlength="40">`;

// ---------- Leitura de dados ----------
async function loadEst(){for(const m of LOCAIS){try{const s=await getDoc(doc(db,C.estado,m.id));EST[m.id]=s.exists()?s.data():{}}catch(e){EST[m.id]=EST[m.id]||{}}}}
async function loadCfg(){
  SETPROPRIO=false;SETORES=[];
  try{const s=await getDoc(doc(db,C.config,'setores')),l=s.exists()?s.data().lista:null;if(Array.isArray(l)){SETORES=l;SETPROPRIO=true}}catch(e){}
  if(!SETPROPRIO){try{const s=await getDoc(doc(db,'config','setores'));SETORES=s.exists()?(s.data().lista||[]):[]}catch(e){SETORES=[]}}
  try{const s=await getDoc(doc(db,C.config,'programas')),l=s.exists()?s.data().lista:null;PROGS=Array.isArray(l)&&l.length?l:PROG_PADRAO.slice()}catch(e){PROGS=PROG_PADRAO.slice()}
  PROGS=PROGS.filter(p=>p!==PROG_MANUAL&&p!==PROG_TESTE)}
const KC='cmeTermoCat',semTs=x=>Object.fromEntries(Object.entries(x).filter(([k,v])=>!(v&&typeof v.toMillis==='function')));
async function sincCat(force){
  let ver=0,loc=null;
  try{const s=await getDoc(doc(db,C.config,'catver'));ver=s.exists()?(s.data().v||0):0}catch(e){}
  try{loc=JSON.parse(localStorage.getItem(KC)||'null')}catch(e){}
  if(!force&&loc&&loc.v===ver&&Date.now()-loc.t<12*36e5&&Array.isArray(loc.cat)){CAT=loc.cat;CATP=loc.catp||[];return}
  const tds=(await getDocs(collection(db,C.itens))).docs.map(d=>({codigo:d.id,...d.data()}));
  CAT=tds.filter(x=>x.status==='APROVADO'&&x.ativo!==false);CATP=tds.filter(x=>x.status==='PENDENTE');
  try{localStorage.setItem(KC,JSON.stringify({v:ver,t:Date.now(),cat:CAT.map(semTs),catp:CATP.map(semTs)}))}catch(e){}}
async function bumpCat(){try{await setDoc(doc(db,C.config,'catver'),{v:Date.now()})}catch(e){}}
async function contaPend(){
  if(!n2()){PFALHA=0;return}
  try{PFALHA=(await getDocs(query(collection(db,C.ciclos),where('revisao','==','PENDENTE')))).docs.length}catch(e){PFALHA=0}}
function avisoN2(){
  const a=$('t_av');if(!a)return;const t=[];
  if(n2()){
    if(PFALHA)t.push('Há '+PFALHA+' ciclo(s) com falha aguardando a sua revisão. Abra a aba Indicadores, seção "Falhas".');
    if(CATP.length)t.push('Há '+CATP.length+' item(ns) aguardando aprovação de cadastro. Abra a aba Cadastro.')}
  a.style.display=t.length?'block':'none';a.textContent=t.join(' ')}

// ---------- Abas ----------
function tabsHtml(){return `<div id="tabs">${MAQS.map(m=>`<button class="${!VIEW&&m.id===M.id?'on':''}" data-t="${m.id}">${m.nome}<small>${(EST[m.id]||{}).aberto?'Ciclo em andamento':'Termodesinfectora'}</small></button>`).join('')}${n2()?`<button class="${VIEW==='CAD'?'on':''}" data-t="CAD">Cadastro<small>Itens, programas e setores</small></button><button class="${VIEW==='IND'?'on':''}" data-t="IND">Indicadores<small>Painel, falhas e Excel</small></button>`:''}</div>`}
function bindTabs(){document.querySelectorAll('#tabs button[data-t]').forEach(b=>b.onclick=async()=>{
  const t=b.dataset.t;if(t==='CAD')return renderCad();if(t==='IND')return renderInd();
  VIEW='';FMAN=false;M=MAQS.find(m=>m.id===t)||MAQS[0];itens=[];ULT='';
  try{await sincCat()}catch(e){} // pega itens cadastrados ou aprovados há pouco
  await loadEst();render()})}

// ---------- Tela da máquina ----------
async function render(){
  VIEW='';const e=EST[M.id]||{},ab=e.aberto||null;CAB=null;
  if(!ab)FMAN=false;
  if(ab){try{const s=await getDoc(doc(db,C.ciclos,idCiclo(M,ab)));CAB=s.exists()?{id:s.id,...s.data()}:null}catch(x){CAB=null}}
  const corpo=ab&&FMAN?novoHtml(e,true):ab?(CAB?concluirHtml(ab):perdidoHtml(ab)):novoHtml(e,false);
  root.innerHTML=`${tabsHtml()}<div id="t_av" class="aviso"></div>${corpo}
  <div class="card"><h2>Reimprimir folha</h2><div class="g"><div><label for="t_rm">Onde</label><select id="t_rm"><option value="${M.id}">${M.nome}</option><option value="${MANUAL.id}">Limpeza manual</option></select></div><div><label for="t_rl">Número do lote</label><input id="t_rl" inputmode="numeric"></div></div><button class="btn sec" id="t_reimp" type="button" style="margin-top:8px">Reimprimir</button></div>
  ${adm()?`<details class="card"><summary>Administração do módulo</summary>
   <h3>Programas da termodesinfectora</h3><p class="mut" style="font-size:13px">Um programa por linha, com o nome igual ao da máquina. A ordem aqui é a ordem da lista na tela e na folha impressa. "${esc(PROG_MANUAL)}" já existe e não precisa estar aqui.</p>
   <textarea id="t_pl" rows="6" style="width:100%;font:inherit;padding:8px;border:1.5px solid var(--bd);border-radius:10px;background:var(--in);color:var(--tx)">${esc(PROGS.join('\n'))}</textarea>
   <button class="btn" id="t_ps" type="button" style="margin-top:8px">Salvar programas</button><div id="t_pmsg" style="margin-top:6px"></div>
   <p class="mut" style="font-size:13px;margin-top:10px">Se mudar o nome de um programa, revise na aba Cadastro os itens liberados para ele. Os setores ficam na aba Cadastro.</p></details>`:''}`;
  bindTabs();avisoN2();
  $('t_reimp').onclick=()=>reimprimir($('t_rl').value,$('t_rm').value);
  if($('t_ps'))$('t_ps').onclick=salvaProgs;
  if(ab&&FMAN)return bindNovo();
  if(ab&&CAB)return bindConcluir();
  if(ab){if($('t_lib'))$('t_lib').onclick=()=>liberaMaq(ab);return}
  bindNovo();
}
function progOpts(eng,soManual){const l=soManual?[PROG_MANUAL]:eng?[...PROGS,PROG_TESTE]:[...PROGS,PROG_MANUAL];return l.map(p=>`<option>${esc(p)}</option>`).join('')}
function novoHtml(e,soManual){
  const op=ME.perfil==='OPERADOR',prox=(+e.lote||0)+1;
  return `${soManual?`<div class="card" style="border-left:5px solid var(--ac)"><b>${M.nome} com ciclo em andamento (lote ${esc(e.aberto)}).</b> Você está registrando uma <b>limpeza manual</b>, que não usa a máquina. <button class="btn sec mini" id="t_volta" type="button">Voltar ao ciclo em andamento</button></div>`:''}
  <div class="card"><h2 id="t_tit">Novo ciclo · ${M.nome}</h2><div class="g">
   <div><label for="t_mat">Matrícula do operador (digite ou bipe)</label><input id="t_mat" autocomplete="off" inputmode="numeric"><div id="nomeOp"></div></div>
   <div><label for="t_exe">Executor</label><select id="t_exe" ${soManual?'disabled':''}><option value="CME">CME</option><option value="ENGENHARIA">Engenharia clínica</option></select></div>
   <div><label for="t_prog">Programa</label><select id="t_prog">${progOpts(false,soManual)}</select></div>
   <div><label for="t_lote" id="t_lotel">Lote (próximo: ${prox})</label><input id="t_lote" value="${prox}" inputmode="numeric" readonly></div>
   <div><label for="t_turno">Turno (automático${op?'':'; você pode corrigir'})</label><select id="t_turno" ${op?'disabled':''}>${TURNOS.map(x=>`<option ${x===turnoAuto()?'selected':''}>${x}</option>`).join('')}</select></div>
  </div></div>
  <div class="card" id="t_man" style="display:none;border-left:5px solid #e0a000;background:var(--wrb)"><b>Limpeza e desinfecção manual.</b> O material <b>não</b> foi lavado na termodesinfectora. O lote segue a numeração própria da limpeza manual (não usa o lote da máquina) e o registro já fica concluído ao salvar, sem ticket.</div>
  <div class="card" id="t_eng" style="display:none"><b>Ciclo da Engenharia clínica.</b> Sem itens. Fica registrado qual programa foi feito, separado da produção da CME (não entra nos números de produção).</div>
  <div class="card" id="t_ic"><h2>Itens do ciclo</h2><div style="display:flex;gap:10px;align-items:flex-end"><div style="flex:1"><label for="t_scan">Item (bipe a etiqueta ou digite código/nome e tecle Enter)</label><input id="t_scan" autocomplete="off" list="t_cat" placeholder="Nº do cadastro, código de barras/QR ou nome"></div><div style="width:96px"><label for="t_sq">Quantidade</label><input id="t_sq" type="number" min="1" max="999" value="1" inputmode="numeric" style="font-size:18px;font-weight:700;text-align:center"></div></div>
   <div id="previa"></div><div id="ultimo"></div>
   <datalist id="t_cat">${[...CAT,...CATP].map(c=>`<option value="${esc(c.item)}">`).join('')}</datalist>
   <div id="t_sug" style="margin-top:6px"></div>
   <div style="margin-top:6px"><button type="button" class="btn sec" id="t_abreNovo" style="padding:6px 10px;font-size:13px">Item não está na lista? Solicitar cadastro</button></div>
   <div id="t_novo" class="card" style="display:none;margin:8px 0 0;background:var(--in)"><b>Solicitar cadastro de item</b><p style="margin:4px 0 8px;color:var(--mut);font-size:13px">O item entra neste ciclo agora. O enfermeiro revisa, marca os programas em que ele pode ir e aprova depois; você não precisa esperar.</p>
    <div class="g"><div><label for="t_nin">Nome do item</label><input id="t_nin" autocomplete="off" maxlength="80"></div><div><label for="t_nis">Setor</label>${selSetor('t_nis')}</div></div>
    <div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="btn" id="t_envNovo">Solicitar cadastro e lançar</button><button type="button" class="btn sec" id="t_fechaNovo">Cancelar</button></div><div id="t_msgNovo" style="margin-top:6px"></div></div>
   <table id="t_lista"></table><div id="t_tot" style="margin-top:6px;font-weight:600"></div></div>
  <div class="acao"><div id="msg"></div><button class="btn" id="t_salvar">Iniciar ciclo e imprimir a folha</button></div>`}
function bindNovo(){
  lista();
  $('t_mat').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();nomeOp()}});$('t_mat').addEventListener('change',nomeOp);
  $('t_exe').onchange=atualiza;$('t_prog').onchange=atualiza;atualiza();
  $('t_scan').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();addItem($('t_scan').value.trim());$('t_scan').value=''}});
  $('t_scan').addEventListener('input',previa);$('t_sq').addEventListener('input',previa);
  $('t_sq').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();$('t_scan').focus()}});
  $('t_abreNovo').onclick=()=>abreNovo('');$('t_fechaNovo').onclick=()=>{$('t_novo').style.display='none'};$('t_envNovo').onclick=solicitaItem;
  $('t_sug').onclick=ev=>{const b=ev.target.closest('button[data-cod]');if(b){const c=[...CAT,...CATP].find(y=>String(y.codigo)===b.dataset.cod);if(c)poe(c)}};
  if($('t_volta'))$('t_volta').onclick=()=>{FMAN=false;itens=[];ULT='';render()};
  $('t_salvar').onclick=salvar;$('t_mat').focus()}
const modoManual=()=>!!$('t_prog')&&$('t_prog').value===PROG_MANUAL;
function atualiza(){
  const eng=$('t_exe').value==='ENGENHARIA',p=$('t_prog').value,so=FMAN;
  $('t_prog').innerHTML=progOpts(eng,so);if([...$('t_prog').options].some(o=>o.value===p))$('t_prog').value=p;
  const man=modoManual(),e=EST[man?MANUAL.id:M.id]||{},prox=(+e.lote||0)+1;
  $('t_lote').value=prox;$('t_lotel').textContent=man?'Lote da limpeza manual (próximo: '+prox+')':'Lote da '+M.nome+' (próximo: '+prox+')';
  $('t_tit').textContent=man?'Limpeza e desinfecção manual':'Novo ciclo · '+M.nome;
  $('t_man').style.display=man?'':'none';$('t_eng').style.display=eng?'':'none';$('t_ic').style.display=eng?'none':'';
  $('t_salvar').textContent=man?'Salvar limpeza manual e imprimir a folha':'Iniciar ciclo e imprimir a folha';
  if(eng&&itens.length){itens=[];ULT=''}
  lista()}
async function nomeOp(){
  const m=$('t_mat').value.trim();if(!m)return;const x=$('nomeOp');
  const s=await getDoc(doc(db,'colaboradores',m)).catch(()=>null),ok=s&&s.exists()&&s.data().ativo!==false;
  x.className=ok?'':'e';x.textContent=ok?s.data().nome:'Matrícula não cadastrada';if(ok&&$('t_ic').style.display!=='none')$('t_scan').focus()}

// ---------- Itens ----------
function achaItem(v){
  const pool=[...CAT,...CATP],n=norm(v),cand=[v],z=v.replace(/^0+(?=\d)/,'');if(z!==v)cand.push(z);
  const mt=v.match(/(?:cod(?:igo)?|id|item)\s*[=:]\s*([\w-]+)/i);if(mt)cand.push(mt[1]);
  if(/[\/=?&#|;]/.test(v)){const u=v.split(/[\/=?&#|;:\s]+/).filter(Boolean).pop();if(u&&u!==v)cand.push(u)}
  for(const k of cand){const c=pool.find(x=>String(x.codigo)===k);if(c)return[c]}
  const ex=pool.filter(x=>norm(x.item)===n);if(ex.length)return ex;
  if(n.length>=3)return pool.filter(x=>norm(x.item).includes(n)).slice(0,8);
  return[]}
const qtdSq=()=>{const e=$('t_sq'),v=Math.floor(+(e&&e.value)||1);return Math.max(1,Math.min(999,v))};
function previa(){
  const p=$('previa');if(!p)return;const v=($('t_scan').value||'').trim();if(v.length<2){p.textContent='';return}
  const r=achaItem(v),q=qtdSq(),prog=$('t_prog').value;
  if(r.length===1){const c=r[0],ok=c.status==='PENDENTE'||(c.programas||[]).includes(prog);
    p.innerHTML=`→ <b>${esc(c.item)}</b> · ${esc(c.setor||'sem setor')} · quantidade a lançar: <span class="big">${q}</span>${ok?'':' · <b style="color:var(--er)">não liberado para "'+esc(prog)+'"</b>'}`;return}
  p.innerHTML=r.length>1?r.length+' itens parecidos. Continue digitando ou tecle Enter para escolher.':'Nenhum item encontrado. Tecle Enter para solicitar o cadastro.'}
function naoLib(c,prog){
  const pl=c.programas||[];
  $('ultimo').innerHTML=`<div style="color:var(--er);font-weight:700">✖ ITEM NÃO LIBERADO PARA ESTE PROGRAMA: ${esc(c.item)} não pode ir em "${esc(prog)}".</div><div>${pl.length?'Programas liberados: '+esc(pl.join(', '))+'.':'Este item ainda não tem programa liberado.'} Escolha outro programa ou chame o enfermeiro para ajustar o cadastro.</div>`;
  $('previa').textContent='';$('t_sug').innerHTML='';$('t_scan').focus()}
function poe(c,q){
  const prog=$('t_prog').value,pend=c.status==='PENDENTE';
  if(!pend&&!(c.programas||[]).includes(prog))return naoLib(c,prog);
  q=q||qtdSq();
  if(q>=30&&!confirm('Lançar '+q+' unidades de "'+c.item+'"?\n\nConfira se a quantidade está certa.'))return;
  let f=itens.find(i=>i.item===c.item);if(f)f.qtd=(+f.qtd||0)+q;else{f={item:c.item,setor:c.setor||'',qtd:q,pend,cod:String(c.codigo||''),progs:c.programas||[]};itens.push(f)}
  ULT=c.item;$('t_sq').value=1;$('previa').textContent='';$('t_sug').innerHTML='';$('t_novo').style.display='none';lista();
  $('ultimo').innerHTML=`✔ <b>${esc(c.item)}</b> · lançado <span class="big">+${q}</span> · total deste item no ciclo: <span class="big">${f.qtd}</span>`;
  $('t_scan').focus()}
function addItem(v){
  if(!v)return;$('t_sug').innerHTML='';$('previa').textContent='';
  const r=achaItem(v);if(r.length===1)return poe(r[0]);
  if(r.length>1){$('t_sug').innerHTML='<div style="font-size:13px;color:var(--mut);margin-bottom:4px">Vários itens encontrados. Toque no correto:</div>'+r.map(c=>`<button type="button" class="btn sec" data-cod="${esc(c.codigo)}" style="margin:0 6px 6px 0;padding:6px 10px;font-size:13px">${esc(c.codigo)} · ${esc(c.item)}${c.status==='PENDENTE'?' (aguardando aprovação)':''}</button>`).join('');return}
  abreNovo(v)}
function abreNovo(v){
  $('t_novo').style.display='';$('t_nin').value=(/^\d+$/.test(v)||v.length>60)?'':v;
  $('t_msgNovo').textContent=v?'"'+v.slice(0,40)+'" não foi encontrado. Confira o nome e o setor e envie a solicitação.':'';$('t_nin').focus()}
async function criaComNumero(d){
  const mx=[...CAT,...CATP,...CADS].reduce((m,c)=>/^\d+$/.test(String(c.codigo))?Math.max(m,+c.codigo):m,0);let n;
  await runTransaction(db,async tx=>{
    const sr=doc(db,C.config,'seq'),sn=await tx.get(sr);n=Math.max(sn.exists()?(+sn.data().n||0):0,mx)+1;
    const cr=doc(db,C.itens,String(n));if((await tx.get(cr)).exists())throw new Error('Esse número acabou de ser usado. Tente de novo.');
    tx.set(sr,{n});tx.set(cr,d)});
  bumpCat();return n}
async function solicitaItem(){
  const x=$('t_msgNovo'),nm=$('t_nin').value.trim().replace(/\s+/g,' '),st=$('t_nis').value.trim(),prog=$('t_prog').value;
  if(nm.length<2)return x.textContent='Informe o nome do item.';
  if(!st)return x.textContent='Escolha o setor.';
  try{await sincCat()}catch(e){}
  const ja=[...CAT,...CATP].find(y=>norm(y.item)===norm(nm));
  if(ja){poe(ja);return msg('Este item já existe (nº '+ja.codigo+').','o')}
  x.textContent='Enviando…';
  try{
    // o programa do ciclo vai como sugestão; o enfermeiro confirma ou ajusta na aprovação
    const d={item:nm,setor:st,programas:prog&&prog!==PROG_TESTE?[prog]:[],status:'PENDENTE',ativo:false,solicitadoPor:ME.mat,solicitadoEm:serverTimestamp()};
    const n=await criaComNumero(d),c={codigo:String(n),...d};CATP.push(c);
    aud('SOLICITACAO_ITEM',n+' · '+nm);
    poe(c);const dl=$('t_cat');if(dl)dl.innerHTML+=`<option value="${esc(nm)}">`;
    msg('Solicitação nº '+n+' enviada ao enfermeiro. O item já está neste ciclo; pode continuar.','o');
  }catch(e){x.textContent='Erro: '+erro(e)}}
function lista(){
  const t=$('t_lista');if(!t)return;let n=0;const prog=$('t_prog')?$('t_prog').value:'';
  t.innerHTML=itens.length?'<tr><th>Item</th><th>Setor</th><th>Qtd</th><th></th></tr>'+itens.map((i,k)=>{n+=+i.qtd||0;
    return `<tr class="${i.item===ULT?'ult':''}"><td>${esc(i.item)}${i.pend?' <span class="tag" style="background:#8a5a00;color:#fff">aguardando aprovação do cadastro</span>':''}${liberado(i,prog)?'':' <span class="tag">não liberado para este programa</span>'}</td><td>${esc(i.setor)}</td><td><input type="number" min="1" value="${i.qtd}" data-k="${k}" class="q tq"></td><td><button class="x tx" data-d="${k}" aria-label="Remover">×</button></td></tr>`}).join(''):'';
  $('t_tot').textContent='Total de itens: '+n;
  t.querySelectorAll('.tq').forEach(i=>i.onchange=()=>{const it=itens[+i.dataset.k],v=Math.floor(+i.value);it.qtd=v>=1?Math.min(v,999):1;
    if(v>=30&&!confirm('Confirma '+v+' unidades de "'+it.item+'"?'))it.qtd=1;ULT=it.item;lista();$('ultimo').innerHTML='Quantidade de <b>'+esc(it.item)+'</b> corrigida para <span class="big">'+it.qtd+'</span>'});
  t.querySelectorAll('.tx').forEach(b=>b.onclick=()=>{itens.splice(+b.dataset.d,1);lista()})}

// ---------- Etapa 1: iniciar o ciclo (ou salvar a limpeza manual, que já fica concluída) ----------
async function salvar(){
  const man=modoManual(),L=man?MANUAL:M;
  const p={mat:$('t_mat').value.trim(),lote:$('t_lote').value.trim(),prog:$('t_prog').value,exe:man?'CME':$('t_exe').value,turno:ME.perfil==='OPERADOR'?turnoAuto():$('t_turno').value};
  const eng=p.exe==='ENGENHARIA',its=eng?[]:itens.filter(i=>+i.qtd>0),total=its.reduce((s,i)=>s+ +i.qtd,0);
  if(!/^\d{1,12}$/.test(p.mat))return msg('Informe a matrícula do operador (só números).');
  if(!p.prog)return msg('Escolha o programa.');
  if(p.prog===PROG_TESTE&&!eng)return msg('O ciclo de teste é só para a Engenharia clínica.');
  if(!eng&&!total)return msg('Lance ao menos um item.');
  const bl=its.filter(i=>!liberado(i,p.prog));
  if(bl.length)return msg('ITEM NÃO LIBERADO PARA "'+p.prog+'": '+bl.map(i=>i.item).join(', ')+'. Tire o item, troque o programa ou chame o enfermeiro para ajustar o cadastro.');
  msg('Salvando…','o');let lote=0;
  try{
    await runTransaction(db,async tx=>{
      const er=doc(db,C.estado,L.id),es=await tx.get(er),cs=await tx.get(doc(db,'colaboradores',p.mat));
      if(!cs.exists()||cs.data().ativo===false)throw new Error('Matrícula do operador não cadastrada.');
      const e=es.exists()?es.data():{},prox=(+e.lote||0)+1;
      if(!man&&e.aberto)throw new Error('A '+M.nome+' já tem um ciclo em andamento (lote '+e.aberto+'). Atualize a página e conclua esse ciclo primeiro.');
      if(+p.lote!==prox)throw new Error('O lote mudou: o próximo lote '+(man?'da limpeza manual':'da '+M.nome)+' é '+prox+'. Atualize a página e tente de novo.');
      lote=prox;
      tx.set(er,man?{lote:prox,atualizadoEm:serverTimestamp()}:{lote:prox,aberto:prox,atualizadoEm:serverTimestamp()},{merge:true});
      const d={maquina:L.nome,maqId:L.id,lote:prox,programa:p.prog,executor:p.exe,turno:p.turno,matricula:p.mat,operador:cs.data().nome||'',registradoPor:ME.mat,
        itens:its.map(i=>({item:i.item,setor:i.setor||'',qtd:+i.qtd,...(i.pend?{pend:true,cod:String(i.cod||'')}:{})})),total,criadoEm:serverTimestamp()};
      if(man)Object.assign(d,{status:'CONCLUIDO',temp:null,tempo:null,a0:null,concluidoPor:ME.mat,concluidoEm:serverTimestamp(),abaOrigem:M.nome});else d.status='ABERTO';
      tx.set(doc(db,C.ciclos,idCiclo(L,prox)),d);
    });
    const sn=await getDoc(doc(db,C.ciclos,idCiclo(L,lote)));
    itens=[];ULT='';FMAN=false;await loadEst();await render();
    msg(man?'Limpeza manual salva (lote manual '+lote+').':'Ciclo iniciado (lote '+lote+'). Quando a máquina terminar, preencha aqui os dados do ticket e conclua o ciclo.','o');
    if(sn.exists())imprimir(sn.data(),false);
    if(p.mat!==ME.mat){setAviso('Registro salvo. A matrícula usada ('+p.mat+') era diferente da matrícula que estava logada ('+ME.mat+'); por isso o sistema saiu. Entre com a sua matrícula.');setTimeout(()=>signOut(auth),1500)}
  }catch(err){msg(erro(err))}}

// ---------- Etapa 2: concluir o ciclo (dados do ticket) ----------
function concluirHtml(ab){
  const c=CAB,eng=c.executor==='ENGENHARIA';
  return `<div class="card" style="border-left:5px solid var(--ac)"><h2>${M.nome}: ciclo em andamento · lote ${esc(ab)}</h2>
   <p style="margin:0 0 6px">Programa: <b>${esc(c.programa)}</b>${eng?' · <b>Engenharia clínica</b>':''} · iniciado em ${fdt(c.criadoEm)} por ${esc(c.operador)} (mat. ${esc(c.matricula)})${eng?'':' · '+esc(c.total||0)+' item(ns)'}</p>
   <p class="mut" style="font-size:13px">Quando a máquina terminar: pegue o ticket impresso, confira os dados, preencha abaixo e grampeie o ticket na folha. A ${M.nome} só libera um ciclo novo depois que este for concluído.</p>
   <div class="g">
    <div><label for="t_res">Como terminou o ciclo?</label><select id="t_res"><option value="OK">Concluído normalmente</option><option value="FALHA">Falhou ou abortou</option></select></div>
    <div><label for="t_temp">Temperatura (°C)${eng?' (opcional)':''}</label><input id="t_temp" inputmode="decimal" autocomplete="off"></div>
    <div><label for="t_tempo">Tempo de exposição (min)${eng?' (opcional)':''}</label><input id="t_tempo" inputmode="decimal" autocomplete="off"></div>
    <div><label for="t_a0">A0${eng?' (opcional)':''}</label><input id="t_a0" inputmode="numeric" autocomplete="off"></div>
    <div id="t_fb" class="h"><label for="t_mf">Motivo da falha</label><select id="t_mf"><option value="">Selecione…</option>${FALHAS.map(x=>`<option>${esc(x)}</option>`).join('')}</select></div>
    <div id="t_fo" class="h"><label for="t_obs">Observação (opcional)</label><input id="t_obs" maxlength="120" autocomplete="off"></div>
   </div>
   <p id="t_fdica" class="mut h" style="font-size:13px">Na falha, preencha os parâmetros que o ticket mostrar (pode deixar em branco o que não houver). O enfermeiro revisa depois. Separe o material para reprocessar conforme a rotina da CME.</p>
   <div id="msg" style="margin-top:8px"></div>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="t_concl" type="button">Concluir ciclo</button><button class="btn sec" id="t_reimpA" type="button">Reimprimir a folha deste ciclo</button></div></div>
  <div class="card"><h2>Limpeza manual</h2><p class="mut" style="margin:0 0 8px">Material lavado à mão, sem usar a máquina? Registre aqui. Tem lote próprio e não interfere no ciclo em andamento.</p><button class="btn sec" id="t_irMan" type="button">Registrar ${esc(PROG_MANUAL)}</button></div>`}
function bindConcluir(){
  const ab=CAB.lote,vis=()=>{const f=$('t_res').value==='FALHA';$('t_fb').className=$('t_fo').className=f?'':'h';$('t_fdica').className=f?'mut':'mut h';$('t_concl').textContent=f?'Registrar falha':'Concluir ciclo';$('t_concl').style.background=f?'#b3261e':''};
  $('t_res').onchange=vis;vis();$('t_concl').onclick=()=>concluir(ab);$('t_reimpA').onclick=()=>reimprimir(String(ab),M.id);
  $('t_irMan').onclick=()=>{FMAN=true;itens=[];ULT='';render()};$('t_temp').focus()}
async function concluir(ab){
  const ok=$('t_res').value==='OK',eng=CAB&&CAB.executor==='ENGENHARIA',v={temp:num($('t_temp').value),tempo:num($('t_tempo').value),a0:num($('t_a0').value,true)};
  for(const k of Object.keys(FAIXA)){const[a,b,nome,un]=FAIXA[k],x=v[k];
    if(x==null){if(ok&&!eng)return msg('Informe '+nome.toLowerCase()+' (está no ticket da máquina).');continue}
    if(Number.isNaN(x))return msg(nome+': digite só números.');
    if(x<a||x>b)return msg(nome+' '+fmtNum(x)+(un?' '+un:'')+' parece errado. Confira no ticket.')}
  const mf=$('t_mf').value,obs=($('t_obs').value||'').trim();
  if(!ok&&!mf)return msg('Escolha o motivo da falha.');
  const par='Temperatura: '+(v.temp==null?'—':fmtNum(v.temp)+' °C')+'\nTempo: '+(v.tempo==null?'—':fmtNum(v.tempo)+' min')+'\nA0: '+(v.a0==null?'—':v.a0);
  if(!confirm(ok?'Concluir o lote '+ab+' da '+M.nome+'?\n\n'+par:'Registrar o lote '+ab+' da '+M.nome+' como FALHA?\n\nMotivo: '+mf+'\n'+par+'\n\nO enfermeiro vai revisar.'))return;
  msg('Salvando…','o');
  try{
    await runTransaction(db,async tx=>{
      const cr=doc(db,C.ciclos,idCiclo(M,ab)),er=doc(db,C.estado,M.id),cs=await tx.get(cr),es=await tx.get(er);
      if(!cs.exists())throw new Error('Ciclo não encontrado.');
      if(cs.data().status!=='ABERTO')throw new Error('Este ciclo já foi concluído por outra pessoa. Atualize a página.');
      const u={status:ok?'CONCLUIDO':'FALHA',temp:v.temp,tempo:v.tempo,a0:v.a0,concluidoPor:ME.mat,concluidoEm:serverTimestamp()};
      if(!ok)Object.assign(u,{motivoFalha:mf,obsFalha:obs,revisao:'PENDENTE'});
      tx.update(cr,u);
      if(es.exists()&&+es.data().aberto===+ab)tx.set(er,{aberto:null,atualizadoEm:serverTimestamp()},{merge:true});
    });
    if(!ok)aud('FALHA_SINALIZADA',mf+(obs?' | '+obs:''),{maquina:M.nome,lote:+ab});
    await loadEst();await contaPend();await render();
    msg(ok?'Ciclo '+ab+' concluído. A '+M.nome+' está liberada para o próximo ciclo.':'Falha registrada no lote '+ab+'. O enfermeiro vai revisar. A '+M.nome+' está liberada.','o');
  }catch(err){msg(erro(err))}}
function perdidoHtml(ab){
  return `<div class="card"><h2>${M.nome}: ciclo em andamento (lote ${esc(ab)})</h2><p>Não encontrei os dados deste ciclo. ${n2()?'Confira e, se for o caso, libere a máquina.':'Chame o enfermeiro (nível 2) para liberar a máquina.'}</p>${n2()?'<button class="btn" id="t_lib" type="button">Liberar máquina</button>':''}<div id="msg" style="margin-top:8px"></div></div>`}
async function liberaMaq(ab){
  if(!n2()||!confirm('Liberar a '+M.nome+'? O lote '+ab+' fica sem conclusão.'))return;
  try{await setDoc(doc(db,C.estado,M.id),{aberto:null,atualizadoEm:serverTimestamp()},{merge:true});aud('MAQUINA_LIBERADA_SEM_CICLO','Lote '+ab,{maquina:M.nome});await loadEst();render()}catch(e){msg(erro(e))}}
async function salvaProgs(){
  const l=[...new Set($('t_pl').value.split(/\r?\n/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean))].filter(x=>x!==PROG_MANUAL),x=$('t_pmsg');
  if(!l.length)return x.textContent='Informe ao menos um programa.';
  if(l.includes(PROG_TESTE))return x.textContent='"'+PROG_TESTE+'" já existe para a Engenharia clínica; tire essa linha.';
  try{await setDoc(doc(db,C.config,'programas'),{lista:l,por:ME.mat,em:serverTimestamp()});PROGS=l;aud('PROGRAMAS',l.join('; '));x.textContent='Programas salvos.';
    $('t_pl').value=l.join('\n');const s=$('t_prog');if(s)atualiza()}
  catch(e){x.textContent='Erro: '+erro(e)}}

// ---------- Folha impressa ----------
const cb=(on,t)=>`<span class="op"><span class="cb">${on?'☒':'☐'}</span> ${esc(t)}</span>`;
function folha(c,reimp){
  const eng=c.executor==='ENGENHARIA',man=ehManual(c),its=c.itens||[],setores={};
  its.forEach(i=>{const k=i.setor||'Sem setor';(setores[k]=setores[k]||[]).push(i)});
  const nomes=Object.keys(setores);
  const blocos=nomes.map(k=>`<div class="setor"><table><tr><th colspan="2">${esc(k)}</th></tr>${setores[k].map(i=>`<tr><td>${esc(i.item)}</td><td style="width:11mm;text-align:center">${esc(i.qtd)}</td></tr>`).join('')}</table></div>`).join('');
  const rs=nomes.map(k=>[k,setores[k].reduce((x,i)=>x+(+i.qtd||0),0)]);let resumo='';
  for(let i=0;i<rs.length;i+=2){const a=rs[i],b=rs[i+1];resumo+=`<tr><td>${esc(a[0])}</td><td style="text-align:center;width:14mm">${a[1]}</td>${b?`<td>${esc(b[0])}</td><td style="text-align:center;width:14mm">${b[1]}</td>`:'<td></td><td></td>'}</tr>`}
  const progs=[...new Set([...PROGS,PROG_MANUAL,...(eng?[PROG_TESTE]:[]),c.programa])],reg=(c.maqId||c.maquina)+'_'+String(c.lote).padStart(6,'0');
  const pv=(x,u)=>x==null||x===''?'':'<b>'+esc(fmtNum(x))+'</b>'+(u?' '+u:'');
  const fa=c.status==='FALHA';
  const parte=man?`<div class="box" style="font-weight:normal;margin-top:2mm"><b>Limpeza e desinfecção manual:</b> o material não foi processado na termodesinfectora. Sem ticket de máquina.</div>`
    :`<table style="margin-top:2mm"><tr><th colspan="3">Parâmetros do ciclo (conferir no ticket da máquina)</th></tr>
    <tr><td style="height:9mm">Temperatura: ${pv(c.temp,'°C')}</td><td>Tempo de exposição: ${pv(c.tempo,'min')}</td><td>A0: ${pv(c.a0,'')}</td></tr>
    <tr><td colspan="3"><b>Resultado:</b> ${cb(c.status==='CONCLUIDO','Concluído normalmente')} ${cb(fa,'Falhou / abortou')}${fa?'<br>Motivo: '+esc(c.motivoFalha||'')+(c.obsFalha?' · '+esc(c.obsFalha):''):''}</td></tr></table>`;
  return `<div class="wrap"><div class="L">
   <table><tr><td colspan="2"><div class="hd"><img class="logo" src="${LOGO}" alt="Complexo Pequeno Príncipe"><div><h1>CME · Central de Material e Esterilização</h1>${man?'Limpeza e desinfecção manual':'Termodesinfectora'}${reimp?' &nbsp; <b>REIMPRESSÃO (2ª via)</b>':''}</div></div></td></tr>
   <tr><td><b>${man?'Local':'Termodesinfectora'}:</b> ${man?'Limpeza manual (sem máquina)':esc(c.maquina)}</td><td><b>${man?'Lote manual':'Lote'}:</b> <span style="font-size:14px"><b>${esc(c.lote)}</b></span></td></tr>
   <tr><td colspan="2"><b>${man?'Data/hora do registro':'Início do ciclo (registro)'}:</b> ${fdt(c.criadoEm)}${!man&&c.concluidoEm?' &nbsp; <b>Conclusão registrada:</b> '+fdt(c.concluidoEm):''}</td></tr>
   <tr><td colspan="2"><b>Programa:</b><div class="tipos">${progs.map(p=>cb(c.programa===p,p)).join('')}${cb(eng,'Engenharia clínica')}</div></td></tr>
   <tr><td><b>Turno:</b><div class="tipos">${TURNOS.map(x=>cb(c.turno===x,x)).join('')}</div></td><td><b>Operador:</b> ${esc(c.matricula)} · ${esc(c.operador)}</td></tr></table>
   ${eng?'<div class="box" style="font-weight:normal">Ciclo da Engenharia clínica (sem material).</div>':nomes.length?'<div class="cols" style="margin-top:2mm">'+blocos+'</div>':'<div class="box" style="font-weight:normal">Sem itens.</div>'}
   ${eng?'':`<table style="margin-top:2mm"><tr><th colspan="4">Relatório</th></tr>
    <tr><td>Programa</td><td colspan="3">${esc(c.programa)}</td></tr>
    <tr><th colspan="4">Quantidade por setor</th></tr>${resumo}
    <tr><td colspan="3"><b>Total de itens</b></td><td style="text-align:center"><b>${esc(c.total||0)}</b></td></tr></table>`}
   ${parte}
   <div class="box" style="height:15mm">Carimbo + Assinatura Técnico/Auxiliar:<br><span style="font-weight:normal">${esc(c.operador)} · mat. ${esc(c.matricula)}</span></div>
   <div class="box" style="height:15mm">Carimbo + Assinatura Enfermeiro:</div>
   <div class="rod"><span>${esc(FORM)}</span><span>Reg.: ${esc(reg)}</span></div>
  </div><div class="lado"><div class="imp">${man?'LIMPEZA MANUAL · SEM TICKET':'GRAMPEAR AQUI O TICKET DA MÁQUINA'}</div></div></div>`}
function imprimir(c,reimp){let f=$('folha');if(!f){f=document.createElement('div');f.id='folha';document.body.appendChild(f)}f.innerHTML=folha(c,reimp);setTimeout(()=>window.print(),200)}
async function reimprimir(n,onde){
  n=String(n||'').trim();if(!/^\d+$/.test(n))return msg('Informe o número do lote para reimprimir.');
  const L=LOCAIS.find(x=>x.id===onde)||M,nm=L.id===MANUAL.id?'limpeza manual':L.nome;
  try{const sn=await getDoc(doc(db,C.ciclos,idCiclo(L,n)));
    if(!sn.exists())return msg('Lote '+n+' não encontrado ('+nm+').');
    aud('REIMPRESSAO','Reimpressão',{maquina:L.nome,lote:+n});imprimir(sn.data(),true)}
  catch(e){msg('Não foi possível reimprimir: '+erro(e))}}

// ---------- Cadastro: itens (com programas liberados) e setores — nível 2 ----------
const STATUS={APROVADO:['ok','Aprovado'],PENDENTE:['pe','Pendente'],RECUSADO:['re','Recusado']};
const stOf=c=>c.status||'APROVADO';
async function renderCad(){
  VIEW='CAD';
  try{CADS=(await getDocs(collection(db,C.itens))).docs.map(d=>({codigo:d.id,...d.data()}))}catch(e){CADS=[]}
  CATP=CADS.filter(c=>c.status==='PENDENTE');
  CADS.sort((a,b)=>(stOf(a)==='PENDENTE'?0:1)-(stOf(b)==='PENDENTE'?0:1)||String(a.item).localeCompare(String(b.item),'pt-BR'));
  const np=CATP.length,semP=CADS.filter(c=>stOf(c)==='APROVADO'&&!(c.programas||[]).length).length;
  root.innerHTML=`${tabsHtml()}
  <div class="card"><h2>Itens da termodesinfectora</h2>
   ${np?`<div class="aviso" style="display:block">Há ${np} solicitação(ões) de cadastro aguardando aprovação. Use "Revisar" para conferir o setor e os programas antes de aprovar.</div>`:''}
   ${semP?`<div class="aviso" style="display:block">Há ${semP} item(ns) aprovado(s) sem nenhum programa liberado. Eles não podem ser lançados em ciclo nenhum até você marcar os programas (botão "Editar").</div>`:''}
   <div class="g"><div><label for="t_fs">Status</label><select id="t_fs"><option value="TODOS">Todos</option>${Object.keys(STATUS).map(k=>`<option value="${k}">${STATUS[k][1]}</option>`).join('')}</select></div>
   <div><label for="t_fbu">Buscar (código, item, setor ou programa)</label><input id="t_fbu" autocomplete="off"></div></div>
   <div class="tw"><table id="t_tcad"></table></div><div id="t_msgc" style="margin-top:8px"></div></div>
  <div class="card" id="t_fcad"><h2>Cadastrar item</h2><p style="margin:0 0 8px;color:var(--mut)">Esta lista é só da termodesinfectora (não mexe nos itens das autoclaves). Deixe o código vazio para o sistema dar o próximo número, ou digite o código da etiqueta. Marque em quais programas o item pode ir: na tela do ciclo, o item só é aceito nesses programas.</p>
   <div class="g"><div><label for="t_ic2">Nº / código (vazio = próximo número)</label><input id="t_ic2" placeholder="automático" autocomplete="off"></div><div><label for="t_in2">Descrição</label><input id="t_in2" maxlength="80" autocomplete="off"></div>
   <div><label for="t_is2">Setor</label>${selSetor('t_is2')}</div></div>
   <div style="margin-top:8px"><label>Programas em que este item pode ir</label>${progsCad().map(p=>`<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 0 0;font-weight:500;color:var(--tx)"><input type="checkbox" class="tck" value="${esc(p)}" style="width:auto;min-height:0"> ${esc(p)}</label>`).join('')}</div>
   <button class="btn" id="t_addi" style="margin-top:8px">Cadastrar item</button> <button class="btn sec" id="t_limpa" type="button" style="margin-top:8px">Limpar formulário</button><div id="t_msg2" style="margin-top:8px"></div></div>
  ${adm()?`<div class="card"><h2>Setores</h2><p class="mut" style="margin:0 0 8px">${SETPROPRIO?'Lista de setores da termodesinfectora.':'A termodesinfectora ainda não tem lista própria: abaixo aparecem os setores das autoclaves. Ao adicionar ou remover um setor aqui, a termo passa a ter a sua própria lista (a das autoclaves não muda).'}</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="t_sn" placeholder="Ex.: Centro Cirúrgico" style="max-width:260px" maxlength="40"><button class="btn" id="t_adds" type="button">Adicionar setor</button></div><div id="t_slist" style="margin-top:8px"></div><div id="t_msg5"></div></div>`:''}`;
  bindTabs();$('t_fs').value=FS;$('t_fbu').value=FB;tabela();
  $('t_fs').onchange=()=>{FS=$('t_fs').value;tabela()};$('t_fbu').oninput=()=>{FB=$('t_fbu').value;tabela()};
  $('t_addi').onclick=addCat;$('t_limpa').onclick=limpaForm;
  $('t_tcad').onclick=ev=>{const b=ev.target.closest('button[data-ac]');if(!b)return;const c=b.dataset.c;
    if(b.dataset.ac==='ok')decidir(c,'APROVADO');else if(b.dataset.ac==='no')decidir(c,'RECUSADO');else editar(c)};
  if($('t_adds')){$('t_adds').onclick=addSetor;listaSetores();$('t_slist').onclick=ev=>{const b=ev.target.closest('button[data-s]');if(b)tiraSetor(b.dataset.s)}}}
function tabela(){
  const q=FB.trim().toLowerCase();
  const l=CADS.filter(c=>(FS==='TODOS'||stOf(c)===FS)&&(!q||[c.codigo,c.item,c.setor,(c.programas||[]).join(' ')].some(v=>String(v||'').toLowerCase().includes(q))));
  $('t_tcad').innerHTML=l.length?'<tr><th>Código</th><th>Item</th><th>Setor</th><th>Programas liberados</th><th>Status</th><th></th></tr>'+l.map(c=>{
    const st=stOf(c),sd=STATUS[st]||STATUS.PENDENTE,pl=c.programas||[];let o='';
    if(c.solicitadoPor)o+='Solicitado por '+esc(c.solicitadoPor)+(dtc(c.solicitadoEm)?' em '+dtc(c.solicitadoEm):'');
    if(c.decididoPor)o+=(o?'<br>':'')+(st==='RECUSADO'?'Recusado':(c.solicitadoPor?'Solicitação aprovada':'Cadastrado'))+' por '+esc(c.decididoPor)+(dtc(c.decididoEm)?' em '+dtc(c.decididoEm):'');
    if(st==='RECUSADO'&&c.motivoRecusa)o+='<br>Motivo: '+esc(c.motivoRecusa);
    const bt=st==='PENDENTE'?`<button class="btn mini" data-ac="ok" data-c="${esc(c.codigo)}">Aprovar</button><button class="btn mini sec" data-ac="no" data-c="${esc(c.codigo)}">Recusar</button><button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Revisar</button>`:`<button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Editar</button>`;
    return `<tr><td>${esc(c.codigo)}</td><td>${esc(c.item)}</td><td>${esc(c.setor)}</td><td>${pl.length?esc(pl.join(', ')):'<span style="color:var(--er);font-weight:600">nenhum</span>'}${st==='PENDENTE'&&pl.length?'<span class="sub">sugerido na solicitação</span>':''}</td><td><span class="st ${sd[0]}">${sd[1]}</span>${o?`<span class="sub">${o}</span>`:''}</td><td>${bt}</td></tr>`}).join(''):'<tr><td>Nenhum item encontrado.</td></tr>'}
function limpaForm(){$('t_ic2').value='';$('t_in2').value='';$('t_is2').value='';document.querySelectorAll('.tck').forEach(k=>{k.checked=false});$('t_msg2').textContent=''}
function editar(cod){
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  $('t_ic2').value=c.codigo;$('t_in2').value=c.item||'';
  const s=$('t_is2');if(s.tagName==='SELECT'&&c.setor&&![...s.options].some(o=>o.value===c.setor)){const o=document.createElement('option');o.textContent=c.setor;s.appendChild(o)}
  s.value=c.setor||'';
  document.querySelectorAll('.tck').forEach(k=>{k.checked=(c.programas||[]).includes(k.value)});
  const fora=(c.programas||[]).filter(p=>!progsCad().includes(p));
  $('t_msg2').textContent=(stOf(c)==='PENDENTE'?'Revise os dados e os programas e clique em "Cadastrar item" para aprovar com os ajustes.':'Altere o que precisar e clique em "Cadastrar item".')+(fora.length?' Atenção: este item estava liberado para programa(s) que não existem mais na lista: '+fora.join(', ')+'.':'');
  $('t_fcad').scrollIntoView({behavior:'smooth'})}
async function addCat(){
  if(!n2())return;const x=$('t_msg2'),i=$('t_in2').value.trim().replace(/\s+/g,' '),s=$('t_is2').value.trim();let c=$('t_ic2').value.trim();
  const pr=[...document.querySelectorAll('.tck:checked')].map(k=>k.value);
  if(!i)return x.textContent='Informe a descrição do item.';
  if(!s)return x.textContent='Escolha o setor.';
  if(!pr.length)return x.textContent='Marque ao menos um programa em que o item pode ir.';
  if(c&&/[\/\s]/.test(c))return x.textContent='O código não pode ter "/" nem espaço.';
  const dup=CADS.find(y=>y.codigo!==c&&norm(y.item)===norm(i)&&stOf(y)!=='RECUSADO');
  if(dup&&!confirm('Já existe o item nº '+dup.codigo+' com essa descrição ('+dup.item+'). Cadastrar mesmo assim?'))return;
  try{
    const d={item:i,setor:s,programas:pr,status:'APROVADO',ativo:true,decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:''};
    if(!c)c=String(await criaComNumero(d));else{await setDoc(doc(db,C.itens,c),d,{merge:true});bumpCat()}
    aud('CADASTRO_ITEM',c+' · '+i+' · '+pr.join(', '));
    await renderCad();$('t_msg2').textContent='Item nº '+c+' cadastrado e aprovado. Liberado para: '+pr.join(', ')+'.';
  }catch(e){x.textContent='Erro: '+erro(e)}}
async function decidir(cod,st){
  if(!n2())return;let mot='';
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  if(st==='APROVADO'&&!(c.programas||[]).length){editar(cod);$('t_msg2').textContent='Este item não tem programa marcado. Marque os programas e clique em "Cadastrar item" para aprovar.';return}
  if(st==='APROVADO'&&!confirm('Aprovar "'+c.item+'" ('+(c.setor||'sem setor')+')?\n\nProgramas liberados: '+(c.programas||[]).join(', ')+'\n\nSe precisar mudar algo, cancele e use "Revisar".'))return;
  if(st==='RECUSADO'){const r=prompt('Motivo da recusa (opcional):');if(r===null)return;mot=r.trim()}
  try{
    await setDoc(doc(db,C.itens,cod),{status:st,ativo:st==='APROVADO',decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:mot},{merge:true});bumpCat();
    aud(st==='APROVADO'?'APROVACAO_ITEM':'RECUSA_ITEM',cod+' · '+c.item+(mot?' | '+mot:''));
    await renderCad();$('t_msgc').textContent=st==='APROVADO'?'Solicitação aprovada.':'Solicitação recusada.';
  }catch(e){$('t_msgc').textContent='Erro: '+erro(e)}}
function listaSetores(){const b=$('t_slist');if(b)b.innerHTML=SETORES.length?SETORES.map(x=>`<span class="tag" style="background:var(--in);color:var(--tx);margin:0 6px 6px 0">${esc(x)} <button class="x" data-s="${esc(x)}" aria-label="Remover ${esc(x)}">×</button></span>`).join(''):'<span class="mut">Nenhum setor cadastrado. Enquanto a lista estiver vazia, o setor do item é digitado à mão.</span>'}
async function gravaSetores(l,txt){
  try{await setDoc(doc(db,C.config,'setores'),{lista:l,por:ME.mat,em:serverTimestamp()});SETORES=l;SETPROPRIO=true;aud('SETORES',txt);await renderCad();$('t_msg5').textContent=txt}
  catch(e){$('t_msg5').textContent='Erro: '+erro(e)}}
async function addSetor(){
  const n=$('t_sn').value.trim().replace(/\s+/g,' '),x=$('t_msg5');if(!n)return x.textContent='Informe o nome do setor.';
  if(SETORES.some(y=>norm(y)===norm(n)))return x.textContent='Esse setor já existe.';
  await gravaSetores([...SETORES,n].sort((a,b)=>a.localeCompare(b,'pt-BR')),'Setor "'+n+'" adicionado.')}
async function tiraSetor(n){
  if(!confirm('Remover o setor "'+n+'" da lista da termodesinfectora?\n\nOs itens já cadastrados continuam com esse nome.'))return;
  await gravaSetores(SETORES.filter(y=>y!==n),'Setor "'+n+'" removido.')}

// ---------- Indicadores (nível 2) ----------
const SREV={PENDENTE:['pe','Aguardando revisão'],CONFIRMADA:['re','Falha confirmada'],RECUSADA:['ok','Não era falha']};
function periodo(){
  const hoje=civil(now()),t=new Date(hoje*864e5),Y=t.getUTCFullYear(),Mo=t.getUTCMonth();
  if(IND.per==='HOJE')return[sp(hoje),sp(hoje+1)];
  if(IND.per==='7D')return[sp(hoje-6),sp(hoje+1)];
  if(IND.per==='MES')return[sp(Date.UTC(Y,Mo,1)/864e5),sp(hoje+1)];
  if(IND.per==='MESANT')return[sp(Date.UTC(Y,Mo-1,1)/864e5),sp(Date.UTC(Y,Mo,1)/864e5)];
  return[sp(Date.parse(IND.de)/864e5),sp(Date.parse(IND.ate)/864e5+1)]}
const resItem=i=>{if(!i.pend)return{setor:i.setor||'Sem setor',item:i.item,ok:true};const c=IND.cat[i.cod];
  if(c&&c.status==='APROVADO'&&c.ativo!==false)return{setor:c.setor||'Sem setor',item:c.item||i.item,ok:true};return{setor:'Aguardando aprovação',item:i.item,ok:false}};
const perdeu=r=>r.status==='FALHA'&&r.revisao==='CONFIRMADA';
const media=l=>l.length?l.reduce((s,x)=>s+x,0)/l.length:null;
function calc(rows,ini,fim){
  const dias=Math.max(1,Math.round((fim-ini)/864e5)),R={dias,n:rows.length};
  const cme=rows.filter(r=>r.executor!=='ENGENHARIA'),eng=rows.filter(r=>r.executor==='ENGENHARIA'),prod=cme.filter(r=>!perdeu(r)),tot=r=>+r.total||0;
  R.cme=cme.filter(r=>!ehManual(r)).length;R.man=cme.filter(ehManual).length;R.eng=eng.length;R.itens=prod.reduce((s,r)=>s+tot(r),0);R.itensMan=prod.filter(ehManual).reduce((s,r)=>s+tot(r),0);R.abertos=rows.filter(r=>r.status==='ABERTO').length;
  R.fal=rows.filter(r=>r.status==='FALHA');R.falConf=R.fal.filter(perdeu);R.falPend=R.fal.filter(r=>r.revisao==='PENDENTE').length;
  R.pecasPerdidas=R.falConf.reduce((s,r)=>s+tot(r),0);
  R.porMaq=LOCAIS.map(m=>{const x=rows.filter(r=>r.maquina===m.nome),c=x.filter(r=>r.executor!=='ENGENHARIA');
    return{nome:m.id===MANUAL.id?'Limpeza manual':m.nome,cme:c.length,itens:c.filter(r=>!perdeu(r)).reduce((s,r)=>s+tot(r),0),eng:x.length-c.length,fal:x.filter(perdeu).length}});
  const cnt=(l,f)=>{const o={};l.forEach(r=>{const k=f(r)||'—';o[k]=(o[k]||0)+1});return Object.entries(o).sort((a,b)=>b[1]-a[1])};
  R.porProg=cnt(cme,r=>r.programa);R.engProg=cnt(eng,r=>r.programa);R.porTurno=TURNOS.map(t=>[t,cme.filter(r=>r.turno===t).length]);
  R.itensTurno=TURNOS.map(t=>[t,prod.filter(r=>r.turno===t).reduce((s,r)=>s+tot(r),0)]);
  const sr={};cme.forEach(r=>{const d=civil(r.ms),k=dias>31?(new Date(d*864e5).getUTCFullYear()*12+new Date(d*864e5).getUTCMonth()):d;sr[k]=(sr[k]||0)+1});
  R.serie=Object.keys(sr).map(Number).sort((a,b)=>a-b).map(k=>[dias>31?String(k%12+1).padStart(2,'0')+'/'+Math.floor(k/12):lblDia(k),sr[k]]);
  const ss={},it={};R.pendItens=0;
  prod.forEach(r=>(r.itens||[]).forEach(i=>{const z=resItem(i),q=+i.qtd||0;ss[z.setor]=(ss[z.setor]||0)+q;if(!z.ok){R.pendItens+=q;return}it[z.item]=(it[z.item]||0)+q}));
  R.itensSetor=Object.entries(ss).sort((a,b)=>b[1]-a[1]);R.top=Object.entries(it).sort((a,b)=>b[1]-a[1]).slice(0,10);
  R.par=MAQS.map(m=>{const x=cme.filter(r=>r.maquina===m.nome&&r.status==='CONCLUIDO'),g=k=>x.map(r=>r[k]).filter(v=>typeof v==='number');
    const a0=g('a0');return{nome:m.nome,n:x.length,temp:media(g('temp')),tempo:media(g('tempo')),a0min:a0.length?Math.min(...a0):null,a0med:media(a0)}});
  return R}
const kp=(t,v)=>`<div class="kpi"><b>${t}</b><span>${v}</span></div>`;
const bars=l=>{const mx=Math.max(1,...l.map(x=>x[1]));return l.length?l.map(x=>`<div class="bar"><em>${esc(x[0])}</em><i style="width:${Math.max(2,Math.round(240*x[1]/mx))}px"></i><b>${x[1]}</b></div>`).join(''):'<p class="mut">Sem dados no período.</p>'};
const tb=(h,rs)=>`<div class="tw"><table><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr>${rs.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;
const r1=v=>v==null?'—':fmtNum(Math.round(v*10)/10);
function indHtml(R){
  const lab=r=>r.revisao==='PENDENTE'?`<button class="btn mini" data-rv="ok" data-id="${esc(r.id)}">Confirmar falha</button><button class="btn mini sec" data-rv="no" data-id="${esc(r.id)}">Não era falha</button>`:'';
  return `<div class="kpis">${kp('Ciclos na máquina (CME)',R.cme)}${kp('Limpezas manuais',R.man)}${kp('Itens processados',R.itens)}${kp('Ciclos da Engenharia',R.eng)}${kp('Falhas confirmadas',R.falConf.length)}${kp('Falhas a revisar',R.falPend)}${kp('Ciclos em andamento',R.abertos)}</div>
  <div class="card"><h2>Produção (CME)</h2><h3>Por termodesinfectora e limpeza manual</h3>${tb(['Onde','Registros da CME','Itens processados','Ciclos da Engenharia','Falhas confirmadas'],R.porMaq.map(a=>[a.nome,a.cme,a.itens,a.eng,a.fal]))}
   <p class="mut">"Itens processados" soma máquina e limpeza manual (${R.itensMan} item(ns) na limpeza manual).</p>
   <h3>${R.dias>31?'Registros por mês':'Registros por dia'}</h3>${bars(R.serie)}<h3>Por programa</h3>${bars(R.porProg)}<h3>Por turno</h3>${bars(R.porTurno)}<h3>Itens processados por turno</h3>${bars(R.itensTurno)}<h3>Itens processados por setor</h3>${bars(R.itensSetor)}
   ${R.pendItens?`<p class="mut">${R.pendItens} item(ns) lançado(s) ainda sem cadastro aprovado aparecem em "Aguardando aprovação". Depois da aprovação, entram no setor correto e em "Itens mais processados".</p>`:''}<h3>Itens mais processados</h3>${bars(R.top)}
   <p class="mut">Itens de ciclos com falha confirmada não entram na produção (aparecem em "Falhas").</p></div>
  <div class="card"><h2>Parâmetros registrados (ciclos concluídos na máquina)</h2>${tb(['Máquina','Ciclos','Temperatura média (°C)','Tempo médio (min)','Menor A0','A0 médio'],R.par.map(a=>[a.nome,a.n,r1(a.temp),r1(a.tempo),a.a0min==null?'—':a.a0min,a.a0med==null?'—':Math.round(a.a0med)]))}
   <p class="mut">Valores digitados a partir do ticket de cada ciclo. A limpeza manual não entra aqui.</p></div>
  <div class="card"><h2>Falhas</h2><div class="kpis">${kp('Registradas',R.fal.length)}${kp('Aguardando revisão',R.falPend)}${kp('Confirmadas',R.falConf.length)}${kp('Peças em ciclos com falha confirmada',R.pecasPerdidas)}</div>
   ${R.fal.length?tb(['Data','Máquina','Lote','Programa','Motivo','Registrada por','Situação',''],R.fal.slice().reverse().map(r=>{const s=SREV[r.revisao]||SREV.PENDENTE;
     return[dataHora(r.ms),esc(r.maquina),r.lote,esc(r.programa),esc(r.motivoFalha||'')+(r.obsFalha?'<span class="sub">'+esc(r.obsFalha)+'</span>':''),esc(r.concluidoPor||''),`<span class="st ${s[0]}">${s[1]}</span>${r.revisadoPor?`<span class="sub">por ${esc(r.revisadoPor)}${r.obsRevisao?' · '+esc(r.obsRevisao):''}</span>`:''}`,lab(r)]})):'<p class="mut">Nenhuma falha no período.</p>'}
   <p class="mut">"Confirmar falha": o ciclo não conta na produção. "Não era falha": o ciclo volta a contar normalmente.</p></div>
  <div class="card"><h2>Engenharia clínica</h2><div class="kpis">${kp('Ciclos no período',R.eng)}</div><h3>Por programa</h3>${bars(R.engProg)}<p class="mut">Estes ciclos ficam fora dos números de produção da CME.</p></div>`}
async function renderInd(){
  VIEW='IND';
  root.innerHTML=`${tabsHtml()}<div class="card"><h2>Indicadores da termodesinfectora</h2><div class="g">
   <div><label for="t_ip">Período</label><select id="t_ip"><option value="HOJE">Hoje</option><option value="7D">Últimos 7 dias</option><option value="MES">Mês atual</option><option value="MESANT">Mês anterior</option><option value="PERS">Personalizado</option></select></div>
   <div class="h" id="t_id1"><label for="t_ide">De</label><input type="date" id="t_ide"></div><div class="h" id="t_id2"><label for="t_iat">Até</label><input type="date" id="t_iat"></div>
   <div><label for="t_im">Onde</label><select id="t_im"><option value="TODAS">Todas (máquinas e manual)</option>${MAQS.map(m=>`<option>${m.nome}</option>`).join('')}<option value="${MANUAL.nome}">Limpeza manual</option></select></div></div>
   <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" id="t_iatu">Atualizar</button><button class="btn sec" id="t_ixls">Baixar Excel</button></div><div id="t_imsg" style="margin-top:8px"></div></div><div id="t_ires"></div>`;
  bindTabs();$('t_ip').value=IND.per;$('t_im').value=IND.maq;$('t_ide').value=IND.de;$('t_iat').value=IND.ate;
  const vis=()=>{$('t_id1').className=$('t_id2').className=$('t_ip').value==='PERS'?'':'h'};vis();
  $('t_ip').onchange=()=>{IND.per=$('t_ip').value;vis();if(IND.per!=='PERS')atualizaInd()};
  $('t_im').onchange=()=>{IND.maq=$('t_im').value;mostraInd()};
  $('t_iatu').onclick=atualizaInd;$('t_ixls').onclick=baixarExcel;
  $('t_ires').onclick=ev=>{const b=ev.target.closest('button[data-rv]');if(b)revisa(b.dataset.id,b.dataset.rv)};
  await atualizaInd()}
async function atualizaInd(){
  const m=$('t_imsg');if(!m)return;
  if(IND.per==='PERS'){IND.de=$('t_ide').value;IND.ate=$('t_iat').value;
    if(!IND.de||!IND.ate)return m.textContent='Informe as duas datas.';
    if(IND.de>IND.ate)return m.textContent='A data inicial é depois da final.';
    if((Date.parse(IND.ate)-Date.parse(IND.de))/864e5>366)return m.textContent='Escolha no máximo 1 ano.'}
  const[ini,fim]=periodo();m.textContent='Carregando…';
  try{
    const sn=await getDocs(query(collection(db,C.ciclos),where('criadoEm','>=',new Date(ini)),where('criadoEm','<',new Date(fim)),orderBy('criadoEm')));
    IND.rows=sn.docs.map(d=>{const x=d.data();return{...x,id:d.id,ms:tm(x.criadoEm)}});
    IND.cat={};try{await sincCat(true);[...CAT,...CATP].forEach(c=>{IND.cat[c.codigo]=c})}catch(e){}
  }catch(e){return m.textContent='Não foi possível carregar: '+erro(e)}
  IND.ini=ini;IND.fim=fim;mostraInd()}
function mostraInd(){
  const m=$('t_imsg');if(!m||!IND.fim)return;
  IND.f=IND.maq==='TODAS'?IND.rows:IND.rows.filter(r=>r.maquina===IND.maq);
  IND.R=calc(IND.f,IND.ini,IND.fim);
  IND.txt=lblDia(civil(IND.ini))+' a '+lblDia(civil(IND.fim-1))+' · '+(IND.maq==='TODAS'?'máquinas e limpeza manual':IND.maq===MANUAL.nome?'limpeza manual':IND.maq);
  m.textContent='Período: '+IND.txt+' · '+IND.f.length+' registro(s)';
  $('t_ires').innerHTML=indHtml(IND.R)}
async function revisa(id,acao){
  if(!n2())return;let obs='';
  if(acao==='no'){const r=prompt('Por que não era falha? (opcional)');if(r===null)return;obs=r.trim()}
  else if(!confirm('Confirmar a falha? O ciclo deixa de contar na produção.'))return;
  try{
    await setDoc(doc(db,C.ciclos,id),{revisao:acao==='ok'?'CONFIRMADA':'RECUSADA',revisadoPor:ME.mat,revisadoEm:serverTimestamp(),obsRevisao:obs},{merge:true});
    aud(acao==='ok'?'FALHA_CONFIRMADA':'FALHA_RECUSADA',id+(obs?' | '+obs:''));
    await contaPend();await atualizaInd();
  }catch(e){$('t_imsg').textContent='Erro: '+erro(e)}}
const SIT={ABERTO:'Em andamento',CONCLUIDO:'Concluído',FALHA:'Falha'};
async function baixarExcel(){
  const R=IND.R,m=$('t_imsg');if(!R)return;
  const onde=r=>ehManual(r)?'Limpeza manual':r.maquina;
  const cic=[['Data/hora (registro)','Onde','Lote','Programa','Executor','Turno','Matrícula','Operador','Total de itens','Situação','Temperatura (°C)','Tempo (min)','A0','Conclusão registrada','Concluído por','Motivo da falha','Observação da falha','Revisão da falha','Revisado por']];
  const ite=[['Data/hora (registro)','Onde','Lote','Programa','Item','Setor','Qtd','Situação']];
  IND.f.forEach(r=>{cic.push([dataHora(r.ms),onde(r),r.lote,r.programa,r.executor==='ENGENHARIA'?'Engenharia clínica':'CME',r.turno,r.matricula,r.operador,r.total||0,SIT[r.status]||r.status,r.temp??'',r.tempo??'',r.a0??'',r.concluidoEm?dataHora(tm(r.concluidoEm)):'',r.concluidoPor||'',r.motivoFalha||'',r.obsFalha||'',r.revisao?((SREV[r.revisao]||[])[1]||r.revisao):'',r.revisadoPor||'']);
    (r.itens||[]).forEach(i=>{const z=resItem(i);ite.push([dataHora(r.ms),onde(r),r.lote,r.programa,z.item,z.setor,i.qtd,perdeu(r)?'Falha confirmada':SIT[r.status]||r.status])})});
  const res=[['Indicadores da termodesinfectora'],['Período',IND.txt],[],['Ciclos na máquina (CME)',R.cme],['Limpezas manuais',R.man],['Itens processados (máquina + manual)',R.itens],['Itens na limpeza manual',R.itensMan],['Ciclos da Engenharia clínica',R.eng],['Falhas registradas',R.fal.length],['Falhas confirmadas',R.falConf.length],['Falhas aguardando revisão',R.falPend],['Peças em ciclos com falha confirmada',R.pecasPerdidas],['Ciclos em andamento',R.abertos],[],['Onde','Registros da CME','Itens','Ciclos da Engenharia','Falhas confirmadas']];
  R.porMaq.forEach(a=>res.push([a.nome,a.cme,a.itens,a.eng,a.fal]));
  res.push([],['Por programa']);R.porProg.forEach(x=>res.push(x));res.push([],['Itens por setor']);R.itensSetor.forEach(x=>res.push(x));res.push([],['Itens por turno']);R.itensTurno.forEach(x=>res.push(x));res.push([],['Itens mais processados']);R.top.forEach(x=>res.push(x));
  res.push([],['Parâmetros (ciclos concluídos na máquina)'],['Máquina','Ciclos','Temperatura média','Tempo médio','Menor A0','A0 médio']);R.par.forEach(a=>res.push([a.nome,a.n,a.temp==null?'':Math.round(a.temp*10)/10,a.tempo==null?'':Math.round(a.tempo*10)/10,a.a0min??'',a.a0med==null?'':Math.round(a.a0med)]));
  res.push([],['Engenharia clínica por programa']);R.engProg.forEach(x=>res.push(x));
  const nome='Termodesinfectora '+lblDia(civil(IND.ini))+' a '+lblDia(civil(IND.fim-1)),baixa=(blob,ext)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=nome.replace(/\//g,'-')+ext;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000)};
  m.textContent='Gerando arquivo…';
  try{
    const X=await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs'),wb=X.utils.book_new();
    [['Resumo',res],['Registros',cic],['Itens',ite]].forEach(([n,a])=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(a),n));
    baixa(new Blob([X.write(wb,{bookType:'xlsx',type:'array'})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'.xlsx');
    m.textContent='Excel gerado (abas Resumo, Registros e Itens).';
  }catch(e){
    const csv='\ufeff'+cic.map(l=>l.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
    baixa(new Blob([csv],{type:'text/csv;charset=utf-8'}),'.csv');
    m.textContent='Não consegui carregar o gerador de Excel. Baixei os registros em CSV, que abre no Excel.'}}

// ===== Entrada do módulo (chamada pela base) =====
export async function abrir(){
  VIEW='';FMAN=false;itens=[];ULT='';M=MAQS[0];
  await loadCfg();
  try{await sincCat()}catch(e){CAT=[];CATP=[]}
  await loadEst();await contaPend();
  // abre direto na máquina que tem ciclo em andamento, se houver
  const ab=MAQS.find(m=>(EST[m.id]||{}).aberto);if(ab)M=ab;
  await render();
}
