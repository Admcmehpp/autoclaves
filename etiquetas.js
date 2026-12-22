<!DOCTYPE html>
<html lang="pt-BR" translate="no"><head>
<meta http-equiv="Content-Language" content="pt-BR">
<meta name="google" content="notranslate"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CME · Sistema</title>
<style>
:root{--bg:#f2f6fb;--card:#fff;--tx:#12304f;--mut:#5a6f86;--bd:#d6e0ec;--in:#f7f9fc;--ac:#0a5aa8;--btn:#0a5aa8;--sun:#ffc928;--ok:#17724a;--wr:#8f5400;--er:#b3261e;--okb:#e3f5ec;--wrb:#fff2d1;--erb:#fde6e3;--sh:0 1px 2px rgba(18,48,79,.05)}
@media(prefers-color-scheme:dark){:root{--bg:#0d1824;--card:#142234;--tx:#e8f0f9;--mut:#94a9c0;--bd:#25384f;--in:#0f1b2b;--ac:#6fb0f7;--ok:#6fd49b;--wr:#f0b95a;--er:#f08a82;--okb:#14382a;--wrb:#3b2f12;--erb:#411d1a;--sh:none}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.45 "Segoe UI",system-ui,-apple-system,sans-serif}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:8px clamp(12px,3vw,28px);background:var(--card);border-bottom:3px solid var(--sun)}
.marca{display:flex;align-items:center;gap:12px}.marca img{height:42px;width:auto;display:block}
.marca b{display:block;font-size:16px;line-height:1.2}.marca span{font-size:12px;color:var(--mut)}
.quem{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600}
.quem button{background:transparent;border:1.5px solid var(--bd);color:var(--tx);border-radius:8px;padding:6px 12px;cursor:pointer;font:inherit;font-size:13px}
.quem button:hover{border-color:var(--ac)}
main{max-width:980px;margin:0 auto;padding:16px clamp(12px,3vw,28px) 24px}
#tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:14px}
#tabs button{padding:10px 12px;border:1.5px solid var(--bd);background:var(--card);color:var(--tx);border-radius:10px;font:inherit;font-weight:700;cursor:pointer;text-align:left;line-height:1.2}
#tabs button small{display:block;font-weight:500;font-size:12px;color:var(--mut);margin-top:2px}
#tabs button:hover{border-color:var(--ac)}
#tabs button.on{background:var(--btn);border-color:var(--btn);color:#fff;box-shadow:inset 0 -4px 0 var(--sun)}
#tabs button.on small{color:#dbe8f7}
#chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:10px;margin-bottom:14px}
.chip{padding:10px 12px;border-radius:10px;border:1px solid var(--bd);border-left:5px solid var(--bd);background:var(--card)}
.chip b{display:block;font-size:12px;font-weight:600;color:var(--mut);margin-bottom:2px}
.chip span{font-size:15px;font-weight:700}
.chip.ok{border-left-color:var(--ok)}.chip.ok span{color:var(--ok)}
.chip.wr{border-left-color:#e0a000;background:var(--wrb)}.chip.wr span{color:var(--wr)}
.chip.er{border-left-color:var(--er);background:var(--erb)}.chip.er span{color:var(--er)}
#balao{display:none;margin-bottom:14px;padding:12px 14px;border-left:5px solid #e0a000;background:var(--wrb);color:var(--wr);font-weight:600;border-radius:8px}
#pcdAviso{display:none;margin-bottom:14px;padding:12px 14px;border-left:5px solid var(--er);background:var(--erb);color:var(--er);font-weight:600;border-radius:8px}
.aviso{display:none;margin-bottom:10px;padding:10px 12px;border-left:5px solid var(--er);background:var(--erb);color:var(--er);font-weight:600;border-radius:8px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:16px;margin-bottom:14px;box-shadow:var(--sh)}
.card h2{margin:0 0 6px;font-size:15px;font-weight:700}
.card h3{margin:14px 0 4px;font-size:14px}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
label{display:block;font-size:13px;color:var(--mut);font-weight:600;margin:6px 0 4px}
input,select{width:100%;padding:10px 12px;border:1.5px solid var(--bd);border-radius:8px;background:var(--in);color:var(--tx);font:inherit;min-height:44px}
input:focus,select:focus{outline:none;border-color:var(--ac);box-shadow:0 0 0 3px rgba(10,90,168,.25)}
button:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
input[readonly]{background:var(--bg);font-weight:700}
#ultimo:not(:empty){background:#e8f5e9;border:2px solid #2e7d32;border-radius:10px;padding:8px 12px;margin-top:8px;font-size:15px}
.big{font-size:22px;font-weight:800}.busca{margin-top:8px;padding:10px;border:2px solid var(--ac);border-radius:12px;background:var(--bg)}.bl{max-height:340px;overflow:auto;margin-top:8px;display:flex;flex-direction:column;gap:4px}.bl button{text-align:left;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;background:var(--in);color:var(--tx);cursor:pointer;font:inherit}.bl button span{display:block;font-size:12px;color:var(--mut)}.bl button:hover,.bl button:focus{border-color:var(--ac);outline:none}.bl .nb{opacity:.6}.lupa{font-size:18px;padding:8px 12px;min-height:44px}#previa{margin-top:6px;min-height:20px;color:var(--mut)}
tr.ult td{background:#e8f5e9}input.q{width:84px;font-size:18px;font-weight:700;text-align:center}
#nomeOp{font-weight:600;color:var(--ok);min-height:20px;margin-top:3px}#nomeOp.e{color:var(--er)}
table{width:100%;border-collapse:collapse;margin-top:8px}td,th{padding:6px;border-bottom:1px solid var(--bd);text-align:left}td input{width:80px;min-height:36px}
.x{background:none;border:0;color:var(--er);cursor:pointer;font-size:20px}
.st{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}.st.ok{background:#dff3e6;color:#17663a}.st.pe{background:#fff0bf;color:#7a5600}.st.re{background:var(--erb);color:var(--er)}.tw{overflow-x:auto}.mini{padding:5px 10px;font-size:13px;margin:2px 4px 2px 0}.sub{display:block;font-size:12px;color:var(--mut);font-weight:400}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 14px}.kpi{background:var(--card);border:1px solid var(--bd);border-left:5px solid var(--ac);border-radius:10px;padding:10px 12px}.kpi b{display:block;font-size:12px;color:var(--mut);font-weight:600}.kpi span{font-size:26px;font-weight:800;color:var(--ac)}
.bar{display:flex;align-items:center;gap:8px;margin:3px 0;font-size:13px}.bar em{flex:0 0 130px;font-style:normal;color:var(--mut)}.bar i{display:block;height:14px;background:var(--ac);border-radius:4px}.bar b{font-weight:700}.mut{color:var(--mut);margin:4px 0}
.tag{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:var(--erb);color:var(--er);font-size:11px;font-weight:700}
.btn{padding:12px 24px;border:0;border-radius:10px;background:var(--btn);color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}
.btn:hover{background:#084a8c}
.btn.sec{background:transparent;color:var(--ac);border:1.5px solid var(--ac)}
.btn.sec:hover{background:var(--in)}
.acao{position:sticky;bottom:0;z-index:5;padding:10px 0;background:var(--bg);border-top:1px solid var(--bd);margin-bottom:14px}
.acao .btn{width:100%}
#msg{margin-bottom:8px;padding:10px 12px;border-radius:8px;display:none}#msg.e{display:block;background:var(--erb);color:var(--er);font-weight:600}#msg.o{display:block;background:var(--okb);color:var(--ok);font-weight:600}
.login{max-width:400px;margin:32px auto}
.h{display:none}
details summary{cursor:pointer;font-weight:700}

#folha{display:none}
@page{size:A4;margin:6mm}
#folha{font:10px/1.25 Arial,Helvetica,sans-serif;color:#000;background:#fff}
#folha.medir{display:block;position:absolute;left:-10000px;top:0;visibility:hidden;zoom:1}
#folha *{box-sizing:border-box;color:#000}
#folha h1{font-size:13px;margin:0 0 2px}
#folha h2{font-size:14px;margin:0 0 4mm}
#folha .wrap{display:grid;grid-template-columns:1fr 40mm;gap:3mm;min-height:var(--alt,312mm)}
#folha .L{display:flex;flex-direction:column}
#folha .L .rod{margin-top:auto}
#folha .lado{display:flex}
#folha .hd{display:flex;align-items:center;gap:4mm}
#folha .logo{height:13mm;width:auto}
#folha table{width:100%;border-collapse:collapse}
#folha td,#folha th{border:1px solid #000;padding:2px 4px;vertical-align:top;text-align:left}
#folha th{background:#ddd}
#folha .cb{font-size:12px}
#folha .tipos{display:grid;grid-template-columns:1fr 1fr;gap:0 8px}
#folha .op{display:block;white-space:nowrap}
#folha .cols{columns:3;column-gap:3mm}
#folha .setor td,#folha .setor th{font-size:9px;padding:1px 3px}
#folha .setor{break-inside:avoid;margin-bottom:3px}
#folha .box{border:1px solid #000;margin-top:2mm;padding:2px 4px;font-weight:bold}
#folha .imp{flex:1;border:1px solid #000;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:bold}
#folha .rod{margin-top:2mm;border-top:1px solid #000;padding-top:2px;font-size:8.5px;display:flex;justify-content:space-between;gap:6px}
#folha .bdbox{width:144.4mm;height:144.4mm;border:1px solid #000;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:bold}
#folha .bd{display:grid;grid-template-columns:146.7mm 1fr;gap:4mm;height:var(--alt,312mm)}
#folha .bdL{display:flex;flex-direction:column}
#folha .bdL .rod{margin-top:auto}
#folha .fita{border:1px solid #000;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:bold}
#folha .verso{break-before:page;page-break-before:always}
#folha .wrap+.wrap{break-before:page;page-break-before:always}
#folha .etq{border:1px solid #000;height:120mm;margin-top:6mm;display:flex;align-items:center;justify-content:center;font-weight:bold;text-align:center}
@media print{
 body{background:#fff!important;color:#000!important}
 body>*:not(#folha){display:none!important}
 #folha{display:block;zoom:var(--z,.9);width:var(--w,auto)!important;position:static!important;visibility:visible!important}
}
</style></head><body>
<header><div class="marca"><img id="logoH" alt="Complexo Pequeno Príncipe"><div><b>Sistema da CME</b><span>Central de Material e Esterilização</span></div></div><div class="quem"><span id="usr"></span> <button id="inicio" class="h">Início</button> <button id="sair" class="h">Sair</button></div></header>
<main id="root"></main>
<script>
// Ajusta a folha impressa para caber em UMA folha A4: começa em 90% e reduz só o necessário (o verso do biológico continua na 2ª página).
window.ajustaFolha=function(f){
  var A=256,AL=258,mm=96/25.4,max=0.9,min=0.4,z=max,lo,hi,k; // A: altura usada na medida (com folga); AL: altura que a folha ocupa na página (A4 com margem de 6 mm = 285 mm)
  // mede já com a escala aplicada (igual ao papel)
  function cabe(t){f.style.zoom=t;f.style.width=(198/t)+'mm';var l=f.querySelectorAll('.wrap,.bd'),i;for(i=0;i<l.length;i++)if(l[i].getBoundingClientRect().height/mm>A)return false;return true}
  try{
    f.classList.add('medir');f.style.setProperty('--alt','0mm');
    if(!cabe(max)){lo=min;hi=max;for(k=0;k<10;k++){var m=(lo+hi)/2;if(cabe(m))lo=m;else hi=m}z=lo}
  }catch(e){z=max}
  f.classList.remove('medir');f.style.width='';f.style.zoom='';
  f.style.setProperty('--z',z);f.style.setProperty('--w',(198/z)+'mm');f.style.setProperty('--alt',(AL/z)+'mm');
  return z};
</script>
<script type="importmap">{"imports":{"./core.js":"./core.js?v=20261222m","./autoclaves.js":"./autoclaves.js?v=20261222m","./termo.js":"./termo.js?v=20261222m","./etiquetas.js":"./etiquetas.js?v=20261222m","./consulta.js":"./consulta.js?v=20261222m","./firebase-config.js":"./firebase-config.js?v=20261222m"}}</script>
<script type="module">if(location.hash.indexOf('#e=')===0)import("./consulta.js");else import("./core.js");</script></body></html>
