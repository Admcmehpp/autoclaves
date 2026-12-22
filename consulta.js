// ===== Consulta pública da etiqueta (abre pelo QR Code, sem login e sem ler a nuvem) =====
// Os dados vêm dentro do próprio QR Code (depois do #e=). Nada é gravado nem lido do Firebase.
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TZ='America/Sao_Paulo';
const fD=ms=>new Date(ms).toLocaleDateString('pt-BR',{timeZone:TZ});
const fDT=ms=>new Date(ms).toLocaleString('pt-BR',{timeZone:TZ,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).replace(',','');
const dia=ms=>{const p={};new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms)).forEach(x=>{p[x.type]=+x.value});return Date.UTC(p.year,p.month-1,p.day)/864e5};

let d=null;
try{const h=location.hash.slice(3).replace(/-/g,'+').replace(/_/g,'/');d=JSON.parse(decodeURIComponent(escape(atob(h))))}catch(e){d=null}

const img=$('logoH');if(img)img.style.display='none';
const root=$('root');
if(!d||!d.c){
  root.innerHTML=`<div class="card login"><h2>QR Code sem etiqueta válida</h2><p>Este QR Code não traz os dados de uma etiqueta emitida. Ele pode estar incompleto ou ter vindo de uma prévia.</p><p style="color:var(--mut)">Procure a equipe da CME para confirmar a esterilização deste material antes do uso.</p></div>`;
}else{
  let st='Registrada',cl='ok';
  if(d.v&&d.h){const f=d.v-Date.now();if(f<=0){st='Vencida';cl='re'}else if(f<=6*36e5){st='Vence às '+fDT(d.v).slice(-5);cl='pe'}else st='Válida'}
  else if(d.v){const n=dia(d.v)-dia(Date.now());if(n<0){st='Vencida';cl='re'}else if(n<=3){st=n===0?'Vence hoje':'Vence em '+n+' dia(s)';cl='pe'}else st='Válida'}
  const L=[['Material',d.i],['Nº do item',d.o],['Setor',d.s],['Autoclave',d.a],['Lote',d.l],['Método',d.m],['Esterilização',d.e?fDT(d.e):''],['Validade',d.v?(d.h?fDT(d.v):fD(d.v)):''],['Embalagem',d.b],['Peças',d.p||''],['Responsável',d.r]].filter(x=>x[1]!==''&&x[1]!=null);
  root.innerHTML=`<div class="card login" style="max-width:520px"><h2>Consulta de etiqueta</h2>
   <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0;padding:10px 12px;border-radius:10px;background:var(--in);border:1px solid var(--bd)"><b style="font-family:Consolas,monospace;font-size:18px">${esc(d.c)}</b><span class="st ${cl}">${st}</span></div>
   <table>${L.map(([a,b])=>`<tr><th style="width:38%;color:var(--mut);font-weight:600">${esc(a)}</th><td><b>${esc(b)}</b></td></tr>`).join('')}</table>
   <p style="margin:12px 0 0;color:var(--mut);font-size:13px">Dados gravados no QR Code no momento da emissão. Antes do uso, confira sempre a integridade da embalagem e o indicador químico.</p>
   <a class="btn sec" href="${esc(location.pathname)}" style="display:block;text-align:center;text-decoration:none;margin-top:12px">Entrar no sistema da CME</a></div>`;
}
