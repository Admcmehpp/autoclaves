// teste.js — Modo teste do administrador.
// Com o modo teste ligado (só no perfil Administrador, neste computador), ciclos, lotes, cards das máquinas, auditoria,
// paradas e etiquetas são gravados em coleções separadas que começam com "teste_". A base real não é tocada.
// Ao entrar, copia a situação atual das máquinas para a simulação. "Apagar todos os testes" limpa tudo de uma vez.
import {doc,getDoc,getDocs,setDoc,deleteDoc,collection,writeBatch} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {ME,db,esc} from './core.js';

// Coleções que vão para o modo teste (o resto, como cadastro de itens, configurações e colaboradores, continua sendo lido da base real)
const TESTAVEIS=['ciclos','estado','auditoria','abortos','paradas','trocas','alertas',
  'termo_ciclos','termo_estado','termo_auditoria','etq_emitidas','etq_contador','etq_acido'];
const COPIAR=['estado','termo_estado']; // ao entrar, a simulação começa igual à realidade das máquinas
const K='cmeTeste';

export const TST=()=>{try{return !!ME&&ME.perfil==='ADMIN'&&localStorage.getItem(K)==='1'}catch(e){return false}};
export const cn=n=>TST()&&TESTAVEIS.includes(n)?'teste_'+n:n;
export function bloqTeste(o){if(!TST())return false;alert('MODO TESTE\n\nCadastro de itens e configurações não podem ser alterados no modo teste (para não misturar com a base real).\n\nSaia do modo teste para fazer essa alteração.');return true}

async function entrar(){
  if(!confirm('ENTRAR NO MODO TESTE\n\nOs ciclos, lotes, cards das máquinas e etiquetas que você lançar vão para uma área de teste, separada da base real.\n\nA situação atual das máquinas será copiada para a simulação.\n\nOK = entrar'))return false;
  try{for(const c of COPIAR){const q=await getDocs(collection(db,c));for(const d of q.docs){const t=await getDoc(doc(db,'teste_'+c,d.id));if(!t.exists())await setDoc(doc(db,'teste_'+c,d.id),d.data())}}}
  catch(e){alert('Não foi possível preparar o modo teste: '+(e.code==='permission-denied'?'sem permissão (publique as regras novas do Firebase).':(e.code||e.message)));return false}
  try{localStorage.setItem(K,'1')}catch(e){}return true}
function sair(){try{localStorage.removeItem(K)}catch(e){}}
export async function apagarTestes(silencioso){
  if(!silencioso&&!confirm('APAGAR TODOS OS TESTES\n\nTodos os ciclos, lotes, etiquetas e registros feitos no modo teste serão apagados.\nA base real não é tocada.\n\nOK = apagar'))return null;
  let n=0;
  for(const c of TESTAVEIS){const q=await getDocs(collection(db,'teste_'+c));let b=writeBatch(db),k=0;
    for(const d of q.docs){b.delete(d.ref);k++;n++;if(k===400){await b.commit();b=writeBatch(db);k=0}}
    if(k)await b.commit()}
  return n}

// Faixa no topo dos módulos: para o administrador, botão discreto para entrar; no modo teste, faixa laranja com as ações
export function faixaTeste(){
  if(!ME||ME.perfil!=='ADMIN')return '<div id="tstBar" style="display:none"></div>';
  if(!TST())return `<div id="tstBar" style="text-align:right;margin:0 0 6px"><button type="button" class="btn sec mini" id="tstIn" title="Simular ciclos sem gravar na base real">🧪 Modo teste</button></div>`;
  return `<div id="tstBar" role="alert" style="margin:0 0 12px;padding:10px 14px;border-radius:12px;background:repeating-linear-gradient(45deg,#ff8a00,#ff8a00 14px,#ff9d26 14px,#ff9d26 28px);color:#1d1200;font-weight:800;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
    <span>🧪 MODO TESTE — nada do que for lançado vai para a base real</span>
    <span style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn sec mini" id="tstDel">Apagar todos os testes</button><button type="button" class="btn mini" id="tstOut">Sair do modo teste</button></span></div>`}
export function ligaTeste(recarrega){
  const i=document.getElementById('tstIn'),o=document.getElementById('tstOut'),d=document.getElementById('tstDel');
  if(i)i.onclick=async()=>{i.disabled=true;if(await entrar())recarrega();else i.disabled=false};
  if(o)o.onclick=()=>{const apaga=confirm('SAIR DO MODO TESTE\n\nQuer apagar também os testes que você fez?\n\nOK = sair e apagar os testes\nCancelar = só sair (os testes ficam guardados para a próxima vez)');
    const fim=()=>{sair();recarrega()};
    if(apaga)apagarTestes(true).then(fim).catch(e=>{alert('Não foi possível apagar os testes: '+(e.code||e.message));fim()});else fim()};
  if(d)d.onclick=async()=>{d.disabled=true;try{const n=await apagarTestes(false);if(n!==null){for(const c of COPIAR){const q=await getDocs(collection(db,c));for(const x of q.docs)await setDoc(doc(db,'teste_'+c,x.id),x.data())}alert(n+' registro(s) de teste apagado(s). A simulação recomeçou com a situação atual das máquinas.');recarrega()}}catch(e){alert('Não foi possível apagar: '+(e.code||e.message))}d.disabled=false}}
