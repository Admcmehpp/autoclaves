// ===== Módulo Termodesinfectora: registro do ciclo + folha impressa, limpeza manual, itens por programa, setores, falhas, Engenharia clínica, indicadores =====
// Grava só nas coleções termo_ciclos, termo_estado, termo_itens, termo_config e termo_auditoria.
// Dos dados que já existem, este módulo só LÊ: colaboradores (nome do operador) e config/setores
// (lista de setores das autoclaves, usada só enquanto a Termodesinfectora não tiver a lista própria).
import {signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {doc,getDoc,getDocs,setDoc,addDoc,deleteDoc,collection,runTransaction,serverTimestamp,query,where,orderBy} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {$,LOGO,ME,auth,civil,dataHora,db,dtc,esc,lblDia,msg,norm,now,root,setAviso,sp,tm} from './core.js';
import {TST,cn,bloqTeste,faixaTeste,ligaTeste} from './teste.js';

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
const FALHAS=['Alarme ou falha da máquina','Teste de limpeza reprovado','Parâmetro fora do padrão na fita','Falta de energia','Falta de água ou de insumo','Carga mal posicionada','Outro'];
const TURNOS=['Dia 1','Noite 1','Dia 2','Noite 2'];
const ANCORA=Date.UTC(2026,11,20)/864e5; // mesma escala das autoclaves: 20/12/2026 é dia do grupo 1
const C={get ciclos(){return cn('termo_ciclos')},get estado(){return cn('termo_estado')},itens:'termo_itens',config:'termo_config',get aud(){return cn('termo_auditoria')}};
const XLSXURL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs';

// ---------- Estado da tela ----------
let M=MAQS[0],VIEW='',EST={},CAT=[],CATP=[],CADS=[],SETORES=[],SETPROPRIO=false,PROGS=[],itens=[],ULT='',FS='TODOS',MOSTRA='ULT',FB='',PFALHA=0;
let IND={per:'MES',de:'',ate:'',maq:'TODAS',rows:[],ini:0,fim:0,R:null,cat:{}};

const n2=()=>!!ME&&ME.perfil!=='OPERADOR';
const adm=()=>!!ME&&ME.perfil==='ADMIN';
const idCiclo=(m,l)=>m.id+'_'+String(l).padStart(6,'0');
const ehManual=c=>c&&(c.maqId===MANUAL.id||c.programa===PROG_MANUAL);
const progsCad=()=>[...PROGS,PROG_MANUAL]; // programas que podem ser marcados no cadastro do item
// Item pode ir neste programa? (item aguardando aprovação passa; o enfermeiro confere na aprovação)
const liberado=(i,prog)=>i.pend||(i.progs||[]).includes(prog);
// Item proibido no programa da máquina, mas liberado na limpeza manual: entra no mesmo lançamento e, ao salvar, vai para um ciclo de limpeza manual separado
const vaiManual=(i,prog)=>!!prog&&prog!==PROG_MANUAL&&prog!==PROG_TESTE&&!liberado(i,prog)&&(i.progs||[]).includes(PROG_MANUAL);
const cVai=(c,prog)=>vaiManual({pend:c.status==='PENDENTE',progs:c.programas||[]},prog);
// Peças com número (ex.: espaçador de TQT nº 15): cada peça é uma linha e tem a sua contagem de usos
const refId=r=>String(r||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/[^0-9A-Z_-]+/g,'-').slice(0,40);
const simNao=v=>['sim','s','x','1','true','verdadeiro'].includes(norm(v));
const nomeIt=i=>esc(i.item)+(i.ref?' · nº '+esc(i.ref):'')+(i.tam?' · tam. '+esc(i.tam):'');
// O que o técnico informa em cada peça: nº da peça, tamanho ou os dois
const IDENT={'':'Nada (lança só a quantidade)',NUM:'Nº da peça',TAM:'Tamanho',AMBOS:'Nº da peça e tamanho'};
const identOf=c=>c.pedeRef&&c.pedeTam?'AMBOS':c.pedeRef?'NUM':c.pedeTam?'TAM':'';
const porPeca=c=>!!(c.pedeRef||c.pedeTam);
// Item usado em vários setores: o técnico divide a quantidade por setor antes de salvar
const setsOf=c=>Array.isArray(c.setores)&&c.setores.length?c.setores:[c.setor].filter(Boolean);
const multi=i=>!i.pend&&(i.setores||[]).length>1;
const listaSet=t=>[...new Set(String(t||'').split(/[;\n]/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean))];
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
const infoCad=c=>[c.pedeRef?'pede nº da peça'+(temFaixa(c)?' ('+faixaTxt(c)+')':''):'',c.pedeTam?'pede tamanho'+(tamLista(c.tamanhos).length?' ('+tamLista(c.tamanhos).join('; ')+')':''):'',c.obs?'Obs.: '+c.obs:''].filter(Boolean).join(' · ');
// Lê "0-20", "0 a 20" ou "0 até 20" → [0,20]
function leFaixa(t){t=String(t||'').trim();if(!t)return null;const m=t.match(/^(\d{1,6})\s*(?:-|a|até|ate)\s*(\d{1,6})$/i);if(!m)return false;const a=+m[1],b=+m[2];return a<=b?[a,b]:false}
function turnoAuto(ms){
  const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms??now())).forEach(x=>{p[x.type]=+x.value});
  const h=p.hour,dia=Date.UTC(p.year,p.month-1,p.day)/864e5,base=h>=7?dia:dia-1;
  const g=(((base-ANCORA)%2)+2)%2===0?1:2;
  return(h>=7&&h<19?'Dia ':'Noite ')+g}
const fdt=ts=>{const d=ts&&ts.toDate?ts.toDate():new Date();return d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})};
const aud=(acao,detalhe,extra)=>addDoc(collection(db,C.aud),{criadoEm:serverTimestamp(),matricula:ME.mat,acao,detalhe:String(detalhe||''),...(extra||{})}).catch(()=>{});
const erro=e=>{const t=String((e&&(e.code||e.message))||e);return /permission/i.test(t)?'Sem permissão. Confira se as regras novas do Firebase foram publicadas e entre novamente.':t};
const selSetor=id=>SETORES.length?`<select id="${id}"><option value="">Selecione…</option>${SETORES.map(x=>`<option>${esc(x)}</option>`).join('')}</select>`:`<input id="${id}" maxlength="40">`;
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
function tabsHtml(){setTimeout(()=>ligaTeste(()=>abrir()),0);return `${faixaTeste()}<div id="tabs">${MAQS.map(m=>`<button class="${!VIEW&&m.id===M.id?'on':''}" data-t="${m.id}">${m.nome}<small>Termodesinfectora</small></button>`).join('')}${n2()?`<button class="${VIEW==='CAD'?'on':''}" data-t="CAD">Cadastro<small>Itens, programas e setores</small></button><button class="${VIEW==='IND'?'on':''}" data-t="IND">Indicadores<small>Painel, falhas e Excel</small></button>`:''}</div>`}
function bindTabs(){document.querySelectorAll('#tabs button[data-t]').forEach(b=>b.onclick=async()=>{
  const t=b.dataset.t;if(t==='CAD')return renderCad();if(t==='IND')return renderInd();
  VIEW='';M=MAQS.find(m=>m.id===t)||MAQS[0];itens=[];ULT='';
  try{await sincCat()}catch(e){} // pega itens cadastrados ou aprovados há pouco
  await loadEst();render()})}

// ---------- Tela da máquina ----------
function render(){
  VIEW='';const e=EST[M.id]||{},prox=(+e.lote||0)+1,op=ME.perfil==='OPERADOR';
  root.innerHTML=`${tabsHtml()}<div id="t_av" class="aviso"></div>
  <div class="card"><h2 id="t_tit">Novo ciclo · ${M.nome}</h2><div class="g">
   <div><label for="t_prog">1 · Programa (ciclo)</label><select id="t_prog">${progOpts(false)}</select></div>
   <div><label for="t_mat">2 · Matrícula do operador (digite ou bipe)</label><input id="t_mat" autocomplete="off" inputmode="numeric"><div id="nomeOp"></div></div>
   <div><label for="t_lote" id="t_lotel">Lote (próximo: ${prox})</label><input id="t_lote" value="${prox}" inputmode="numeric" ${ME.perfil==='ADMIN'?'':'readonly'}>${ME.perfil==='ADMIN'?'<div style="font-size:12px;color:var(--mut);margin-top:3px">Administrador: pode lançar qualquer lote (fora da sequência). O sistema não deixa repetir um lote já salvo.</div>':''}</div>
   <div><label for="t_exe">Executor</label><select id="t_exe"><option value="CME">CME</option><option value="ENGENHARIA">Engenharia clínica</option></select></div>
   <div><label for="t_turno">Turno (automático${op?'':'; você pode corrigir'})</label><select id="t_turno" ${op?'disabled':''}>${TURNOS.map(x=>`<option ${x===turnoAuto()?'selected':''}>${x}</option>`).join('')}</select></div>
  </div></div>
  <div class="card" id="t_man" style="display:none;border-left:5px solid #e0a000;background:var(--wrb)"><b>Limpeza e desinfecção manual.</b> O material <b>não</b> foi lavado na termodesinfectora. O lote segue a numeração própria da limpeza manual (não usa o lote da máquina).</div>
  <div class="card" id="t_eng" style="display:none"><b>Ciclo da Engenharia clínica.</b> Sem itens. Fica registrado qual programa foi feito, separado da produção da CME (não entra nos números de produção).</div>
  <div class="card" id="t_ic"><h2 style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">Itens do ciclo${INTEG.botao!==false?'<button type="button" class="btn sec mini" id="etqBtn" title="Emitir etiquetas sem sair do lançamento">🏷️ Etiquetas</button>':''}</h2><div id="etqPux"></div><div style="display:flex;gap:10px;align-items:flex-end"><div style="flex:1"><label for="t_scan">3 · Item (bipe a etiqueta ou digite código/nome e tecle Enter)</label><input id="t_scan" autocomplete="off" list="t_cat" placeholder="Nº do cadastro, código de barras/QR ou nome"></div><div><button type="button" class="btn sec lupa" id="t_lupa" title="Consultar todos os itens cadastrados" aria-label="Consultar todos os itens cadastrados">🔍+</button></div><div style="width:96px"><label for="t_sq">4 · Quantidade</label><input id="t_sq" type="number" min="1" max="999" value="1" inputmode="numeric" style="font-size:18px;font-weight:700;text-align:center"></div></div>
   <div id="t_busca" class="busca" style="display:none"></div>
   <div id="previa"></div><div id="ultimo"></div>
   <datalist id="t_cat">${[...CAT,...CATP].map(c=>`<option value="${esc(c.item)}">`).join('')}</datalist>
   <div id="t_sug" style="margin-top:6px"></div>
   <div style="margin-top:6px"><button type="button" class="btn sec" id="t_abreNovo" style="padding:6px 10px;font-size:13px">Item não está na lista? Solicitar cadastro</button></div>
   <div id="t_novo" class="card" style="display:none;margin:8px 0 0;background:var(--in)"><b>Solicitar cadastro de item</b><p style="margin:4px 0 8px;color:var(--mut);font-size:13px">O item entra neste ciclo agora. O enfermeiro revisa, marca os programas em que ele pode ir e aprova depois; você não precisa esperar.</p>
    <div class="g"><div><label for="t_nin">Nome do item</label><input id="t_nin" autocomplete="off" maxlength="80"></div><div><label for="t_nis">Setor</label>${selSetor('t_nis')}</div></div>
    <div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="btn" id="t_envNovo">Solicitar cadastro e lançar</button><button type="button" class="btn sec" id="t_fechaNovo">Cancelar</button></div><div id="t_msgNovo" style="margin-top:6px"></div></div>
   <table id="t_lista"></table><div id="t_tot" style="margin-top:6px;font-weight:600"></div></div>
  <div id="t_div" class="card" style="display:none;border:2px solid var(--ac)"></div>
  <div class="acao"><div id="msg"></div><button class="btn" id="t_salvar">Salvar ciclo e imprimir a folha</button></div>
  <details class="card"><summary>Ciclo com falha ou abortado</summary>
   <p style="margin:6px 0;color:var(--mut);font-size:13px">Use quando um ciclo que já foi salvo falhou, abortou ou teve o teste de limpeza reprovado. O enfermeiro revisa e confirma. Separe o material para reprocessar conforme a rotina da CME.</p>
   <div class="g"><div><label for="t_fl">Lote do ciclo (${M.nome})</label><input id="t_fl" inputmode="numeric" value="${e.lote||''}"></div>
   <div><label for="t_mf">Motivo</label><select id="t_mf"><option value="">Selecione…</option>${FALHAS.map(x=>`<option>${esc(x)}</option>`).join('')}</select></div>
   <div><label for="t_obs">Observação (opcional)</label><input id="t_obs" maxlength="120" autocomplete="off"></div></div>
   <button class="btn" id="t_fbtn" type="button" style="margin-top:8px;background:#b3261e">Sinalizar falha</button></details>
  <div class="card"><h2>Reimprimir folha</h2><div class="g"><div><label for="t_rm">Onde</label><select id="t_rm"><option value="${M.id}">${M.nome}</option><option value="${MANUAL.id}">Limpeza manual</option></select></div><div><label for="t_rl">Número do lote</label><input id="t_rl" inputmode="numeric"></div></div><button class="btn sec" id="t_reimp" type="button" style="margin-top:8px">Reimprimir</button></div>
  ${adm()?`<details class="card"><summary>Administração do módulo</summary>
   <h3>Programas da termodesinfectora</h3><p class="mut" style="font-size:13px">Um programa por linha, com o nome igual ao da máquina. A ordem aqui é a ordem da lista na tela e na folha impressa. "${esc(PROG_MANUAL)}" já existe e não precisa estar aqui.</p>
   <textarea id="t_pl" rows="6" style="width:100%;font:inherit;padding:8px;border:1.5px solid var(--bd);border-radius:10px;background:var(--in);color:var(--tx)">${esc(PROGS.join('\n'))}</textarea>
   <button class="btn" id="t_ps" type="button" style="margin-top:8px">Salvar programas</button><div id="t_pmsg" style="margin-top:6px"></div>
   <p class="mut" style="font-size:13px;margin-top:10px">Se mudar o nome de um programa, revise na aba Cadastro os itens liberados para ele. Os setores ficam na aba Cadastro.</p>${lotesHtml()}</details>`:''}`;
  avisoN2();bindTabs();lista();
  $('t_mat').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();nomeOp()}});$('t_mat').addEventListener('change',nomeOp);
  const vaiMat=()=>{if(!$('t_prog').value)return;const ok=$('nomeOp').textContent&&!$('nomeOp').className;if(!ok)return $('t_mat').focus();proxCampo()};
  $('t_exe').onchange=atualiza;$('t_prog').onchange=()=>{atualiza();vaiMat();puxaEtq()};atualiza();
  $('t_prog').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();vaiMat()}});
  $('t_scan').addEventListener('keydown',x=>{if(x.key==='Enter'){x.preventDefault();addItem($('t_scan').value.trim());$('t_scan').value=''}});
  $('t_scan').addEventListener('input',()=>{PEND=null;previa()});$('t_sq').addEventListener('input',previa);
  ligaQtd($('t_sq'),()=>PEND,c=>{PEND=null;poe(c,qtdSq())},()=>$('t_scan').focus(),t=>{$('previa').innerHTML='<b style="color:var(--er)">'+esc(t)+'</b>'});
  $('t_lupa').onclick=()=>{const pr=$('t_prog').value;abreBusca($('t_busca'),[...CAT,...CATP],c=>escolhe(c),c=>c.status!=='PENDENTE'&&!(c.programas||[]).includes(pr)&&!cVai(c,pr)?'não liberado para "'+pr+'"':'')};
  $('t_abreNovo').onclick=()=>abreNovo('');$('t_fechaNovo').onclick=()=>{$('t_novo').style.display='none'};$('t_envNovo').onclick=solicitaItem;
  $('t_sug').onclick=ev=>{const b=ev.target.closest('button[data-cod]');if(b){const c=[...CAT,...CATP].find(y=>String(y.codigo)===b.dataset.cod);if(c)escolhe(c)}};
  $('t_salvar').onclick=salvar;$('t_fbtn').onclick=sinalizaFalha;
  $('t_reimp').onclick=()=>reimprimir($('t_rl').value,$('t_rm').value);
  if($('t_ps'))$('t_ps').onclick=salvaProgs;
  if($('t_lxs'))$('t_lxs').onclick=salvaLotes;
  PEND=null;$('t_prog').focus();{const b=$('etqBtn');if(b)b.onclick=abreEtq}puxaEtq()}
function progOpts(eng){return '<option value="">Escolha o programa…</option>'+(eng?[...PROGS,PROG_TESTE]:[...PROGS,PROG_MANUAL]).map(p=>`<option>${esc(p)}</option>`).join('')}
const modoManual=()=>!!$('t_prog')&&$('t_prog').value===PROG_MANUAL;
function atualiza(){
  const eng=$('t_exe').value==='ENGENHARIA',p=$('t_prog').value;
  $('t_prog').innerHTML=progOpts(eng);if([...$('t_prog').options].some(o=>o.value===p))$('t_prog').value=p;
  const man=modoManual(),e=EST[man?MANUAL.id:M.id]||{},prox=(+e.lote||0)+1;
  $('t_lote').value=prox;$('t_lotel').textContent=man?'Lote da limpeza manual (próximo: '+prox+')':'Lote da '+M.nome+' (próximo: '+prox+')';
  $('t_tit').textContent=man?'Limpeza e desinfecção manual':'Novo ciclo · '+M.nome;
  $('t_man').style.display=man?'':'none';$('t_eng').style.display=eng?'':'none';$('t_ic').style.display=eng||!$('t_prog').value?'none':'';
  $('t_salvar').textContent=man?'Salvar limpeza manual e imprimir a folha':'Salvar ciclo e imprimir a folha';
  if(eng&&itens.length){itens=[];ULT=''}
  lista()}
async function nomeOp(){
  const m=$('t_mat').value.trim();if(!m)return;const x=$('nomeOp');
  const s=await getDoc(doc(db,'colaboradores',m)).catch(()=>null),ok=s&&s.exists()&&s.data().ativo!==false;
  x.className=ok?'':'e';x.textContent=ok?s.data().nome:'Matrícula não cadastrada';if(ok)proxCampo()}
// Depois da matrícula: com itens vai para o item; Engenharia vai para salvar; sem programa volta para o programa
function proxCampo(){if(!$('t_prog').value)return $('t_prog').focus();if($('t_ic').style.display!=='none')$('t_scan').focus();else $('t_salvar').focus()}
// Item escolhido: o cursor vai para a quantidade; Enter na quantidade lança e volta para o próximo item
let PEND=null;
function escolhe(c,tam){const prog=$('t_prog').value;PTAM=tam||'';if(c.status!=='PENDENTE'&&!(c.programas||[]).includes(prog)&&!cVai(c,prog)){PEND=null;return naoLib(c,prog)}
  PEND=c;$('t_sug').innerHTML='';const b=$('t_busca');if(b)b.style.display='none';$('t_scan').value='';
  $('previa').innerHTML=`→ <b>${esc(c.item)}</b>${PTAM?' · <b>tamanho '+esc(PTAM)+'</b>':''} · ${esc(setsOf(c).join(', ')||'sem setor')} · <b>digite a quantidade e tecle Enter</b>${cVai(c,prog)?'<br><b style="color:#8a5a00">Proibido em "'+esc(prog)+'": vai para a LIMPEZA E DESINFECÇÃO MANUAL (folha separada).</b>':''}${infoCad(c)?'<br><span style="color:var(--wr);font-weight:600">'+esc(infoCad(c))+'</span>':''}`;
  const q=$('t_sq');q.value=1;q.focus();q.select()}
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
  const volta=()=>{root.innerHTML='';root.appendChild(frag);loadEst().then(()=>{try{void 0}catch(e){}puxaEtq()}).catch(()=>{})};
  try{const E=await import('./etiquetas.js');await E.abrir({...{de:'termo',maq:M.id,prog:$('t_prog')?$('t_prog').value:'',man:modoManual()},voltar:volta})}
  catch(e){volta();msg('Não foi possível abrir as etiquetas: '+(e.message||e))}}

function addEtq(c,q,tam,id){const pend=c.status==='PENDENTE';
  if(porPeca(c)&&!pend){for(let k=0;k<q;k++)itens.push({item:c.item,setor:setsOf(c).length>1?'':(c.setor||''),setores:setsOf(c),qtd:1,pend:false,cod:String(c.codigo),progs:c.programas||[],pedeRef:!!c.pedeRef,pedeTam:!!c.pedeTam,tamanhos:tamLista(c.tamanhos),numDe:temFaixa(c)?c.numDe:null,numAte:temFaixa(c)?c.numAte:null,ref:'',tam:tam&&tamLista(c.tamanhos).includes(tam)?tam:'',etqIds:[id]});return}
  let f=itens.find(i=>i.item===c.item);if(f){f.qtd=(+f.qtd||0)+q;f.etqIds=[...(f.etqIds||[]),id]}
  else itens.push({item:c.item,setor:c.setor||'',setores:pend?[]:setsOf(c),div:{},qtd:q,pend,cod:String(c.codigo||''),progs:c.programas||[],etqIds:[id]})}
let PUXANDO=false;setInterval(()=>{try{if(ME&&!VIEW&&$('t_ic'))puxaEtq()}catch(e){}},60000);
async function puxaEtq(){
  if(INTEG.lanca===false||VIEW||PUXANDO||!$('t_ic')||$('t_ic').style.display==='none'||!$('t_lote')||!$('t_prog').value)return;
  const man=modoManual(),maq=man?MANUAL.id:M.id,lote=Math.floor(+$('t_lote').value||0);if(!lote)return;PUXANDO=true;
  try{const q=await getDocs(query(collection(db,cn('etq_emitidas')),where('lvM','==',maq),where('lvL','==',lote)));
    if((modoManual()?MANUAL.id:M.id)!==maq||VIEW||!$('t_ic'))return;
    const novos=q.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.status!=='CANCELADA'&&(r.tipo==='TER'||r.tipo==='DES')&&!jaPuxado(r.id));if(!novos.length)return;
    const ok=[],sem=[];
    for(const r of novos){const c=[...CAT,...CATP].find(x=>String(x.codigo)===String(r.cod));if(!c){sem.push(r.item||r.id);continue}
      const n=(r.codes||[r.id]).length;addEtq(c,n,r.tam||'',r.id);ok.push(n+'× '+(r.item||'')+(r.tam?' '+r.tam:''))}
    lista();const b=$('etqPux');
    if(b)b.innerHTML=(ok.length?`<div class="etqpux">🏷️ Entraram das etiquetas do ${man?'lote manual':'lote'} ${lote}: <b>${esc(ok.join(' · '))}</b>. Revise o setor e salve o ciclo.</div>`:'')+(sem.length?`<div class="etqpux er">Etiqueta de material que não está no cadastro da Termo: ${esc(sem.join(', '))}. Lance à mão.</div>`:'');
  }catch(e){}finally{PUXANDO=false}}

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
  const p=$('previa');if(!p)return;if(PEND)return;const v=($('t_scan').value||'').trim();if(v.length<2){p.textContent='';return}
  const r=achaItem(v),q=qtdSq(),prog=$('t_prog').value;
  if(r.length===1){const c=r[0],ok=c.status==='PENDENTE'||(c.programas||[]).includes(prog)||cVai(c,prog);
    p.innerHTML=`→ <b>${esc(c.item)}</b> · ${esc(setsOf(c).join(', ')||'sem setor')} · quantidade a lançar: <span class="big">${q}</span>${ok?'':' · <b style="color:var(--er)">não liberado para "'+esc(prog)+'"</b>'}${infoCad(c)?'<br><span style="color:var(--wr);font-weight:600">'+esc(infoCad(c))+'</span>':''}`;return}
  p.innerHTML=r.length>1?r.length+' itens parecidos. Continue digitando ou tecle Enter para escolher.':'Nenhum item encontrado. Tecle Enter para solicitar o cadastro.'}
function naoLib(c,prog){
  const pl=c.programas||[];
  $('ultimo').innerHTML=`<div style="color:var(--er);font-weight:700">✖ ITEM NÃO LIBERADO PARA ESTE PROGRAMA: ${esc(c.item)} não pode ir em "${esc(prog)}".</div><div>${pl.length?'Programas liberados: '+esc(pl.join(', '))+'.':'Este item ainda não tem programa liberado.'} Escolha outro programa ou chame o enfermeiro para ajustar o cadastro.</div>`;
  $('previa').textContent='';$('t_sug').innerHTML='';$('t_scan').focus()}
function poe(c,q){
  const prog=$('t_prog').value,pend=c.status==='PENDENTE';
  if(!pend&&!(c.programas||[]).includes(prog)&&!cVai(c,prog))return naoLib(c,prog);
  q=q||qtdSq();
  if(q>=30&&!confirm('Lançar '+q+' unidades de "'+c.item+'"?\n\nConfira se a quantidade está certa.'))return;
  if(porPeca(c)&&!pend){
    for(let k=0;k<q;k++)itens.push({item:c.item,setor:setsOf(c).length>1?'':(c.setor||''),setores:setsOf(c),qtd:1,pend:false,cod:String(c.codigo),progs:c.programas||[],pedeRef:!!c.pedeRef,pedeTam:!!c.pedeTam,tamanhos:tamLista(c.tamanhos),numDe:temFaixa(c)?c.numDe:null,numAte:temFaixa(c)?c.numAte:null,ref:'',tam:PTAM&&tamLista(c.tamanhos).includes(PTAM)?PTAM:''});
    PTAM='';ULT=c.item;$('t_sq').value=1;$('previa').textContent='';$('t_sug').innerHTML='';$('t_novo').style.display='none';lista();
    $('ultimo').innerHTML=`✔ <b>${esc(c.item)}</b> · ${q} peça(s). <b>Informe ${c.pedeRef&&c.pedeTam?'o número e o tamanho':c.pedeRef?'o número':'o tamanho'} de cada peça</b> na lista abaixo${c.pedeRef&&temFaixa(c)?' (nº de '+faixaTxt(c)+')':''}.${c.obs?'<br>Obs.: '+esc(c.obs):''}`;
    const vz=[...document.querySelectorAll('#t_lista .trf,#t_lista .ttm')].find(x=>!x.value);if(vz)vz.focus();return}
  let f=itens.find(i=>i.item===c.item);if(f)f.qtd=(+f.qtd||0)+q;else{f={item:c.item,setor:c.setor||'',setores:pend?[]:setsOf(c),div:{},qtd:q,pend,cod:String(c.codigo||''),progs:c.programas||[]};itens.push(f)}
  ULT=c.item;$('t_sq').value=1;$('previa').textContent='';$('t_sug').innerHTML='';$('t_novo').style.display='none';lista();
  $('ultimo').innerHTML=`✔ <b>${esc(c.item)}</b> · lançado <span class="big">+${q}</span> · total deste item no ciclo: <span class="big">${f.qtd}</span>${c.obs?'<br>Obs.: '+esc(c.obs):''}`;
  $('t_scan').focus()}
function addItem(v){
  if(!v)return;$('t_sug').innerHTML='';$('previa').textContent='';
  const ct=comTam(v);if(ct)return escolhe(ct.c,ct.tam);
  const r=achaItem(v);if(r.length===1)return escolhe(r[0]);
  if(r.length>1){$('t_sug').innerHTML='<div style="font-size:13px;color:var(--mut);margin-bottom:4px">Vários itens encontrados. Toque no correto:</div>'+r.map(c=>`<button type="button" class="btn sec" data-cod="${esc(c.codigo)}" style="margin:0 6px 6px 0;padding:6px 10px;font-size:13px">${esc(c.codigo)} · ${esc(c.item)}${c.status==='PENDENTE'?' (aguardando aprovação)':''}</button>`).join('');return}
  abreNovo(v)}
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
async function solicitaItem(){if(bloqTeste())return;
  const x=$('t_msgNovo'),nm=padNome($('t_nin').value),st=$('t_nis').value.trim(),prog=$('t_prog').value;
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
const faixaLin=i=>i.numDe!=null&&i.numAte!=null?`<span class="mut" style="font-size:13px">de ${i.numDe} a ${i.numAte}</span>`:'';
function divTxt(i){const d=Object.entries(i.div||{}).filter(([s,q])=>q>0);return d.length?d.map(([s,q])=>esc(s)+' '+q).join(' · '):''}
function setorCel(i,k){
  if(!multi(i))return esc(i.setor);
  if(porPeca(i))return `<select class="tse" data-k="${k}" style="min-height:36px"><option value="">setor…</option>${i.setores.map(s=>`<option ${s===i.setor?'selected':''}>${esc(s)}</option>`).join('')}</select>`;
  return `<span style="font-weight:600">Vários setores</span><span class="sub">${divTxt(i)||'dividir ao salvar'}</span>`}
function lista(){
  const t=$('t_lista');if(!t)return;let n=0;const prog=$('t_prog')?$('t_prog').value:'';
  t.innerHTML=itens.length?'<tr><th>Item</th><th>Setor</th><th>Qtd / nº da peça</th><th></th></tr>'+itens.map((i,k)=>{n+=+i.qtd||0;
    const tamCel=i.pedeTam?((i.tamanhos||[]).length?`<select class="ttm" data-k="${k}" style="width:130px;min-height:36px"><option value="">tamanho…</option>${i.tamanhos.map(t=>`<option ${t===i.tam?'selected':''}>${esc(t)}</option>`).join('')}</select>`:`<input class="ttm" data-k="${k}" value="${esc(i.tam)}" placeholder="tamanho" maxlength="20" autocomplete="off" style="width:110px;min-height:36px">`):'';
  const cel=porPeca(i)?(i.pedeRef?`<input class="trf" data-k="${k}" value="${esc(i.ref)}" placeholder="nº da peça" maxlength="30" autocomplete="off" style="width:130px;min-height:36px"> `:'')+tamCel+' '+(i.pedeRef?faixaLin(i):''):`<input type="number" min="1" value="${i.qtd}" data-k="${k}" class="q tq">`;
    return `<tr class="${i.item===ULT?'ult':''}"><td>${esc(i.item)}${i.pend?' <span class="tag" style="background:#8a5a00;color:#fff">aguardando aprovação do cadastro</span>':''}${liberado(i,prog)?'':vaiManual(i,prog)?' <span class="tag" style="background:#8a5a00;color:#fff">vai para a limpeza manual</span>':' <span class="tag">não liberado para este programa</span>'}</td><td>${setorCel(i,k)}</td><td>${cel}</td><td><button class="x tx" data-d="${k}" aria-label="Remover">×</button></td></tr>`}).join(''):'';
  $('t_tot').textContent='Total de itens: '+n;
  t.querySelectorAll('.tq').forEach(i=>i.onchange=()=>{const it=itens[+i.dataset.k],v=Math.floor(+i.value);it.qtd=v>=1?Math.min(v,999):1;
    if(v>=30&&!confirm('Confirma '+v+' unidades de "'+it.item+'"?'))it.qtd=1;ULT=it.item;lista();$('ultimo').innerHTML='Quantidade de <b>'+esc(it.item)+'</b> corrigida para <span class="big">'+it.qtd+'</span>'});
  t.querySelectorAll('.ttm').forEach(i=>{i.onchange=()=>setTam(+i.dataset.k,i.value);if(i.tagName==='INPUT')i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur()}}});
  t.querySelectorAll('.trf').forEach(i=>{i.onchange=()=>setRef(+i.dataset.k,i.value);i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur()}}});
  t.querySelectorAll('.tse').forEach(i=>i.onchange=()=>{const it=itens[+i.dataset.k];if(it)it.setor=i.value});
  t.querySelectorAll('.tq').forEach(i=>i.addEventListener('change',()=>{const it=itens[+i.dataset.k];if(it)it.div={}}));
  t.querySelectorAll('.tx').forEach(b=>b.onclick=()=>{const x=itens[+b.dataset.d];if(x&&x.etqIds&&!itens.some((o,j)=>j!==+b.dataset.d&&o.etqIds&&o.etqIds.some(y=>x.etqIds.includes(y))))x.etqIds.forEach(y=>REMOV.add(y));itens.splice(+b.dataset.d,1);fechaDiv();lista()})}
function proxVazio(){const nx=[...document.querySelectorAll('#t_lista .trf,#t_lista .ttm')].find(x=>!x.value);if(nx)nx.focus();else if($('t_scan'))$('t_scan').focus()}
function setTam(k,v){const it=itens[k];if(!it)return;it.tam=String(v||'').trim().replace(/\s+/g,' ').slice(0,20);lista();proxVazio()}
function setRef(k,v){
  const it=itens[k];if(!it)return;v=String(v||'').trim().slice(0,30);it.ref=v;
  if(v&&it.numDe!=null&&it.numAte!=null){const n=Number(v);if(!/^\d+$/.test(v)||n<it.numDe||n>it.numAte){it.ref='';lista();return msg('Número inválido para '+it.item+': use de '+it.numDe+' a '+it.numAte+'.')}it.ref=String(n)}
  if(it.ref&&itens.some((o,j)=>j!==k&&o.pedeRef&&o.cod===it.cod&&refId(o.ref)===refId(it.ref))){const r=it.ref;it.ref='';lista();return msg('O nº '+r+' de '+it.item+' já está neste ciclo.')}
  lista();
  proxVazio()}
// ---------- Subaba "Dividir por setor" (abre ao salvar quando há item de vários setores) ----------
function fechaDiv(){const d=$('t_div');if(d){d.style.display='none';d.innerHTML=''}}
function abreDiv(l){
  const d=$('t_div');if(!d)return;
  d.innerHTML=`<h2>Dividir por setor</h2><p class="mut" style="margin:0 0 8px">Estes itens vão para mais de um setor. Informe quanto foi para cada setor. A soma precisa ser igual à quantidade lançada.</p>`+
   l.map(i=>{const k=itens.indexOf(i);
     if(porPeca(i))return `<div style="padding:8px 0;border-top:1px solid var(--bd)"><b>${esc(i.item)}</b>${i.ref?' · nº '+esc(i.ref):''}${i.tam?' · tam. '+esc(i.tam):''}
       <label for="t_dp${k}" style="margin-top:4px">Setor desta peça</label><select id="t_dp${k}" class="tdp" data-k="${k}" style="max-width:280px"><option value="">Selecione…</option>${i.setores.map(s=>`<option ${s===i.setor?'selected':''}>${esc(s)}</option>`).join('')}</select></div>`;
     return `<div style="padding:8px 0;border-top:1px solid var(--bd)"><b>${esc(i.item)}</b> · total lançado: <span class="big">${i.qtd}</span>
       <div class="g" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:4px">${i.setores.map((s,j)=>`<div><label for="t_dv${k}_${j}">${esc(s)}</label><input id="t_dv${k}_${j}" class="tdv" data-k="${k}" data-s="${esc(s)}" type="number" min="0" max="999" inputmode="numeric" value="${(i.div||{})[s]||''}" style="font-size:18px;font-weight:700;text-align:center"></div>`).join('')}</div>
       <div class="tsum" data-k="${k}" style="margin-top:4px;font-weight:600"></div></div>`}).join('')+
   `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" id="t_divok" type="button">Confirmar divisão e salvar</button><button class="btn sec" id="t_divno" type="button">Voltar e corrigir</button></div>`;
  d.style.display='';
  const soma=k=>{const it=itens[k];let t=0;it.div={};d.querySelectorAll(`.tdv[data-k="${k}"]`).forEach(x=>{const v=Math.max(0,Math.floor(+x.value||0));if(v){it.div[x.dataset.s]=v;t+=v}});
    const e=d.querySelector(`.tsum[data-k="${k}"]`);if(e){const f=it.qtd-t;e.innerHTML=f===0?'<span style="color:var(--ok)">✔ Soma confere ('+t+')</span>':'<span style="color:var(--er)">Soma '+t+' de '+it.qtd+(f>0?' · faltam '+f:' · passou '+(-f))+'</span>'}return t===+it.qtd};
  const ks=[...new Set([...d.querySelectorAll('.tdv')].map(x=>+x.dataset.k))];ks.forEach(soma);
  d.querySelectorAll('.tdv').forEach(x=>{x.oninput=()=>soma(+x.dataset.k);x.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const all=[...d.querySelectorAll('.tdv,.tdp')],n=all[all.indexOf(x)+1];if(n)n.focus();else $('t_divok').focus()}}});
  d.querySelectorAll('.tdp').forEach(x=>x.onchange=()=>{itens[+x.dataset.k].setor=x.value});
  $('t_divno').onclick=()=>{fechaDiv();lista();msg('Divisão por setor não confirmada. Corrija e clique em salvar de novo.')};
  $('t_divok').onclick=()=>{const ruim=ks.filter(k=>!soma(k)).map(k=>itens[k].item),sp=[...d.querySelectorAll('.tdp')].filter(x=>!x.value).map(x=>itens[+x.dataset.k].item);
    if(ruim.length)return msg('A soma por setor não confere: '+ruim.join(', ')+'.');if(sp.length)return msg('Escolha o setor de cada peça: '+[...new Set(sp)].join(', ')+'.');
    lista();salvar()};
  msg('Divida por setor os itens marcados e confirme.','o');
  const f=d.querySelector('.tdv,.tdp');if(f)f.focus();d.scrollIntoView&&d.scrollIntoView({behavior:'smooth',block:'center'})}
// ---------- Salvar o ciclo (uma etapa: lança os itens, salva e imprime) ----------
const mapIts=l=>l.flatMap(i=>multi(i)&&!porPeca(i)?Object.entries(i.div).filter(([s,q])=>q>0).map(([s,q])=>({...i,setor:s,qtd:q})):[i]).map(i=>({item:i.item,setor:i.setor||'',qtd:+i.qtd,...(i.pend?{pend:true,cod:String(i.cod||'')}:{}),...(porPeca(i)?{cod:String(i.cod),...(i.pedeRef?{ref:i.ref}:{}),...(i.pedeTam?{tam:i.tam}:{})}:{})}));
async function salvar(){
  const man=modoManual(),L=man?MANUAL:M;
  const p={mat:$('t_mat').value.trim(),lote:$('t_lote').value.trim(),prog:$('t_prog').value,exe:man?'CME':$('t_exe').value,turno:ME.perfil==='OPERADOR'?turnoAuto():$('t_turno').value};
  const eng=p.exe==='ENGENHARIA',its=eng?[]:itens.filter(i=>+i.qtd>0),total=its.reduce((s,i)=>s+ +i.qtd,0);
  if(!/^\d{1,12}$/.test(p.mat))return msg('Informe a matrícula do operador (só números).');
  if(!p.prog)return msg('Escolha o programa.');
  if(p.prog===PROG_TESTE&&!eng)return msg('O ciclo de teste é só para a Engenharia clínica.');
  if(!eng&&!total)return msg('Lance ao menos um item.');
  const bl=its.filter(i=>!liberado(i,p.prog)&&!vaiManual(i,p.prog));
  if(bl.length)return msg('ITEM NÃO LIBERADO PARA "'+p.prog+'": '+bl.map(i=>i.item).join(', ')+'. Tire o item, troque o programa ou chame o enfermeiro para ajustar o cadastro.');
  const itsL=man||eng?[]:its.filter(i=>vaiManual(i,p.prog)),itsM=its.filter(i=>!itsL.includes(i));
  const pc=its.filter(porPeca),sem=pc.filter(i=>(i.pedeRef&&!i.ref)||(i.pedeTam&&!i.tam));
  if(sem.length)return msg('Informe o número e/ou o tamanho de cada peça: '+[...new Set(sem.map(i=>i.item))].join(', ')+'.');
  const pend=its.filter(i=>multi(i)&&(porPeca(i)?!i.setor:Object.values(i.div||{}).reduce((s,q)=>s+q,0)!==+i.qtd));
  if(pend.length)return abreDiv(its.filter(multi));
  fechaDiv();
  const adm=ME.perfil==='ADMIN';
  if(adm){if(!/^\d+$/.test(p.lote)||+p.lote<1)return msg('Informe um número de lote.');
    const px=(+(EST[man?MANUAL.id:M.id]||{}).lote||0)+1,lv=+p.lote;
    if(lv!==px&&!confirm('LOTE FORA DA SEQUÊNCIA\n\nO próximo lote '+(man?'da limpeza manual':'da '+M.nome)+' é '+px+' e você vai lançar o lote '+lv+'.\n'+(lv>px?'Depois deste, a numeração segue a partir do '+(lv+1)+'.':'A numeração continua no '+px+' (não volta).')+'\nFica registrado na auditoria.\n\nOK = lançar\nCancelar = voltar'))return}
  if(itsL.length){const pxL=(+(EST[MANUAL.id]||{}).lote||0)+1,nL=itsL.reduce((s,i)=>s+ +i.qtd,0);
    if(!confirm((itsM.length?'SEPARAR EM DUAS FOLHAS\n\n• '+M.nome+' ('+p.prog+'): '+itsM.reduce((s,i)=>s+ +i.qtd,0)+' item(ns)\n• Limpeza e desinfecção MANUAL (lote manual '+pxL+'): '+nL+' item(ns) proibido(s) em "'+p.prog+'": '+[...new Set(itsL.map(i=>i.item))].join(', ')+'\n\nSerão salvos 2 registros e impressas 2 folhas para assinar.':'Nenhum item deste lançamento pode ir em "'+p.prog+'".\n\nSalvar tudo como Limpeza e desinfecção MANUAL (lote manual '+pxL+')?')+'\n\nOK = salvar\nCancelar = voltar'))return}
  msg('Salvando…','o');let lote=0,fora=0,loteL=0;
  try{
    await runTransaction(db,async tx=>{
      // 1) leituras (o Firebase exige ler tudo antes de gravar)
      lote=0;loteL=0;fora=0;
      const er=doc(db,C.estado,L.id),es=await tx.get(er),cs=await tx.get(doc(db,'colaboradores',p.mat));
      const erL=itsL.length?doc(db,C.estado,MANUAL.id):null,esL=erL?await tx.get(erL):null;
      if(!cs.exists()||cs.data().ativo===false)throw new Error('Matrícula do operador não cadastrada.');
      const e=es.exists()?es.data():{},prox=(+e.lote||0)+1;
      if(itsM.length){
        if(adm){lote=+p.lote;if((await tx.get(doc(db,C.ciclos,idCiclo(L,lote)))).exists())throw new Error('O lote '+lote+' '+(man?'da limpeza manual':'da '+M.nome)+' já está salvo no sistema. Confira o número.');if(lote!==prox)fora=prox}
        else{if(+p.lote!==prox)throw new Error('O lote mudou: o próximo lote '+(man?'da limpeza manual':'da '+M.nome)+' é '+prox+'. Atualize a página e tente de novo.');lote=prox}}
      if(erL){const eL=esL.exists()?esL.data():{};loteL=(+eL.lote||0)+1}
      // 2) gravações
      const op=cs.data().nome||'';
      if(itsM.length){
        tx.set(er,{lote:Math.max(lote,+e.lote||0),atualizadoEm:serverTimestamp()},{merge:true});
        tx.set(doc(db,C.ciclos,idCiclo(L,lote)),{maquina:L.nome,maqId:L.id,lote,programa:p.prog,executor:p.exe,turno:p.turno,matricula:p.mat,operador:op,registradoPor:ME.mat,
          itens:mapIts(itsM),total:itsM.reduce((s,i)=>s+ +i.qtd,0),status:'CONCLUIDO',...(man?{abaOrigem:M.nome}:{}),...(loteL?{loteManual:loteL}:{}),criadoEm:serverTimestamp()})}
      if(erL){
        tx.set(erL,{lote:loteL,atualizadoEm:serverTimestamp()},{merge:true});
        tx.set(doc(db,C.ciclos,idCiclo(MANUAL,loteL)),{maquina:MANUAL.nome,maqId:MANUAL.id,lote:loteL,programa:PROG_MANUAL,executor:'CME',turno:p.turno,matricula:p.mat,operador:op,registradoPor:ME.mat,
          itens:mapIts(itsL),total:itsL.reduce((s,i)=>s+ +i.qtd,0),status:'CONCLUIDO',abaOrigem:M.nome,separadoDe:{maqId:M.id,maquina:M.nome,programa:p.prog,...(lote?{lote}:{})},criadoEm:serverTimestamp()})}
    });
    if(fora)try{await addDoc(collection(db,cn('auditoria')),{criadoEm:serverTimestamp(),autoclave:L.nome,lote,matricula:ME.mat,acao:'LOTE_FORA_SEQUENCIA',detalhe:'Administrador lançou o lote '+lote+' (o próximo da sequência era '+fora+')'})}catch(e){}
    const fl=[];if(lote){const sn=await getDoc(doc(db,C.ciclos,idCiclo(L,lote)));if(sn.exists())fl.push(sn.data())}
    if(loteL){const sl=await getDoc(doc(db,C.ciclos,idCiclo(MANUAL,loteL)));if(sl.exists())fl.push(sl.data())}
    itens=[];ULT='';await loadEst();render();
    msg(lote&&loteL?'Salvos: ciclo da '+M.nome+' (lote '+lote+') e limpeza manual (lote manual '+loteL+'). Imprima e assine as 2 folhas.':loteL&&!lote?'Limpeza manual salva (lote manual '+loteL+'). Imprima a folha.':(man?'Limpeza manual salva (lote manual ':'Ciclo salvo (lote ')+lote+'). Imprima a folha.','o');
    if(fl.length)imprimirVarios(fl,false);
    if(p.mat!==ME.mat){setAviso('Registro salvo. A matrícula usada ('+p.mat+') era diferente da matrícula que estava logada ('+ME.mat+'); por isso o sistema saiu. Entre com a sua matrícula.');setTimeout(()=>signOut(auth),1500)}
  }catch(err){msg(erro(err))}}
async function sinalizaFalha(){
  const l=($('t_fl').value||'').trim(),mf=$('t_mf').value,obs=($('t_obs').value||'').trim();
  if(!/^\d+$/.test(l))return msg('Informe o número do lote que falhou.');
  if(!mf)return msg('Escolha o motivo da falha.');
  const id=idCiclo(M,l);
  try{
    const cs=await getDoc(doc(db,C.ciclos,id));if(!cs.exists())return msg('Lote '+l+' não encontrado na '+M.nome+'.');
    const c=cs.data();if(c.status==='FALHA')return msg('Este ciclo já foi sinalizado com falha.');
    if(!confirm('Sinalizar o lote '+l+' da '+M.nome+' como FALHA?\n\nPrograma: '+c.programa+'\nMotivo: '+mf+'\n\nO enfermeiro vai revisar.'))return;
    await setDoc(doc(db,C.ciclos,id),{status:'FALHA',motivoFalha:mf,obsFalha:obs,revisao:'PENDENTE',sinalizadoPor:ME.mat,sinalizadoEm:serverTimestamp()},{merge:true});
    aud('FALHA_SINALIZADA',mf+(obs?' | '+obs:''),{maquina:M.nome,lote:+l});
    await contaPend();render();msg('Falha sinalizada no lote '+l+'. Aguardando a revisão do enfermeiro.','o');
  }catch(err){msg(erro(err))}}
async function salvaProgs(){if(bloqTeste())return;
  const l=[...new Set($('t_pl').value.split(/\r?\n/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean))].filter(x=>x!==PROG_MANUAL),x=$('t_pmsg');
  if(!l.length)return x.textContent='Informe ao menos um programa.';
  if(l.includes(PROG_TESTE))return x.textContent='"'+PROG_TESTE+'" já existe para a Engenharia clínica; tire essa linha.';
  try{await setDoc(doc(db,C.config,'programas'),{lista:l,por:ME.mat,em:serverTimestamp()});PROGS=l;aud('PROGRAMAS',l.join('; '));x.textContent='Programas salvos.';
    $('t_pl').value=l.join('\n');const s=$('t_prog');if(s)atualiza()}
  catch(e){x.textContent='Erro: '+erro(e)}}

// ---------- Numeração dos lotes (administrador): continuar a numeração que a máquina já tinha ----------
function lotesHtml(){
  return `<h3>Numeração dos lotes</h3><p class="mut" style="font-size:13px;margin:0 0 6px">Use para continuar a numeração que as máquinas já tinham. Informe o número do <b>próximo</b> lote de cada uma; o sistema segue a partir dele.</p>
   <div class="g">${LOCAIS.map(m=>`<div><label for="t_lx_${m.id}">${(m.id===MANUAL.id?'Limpeza manual':m.nome)} · próximo lote</label><input id="t_lx_${m.id}" inputmode="numeric" autocomplete="off" value="${(+(EST[m.id]||{}).lote||0)+1}"></div>`).join('')}</div>
   <button class="btn" id="t_lxs" type="button" style="margin-top:8px">Salvar numeração</button><div id="t_lxm" style="margin-top:6px"></div>`}
async function salvaLotes(){
  const x=$('t_lxm'),mud=[];
  for(const m of LOCAIS){
    const t=($('t_lx_'+m.id).value||'').trim(),cur=(+(EST[m.id]||{}).lote||0)+1,nm=(m.id===MANUAL.id?'Limpeza manual':m.nome);
    if(!/^\d{1,7}$/.test(t)||+t<1)return x.textContent=nm+': digite um número inteiro (ex.: 2350).';
    if(+t!==cur)mud.push({m,nm,de:cur,para:+t})}
  if(!mud.length)return x.textContent='Nada mudou.';
  x.textContent='Conferindo…';
  try{
    for(const c of mud)if(c.para<c.de){
      const q=(await getDocs(query(collection(db,C.ciclos),where('lote','>=',c.para)))).docs.map(d=>d.data()).filter(d=>d.maqId===c.m.id);
      if(q.length){const mx=Math.max(...q.map(d=>+d.lote));return x.textContent=c.nm+': já existem ciclos salvos com lote '+c.para+' ou maior (até o lote '+mx+'). Use um número a partir de '+(mx+1)+'.'}}
    if(!confirm('Mudar a numeração dos lotes?\n\n'+mud.map(c=>c.nm+': próximo lote '+c.de+' → '+c.para).join('\n')))return x.textContent='';
    for(const c of mud){await setDoc(doc(db,C.estado,c.m.id),{lote:c.para-1,atualizadoEm:serverTimestamp()},{merge:true});
      await (t=>aud('AJUSTE_LOTE',t))(c.nm+': próximo lote '+c.de+' → '+c.para)}
    await loadEst();render();
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}}
// ---------- Folha impressa (mesmo modelo das autoclaves) ----------
const cb=(on,t)=>`<span class="op"><span class="cb">${on?'☒':'☐'}</span> ${esc(t)}</span>`;
function folha(c,reimp){
  const eng=c.executor==='ENGENHARIA',man=ehManual(c),its=c.itens||[],setores={};
  its.forEach(i=>{const k=i.setor||'Sem setor';(setores[k]=setores[k]||[]).push(i)});
  const nomes=Object.keys(setores);
  const blocos=nomes.map(k=>`<div class="setor"><table><tr><th colspan="2">${esc(k)}</th></tr>${setores[k].map(i=>`<tr><td>${nomeIt(i)}</td><td style="width:11mm;text-align:center">${esc(i.qtd)}</td></tr>`).join('')}</table></div>`).join('');
  const rs=nomes.map(k=>[k,setores[k].reduce((x,i)=>x+(+i.qtd||0),0)]);let resumo='';
  for(let i=0;i<rs.length;i+=2){const a=rs[i],b=rs[i+1];resumo+=`<tr><td>${esc(a[0])}</td><td style="text-align:center;width:14mm">${a[1]}</td>${b?`<td>${esc(b[0])}</td><td style="text-align:center;width:14mm">${b[1]}</td>`:'<td></td><td></td>'}</tr>`}
  const progs=[...new Set([...PROGS,PROG_MANUAL,...(eng?[PROG_TESTE]:[]),c.programa])],reg=(c.maqId||c.maquina)+'_'+String(c.lote).padStart(6,'0');
  return `<div class="wrap"><div class="L">
   <table><tr><td colspan="2"><div class="hd"><img class="logo" src="${LOGO}" alt="Complexo Pequeno Príncipe"><div><h1>CME · Central de Material e Esterilização</h1>${man?'Limpeza e desinfecção manual':'Termodesinfectora'}${reimp?' &nbsp; <b>REIMPRESSÃO (2ª via)</b>':''}</div></div></td></tr>
   <tr><td><b>${man?'Local':'Termodesinfectora'}:</b> ${man?'Limpeza manual (sem máquina)':esc(c.maquina)}</td><td><b>${man?'Lote manual':'Lote'}:</b> <span style="font-size:14px"><b>${esc(c.lote)}</b></span></td></tr>
   <tr><td colspan="2"><b>Data/hora do registro:</b> ${fdt(c.criadoEm)}</td></tr>
   <tr><td colspan="2"><b>Programa:</b><div class="tipos">${progs.map(p=>cb(c.programa===p,p)).join('')}${cb(eng,'Engenharia clínica')}</div></td></tr>
   <tr><td><b>Turno:</b><div class="tipos">${TURNOS.map(x=>cb(c.turno===x,x)).join('')}</div></td><td><b>Operador:</b> ${esc(c.matricula)} · ${esc(c.operador)}</td></tr></table>
   ${eng?'<div class="box" style="font-weight:normal">Ciclo da Engenharia clínica (sem material).</div>':nomes.length?'<div class="cols" style="margin-top:2mm">'+blocos+'</div>':'<div class="box" style="font-weight:normal">Sem itens.</div>'}
   ${eng?'':`<table style="margin-top:2mm"><tr><th colspan="4">Relatório do ciclo</th></tr>
    <tr><td>Programa</td><td colspan="3">${esc(c.programa)}</td></tr>
    <tr><td>Turno</td><td colspan="3">${esc(c.turno)}</td></tr>
    <tr><th colspan="4">Quantidade por setor</th></tr>${resumo}
    <tr><td colspan="3"><b>Total de itens</b></td><td style="text-align:center"><b>${esc(c.total||0)}</b></td></tr></table>`}
   ${c.separadoDe?`<div class="box">Itens separados do ciclo da ${esc(c.separadoDe.maquina)}${c.separadoDe.lote?' (lote '+esc(c.separadoDe.lote)+')':''}: proibidos no programa "${esc(c.separadoDe.programa)}".</div>`:''}${c.loteManual?`<div class="box" style="font-weight:normal">Itens proibidos neste programa foram para a <b>limpeza e desinfecção manual, lote manual ${esc(c.loteManual)}</b> (folha separada).</div>`:''}
   ${man?'<div class="box" style="font-weight:normal">Limpeza e desinfecção manual: o material não foi processado na termodesinfectora.</div>'
     :'<div style="display:flex;margin-top:2mm"><div style="width:75mm;height:38mm;border:1px solid #000;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:bold">TESTE DE LIMPEZA<br>grampear aqui</div></div>'}
   <div class="box" style="height:15mm">Carimbo + Assinatura Técnico/Auxiliar:<br><span style="font-weight:normal">${esc(c.operador)} · mat. ${esc(c.matricula)}</span></div>
   <div class="box" style="height:15mm">Carimbo + Assinatura Enfermeiro:</div>
   <div class="rod"><span>${esc(FORM)}</span><span>Reg.: ${esc(reg)}</span></div>
  </div><div class="lado"><div class="imp">${man?'LIMPEZA MANUAL<br>SEM FITA':'FITA PARAMÉTRICA<br>GRAMPEAR AQUI'}</div></div></div>`}
function imprimirVarios(l,reimp){let f=$('folha');if(!f){f=document.createElement('div');f.id='folha';document.body.appendChild(f)}f.innerHTML=l.map(c=>folha(c,reimp)).join('');f.classList.toggle('tst',TST());try{if(window.ajustaFolha)window.ajustaFolha(f)}catch(e){}setTimeout(()=>window.print(),200)}
function imprimir(c,reimp){let f=$('folha');if(!f){f=document.createElement('div');f.id='folha';document.body.appendChild(f)}f.innerHTML=folha(c,reimp);f.classList.toggle('tst',TST());try{if(window.ajustaFolha)window.ajustaFolha(f)}catch(e){}setTimeout(()=>window.print(),200)}
async function reimprimir(n,onde){
  n=String(n||'').trim();if(!/^\d+$/.test(n))return msg('Informe o número do lote para reimprimir.');
  const L=LOCAIS.find(x=>x.id===onde)||M,nm=L.id===MANUAL.id?'limpeza manual':L.nome;
  try{const sn=await getDoc(doc(db,C.ciclos,idCiclo(L,n)));
    if(!sn.exists())return msg('Lote '+n+' não encontrado ('+nm+').');
    aud('REIMPRESSAO','Reimpressão',{maquina:L.nome,lote:+n});imprimir(sn.data(),true)}
  catch(e){msg('Não foi possível reimprimir: '+erro(e))}}

// ===== Apagar itens do cadastro (um ou vários) — só enfermeiro (nível 2) e administrador =====
let SEL=new Set(),LVIS=[];
function barraSel(){
  const b=$('t_delbar');if(!b)return;[...SEL].forEach(c=>{if(!CADS.some(y=>y.codigo===c))SEL.delete(c)});
  const all=$('t_sall');if(all)all.checked=LVIS.length>0&&LVIS.every(c=>SEL.has(c));
  b.innerHTML=SEL.size?`<div class="aviso" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0"><span>${SEL.size} item(ns) selecionado(s)</span><button class="btn mini" data-sel="apaga" type="button" style="background:#b3261e">Apagar selecionados</button><button class="btn mini sec" data-sel="limpa" type="button">Limpar seleção</button></div>`:''}
async function apagaItens(cods){if(bloqTeste())return;
  if(ME.perfil==='OPERADOR')return;
  const l=cods.map(c=>CADS.find(y=>y.codigo===c)).filter(Boolean),x=$('t_msgc');if(!l.length)return;
  const nomes=l.slice(0,15).map(c=>'nº '+c.codigo+' · '+c.item).join('\n')+(l.length>15?'\n… e mais '+(l.length-15):'');
  if(!confirm('APAGAR '+l.length+' item(ns) do cadastro?\n\n'+nomes+'\n\nO item some da lista e não pode mais ser lançado. Os ciclos que já usaram o item continuam no histórico com o nome dele. Não dá para desfazer.'))return;
  let ok=0;const er=[];
  for(const[j,c]of l.entries()){x.textContent='Apagando '+(j+1)+' de '+l.length+'…';
    try{await deleteDoc(doc(db,C.itens,c.codigo));SEL.delete(c.codigo);ok++}catch(e){er.push(c.codigo+' ('+(e.code||e.message)+')')}}
  try{await addDoc(collection(db,C.aud),{criadoEm:serverTimestamp(),matricula:ME.mat,acao:'ITEM_APAGADO',detalhe:l.map(c=>c.codigo+' · '+c.item).join('; ').slice(0,900)})}catch(e){}
  await bumpCat();
  await renderCad();$('t_msgc').textContent=ok+' item(ns) apagado(s).'+(er.length?' Não consegui apagar: '+er.join(', ')+'.':'')}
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
   <div class="g"><div><label for="t_fm">Mostrar</label><select id="t_fm"><option value="ULT">Últimos 5 cadastrados</option><option value="TODOS">Todos</option></select></div><div><label for="t_fs">Status</label><select id="t_fs"><option value="TODOS">Todos</option>${Object.keys(STATUS).map(k=>`<option value="${k}">${STATUS[k][1]}</option>`).join('')}</select></div>
   <div><label for="t_fbu">Buscar (código, item, setor ou programa)</label><input id="t_fbu" autocomplete="off"></div></div>
   <div id="t_delbar" style="margin-top:8px"></div><div class="tw"><table id="t_tcad"></table></div><div id="t_mais" style="margin-top:6px"></div><div id="t_msgc" style="margin-top:8px"></div></div>
  <div class="card" id="t_fcad"><h2>Cadastrar item</h2><p style="margin:0 0 8px;color:var(--mut)">Esta lista é só da termodesinfectora (não mexe nos itens das autoclaves). Deixe o código vazio para o sistema dar o próximo número, ou digite o código da etiqueta. Marque em quais programas o item pode ir: na tela do ciclo, o item só é aceito nesses programas.</p>
   <div class="g"><div><label for="t_ic2">Nº / código (vazio = próximo número)</label><input id="t_ic2" placeholder="automático" autocomplete="off"></div><div><label for="t_in2">Descrição</label><input id="t_in2" maxlength="80" autocomplete="off"></div>
   </div>
   <div style="margin-top:8px"><label>Setores (marque todos que recebem este item; com mais de um, o técnico divide a quantidade ao salvar)</label>${SETORES.length?SETORES.map(x=>`<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 0 0;font-weight:500;color:var(--tx)"><input type="checkbox" class="tsk" value="${esc(x)}" style="width:auto;min-height:0"> ${esc(x)}</label>`).join(''):'<input id="t_is2" maxlength="200" placeholder="Separe os setores com ; (ex.: CC; UTI)">'}</div>
   <div style="margin-top:8px"><label>Programas em que este item pode ir</label>${progsCad().map(p=>`<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 0 0;font-weight:500;color:var(--tx)"><input type="checkbox" class="tck" value="${esc(p)}" style="width:auto;min-height:0"> ${esc(p)}</label>`).join('')}</div>
   <div class="g" style="margin-top:8px"><div><label for="t_iref">Ao lançar, o técnico informa</label><select id="t_iref">${Object.keys(IDENT).map(k=>`<option value="${k}">${IDENT[k]}</option>`).join('')}</select></div><div><label for="t_nde">Números das peças: de</label><input id="t_nde" inputmode="numeric" autocomplete="off" placeholder="ex.: 0"></div><div><label for="t_nate">até</label><input id="t_nate" inputmode="numeric" autocomplete="off" placeholder="ex.: 20"></div><div><label for="t_itam">Tamanhos que existem (opcional, separe com ;)</label><input id="t_itam" maxlength="200" autocomplete="off" placeholder="ex.: 3,0; 3,5; 4,0"></div></div>
   <div style="margin-top:8px"><label for="t_iobs">Observação (aparece para o técnico ao lançar o item)</label><input id="t_iobs" maxlength="200" autocomplete="off"></div>
   <button class="btn" id="t_addi" style="margin-top:8px">Cadastrar item</button> <button class="btn sec" id="t_limpa" type="button" style="margin-top:8px">Limpar formulário</button><div id="t_msg2" style="margin-top:8px"></div></div>
  <div class="card"><h2>Planilha: cadastrar vários itens ou exportar o cadastro</h2><p class="mut" style="margin:0 0 8px">1) Baixe o modelo em Excel. 2) Preencha uma linha por item (a aba "Listas" do modelo mostra os programas e setores válidos). 3) Envie o arquivo: o sistema mostra um resumo e só importa depois que você confirmar. Linha com o mesmo código de um item existente atualiza esse item.</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn sec" id="t_exp" type="button">Exportar cadastro (Excel)</button><button class="btn sec" id="t_mod" type="button">Baixar modelo</button><input type="file" id="t_arq" accept=".xlsx,.xls,.csv" style="max-width:340px"></div><div id="t_imp" style="margin-top:8px;white-space:pre-line"></div></div>
  ${adm()?`<div class="card"><h2>Setores</h2><p class="mut" style="margin:0 0 8px">${SETPROPRIO?'Lista de setores da termodesinfectora.':'A termodesinfectora ainda não tem lista própria: abaixo aparecem os setores das autoclaves. Ao adicionar ou remover um setor aqui, a termo passa a ter a sua própria lista (a das autoclaves não muda).'}</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="t_sn" placeholder="Ex.: Centro Cirúrgico" style="max-width:260px" maxlength="40"><button class="btn" id="t_adds" type="button">Adicionar setor</button></div><div id="t_slist" style="margin-top:8px"></div><div id="t_msg5"></div></div>`:''}`;
  bindTabs();$('t_fs').value=FS;$('t_fbu').value=FB;tabela();
  $('t_fm').value=MOSTRA;$('t_fm').onchange=()=>{MOSTRA=$('t_fm').value;tabela()};
  $('t_fs').onchange=()=>{FS=$('t_fs').value;tabela()};$('t_fbu').oninput=()=>{FB=$('t_fbu').value;tabela()};
  $('t_addi').onclick=addCat;$('t_limpa').onclick=limpaForm;$('t_mod').onclick=baixaModelo;$('t_exp').onclick=exportaCad;$('t_arq').onchange=lePlanilha;
  $('t_nde').oninput=$('t_nate').oninput=()=>{if(($('t_nde').value.trim()||$('t_nate').value.trim())&&!/NUM|AMBOS/.test($('t_iref').value))$('t_iref').value=$('t_iref').value==='TAM'?'AMBOS':'NUM'};
  $('t_itam').oninput=()=>{if($('t_itam').value.trim()&&!/TAM|AMBOS/.test($('t_iref').value))$('t_iref').value=$('t_iref').value==='NUM'?'AMBOS':'TAM'};
  $('t_tcad').onchange=ev=>{const k=ev.target;if(k.id==='t_sall'){LVIS.forEach(c=>k.checked?SEL.add(c):SEL.delete(c));tabela();return}if(k.classList.contains('t_sel')){k.checked?SEL.add(k.dataset.c):SEL.delete(k.dataset.c);barraSel()}};
  $('t_delbar').onclick=ev=>{const b=ev.target.closest('button[data-sel]');if(!b)return;if(b.dataset.sel==='apaga')apagaItens([...SEL]);else{SEL.clear();tabela()}};
  $('t_tcad').onclick=ev=>{const b=ev.target.closest('button[data-ac]');if(!b)return;const c=b.dataset.c;
    if(b.dataset.ac==='del')return apagaItens([c]);
    if(b.dataset.ac==='ok')decidir(c,'APROVADO');else if(b.dataset.ac==='no')decidir(c,'RECUSADO');else editar(c)};
  if($('t_adds')){$('t_adds').onclick=addSetor;listaSetores();$('t_slist').onclick=ev=>{const b=ev.target.closest('button[data-s]');if(b)tiraSetor(b.dataset.s)}}}
const dtCad=c=>Math.max(tm(c.decididoEm),tm(c.solicitadoEm),tm(c.criadoEm));
function tabela(){
  const q=FB.trim().toLowerCase();
  let l=CADS.filter(c=>(FS==='TODOS'||stOf(c)===FS)&&(!q||[c.codigo,c.item,setsOf(c).join(' '),(c.programas||[]).join(' ')].some(v=>String(v||'').toLowerCase().includes(q))));
  // Sem busca e sem filtro de status: mostra só os 5 últimos cadastrados (a escolha "Todos" mostra tudo)
  const totF=l.length,cortou=MOSTRA==='ULT'&&!q&&FS==='TODOS'&&totF>5;
  if(cortou)l=l.slice().sort((x,y)=>dtCad(y)-dtCad(x)).slice(0,5);
  LVIS=l.map(c=>c.codigo);
  $('t_tcad').innerHTML=l.length?'<tr><th><input type="checkbox" id="t_sall" title="Selecionar todos da lista" aria-label="Selecionar todos da lista" style="width:auto;min-height:0;margin:0"></th><th>Código</th><th>Item</th><th>Setor</th><th>Programas liberados</th><th>Status</th><th></th></tr>'+l.map(c=>{
    const st=stOf(c),sd=STATUS[st]||STATUS.PENDENTE,pl=c.programas||[];let o='';
    if(c.solicitadoPor)o+='Solicitado por '+esc(c.solicitadoPor)+(dtc(c.solicitadoEm)?' em '+dtc(c.solicitadoEm):'');
    if(c.decididoPor)o+=(o?'<br>':'')+(st==='RECUSADO'?'Recusado':(c.solicitadoPor?'Solicitação aprovada':'Cadastrado'))+' por '+esc(c.decididoPor)+(dtc(c.decididoEm)?' em '+dtc(c.decididoEm):'');
    if(st==='RECUSADO'&&c.motivoRecusa)o+='<br>Motivo: '+esc(c.motivoRecusa);
    const bt=st==='PENDENTE'?`<button class="btn mini" data-ac="ok" data-c="${esc(c.codigo)}">Aprovar</button><button class="btn mini sec" data-ac="no" data-c="${esc(c.codigo)}">Recusar</button><button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Revisar</button>`:`<button class="btn mini sec" data-ac="ed" data-c="${esc(c.codigo)}">Editar</button>`;
    return `<tr><td><input type="checkbox" class="t_sel" data-c="${esc(c.codigo)}" aria-label="Selecionar ${esc(c.item)}" ${SEL.has(c.codigo)?'checked':''} style="width:auto;min-height:0;margin:0"></td><td>${esc(c.codigo)}</td><td>${esc(c.item)}${infoCad(c)?'<span class="sub">'+esc(infoCad(c))+'</span>':''}</td><td>${esc(setsOf(c).join(', '))}</td><td>${pl.length?esc(pl.join(', ')):'<span style="color:var(--er);font-weight:600">nenhum</span>'}${st==='PENDENTE'&&pl.length?'<span class="sub">sugerido na solicitação</span>':''}</td><td><span class="st ${sd[0]}">${sd[1]}</span>${o?`<span class="sub">${o}</span>`:''}</td><td>${bt}<button class="btn mini sec" data-ac="del" data-c="${esc(c.codigo)}" style="color:var(--er);border-color:var(--er)">Apagar</button></td></tr>`}).join(''):'<tr><td>Nenhum item encontrado.</td></tr>';{const mi=$('t_mais');if(mi)mi.innerHTML=cortou?`<span class="mut">Mostrando os 5 últimos cadastrados de ${totF} itens. Para ver todos, escolha <b>Mostrar: Todos</b> ou busque pelo nome.</span> <button class="btn mini sec" type="button" id="t_vtodos">Ver todos</button>`:'';if($('t_vtodos'))$('t_vtodos').onclick=()=>{MOSTRA='TODOS';$('t_fm').value='TODOS';tabela()}};barraSel()}
function leForm(){return SETORES.length?[...document.querySelectorAll('.tsk:checked')].map(k=>k.value):listaSet(($('t_is2')||{}).value)}
function setForm(l){
  if(!SETORES.length){if($('t_is2'))$('t_is2').value=l.join('; ');return}
  const box=document.querySelector('.tsk')?document.querySelector('.tsk').closest('div'):null;
  l.filter(v=>!SETORES.includes(v)).forEach(v=>{if(box)box.insertAdjacentHTML('beforeend',`<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 0 0;font-weight:500;color:var(--tx)"><input type="checkbox" class="tsk" value="${esc(v)}" style="width:auto;min-height:0"> ${esc(v)}</label>`)});
  document.querySelectorAll('.tsk').forEach(k=>{k.checked=l.includes(k.value)})}
function limpaForm(){$('t_ic2').value='';$('t_in2').value='';setForm([]);$('t_iref').value='';$('t_itam').value='';$('t_nde').value='';$('t_nate').value='';$('t_iobs').value='';document.querySelectorAll('.tck').forEach(k=>{k.checked=false});$('t_msg2').textContent=''}
function editar(cod){
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  $('t_ic2').value=c.codigo;$('t_in2').value=c.item||'';
  setForm(setsOf(c));
  document.querySelectorAll('.tck').forEach(k=>{k.checked=(c.programas||[]).includes(k.value)});
  $('t_iref').value=identOf(c);$('t_itam').value=(c.tamanhos||[]).join('; ');$('t_nde').value=temFaixa(c)?c.numDe:'';$('t_nate').value=temFaixa(c)?c.numAte:'';$('t_iobs').value=c.obs||'';
  const fora=(c.programas||[]).filter(p=>!progsCad().includes(p));
  $('t_msg2').textContent=(stOf(c)==='PENDENTE'?'Revise os dados e os programas e clique em "Cadastrar item" para aprovar com os ajustes.':'Altere o que precisar e clique em "Cadastrar item".')+(fora.length?' Atenção: este item estava liberado para programa(s) que não existem mais na lista: '+fora.join(', ')+'.':'');
  $('t_fcad').scrollIntoView({behavior:'smooth'})}
async function addCat(){if(bloqTeste())return;
  if(!n2())return;const x=$('t_msg2'),i=padNome($('t_in2').value);if(i)$('t_in2').value=i;const sts=leForm(),s=sts[0]||'';let c=$('t_ic2').value.trim();
  const pr=[...document.querySelectorAll('.tck:checked')].map(k=>k.value);
  if(!i)return x.textContent='Informe a descrição do item.';
  if(!s)return x.textContent='Marque ao menos um setor.';
  if(!pr.length)return x.textContent='Marque ao menos um programa em que o item pode ir.';
  if(c&&/[\/\s]/.test(c))return x.textContent='O código não pode ter "/" nem espaço.';
  const idt=$('t_iref').value,pedeRef=/NUM|AMBOS/.test(idt),pedeTam=/TAM|AMBOS/.test(idt),tamanhos=pedeTam?tamLista($('t_itam').value):[],da=$('t_nde').value.trim(),ate=$('t_nate').value.trim(),obs=$('t_iobs').value.trim().replace(/\s+/g,' ').slice(0,200);let numDe=null,numAte=null;
  if(da||ate){if(!/^\d+$/.test(da)||!/^\d+$/.test(ate)||+da>+ate)return x.textContent='Números das peças: preencha "de" e "até" com números inteiros (ex.: de 0 até 20), ou deixe os dois vazios.';if(!pedeRef)return x.textContent='Para usar a faixa de números, escolha "Nº da peça" ou "Nº da peça e tamanho".';numDe=+da;numAte=+ate}
  const dup=CADS.find(y=>y.codigo!==c&&norm(y.item)===norm(i)&&stOf(y)!=='RECUSADO');
  if(dup&&!confirm('Já existe o item nº '+dup.codigo+' com essa descrição ('+dup.item+'). Cadastrar mesmo assim?'))return;
  try{
    const d={item:i,setor:s,setores:sts,programas:pr,obs,pedeRef,pedeTam,tamanhos,numDe,numAte,status:'APROVADO',ativo:true,decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:''};
    if(!c)c=String(await criaComNumero(d));else{await setDoc(doc(db,C.itens,c),d,{merge:true});bumpCat()}
    aud('CADASTRO_ITEM',c+' · '+i+' · '+pr.join(', '));
    await renderCad();$('t_msg2').textContent='Item nº '+c+' cadastrado e aprovado. Liberado para: '+pr.join(', ')+'.';
  }catch(e){x.textContent='Erro: '+erro(e)}}
async function decidir(cod,st){if(bloqTeste())return;
  if(!n2())return;let mot='';
  const c=CADS.find(y=>y.codigo===cod);if(!c)return;
  if(st==='APROVADO'&&!(c.programas||[]).length){editar(cod);$('t_msg2').textContent='Este item não tem programa marcado. Marque os programas e clique em "Cadastrar item" para aprovar.';return}
  if(st==='APROVADO'&&!confirm('Aprovar "'+c.item+'" ('+(setsOf(c).join(', ')||'sem setor')+')?\n\nProgramas liberados: '+(c.programas||[]).join(', ')+'\n\nSe precisar mudar algo, cancele e use "Revisar".'))return;
  if(st==='RECUSADO'){const r=prompt('Motivo da recusa (opcional):');if(r===null)return;mot=r.trim()}
  try{
    await setDoc(doc(db,C.itens,cod),{status:st,ativo:st==='APROVADO',decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:mot},{merge:true});bumpCat();
    aud(st==='APROVADO'?'APROVACAO_ITEM':'RECUSA_ITEM',cod+' · '+c.item+(mot?' | '+mot:''));
    await renderCad();$('t_msgc').textContent=st==='APROVADO'?'Solicitação aprovada.':'Solicitação recusada.';
  }catch(e){$('t_msgc').textContent='Erro: '+erro(e)}}
// ---------- Exportar o cadastro de itens (Excel) — mesmo formato do modelo de importação + situação ----------
const IDLBL={'':'Nada',NUM:'Nº',TAM:'Tamanho',AMBOS:'Nº e tamanho'};
async function exportaCad(){
  const x=$('t_imp');x.textContent='Gerando o arquivo…';
  try{
    const l=(await getDocs(collection(db,C.itens))).docs.map(d=>({codigo:d.id,...d.data()})).sort((a,b)=>String(a.item).localeCompare(String(b.item),'pt-BR'));
    const rows=[[...COLS,'Situação','Solicitado por','Cadastrado/decidido por']];
    l.forEach(c=>rows.push([c.codigo,c.item||'',setsOf(c).join('; '),(c.programas||[]).join('; '),c.obs||'',IDLBL[identOf(c)],temFaixa(c)?c.numDe+'-'+c.numAte:'',(c.tamanhos||[]).join('; '),(STATUS[stOf(c)]||[0,stOf(c)])[1],c.solicitadoPor||'',c.decididoPor||'']));
    const X=await import(XLSXURL),wb=X.utils.book_new();
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),'Itens');
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['Programas válidos'],...progsCad().map(p=>[p]),[],['Setores'],...SETORES.map(v=>[v])]),'Listas');
    X.writeFile(wb,'Cadastro itens termodesinfectora '+new Date().toLocaleDateString('pt-BR').replace(/\//g,'-')+'.xlsx');
    aud('EXPORTACAO_CADASTRO',l.length+' item(ns)');
    x.textContent='Cadastro exportado: '+l.length+' item(ns). O arquivo pode ser enviado de volta pelo botão de importar (as colunas extras são ignoradas).';
  }catch(e){x.textContent='Não consegui exportar: '+(e.message||e)}}
// ---------- Cadastro de vários itens por planilha (Excel) ----------
const COLS=['Código (opcional)','Descrição','Setores (separe com ;)','Programas (separe com ;)','Observação','Informar ao lançar (Nada / Nº / Tamanho / Nº e tamanho)','Números das peças (ex.: 0-20)','Tamanhos (separe com ;)'];
let IMP=[];
async function baixaModelo(){
  try{const X=await import(XLSXURL),wb=X.utils.book_new();
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([COLS,['','Espaçador de TQT',SETORES[0]||'UTI',PROGS[0]||'','Conferir o número gravado na peça','Nº e tamanho','0-20','3,0; 3,5; 4,0'],['','Peça só com tamanho',SETORES[0]||'UTI',progsCad().slice(0,2).join('; '),'','Tamanho','','P; M; G'],['','Guedel',SETORES.slice(0,3).join('; ')||'CC; Emergência; UTI',progsCad().join('; '),'','Nada','','']]),'Itens');
    X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['Programas válidos'],...progsCad().map(p=>[p]),[],['Setores'],...SETORES.map(x=>[x])]),'Listas');
    X.writeFile(wb,'Modelo itens termodesinfectora.xlsx')}
  catch(e){$('t_imp').textContent='Não consegui gerar o modelo: '+(e.message||e)}}
async function lePlanilha(){
  const f=$('t_arq').files[0],x=$('t_imp');if(!f)return;x.textContent='Lendo o arquivo…';IMP=[];
  try{
    const X=await import(XLSXURL),wb=X.read(await f.arrayBuffer()),rows=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});
    const cab=(rows[0]||[]).map(h=>norm(h)),col=k=>cab.findIndex(h=>h.startsWith(k));
    const ci={cod:col('codigo'),item:col('descricao'),setor:col('setor'),prog:col('programa'),obs:col('observacao'),ref:col('informar')>=0?col('informar'):col('pede'),tam:col('tamanhos'),fx:col('numeros')};
    if(ci.item<0)return x.textContent='Não encontrei a coluna "Descrição" na primeira linha. Use o modelo.';
    const erros=[],vistos=new Set();
    rows.slice(1).forEach((r,j)=>{
      const g=k=>ci[k]<0?'':String(r[ci[k]]??'').trim(),lin=j+2,item=padNome(g('item')),sts=listaSet(g('setor')).map(padNome),setor=sts[0]||'',cod=g('cod').replace(/\s+/g,'');
      if(!item&&!setor&&!cod)return;
      const e=[];if(!item)e.push('sem descrição');if(!setor)e.push('sem setor');
      const pr=[];g('prog').split(/[;\n]/).map(v=>v.trim()).filter(Boolean).forEach(v=>{const m=progsCad().find(p=>norm(p)===norm(v));if(m){if(!pr.includes(m))pr.push(m)}else e.push('programa "'+v+'" não existe')});
      if(!pr.length&&!e.some(z=>z.startsWith('programa')))e.push('sem programa');
      const id=leIdent(g('ref')),pedeRef=!!id&&/NUM|AMBOS/.test(id),pedeTam=!!id&&/TAM|AMBOS/.test(id),tamanhos=pedeTam?tamLista(g('tam')):[],fx=leFaixa(g('fx'));
      if(id===null)e.push('coluna "Informar ao lançar" com valor desconhecido: '+g('ref'));
      if(fx===false)e.push('números das peças inválidos (use ex.: 0-20)');else if(fx&&!pedeRef)e.push('números das peças exigem "Nº" ou "Nº e tamanho"');
      if(cod&&cod.includes('/'))e.push('código com "/"');
      const k=cod||'#'+norm(item);if(vistos.has(k))e.push('repetido na planilha');vistos.add(k);
      if(e.length)return erros.push('Linha '+lin+' ('+(item||'?')+'): '+e.join(', '));
      const ex=cod?CADS.find(c=>c.codigo===cod):null,dup=!cod?CADS.find(c=>norm(c.item)===norm(item)&&stOf(c)!=='RECUSADO'):null;
      IMP.push({lin,cod,item,setor,setores:sts,programas:pr,obs:g('obs').replace(/\s+/g,' ').slice(0,200),pedeRef,pedeTam,tamanhos,numDe:fx?fx[0]:null,numAte:fx?fx[1]:null,acao:ex?'ATUALIZA':dup?'PULA':'NOVO',dup})});
    const nv=IMP.filter(i=>i.acao==='NOVO').length,at=IMP.filter(i=>i.acao==='ATUALIZA').length,pl=IMP.filter(i=>i.acao==='PULA');
    const fora=[...new Set(IMP.filter(i=>i.acao!=='PULA').flatMap(i=>i.setores).filter(v=>SETORES.length&&!SETORES.some(y=>norm(y)===norm(v))))];
    let t='Arquivo: '+f.name+'\nItens novos: '+nv+'\nItens que serão atualizados (mesmo código): '+at;
    if(pl.length)t+='\nJá existem com a mesma descrição (não serão importados): '+pl.length+'\n  '+pl.map(i=>i.item+' (nº '+i.dup.codigo+')').join('\n  ');
    if(fora.length)t+='\nSetores que não estão na lista (serão aceitos como estão): '+fora.join(', ');
    if(erros.length)t+='\n\nLinhas com erro (não serão importadas; corrija e envie de novo):\n  '+erros.join('\n  ');
    x.innerHTML=esc(t)+(nv+at?`<br><button class="btn" id="t_impok" type="button" style="margin-top:8px">Importar ${nv+at} item(ns)</button>`:'');
    if($('t_impok'))$('t_impok').onclick=importa;
  }catch(e){x.textContent='Não consegui ler o arquivo: '+(e.message||e)}}
async function importa(){if(bloqTeste())return;
  const l=IMP.filter(i=>i.acao!=='PULA'),x=$('t_imp');if(!l.length||!confirm('Importar '+l.length+' item(ns) já aprovados?'))return;
  let ok=0;const er=[];
  for(const[j,i]of l.entries()){x.textContent='Importando '+(j+1)+' de '+l.length+'…';
    const d={item:i.item,setor:i.setor,setores:i.setores,programas:i.programas,obs:i.obs,pedeRef:i.pedeRef,pedeTam:i.pedeTam,tamanhos:i.tamanhos,numDe:i.numDe,numAte:i.numAte,status:'APROVADO',ativo:true,decididoPor:ME.mat,decididoEm:serverTimestamp(),motivoRecusa:''};
    try{if(i.cod)await setDoc(doc(db,C.itens,i.cod),d,{merge:true});else{const n=await criaComNumero(d);CADS.push({codigo:String(n),...d})}ok++}
    catch(e){er.push('Linha '+i.lin+' ('+i.item+'): '+erro(e))}}
  bumpCat();aud('IMPORTACAO_ITENS',ok+' item(ns) pela planilha');IMP=[];
  await renderCad();$('t_imp').textContent='Importados: '+ok+' item(ns).'+(er.length?'\nNão importados:\n'+er.join('\n'):'')}
function listaSetores(){const b=$('t_slist');if(b)b.innerHTML=SETORES.length?SETORES.map(x=>`<span class="tag" style="background:var(--in);color:var(--tx);margin:0 6px 6px 0">${esc(x)} <button class="x" data-s="${esc(x)}" aria-label="Remover ${esc(x)}">×</button></span>`).join(''):'<span class="mut">Nenhum setor cadastrado. Enquanto a lista estiver vazia, o setor do item é digitado à mão.</span>'}
async function gravaSetores(l,txt){
  try{await setDoc(doc(db,C.config,'setores'),{lista:l,por:ME.mat,em:serverTimestamp()});SETORES=l;SETPROPRIO=true;aud('SETORES',txt);await renderCad();$('t_msg5').textContent=txt}
  catch(e){$('t_msg5').textContent='Erro: '+erro(e)}}
async function addSetor(){if(bloqTeste())return;
  const n=padNome($('t_sn').value),x=$('t_msg5');if(!n)return x.textContent='Informe o nome do setor.';
  if(SETORES.some(y=>norm(y)===norm(n)))return x.textContent='Esse setor já existe.';
  await gravaSetores([...SETORES,n].sort((a,b)=>a.localeCompare(b,'pt-BR')),'Setor "'+n+'" adicionado.')}
async function tiraSetor(n){if(bloqTeste())return;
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
function calc(rows,ini,fim){
  const dias=Math.max(1,Math.round((fim-ini)/864e5)),R={dias,n:rows.length};
  const cme=rows.filter(r=>r.executor!=='ENGENHARIA'),eng=rows.filter(r=>r.executor==='ENGENHARIA'),prod=cme.filter(r=>!perdeu(r)),tot=r=>+r.total||0;
  R.cme=cme.filter(r=>!ehManual(r)).length;R.man=cme.filter(ehManual).length;R.eng=eng.length;R.itens=prod.reduce((s,r)=>s+tot(r),0);R.itensMan=prod.filter(ehManual).reduce((s,r)=>s+tot(r),0);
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
  return R}
const kp=(t,v)=>`<div class="kpi"><b>${t}</b><span>${v}</span></div>`;
const bars=l=>{const mx=Math.max(1,...l.map(x=>x[1]));return l.length?l.map(x=>`<div class="bar"><em>${esc(x[0])}</em><i style="width:${Math.max(2,Math.round(240*x[1]/mx))}px"></i><b>${x[1]}</b></div>`).join(''):'<p class="mut">Sem dados no período.</p>'};
const tb=(h,rs)=>`<div class="tw"><table><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr>${rs.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;
function indHtml(R){
  const lab=r=>r.revisao==='PENDENTE'?`<button class="btn mini" data-rv="ok" data-id="${esc(r.id)}">Confirmar falha</button><button class="btn mini sec" data-rv="no" data-id="${esc(r.id)}">Não era falha</button>`:'';
  return `<div class="kpis">${kp('Ciclos na máquina (CME)',R.cme)}${kp('Limpezas manuais',R.man)}${kp('Itens processados',R.itens)}${kp('Ciclos da Engenharia',R.eng)}${kp('Falhas confirmadas',R.falConf.length)}${kp('Falhas a revisar',R.falPend)}</div>
  <div class="card"><h2>Produção (CME)</h2><h3>Por termodesinfectora e limpeza manual</h3>${tb(['Onde','Registros da CME','Itens processados','Ciclos da Engenharia','Falhas confirmadas'],R.porMaq.map(a=>[a.nome,a.cme,a.itens,a.eng,a.fal]))}
   <p class="mut">"Itens processados" soma máquina e limpeza manual (${R.itensMan} item(ns) na limpeza manual).</p>
   <h3>${R.dias>31?'Registros por mês':'Registros por dia'}</h3>${bars(R.serie)}<h3>Por programa</h3>${bars(R.porProg)}<h3>Por turno</h3>${bars(R.porTurno)}<h3>Itens processados por turno</h3>${bars(R.itensTurno)}<h3>Itens processados por setor</h3>${bars(R.itensSetor)}
   ${R.pendItens?`<p class="mut">${R.pendItens} item(ns) lançado(s) ainda sem cadastro aprovado aparecem em "Aguardando aprovação". Depois da aprovação, entram no setor correto e em "Itens mais processados".</p>`:''}<h3>Itens mais processados</h3>${bars(R.top)}
   <p class="mut">Itens de ciclos com falha confirmada não entram na produção (aparecem em "Falhas").</p></div>
  <div class="card"><h2>Falhas</h2><div class="kpis">${kp('Registradas',R.fal.length)}${kp('Aguardando revisão',R.falPend)}${kp('Confirmadas',R.falConf.length)}${kp('Peças em ciclos com falha confirmada',R.pecasPerdidas)}</div>
   ${R.fal.length?tb(['Data','Máquina','Lote','Programa','Motivo','Sinalizada por','Situação',''],R.fal.slice().reverse().map(r=>{const s=SREV[r.revisao]||SREV.PENDENTE;
     return[dataHora(r.ms),esc(r.maquina),r.lote,esc(r.programa),esc(r.motivoFalha||'')+(r.obsFalha?'<span class="sub">'+esc(r.obsFalha)+'</span>':''),esc(r.sinalizadoPor||''),`<span class="st ${s[0]}">${s[1]}</span>${r.revisadoPor?`<span class="sub">por ${esc(r.revisadoPor)}${r.obsRevisao?' · '+esc(r.obsRevisao):''}</span>`:''}`,lab(r)]})):'<p class="mut">Nenhuma falha no período.</p>'}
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
const SIT={CONCLUIDO:'Concluído',FALHA:'Falha'};
async function baixarExcel(){
  const R=IND.R,m=$('t_imsg');if(!R)return;
  const onde=r=>ehManual(r)?'Limpeza manual':r.maquina;
  const cic=[['Data/hora (registro)','Onde','Lote','Programa','Executor','Turno','Matrícula','Operador','Total de itens','Situação','Motivo da falha','Observação da falha','Falha sinalizada por','Revisão da falha','Revisado por']];
  const ite=[['Data/hora (registro)','Onde','Lote','Programa','Item','Setor','Qtd','Nº da peça','Tamanho','Situação']];
  IND.f.forEach(r=>{cic.push([dataHora(r.ms),onde(r),r.lote,r.programa,r.executor==='ENGENHARIA'?'Engenharia clínica':'CME',r.turno,r.matricula,r.operador,r.total||0,SIT[r.status]||r.status,r.motivoFalha||'',r.obsFalha||'',r.sinalizadoPor||'',r.revisao?((SREV[r.revisao]||[])[1]||r.revisao):'',r.revisadoPor||'']);
    (r.itens||[]).forEach(i=>{const z=resItem(i);ite.push([dataHora(r.ms),onde(r),r.lote,r.programa,z.item,z.setor,i.qtd,i.ref||'',i.tam||'',perdeu(r)?'Falha confirmada':SIT[r.status]||r.status])})});
  const res=[['Indicadores da termodesinfectora'],['Período',IND.txt],[],['Ciclos na máquina (CME)',R.cme],['Limpezas manuais',R.man],['Itens processados (máquina + manual)',R.itens],['Itens na limpeza manual',R.itensMan],['Ciclos da Engenharia clínica',R.eng],['Falhas registradas',R.fal.length],['Falhas confirmadas',R.falConf.length],['Falhas aguardando revisão',R.falPend],['Peças em ciclos com falha confirmada',R.pecasPerdidas],[],['Onde','Registros da CME','Itens','Ciclos da Engenharia','Falhas confirmadas']];
  R.porMaq.forEach(a=>res.push([a.nome,a.cme,a.itens,a.eng,a.fal]));
  res.push([],['Por programa']);R.porProg.forEach(x=>res.push(x));res.push([],['Itens por setor']);R.itensSetor.forEach(x=>res.push(x));res.push([],['Itens por turno']);R.itensTurno.forEach(x=>res.push(x));res.push([],['Itens mais processados']);R.top.forEach(x=>res.push(x));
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
  VIEW='';itens=[];ULT='';M=MAQS[0];REMOV=new Set();await loadInteg();
  await loadCfg();
  try{await sincCat()}catch(e){CAT=[];CATP=[]}
  await loadEst();await contaPend();
  render();
}
