// ===== Base do sistema da CME: login, sessão, pessoas e pedidos de acesso, tela inicial dos módulos =====
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getFirestore,doc,getDoc,getDocs,setDoc,addDoc,collection,runTransaction,serverTimestamp,deleteDoc,query,where,orderBy} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {firebaseConfig} from './firebase-config.js';
export let ME,OFF=0;
let boot=false,SPEND=0,SOLS=[];

const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app),MAIL='@cme-hpp.app';
function civil(ms){const p={};new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms)).forEach(x=>{p[x.type]=+x.value});return Date.UTC(p.year,p.month-1,p.day)/864e5}
const dataHora=ms=>new Date(ms).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).replace(',','');
const $=i=>document.getElementById(i),root=$('root');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const msg=(t,c='e')=>{const x=$('msg');if(x){x.className=c;x.textContent=t}};
const now=()=>Date.now()+OFF;
const SESS=2*60*60*1000,KS='cmeLoginT';let TS=0,AVISO='';
const verDe=async m=>{try{const x=await getDoc(doc(db,'acessos',m));return x.exists()?(+x.data().ver||0):0}catch(e){return 0}};
const emailDe=async m=>{const v=await verDe(m);return m+(v?'v'+v:'')+MAIL};
const marca=()=>{try{localStorage.setItem(KS,String(Date.now()))}catch(e){}};
const entra=async(...a)=>{const r=await signInWithEmailAndPassword(...a);marca();return r};
const cria=async(...a)=>{const r=await createUserWithEmailAndPassword(...a);marca();return r};
const loginT=()=>{try{return +(localStorage.getItem(KS)||0)}catch(e){return 0}};
function vigia(){
  const falta=SESS-(Date.now()-loginT());let b=$('sessAv');
  if(falta<=0){clearInterval(TS);TS=0;AVISO='Passaram 2 horas desde a sua entrada. Entre novamente.';if(b)b.style.display='none';signOut(auth);return}
  if(!b){b=document.createElement('div');b.id='sessAv';b.style.cssText='position:fixed;left:50%;bottom:12px;transform:translateX(-50%);background:#8a5a00;color:#fff;padding:8px 14px;border-radius:10px;font-weight:600;z-index:50;display:none';document.body.appendChild(b)}
  if(falta<=10*60*1000){b.style.display='block';b.textContent='Sua sessão termina em '+Math.ceil(falta/60000)+' min. Salve o ciclo em andamento.'}else b.style.display='none'}
function iniciaVigia(){clearInterval(TS);TS=setInterval(vigia,20000)}
function telaPedido(){
  root.innerHTML=`<div class="card login"><img src="${LOGO}" alt="Complexo Pequeno Príncipe" style="height:64px;display:block;margin:0 auto 10px"><h2 style="text-align:center;font-size:18px">Primeiro acesso ou esqueci meu PIN</h2>
  <p style="text-align:center;color:var(--mut);margin:0 0 8px">Envie o pedido. O enfermeiro (nível 2) precisa aprovar. Só depois da aprovação você cria o seu PIN na tela de entrada.</p>
  <label for="pm">Matrícula</label><input id="pm" inputmode="numeric" autocomplete="off">
  <label for="pn">Nome e último nome</label><input id="pn" maxlength="40" autocomplete="off">
  <label for="pt">O que você precisa?</label><select id="pt"><option value="NOVO">Primeiro acesso (nunca entrei)</option><option value="TROCA_PIN">Esqueci meu PIN</option></select>
  <button class="btn" id="pe" style="margin-top:12px;width:100%">Enviar pedido</button>
  <button class="btn sec" id="pv" style="margin-top:8px;width:100%">Ver a situação do meu pedido</button>
  <button class="btn sec" id="pb" style="margin-top:8px;width:100%">Voltar para a entrada</button><div id="msg"></div></div>`;
  $('pm').focus();$('pb').onclick=login;$('pe').onclick=enviaPedido;$('pv').onclick=veSituacao}
const validoPend=d=>!(d&&d.ate&&Date.now()>d.ate);
async function enviaPedido(){
  const m=$('pm').value.trim(),n=doisNomes($('pn').value),t=$('pt').value;
  if(!/^\d{1,12}$/.test(m))return msg('Informe a matrícula (só números).');
  if(n.length<2)return msg('Informe o nome e o último nome.');
  try{
    const ps=await getDoc(doc(db,'pendentes',m));
    if(ps.exists()&&validoPend(ps.data()))return msg('Sua matrícula já está liberada. Volte para a entrada, digite a matrícula e crie o seu PIN.','o');
    const ss=await getDoc(doc(db,'solicitacoes',m));
    if(ss.exists()&&ss.data().status==='PENDENTE')return msg('Já existe um pedido desta matrícula aguardando o enfermeiro.','o');
    await setDoc(doc(db,'solicitacoes',m),{tipo:t,nome:n,status:'PENDENTE',em:serverTimestamp()});
    msg('Pedido enviado! Avise o enfermeiro responsável. Depois da aprovação, volte para a entrada, digite a matrícula e crie o seu PIN.','o')
  }catch(e){msg('Não foi possível enviar: '+(e.code||e.message))}}
async function veSituacao(){
  const m=$('pm').value.trim();if(!/^\d{1,12}$/.test(m))return msg('Informe a matrícula (só números).');
  try{
    const ps=await getDoc(doc(db,'pendentes',m)),ss=await getDoc(doc(db,'solicitacoes',m));
    if(ps.exists()&&validoPend(ps.data()))return msg('Liberado! Volte para a entrada, digite a matrícula e crie o seu PIN.','o');
    if(!ss.exists())return msg('Nenhum pedido encontrado para esta matrícula.');
    const x=ss.data();
    if(x.status==='PENDENTE')return msg('Pedido aguardando a aprovação do enfermeiro.','o');
    if(x.status==='RECUSADA')return msg('Pedido recusado. Fale com o enfermeiro responsável.');
    return msg(ps.exists()?'O prazo para criar o PIN acabou. Envie um novo pedido.':'Pedido aprovado e PIN já criado. Volte para a entrada e entre com a matrícula e o PIN.','o')
  }catch(e){msg('Não foi possível consultar: '+(e.code||e.message))}}
async function login(){
  ME=null;clearInterval(TS);{const b=$('sessAv');if(b)b.style.display='none'}$('usr').textContent='';$('sair').className='h';$('inicio').className='h';
  const s=await getDoc(doc(db,'config','setup')).catch(()=>null),first=!(s&&s.exists());
  root.innerHTML=`<div class="card login"><img src="${LOGO}" alt="Complexo Pequeno Príncipe" style="height:64px;display:block;margin:0 auto 10px"><h2 style="text-align:center;font-size:18px">Sistema da CME</h2><p style="text-align:center;color:var(--mut);margin:0 0 8px">${first?'Primeiro acesso: crie o administrador':'Entre com sua matrícula e PIN'}</p>
  <label for="m">Matrícula</label><input id="m" inputmode="numeric" autocomplete="username">
  ${first?'<label for="n">Primeiro nome</label><input id="n" maxlength="20">':''}
  <label for="p">PIN (6 dígitos)</label><input id="p" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">
  <div id="p2box" class="h"><label for="p2">Repita o PIN</label><input id="p2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>
  <button class="btn" id="go" style="margin-top:12px;width:100%">${first?'Criar administrador':'Entrar'}</button>
  ${first?'':'<div style="text-align:center;margin-top:12px"><a href="#" id="lkAc" style="color:var(--ac,#0b5cad);font-weight:600">Primeiro acesso ou esqueci meu PIN</a></div>'}<div id="msg"></div></div>`;
  $('m').focus();if(AVISO){msg(AVISO,'o');AVISO=''}
  if($('lkAc'))$('lkAc').onclick=ev=>{ev.preventDefault();telaPedido()};
  $('p').addEventListener('keydown',e=>{if(e.key==='Enter')$('go').click()});
  $('go').onclick=async()=>{
    const m=$('m').value.trim(),p=$('p').value;
    if(!/^\d{1,12}$/.test(m))return msg('Informe a matrícula (só números).');
    if(!/^\d{6}$/.test(p))return msg('O PIN tem 6 dígitos.');
    const em=await emailDe(m);
    if(!first){
      let pend=false,pd={};try{const ps=await getDoc(doc(db,'pendentes',m));pend=ps.exists();pd=pend?(ps.data()||{}):{}}catch(e){}
      if(pend&&pd.ate&&Date.now()>pd.ate)return msg('O prazo para criar o PIN acabou. Toque em "Primeiro acesso ou esqueci meu PIN" e peça de novo.');
      if(pend){
        if($('p2box').className==='h'){$('p2box').className='';$('p2').focus();return msg('Liberado! Crie o seu PIN: os 6 números digitados acima serão o seu PIN. Repita-os no campo abaixo e clique em Entrar.','o')}
        if($('p2').value!==p)return msg('Os dois PINs não são iguais.');
        try{boot=true;await cria(auth,em,p);await deleteDoc(doc(db,'pendentes',m)).catch(()=>{});boot=false;return start(auth.currentUser)}
        catch(e){boot=false;
          if(e.code==='auth/email-already-in-use'){try{await entra(auth,em,p);await deleteDoc(doc(db,'pendentes',m)).catch(()=>{});return}catch(e2){return msg('Esta matrícula já teve acesso antes. Toque em "Primeiro acesso ou esqueci meu PIN", escolha "Esqueci meu PIN" e peça a troca ao enfermeiro.')}}
          return msg('Não foi possível criar o PIN: '+(e.code||e.message))}
      }
    }
    try{
      if(first){
        const n=($('n').value.trim().split(/\s+/)[0]||'');if(!n)return msg('Informe o primeiro nome.');
        boot=true;await cria(auth,em,p);
        await setDoc(doc(db,'colaboradores',m),{nome:n,perfil:'ADMIN',ativo:true});
        await setDoc(doc(db,'config','setup'),{ok:true});boot=false;start(auth.currentUser);
      }else await entra(auth,em,p);
    }catch(e){boot=false;msg(first?'Não foi possível criar: '+e.code:'Matrícula ou PIN incorretos.')}
  };
}

const LOGO='data:image/png;base64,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';
const PERFIL={ADMIN:'Administrador',ENFERMEIRO:'Enfermeiro (nível 2)',OPERADOR:'Operador'};
const norm=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const doisNomes=t=>{const w=String(t||'').trim().split(/\s+/).filter(Boolean);if(!w.length)return '';const a=nomeProprio(w[0]);return(w.length>1?a+' '+nomeProprio(w[w.length-1]):a).slice(0,40)};
const nomeProprio=w=>{const t=String(w||'').toLocaleLowerCase('pt-BR');return t.charAt(0).toLocaleUpperCase('pt-BR')+t.slice(1)};
async function addLote(){
  const x=$('msg4'),lin=$('cl').value.split(/\r?\n/).map(l=>l.trim()).filter(Boolean),ok=[],ruins=[];
  lin.forEach(l=>{const m=l.match(/^(\d{1,12})[\s;,\t-]+(.+)$/);if(m)ok.push({m:m[1],n:doisNomes(m[2])});else ruins.push(l.slice(0,40))});
  const un=[];ok.forEach(o=>{if(un.some(u=>u.m===o.m))ruins.push(o.m+' (repetida)');else un.push(o)});
  if(!un.length)return x.textContent='Nenhuma linha válida. Use: matrícula, espaço e nome.';
  if(!confirm('Cadastrar '+un.length+' colaborador(es) como Operador?\n\nExemplo: '+un[0].m+' → '+un[0].n))return;
  let novos=0;const jaTem=[],erros=[];
  for(let i=0;i<un.length;i++){const o=un[i];x.textContent='Cadastrando '+(i+1)+' de '+un.length+'…';
    try{const ex=await getDoc(doc(db,'colaboradores',o.m));
      if(ex.exists()){jaTem.push(o.m);continue}
      {const v=await verDe(o.m);await setDoc(doc(db,'colaboradores',o.m),{nome:o.n,perfil:'OPERADOR',ativo:true,...(v?{ver:v}:{})})}
      await setDoc(doc(db,'pendentes',o.m),{t:serverTimestamp()});novos++}
    catch(e){erros.push(o.m+' ('+(e.code||e.message)+')')}}
  x.textContent='Cadastrados: '+novos+'.'+(jaTem.length?'\nJá existiam (não alterados): '+jaTem.join(', ')+'.':'')+(ruins.length?'\nLinhas ignoradas: '+ruins.join('; ')+'.':'')+(erros.length?'\nErros: '+erros.join('; ')+'.':'')+(novos?'\nCada um cria o PIN no primeiro acesso, digitando a matrícula na tela de login.':'');
  if(!erros.length&&!ruins.length)$('cl').value='';
  carregaCols();
}
let COLS=[],PEND={};
const PNOME={ADMIN:'Administrador',ENFERMEIRO:'Enfermeiro (nível 2)',OPERADOR:'Operador'};
function bindCols(){
  $('cup').onclick=carregaCols;$('cf').oninput=desenhaCols;
  $('clist').onclick=ev=>{const a=ev.target.closest('button[data-sus]'),b=ev.target.closest('button[data-del]'),n=ev.target.closest('button[data-nm]');if(a)suspende(a.dataset.sus);if(b)exclui(b.dataset.del);if(n)renomeia(n.dataset.nm)};
  $('clist').onchange=ev=>{const e=ev.target.closest('select[data-pf]');if(e)mudaPerfil(e.dataset.pf,e.value)}}
async function carregaCols(){
  const x=$('clist');if(!x)return;x.textContent='Carregando…';
  try{const a=await getDocs(collection(db,'colaboradores')),b=await getDocs(collection(db,'pendentes')).catch(()=>({docs:[]}));
    COLS=a.docs.map(d=>({mat:d.id,...d.data()}));PEND={};b.docs.forEach(d=>{PEND[d.id]=1});desenhaCols()}
  catch(e){x.textContent='Erro: '+(e.code||e.message)}}
function desenhaCols(){
  const x=$('clist');if(!x)return;const f=($('cf').value||'').trim().toLowerCase(),ord={ADMIN:0,ENFERMEIRO:1,OPERADOR:2};
  const l=COLS.filter(c=>!f||c.mat.includes(f)||String(c.nome).toLowerCase().includes(f)).sort((p,q)=>((ord[p.perfil]||0)-(ord[q.perfil]||0))||String(p.nome).localeCompare(String(q.nome)));
  x.innerHTML='<table><tr><th>Matrícula</th><th>Nome</th><th>Perfil</th><th>Situação</th><th></th></tr>'+l.map(c=>{
    const eu=c.mat===ME.mat,sus=c.ativo===false,st=sus?'Suspenso':PEND[c.mat]?'Aguardando 1º acesso':'Ativo';
    const pf=eu?PNOME[c.perfil]:'<select data-pf="'+esc(c.mat)+'">'+Object.keys(PNOME).map(k=>'<option value="'+k+'"'+(k===c.perfil?' selected':'')+'>'+PNOME[k]+'</option>').join('')+'</select>';
    return '<tr><td>'+esc(c.mat)+'</td><td>'+esc(c.nome)+(eu?' (você)':'')+(COLS.some(y=>y.mat!==c.mat&&norm(y.nome)===norm(c.nome))?' <span class="tag" style="background:#8a5a00">nome repetido</span>':'')+'</td><td>'+pf+'</td><td>'+(sus?'<span style="color:#b3261e;font-weight:600">Suspenso</span>':st)+'</td><td style="white-space:nowrap">'+'<button class="btn sec" data-nm="'+esc(c.mat)+'">Nome</button> '+(eu?'':'<button class="btn sec" data-sus="'+esc(c.mat)+'">'+(sus?'Reativar':'Suspender')+'</button> <button class="btn sec" data-del="'+esc(c.mat)+'">Excluir</button>')+'</td></tr>'}).join('')+'</table><div style="color:var(--mut);font-size:13px;margin-top:4px">'+l.length+' de '+COLS.length+' colaboradores.</div>'}
async function renomeia(m){
  const c=COLS.find(y=>y.mat===m);if(!c)return;const x=$('msg6');
  const t=prompt('Nome e último nome do colaborador (matrícula '+m+'):',c.nome);if(t===null)return;
  const n=doisNomes(t);if(!n)return x.textContent='Informe o nome.';
  try{await setDoc(doc(db,'colaboradores',m),{nome:n},{merge:true});const ant=c.nome;c.nome=n;if(m===ME.mat){ME.nome=n;$('usr').textContent=ME.nome+' · '+(PERFIL[ME.perfil]||ME.perfil)}desenhaCols();x.textContent='Nome alterado para '+n+'.';audCol('COLAB_NOME',m,ant+' -> '+n)}
  catch(e){x.textContent='Erro: '+(e.code||e.message)}}
async function audCol(acao,m,d){try{await addDoc(collection(db,'auditoria'),{criadoEm:serverTimestamp(),autoclave:'-',lote:0,matricula:ME.mat,acao,detalhe:'Colaborador '+m+(d?' - '+d:'')})}catch(e){}}
async function suspende(m){
  const c=COLS.find(y=>y.mat===m);if(!c||m===ME.mat)return;const sus=c.ativo===false,x=$('msg6');
  if(!confirm((sus?'Reativar ':'Suspender ')+c.nome+' (matrícula '+m+')?'+(sus?'':'\n\nEle não consegue mais entrar no sistema até ser reativado. O histórico dos ciclos é mantido.')))return;
  try{await setDoc(doc(db,'colaboradores',m),{ativo:sus},{merge:true});c.ativo=sus;desenhaCols();x.textContent=c.nome+(sus?' reativado.':' suspenso.');audCol(sus?'COLAB_REATIVADO':'COLAB_SUSPENSO',m,'')}
  catch(e){x.textContent='Erro: '+(e.code||e.message)}}
async function exclui(m){
  const c=COLS.find(y=>y.mat===m);if(!c||m===ME.mat)return;const x=$('msg6');
  if(!confirm('EXCLUIR '+c.nome+' (matrícula '+m+')?\n\nEle perde o acesso. Os ciclos que ele já registrou continuam no histórico. Se ele puder voltar um dia, prefira SUSPENDER.'))return;
  try{await deleteDoc(doc(db,'colaboradores',m));await deleteDoc(doc(db,'pendentes',m)).catch(()=>{});COLS=COLS.filter(y=>y.mat!==m);delete PEND[m];desenhaCols();x.textContent=c.nome+' excluído.';audCol('COLAB_EXCLUIDO',m,'')}
  catch(e){x.textContent='Erro: '+(e.code||e.message)}}
async function mudaPerfil(m,p){
  const c=COLS.find(y=>y.mat===m);if(!c||m===ME.mat||!PNOME[p])return;const x=$('msg6');
  if(!confirm('Mudar o perfil de '+c.nome+' para '+PNOME[p]+'?')){desenhaCols();return}
  try{await setDoc(doc(db,'colaboradores',m),{perfil:p},{merge:true});const ant=c.perfil;c.perfil=p;desenhaCols();x.textContent='Perfil de '+c.nome+' alterado.';audCol('COLAB_PERFIL',m,ant+' -> '+p)}
  catch(e){x.textContent='Erro: '+(e.code||e.message);desenhaCols()}}
async function addColab(){
  const m=$('cm').value.trim(),n=doisNomes($('cn').value),x=$('msg3');
  if(!/^\d{1,12}$/.test(m)||!n)return x.textContent='Informe matrícula (números), nome e último nome.';
  try{
    const ex=await getDoc(doc(db,'colaboradores',m));
    if(ex.exists())await setDoc(doc(db,'colaboradores',m),{nome:n,perfil:$('cp').value,ativo:true},{merge:true});
    else{const v=await verDe(m);await setDoc(doc(db,'colaboradores',m),{nome:n,perfil:$('cp').value,ativo:true,...(v?{ver:v}:{})});await setDoc(doc(db,'pendentes',m),{t:serverTimestamp()})}
    x.textContent=ex.exists()?'Dados do colaborador atualizados.':'Colaborador cadastrado. No primeiro acesso, ele digita a matrícula na tela de login e cria o próprio PIN.';
    $('cm').value='';$('cn').value='';carregaCols();
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}
}

const dtc=ts=>ts&&ts.toDate?ts.toDate().toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
async function decideSol(m,ok){
  const q=SOLS.find(y=>y.id===m),x=$('msgA');if(!q||ME.perfil==='OPERADOR')return;
  try{
    if(!ok){if(!confirm('Recusar o pedido da matrícula '+m+'?'))return;
      await setDoc(doc(db,'solicitacoes',m),{status:'RECUSADA',decididoPor:ME.mat,decididoEm:serverTimestamp()},{merge:true});
      audCol('ACESSO_RECUSADO',m,'');return renderAce().then(()=>{$('msgA').textContent='Pedido recusado.'})}
    if(m===ME.mat)return x.textContent='Você não pode aprovar o seu próprio pedido. Peça a outro enfermeiro ou ao administrador.';
    const cs=await getDoc(doc(db,'colaboradores',m)),c=cs.exists()?cs.data():null,nome=doisNomes(q.nome),ate=Date.now()+864e5;
    if(c&&c.ativo===false)return x.textContent='Esta matrícula está SUSPENSA. O administrador precisa reativar antes de você aprovar.';
    if(!c){
      if(!confirm('Cadastrar '+nome+' (matrícula '+m+') como Operador e liberar a criação do PIN?\n\nConfirme que é mesmo essa pessoa.'))return;
      const v=await verDe(m);
      await setDoc(doc(db,'colaboradores',m),{nome,perfil:'OPERADOR',ativo:true,...(v?{ver:v}:{})});
      await setDoc(doc(db,'pendentes',m),{t:serverTimestamp(),ate});
    }else{
      if(!confirm('Liberar um PIN novo para '+c.nome+' (matrícula '+m+')?\n\nO PIN antigo deixa de valer agora. Confirme que é mesmo essa pessoa.'))return;
      const nv=(+c.ver||0)+1;
      await setDoc(doc(db,'colaboradores',m),{ver:nv},{merge:true});
      await setDoc(doc(db,'acessos',m),{ver:nv});
      await setDoc(doc(db,'pendentes',m),{t:serverTimestamp(),ate,ver:nv});
    }
    await setDoc(doc(db,'solicitacoes',m),{status:'APROVADA',decididoPor:ME.mat,decididoEm:serverTimestamp()},{merge:true});
    audCol(c?'ACESSO_NOVO_PIN':'ACESSO_NOVO_COLAB',m,'');
    await renderAce();$('msgA').textContent='Aprovado. A pessoa tem 24 horas para entrar na tela de login, digitar a matrícula e criar o PIN.';
  }catch(e){x.textContent='Erro: '+(e.code||e.message)}
}
const sp=d=>d*864e5+3*36e5; // 00:00 de Brasília (UTC-3) do dia civil d
const lblDia=d=>{const t=new Date(d*864e5);return String(t.getUTCDate()).padStart(2,'0')+'/'+String(t.getUTCMonth()+1).padStart(2,'0')};
const tm=t=>t&&t.toMillis?t.toMillis():0;

// ===== Módulos disponíveis (cada um é um arquivo) =====
const MODULOS=[
  {id:'autoclaves',nome:'Autoclaves',desc:'Ciclos das autoclaves, itens, indicadores e backup mensal.',arquivo:()=>import('./autoclaves.js')},
  {id:'termo',nome:'Termodesinfectora',desc:'Ciclos da Termo 01 e Termo 02, itens, falhas e indicadores.',arquivo:()=>import('./termo.js')},
  {id:'etiquetas',nome:'Etiquetas',desc:'Etiquetas do preparo, da desinfecção e da termodesinfecção.',arquivo:()=>import('./etiquetas.js')}
];
const nivel2=()=>!!ME&&ME.perfil!=='OPERADOR';
const mostraInicio=v=>{const b=$('inicio');if(b)b.className=v?'':'h'};
let MOD=null;
export const setAviso=t=>{AVISO=t};

async function start(u){
  if(!loginT()||Date.now()-loginT()>SESS){AVISO='Sessão de 2 horas encerrada. Entre novamente.';return signOut(auth)}
  const m=u.email.split('@')[0].split('v')[0],s=await getDoc(doc(db,'colaboradores',m)).catch(()=>null);
  if(!s||!s.exists()||s.data().ativo===false){await signOut(auth);await login();return msg('Matrícula sem acesso. Procure o administrador.')}
  ME={mat:m,...s.data()};
  try{const r=doc(db,'ping',m);await setDoc(r,{t:serverTimestamp()});OFF=(await getDoc(r)).data().t.toMillis()-Date.now()}catch(e){OFF=0}
  $('usr').textContent=ME.nome+' · '+(PERFIL[ME.perfil]||ME.perfil);$('sair').className='';
  iniciaVigia();
  // quem só tem um módulo e não é nível 2 entra direto nele
  if(!nivel2()&&MODULOS.length===1)return abrirModulo(MODULOS[0].id);
  return abreHome();
}
async function contaPedidos(){
  if(!nivel2()){SPEND=0;return}
  try{SPEND=(await getDocs(query(collection(db,'solicitacoes'),where('status','==','PENDENTE')))).docs.length}catch(e){SPEND=0}}
async function abreHome(){
  MOD=null;mostraInicio(false);await contaPedidos();
  root.innerHTML=`<div class="card"><h2>Olá, ${esc(ME.nome)}</h2><p style="margin:0 0 12px;color:var(--mut)">Escolha o que você vai usar.</p>
   ${SPEND?`<div class="aviso" style="display:block">Há ${SPEND} pedido(s) de acesso (primeiro acesso ou PIN esquecido) aguardando a sua aprovação. Abra "Administração".</div>`:''}
   <div id="tabs" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">${MODULOS.map(d=>`<button data-mod="${d.id}" style="padding:16px">${esc(d.nome)}<small>${esc(d.desc)}</small></button>`).join('')}${nivel2()?`<button data-mod="__admin" style="padding:16px">Administração${SPEND?' ('+SPEND+')':''}<small>${ME.perfil==='ADMIN'?'Colaboradores e pedidos de acesso':'Pedidos de acesso (primeiro acesso e PIN esquecido)'}</small></button>`:''}</div></div>`;
  document.querySelectorAll('#tabs button[data-mod]').forEach(b=>b.onclick=()=>b.dataset.mod==='__admin'?abreAdmin():abrirModulo(b.dataset.mod));
}
async function abrirModulo(id){
  const d=MODULOS.find(x=>x.id===id);if(!d)return;
  root.innerHTML='<div class="card">Carregando…</div>';
  try{const mod=await d.arquivo();MOD=id;mostraInicio(nivel2()||MODULOS.length>1);await mod.abrir()}
  catch(e){root.innerHTML=`<div class="card"><h2>Não foi possível abrir o módulo ${esc(d.nome)}</h2><p>${esc(e.message||e)}</p><button class="btn" id="vh">Voltar</button></div>`;$('vh').onclick=()=>abreHome()}
}

// ===== Administração do sistema (nível 2): pedidos de acesso e colaboradores =====
async function abreAdmin(aba){
  MOD='ADMIN';mostraInicio(true);
  const adm=ME.perfil==='ADMIN';aba=(aba==='COL'&&adm)?'COL':'ACE';
  await contaPedidos();
  root.innerHTML=`<div id="tabs"><button class="${aba==='ACE'?'on':''}" data-t="ACE">Pedidos de acesso${SPEND?' ('+SPEND+')':''}<small>Primeiro acesso e PIN esquecido</small></button>${adm?`<button class="${aba==='COL'?'on':''}" data-t="COL">Colaboradores<small>Cadastro, perfis e suspensão</small></button>`:''}</div><div id="adBody"></div>`;
  document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>abreAdmin(b.dataset.t));
  if(aba==='ACE')await desenhaAce();else desenhaColabs();
}
async function renderAce(){return abreAdmin('ACE')}
async function desenhaAce(){
  try{SOLS=(await getDocs(collection(db,'solicitacoes'))).docs.map(d=>({id:d.id,...d.data()}))}catch(e){SOLS=[]}
  SOLS.sort((a,b)=>((a.status==='PENDENTE'?0:1)-(b.status==='PENDENTE'?0:1))||(tm(b.em)-tm(a.em)));
  const base={};
  for(const q of SOLS.filter(q=>q.status==='PENDENTE')){try{const c=await getDoc(doc(db,'colaboradores',q.id));base[q.id]=c.exists()?c.data():null}catch(e){base[q.id]=undefined}}
  SPEND=SOLS.filter(q=>q.status==='PENDENTE').length;
  const TP={NOVO:'Primeiro acesso',TROCA_PIN:'Esqueci o PIN'},SD={PENDENTE:'Pendente',APROVADA:'Aprovado',RECUSADA:'Recusado'};
  $('adBody').innerHTML=`<div class="card"><h2>Pedidos de acesso</h2>
   <p style="margin:0 0 8px;color:var(--mut)">Aprove só quando você tiver certeza de que quem pediu é a própria pessoa. Depois de aprovado, <b>quem criar o PIN primeiro com essa matrícula fica com o acesso</b> (prazo de 24 horas). Na troca de PIN, o PIN antigo deixa de valer na hora.</p>
   <div class="tw"><table><tr><th>Matrícula</th><th>Nome informado</th><th>Pedido</th><th>Situação na base</th><th>Data</th><th>Status</th><th></th></tr>${SOLS.length?SOLS.map(q=>{const b=base[q.id],pend=q.status==='PENDENTE';
    const sit=!pend?'—':b===null?'Não cadastrada (aprovar cadastra como Operador)':b===undefined?'Não foi possível consultar':(b.ativo===false?'Cadastrada e <b>SUSPENSA</b>':'Cadastrada: '+esc(b.nome)+' (aprovar libera um PIN novo)');
    return `<tr><td>${esc(q.id)}</td><td>${esc(q.nome)}</td><td>${TP[q.tipo]||esc(q.tipo)}</td><td>${sit}</td><td>${dtc(q.em)}</td><td>${SD[q.status]||esc(q.status)}${q.decididoPor?'<span class="sub">por '+esc(q.decididoPor)+'</span>':''}</td><td>${pend?`<button class="btn mini" data-sa="ok" data-m="${esc(q.id)}">Aprovar</button><button class="btn mini sec" data-sa="no" data-m="${esc(q.id)}">Recusar</button>`:''}</td></tr>`}).join(''):'<tr><td colspan="7">Nenhum pedido.</td></tr>'}</table></div><div id="msgA" style="margin-top:8px"></div></div>`;
  document.querySelectorAll('button[data-sa]').forEach(b=>b.onclick=()=>decideSol(b.dataset.m,b.dataset.sa==='ok'));
}
function desenhaColabs(){
  $('adBody').innerHTML=`<div class="card"><h2>Colaboradores</h2>
   <h3>Colaboradores cadastrados</h3><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="cf" placeholder="Buscar matrícula ou nome" style="max-width:240px"><button class="btn sec" id="cup" type="button">Atualizar lista</button></div><div id="clist" style="margin-top:8px;overflow-x:auto"></div><div id="msg6" style="margin-top:6px"></div>
   <h3>Novo colaborador</h3><div class="g"><div><label for="cm">Matrícula</label><input id="cm" inputmode="numeric"></div><div><label for="cn">Nome e último nome</label><input id="cn" maxlength="40" placeholder="Ex.: Maria Salles"></div>
   <div><label for="cp">Perfil</label><select id="cp"><option value="OPERADOR">Operador</option><option value="ENFERMEIRO">Operador nível 2 (enfermeiro)</option><option value="ADMIN">Administrador</option></select></div>
   </div><p style="margin:8px 0 0;color:var(--mut);font-size:13px">O colaborador cria o próprio PIN no primeiro acesso: digita a matrícula na tela de login e escolhe os 6 números.</p><button class="btn" id="addc" style="margin-top:8px">Cadastrar</button><div id="msg3" style="margin-top:8px"></div>
   <h3>Cadastrar vários técnicos de uma vez (perfil Operador)</h3>
   <p style="margin:0 0 6px;color:var(--mut);font-size:13px">Cole a lista, uma pessoa por linha: matrícula e nome. O sistema guarda só a <b>matrícula</b>, o <b>primeiro nome</b> e o <b>último nome</b> (ex.: "2763 MARIA JOSEFA AMBROSIO SALLES" vira Maria Salles). Quem já está cadastrado não é alterado. Cada um cria o próprio PIN no primeiro acesso.</p>
   <textarea id="cl" rows="6" style="width:100%;font:inherit;padding:8px;border:1.5px solid var(--bd);border-radius:10px;background:var(--in);color:var(--tx)" placeholder="2763  MARIA JOSEFA AMBROSIO SALLES"></textarea>
   <button class="btn" id="addl" style="margin-top:8px">Cadastrar lista</button><div id="msg4" style="margin-top:8px;white-space:pre-line"></div>

  </div>`;
  $('addc').onclick=addColab;$('addl').onclick=addLote;bindCols();carregaCols();
}

onAuthStateChanged(auth,u=>{if(boot)return;u?start(u):login()});
$('sair').onclick=()=>signOut(auth);
$('inicio').onclick=()=>abreHome();
document.getElementById('logoH').src=LOGO;

export {$,AVISO,COLS,KS,LOGO,MAIL,PEND,PERFIL,PNOME,SESS,SOLS,SPEND,TS,abreAdmin,abreHome,abrirModulo,addColab,addLote,app,audCol,auth,bindCols,boot,carregaCols,civil,cria,dataHora,db,decideSol,desenhaCols,doisNomes,dtc,emailDe,entra,enviaPedido,esc,exclui,iniciaVigia,lblDia,login,loginT,marca,msg,mudaPerfil,nomeProprio,norm,now,renderAce,renomeia,root,sp,start,suspende,telaPedido,tm,validoPend,veSituacao,verDe,vigia};
