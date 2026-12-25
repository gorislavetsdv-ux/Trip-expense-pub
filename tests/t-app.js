// Тесты новой структуры вкладок на строгом стабе DOM
const fs=require('fs');
const vm=require('vm');
const SRC=fs.readFileSync(process.argv[2]||'salary-calculator.html','utf8');

const SCRIPTS=[];
{
  let rest=SRC;
  while(true){
    const i=rest.indexOf('<script>');
    if(i<0)break;
    const j=rest.indexOf('</'+'script>',i);
    SCRIPTS.push(rest.slice(i+8,j));
    rest=rest.slice(j+9);
  }
}
const NF=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const F2=(n)=>NF.format(n)+' ₽';

let failed=0,passed=0;
function ok(cond,msg){ if(cond){passed++;console.log('PASS '+msg);} else {failed++;console.log('FAIL '+msg);} }
function eq(a,b,msg){ ok(String(a).trim()===String(b).trim(),msg+' — получено: «'+a+'», ожидалось «'+b+'»'); }
function nz(s){return String(s).replace(/[\u00a0\u202f]/g,' ');}
function contains(hay,needle,msg){ ok(String(hay).indexOf(needle)>=0,msg+' — фрагмент найден'); }
function notContains(hay,needle,msg){ ok(String(hay).indexOf(needle)<0,msg+' — лишний фрагмент «'+needle+'»'); }

function boot(states){
  const els=new Map(), reg=new Set(), handlers=new Map(), ls=new Map();
  const staticIds=new Set([...SRC.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
  function mkEl(id){
    if(els.has(id))return els.get(id);
    const el={id,dataset:{},style:{}};
    let _val='',_tc='',_html='',_hidden=true,_checked=false,_dis=false,_cls='';
    Object.defineProperties(el,{
      value:{get(){return _val;},set(v){_val=String(v);}},
      textContent:{get(){return _tc;},set(v){_tc=String(v);}},
      innerHTML:{get(){return _html;},set(v){_html=String(v);for(const m of _html.matchAll(/id="([^"]+)"/g))reg.add(m[1]);},configurable:true},
      hidden:{get(){return _hidden;},set(v){_hidden=!!v;}},
      checked:{get(){return _checked;},set(v){_checked=!!v;}},
      disabled:{get(){return _dis;},set(v){_dis=!!v;}},
      className:{get(){return _cls;},set(v){_cls=String(v);}}
    });
    const clsArr=()=>_cls?_cls.split(' ').filter(x=>x):[];
    el.classList={
      toggle(c,f){const has=clsArr().includes(c);const on=(f===undefined)?!has:!!f;
        let arr=clsArr();
        if(on&&!arr.includes(c))arr.push(c);
        if(!on)arr=arr.filter(x=>x!==c);
        _cls=arr.join(' ');
        return on;},
      add(c){const arr=clsArr();if(!arr.includes(c))arr.push(c);_cls=arr.join(' ');},
      remove(c){_cls=clsArr().filter(x=>x!==c).join(' ');}
    };
    el.addEventListener=(ev,fn)=>{const k=id+'|'+ev;if(!handlers.has(k))handlers.set(k,[]);handlers.get(k).push(fn);};
    const attrs={};
    el.setAttribute=(k,v)=>{attrs[k]=v;};el.getAttribute=k=>attrs[k]===undefined?null:attrs[k];el.focus=()=>{};
    els.set(id,el);
    return el;
  }
  function paneInputs(pid){
    const i=SRC.indexOf('id="'+pid+'"');
    let j=SRC.indexOf('<div class="pane"',i+10);
    if(j<0)j=SRC.length;
    const block=SRC.slice(i,j);
    return [...block.matchAll(/<(?:input|select)[^>]*\bid="([^"]+)"/g)].map(m=>m[1]);
  }
  const paneInputsBySel={
    '#pane-base input, #pane-base select':paneInputs('pane-base'),
    '#pane-otx input, #pane-otx select':paneInputs('pane-otx'),
    '#calYear,#absYear':['calYear','absYear']
  };
  function qsa(sel){
    if(sel==='.tabs [role=tab]'){
      const tabs=[];const re=/<button[^>]*\bid="(tab-[^"]+)"[^>]*>/g;let m;
      while((m=re.exec(SRC))){
        const el=mkEl(m[1]);
        const am=SRC.slice(m.index).match(/aria-controls="([^"]+)"/);
        if(am)el.setAttribute('aria-controls',am[1]);
        tabs.push(el);
      }
      return tabs;
    }
    if(sel==='[data-rmc]'||sel==='[data-otxrm]'||sel==='[data-rm]'||sel==='.h2btn')return [];
    if(paneInputsBySel[sel])return paneInputsBySel[sel].map(id=>mkEl(id));
    return [];
  }
  const doc={
    getElementById:(id)=>{if(staticIds.has(id)||reg.has(id))return mkEl(id);return null;},
    querySelectorAll:qsa,
    querySelector:(s)=>{const a=qsa(s);return a[0]||null;},
    addEventListener(){},
    createElement:(tag)=>({style:{},setAttribute(){},appendChild(){},dataset:{},classList:{add(){},remove(){},toggle(){}},addEventListener(){},remove(){}}),
    documentElement:{setAttribute(){},style:{}},
    head:{appendChild(){}},
    body:{appendChild(){}}
  };
  const ctx={console:console};
  ctx.window=ctx;
  ctx.document=doc;
  ctx.localStorage={getItem:k=>ls.has(k)?ls.get(k):null,setItem:(k,v)=>ls.set(k,String(v)),removeItem:k=>ls.delete(k)};
  ctx.matchMedia=()=>({matches:false,addEventListener(){},addListener(){}});
  ctx.addEventListener=()=>{};
  ctx.navigator={serviceWorker:{register:()=>Promise.resolve()},online:true};
  ctx.setTimeout=()=>0;ctx.clearTimeout=()=>{};
  ctx.location={href:'https://x/',origin:'null',protocol:'https:'};
  ctx.history={pushState(){},replaceState(){}};
  for(const s of states)ls.set(s[0],s[1]);
  const sandbox=vm.createContext(ctx);
  for(const sc of SCRIPTS)vm.runInContext(sc,sandbox);
  const $=(id)=>ctx.document.getElementById(id);
  const fire=(id,ev)=>{ctx.document.activeElement=mkEl(id);const hs=handlers.get(id+'|'+ev)||[];for(const fn of hs)fn({type:ev,target:{id:id}});};
  return {ctx,$,fire,els,handlers,ls};
}

function tbodyRows(r){
  const h=r.els.get('tbody').innerHTML;
  return h.split('<tr class').slice(1);
}
function txt(s){return String(s).replace(/<[^>]+>/g,' ').replace(/[\u00a0\u202f]/g,' ').replace(/\s+/g,' ').trim();}

const S1=[['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'100000',vacMonth:'6'})]];
const S_NOVAC=[['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'0',vacMonth:'6'})]];
const S_CHG=[['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'100000',vacMonth:'6',changes:[{from:'2026-09-01',amount:250000}]})]];
const B_Q3=[['salcalc-boost-v1',JSON.stringify({q:[0,0,50,0],y:0})]];
const ABS_JUL=[['salcalc-ranges-v1',JSON.stringify({ranges:[{from:'2026-07-27',to:'2026-08-02'}]})]];

function setupOtx(r,m,a){
  r.fire('otxAddBtn','click');
  r.$('otxM0').value=String(m); r.fire('otxM0','change');
  r.$('otxA0').value=String(a); r.fire('otxA0','change');
}

// ---- T1 контроль
{
  const r=boot(S1);
  eq(r.$('stGross').textContent,F2(2500000),'T1 гросс контроль');
  eq(r.$('stTax').textContent,F2(326400),'T1 НДФЛ контроль (матпомощь: 4 000 без НДФЛ)');
  eq(r.$('stNet').textContent,F2(2173600),'T1 на руки контроль');
  const rows=tbodyRows(r);
  const jul=txt(rows[6]),oct=txt(rows[9]);
  ok(jul.indexOf('320 000,00 ₽')>=0,'T1 июль 320 000 (оклад+премия+матпомощь)');
  ok(oct.indexOf('220 000,00 ₽')>=0,'T1 октябрь 220 000 (оклад+премия Q3)');
}
// ---- T2 нарратив и чипы (контроль)
{
  const r=boot(S1);
  const narr=txt(r.$('narr').innerHTML);
  for(const s of ['1 · Оклад','2 · Квартальные премии','3 · Годовая премия','4 · Отпускные и матпомощь','5 · НДФЛ'])
    contains(narr,s,'T2 блок нарратива');
  contains(narr,'База: 200 000 ₽/мес — вкладка «База»','T2 база со ссылкой на вкладку');
  contains(narr,'→ оклад 160 000 ₽/мес','T2 оклад');
  contains(narr,'I квартал: база 600 000,00 ₽ → расчётная 60 000,00 ₽ (10%)','T2 Q1 цепочка');
  contains(narr,'выплата в апреле','T2 Q1 выплата апрель');
  contains(narr,'IV квартал','T2 Q4 есть');
  contains(r.$('bPayQ3').textContent,'декабрь','T2 bPayQ3 декабрь');
  contains(narr,'Порог 2 400 000 ₽ пересекается в декабре: 364 000,00 ₽ — по 13%, далее 96 000,00 ₽ — по следующей ставке.','T2 порог НДФЛ в нарративе');
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'Мат.помощь 100 000 ₽ в июле: +100 000,00 ₽','T2 impact матпомощь (единственный фактор)');
  const r2=boot(S_NOVAC);
  contains(txt(r2.$('impact').innerHTML),'Дополнительных факторов нет','T2 impact без факторов (мат=0)');
  const chips=txt(r.$('params').innerHTML);
  contains(chips,'База: 200 000 ₽/мес · вкладка «База»','T2 чип базы');
  contains(chips,'оклад 80% = 160 000 ₽/мес','T2 чип оклада');
  contains(chips,'мат.помощь: 100 000 ₽ в июле','T2 чип матпомощи');
}
// ---- T3 отпускные из списка
{
  const r=boot(S1); setupOtx(r,6,100000);
  eq(r.$('stGross').textContent,F2(2600000),'T3 гросс с отпускными 2 600 000');
  eq(r.$('stTax').textContent,F2(341400),'T3 НДФЛ 341 400');
  const jul=txt(tbodyRows(r)[6]);
  ok(jul.indexOf('420 000,00 ₽')>=0,'T3 июль 420 000');
  ok(jul.indexOf('отпускные')>=0,'T3 тег отпускные');
  const narr=txt(r.$('narr').innerHTML);
  contains(narr,'Отпускные: 100 000 ₽ в июле','T3 нарратив отпускные');
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'Отпускные (100 000 ₽ в июле): +100 000,00 ₽','T3 impact отпускные');
}
// ---- T4 матпомощь 130 000
{
  const r=boot([['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'130000',vacMonth:'6'})]]);
  eq(r.$('stGross').textContent,F2(2530000),'T4 гросс 2 530 000');
  const jul=txt(tbodyRows(r)[6]);
  ok(jul.indexOf('350 000,00 ₽')>=0,'T4 июль 350 000');
  ok(jul.indexOf('матпомощь')>=0,'T4 тег матпомощь');
  eq(r.$('stTax').textContent,F2(330900),'T4 НДФЛ 330 900');
}
// ---- T5 изменение базы 01.09 → 250 000
{
  const r=boot(S_CHG);
  const rows=tbodyRows(r);
  const sep=txt(rows[8]);
  ok(sep.indexOf('250 000,00 ₽')>=0,'T5 база сентября 250 000');
  ok(sep.indexOf('200 000,00 ₽')>=0,'T5 оклад сентября 200 000');
  eq(r.$('stGross').textContent,F2(2700000),'T5 гросс 2 700 000');
  eq(r.$('stTax').textContent,F2(356400),'T5 НДФЛ 356 400');
  eq(r.$('stNet').textContent,F2(2343600),'T5 на руки 2 343 600');
  const narr=txt(r.$('narr').innerHTML);
  contains(narr,'сентябрь–декабрь: база 250 000,00 ₽ → оклад 200 000,00 ₽','T5 нарратив оклады');
  contains(narr,'III квартал: база 650 000,00 ₽ → расчётная 65 000,00 ₽ (10%)','T5 Q3 расчётная 65 000');
  contains(narr,'IV квартал: база 750 000,00 ₽ → расчётная 75 000,00 ₽ (10%)','T5 Q4 расчётная 75 000');
  contains(narr,'сумма фактических баз всех месяцев года (2 600 000,00 ₽) = 260 000,00 ₽','T5 годовая расчётная 260 000');
  contains(narr,'Порог 2 400 000 ₽ пересекается в декабре: 239 000,00 ₽ — по 13%, далее 296 000,00 ₽ — по следующей ставке.','T5 порог с изменением');
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'Изменение базы (с 01.09 — 250 000 ₽)','T5 impact шапка');
  contains(imp,'оклады сентябрь–декабрь','T5 impact оклады месяцы');
  contains(imp,'+160 000,00 ₽ за год','T5 impact оклады сумма');
  contains(imp,'расчётные премии III: +5 000,00 ₽, IV: +15 000,00 ₽','T5 impact премии дельта');
  contains(imp,'расчётная годовая +20 000,00 ₽','T5 impact годовая дельта');
}
// ---- T6 цепочка: буст Q3 50% × отсутствие 27.07–02.08 (с изменением базы)
{
  const r=boot(S_CHG.concat(B_Q3,ABS_JUL));
  const oct=txt(tbodyRows(r)[9]);
  ok(oct.indexOf('290 978,26 ₽')>=0,'T6 октябрь 290 978,26 (премия от фактических баз × буст)');
  const narr=txt(r.$('narr').innerHTML);
  contains(narr,'повышение +50% → 90 978,26 ₽','T6 нарратив буст Q3');
  contains(narr,'(базы квартала снижены отсутствиями — см. блок 1)','T6 нарратив отсутствия');
  contains(narr,'90 978,26 ₽','T6 нарратив итог Q3');
  contains(narr,'выплата в октябре','T6 выплата октябрь');
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'Отсутствия в III квартале — 5 раб. дн. (июль −5 р. д.):','T6 impact отсутствие');
  contains(imp,'оклады −34 782,61 ₽','T6 impact оклады');
  contains(imp,'премия квартала −4 347,83 ₽','T6 impact премия');
  contains(imp,'Повышение квартальной III на 50%: в месяц выплаты октябрь +30 326,09 ₽','T6 impact буст');
  const chips=txt(r.$('params').innerHTML);
  contains(chips,'отсутствия: 5 раб. дн. за год','T6 чип отсутствия');
  contains(chips,'премии: III +50%','T6 чип буста');
}
// ---- T7 вкладки
{
  const r=boot(S1);
  const tabs=r.ctx.document.querySelectorAll('.tabs [role=tab]');
  eq(tabs.length,5,'T7 пять вкладок');
  eq(tabs[0].id,'tab-itog','T7 первая — itog');
  eq(tabs[1].id,'tab-base','T7 вторая — base');
  eq(tabs[2].id,'tab-otx','T7 третья — otx');
  ok(r.$('pane-itog').hidden===false,'T7 itog виден');
  ok(r.$('pane-base').hidden===true,'T7 base скрыта');
}
// клик по вкладке
{
  const r=boot(S1);
  const hs=r.handlers.get('tab-base|click');
  for(const fn of hs)fn({type:'click',target:{id:'tab-base'}});
  ok(r.$('pane-itog').hidden===true,'T7 клик: itog скрыт');
  ok(r.$('pane-base').hidden===false,'T7 клик: base виден');
  ok(r.$('pane-abs').hidden===true,'T7 abs скрыт');
}
// ---- T8 календарь
{
  const r=boot(S1);
  const cal=txt(r.$('cal').innerHTML);
  ok(cal.indexOf('ноябрь — 20 раб. дн.')>=0,'T8 ноябрь 20 раб. дн.');
  ok(cal.indexOf('Всего — 247 раб. дн.')>=0,'T8 всего 247');
  ok(cal.indexOf('февраль — 19 раб. дн.')>=0,'T8 февраль 19');
  ok(r.$('cal').innerHTML.indexOf('23 февраля')>=0,'T8 праздники февраля');
}
// ---- T9 fillExample сброс
{
  const r=boot(S1);
  r.$('base').value='300000';
  r.$('boostQ2').checked=true; r.$('boostQV2').value='40'; r.fire('boostQ2','change');
  r.fire('fillExample','click');
  eq(r.$('base').value,'200000','T9 base восстановлен');
  eq(r.$('boostQV2').value,'','T9 буст сброшен');
  ok(r.$('boostQ2').checked===false,'T9 чекбокс буста снят');
  const q2=JSON.parse(r.ls.get('salcalc-boost-v1')||'{}');
  eq((q2.q||[]).join(','),'0,0,0,0','T9 boost-v1 очищен');
  eq(r.$('stGross').textContent,F2(2500000),'T9 контроль восстановлен');
}
// ---- T10 ввод матпомощи на вкладке «Доп. выплаты»
{
  const r=boot(S1);
  r.$('vacPay').value='130000'; r.fire('vacPay','input');
  const jul=txt(tbodyRows(r)[6]);
  ok(jul.indexOf('350 000,00 ₽')>=0,'T10 июль 350 000 после ввода матпомощи');
  eq(r.ls.get('salcalc-v1')&&JSON.parse(r.ls.get('salcalc-v1')).vacPay,'130000','T10 vacPay сохранён в localStorage');
}
// ---- T11 панель источника boost
{
  const r=boot(S_CHG);
  contains(nz(r.$('boostSrcBase').textContent),'200 000 ₽/мес','T11 boostSrcBase');
  contains(nz(r.$('boostSrcChg').textContent),'с 01.09 — 250 000 ₽','T11 boostSrcChg');
  const s=txt(SRC.slice(SRC.indexOf('id="pane-boost"'),SRC.indexOf('</main>')));
  contains(s,'вкладки «База»','T11 текст панели — вкладка «База»');
  notContains(s,'вкладки «Калькулятор»','T11 нет ссылки на «Калькулятор»');
}
// ---- T12 годовой буст + нарратив
{
  const r=boot(S1.concat([['salcalc-boost-v1',JSON.stringify({q:[0,0,0,0],y:15})]]));
  eq(r.$('stGross').textContent,F2(2536000),'T12 гросс с годовой +15% (без отпускных otx)');
  const narr=txt(r.$('narr').innerHTML);
  contains(narr,'Повышение +15%: 240 000,00 ₽ → 276 000,00 ₽','T12 нарратив годовой буст');
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'Повышение годовой +15%: +36 000,00 ₽','T12 impact годовой буст');
}
// ---- T12b матпомощь 3 000 — полностью без НДФЛ, без ошибки порога
{
  const r=boot([['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'3000',vacMonth:'6'})]]);
  eq(r.$('stGross').textContent,F2(2403000),'T12b гросс 2 403 000');
  eq(r.$('stTax').textContent,F2(312000),'T12b НДФЛ 312 000 (матпомощь 3 000 не облагается)');
  eq(r.$('stNet').textContent,F2(2091000),'T12b на руки 2 091 000');
  const narr=txt(r.$('narr').innerHTML);
  contains(narr,'Не облагается НДФЛ 3 000 ₽ (п. 28 ст. 217 НК РФ)','T12b нарратив матпомощи');
  contains(SRC,'hintVacTax','T12b подсказка про 4 000');
}
// ---- T30 листок июль 2026: оклад+интенсивность+премия вручную+отпускные+матпомощь = 412 072,33
{
  const r=boot([
    ['salcalc-v1',JSON.stringify({base:'97158.75',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'130000',vacMonth:'6',intens:'110661'})],
    ['salcalc-ranges-v1',JSON.stringify({ranges:[{from:'2026-07-20',to:'2026-07-31'}]})],
    ['salcalc-otx-v1',JSON.stringify({items:[{m:6,amount:88733.28},{m:6,amount:14788.88}]})],
    ['salcalc-boost-v1',JSON.stringify({q:[0,0,0,0],y:0,qm:[0,72070,0,0]})]
  ]);
  const rows=tbodyRows(r);
  const jul=rows.find(s=>s.indexOf('июль')>=0);
  ok(jul&&jul.indexOf(F2(412072.33))>=0,'T30 июль = 412 072,33 ₽ (листок)');
  ok(jul&&jul.indexOf('&darr; отсутствие 10 дн.')>=0,'T30 тег отсутствия 10 дн.');
  ok(jul&&jul.indexOf('интенсивность')>=0,'T30 тег интенсивности в июле');
  contains(txt(r.$('narr').innerHTML),'Интенсивность июль: 62 547,52 ₽ — отработано 13 из 23 р. дн.','T30 NARR интенсивность июль');
  contains(txt(r.$('narr').innerHTML),'II квартал: сумма введена вручную: 72 070,00 ₽','T30 NARR ручная премия');
  const chips=txt(r.$('params').innerHTML);
  contains(chips,'интенсивность: 110 661 ₽ за месяц','T30 чип интенсивности');
  contains(SRC,'id="oklad"','T30 поле оклада');
  contains(SRC,'id="intens"','T30 поле интенсивности');
  contains(SRC,'>Премия</button>','T30 вкладка «Премия»');
}
// ---- T31 синхронизация оклад <-> база
{
  const r=boot([['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'0',vacMonth:'6'})]]);
  r.$('oklad').value='77727'; r.fire('oklad','input');
  eq(r.$('base').value,'97158.75','T31 база из оклада 77 727 ÷ 0,8');
  r.$('base').value='250000'; r.fire('base','input');
  eq(r.$('oklad').value,'200000.00','T31 оклад из базы 250 000 × 0,8');
}
// ---- T32 надбавка поверх ручной суммы премии
{
  const r=boot([
    ['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'0',vacMonth:'6'})],
    ['salcalc-boost-v1',JSON.stringify({q:[0,0,50,0],y:0,qm:[0,0,60000,0]})]
  ]);
  contains(txt(r.$('bInfoQ2').textContent),'введено вручную 60 000,00 ₽ · надбавка +50%','T32 буст поверх ручной суммы');
  eq(r.$('bSumQ2').textContent,F2(90000),'T32 премия Q2 = 60 000 × 1,5');
}
// ---- T13 статические id и разметка
{
  ok(SRC.indexOf('id="tab-calc"')<0,'T13 tab-calc удалён');
  ok(SRC.indexOf('id="pane-calc"')<0,'T13 pane-calc удалён');
  ok(SRC.indexOf('id="narr"')>=0,'T13 narr есть');
  ok(SRC.indexOf('id="impact"')>=0,'T13 impact есть');
  ok(SRC.indexOf('id="params"')>=0,'T13 params есть');
  ok(SRC.indexOf('id="cal"')>=0,'T13 cal есть');
  ok(SRC.indexOf('id="h-mat"')>=0,'T13 h-mat есть');
  ok(SRC.indexOf('<th scope="col">База месяца</th>')>=0,'T13 колонка базы в thead');
  ok(SRC.indexOf('id="vacPay"')>=0 && SRC.indexOf('id="vacMonth"')>=0,'T13 vac на вкладке otx');
  ok(SRC.indexOf('id="otxList"')>=0,'T13 otxList есть');
  ok(SRC.indexOf('id="premQ0"')>=0&&SRC.indexOf('id="premQ3"')>=0,'T13 поля ручной премии есть');
  ok(SRC.indexOf('Доп. выплаты')>=0,'T13 заголовок Доп. выплаты');
}
// ---- T15 год 2027: календарь, рабочая суббота 20 февраля, отсутствие в марте
{
  const R27=[['salcalc-ranges-v1',JSON.stringify({ranges:[{from:'2027-03-02',to:'2027-03-06'},{from:'2027-02-20',to:'2027-02-20'}],sections:{},year:2027})]];
  const r=boot(S_NOVAC.concat(R27));
  const cal=txt(r.$('cal').innerHTML);
  contains(cal,'февраль — 19 раб. дн. · 22 февраля, 23 февраля','T15 календарь 2027: февраль 19');
  contains(cal,'Всего — 247 раб. дн.','T15 календарь 2027: всего 247');
  eq(r.$('h-cal').textContent,'Производственный календарь 2027','T15 заголовок 2027');
  contains(txt(r.$('calNote').textContent),'№ 1187','T15 calNote — постановление № 1187');
  contains(r.$('absRanges').innerHTML,'1 к. д. → 1 раб.','T15 раб. суббота 20.02.2027 учтена');
  contains(txt(r.$('impact').innerHTML),'Отсутствия в I квартале — 5 раб. дн. (февраль −1 р. д., март −4 р. д.):','T15 impact Q1 2027');
  contains(txt(r.$('impact').innerHTML),'оклады −37 511,96 ₽','T15 impact оклады');
  contains(txt(r.$('impact').innerHTML),'премия квартала −4 689,00 ₽','T15 impact премия');
  contains(txt(r.$('narr').innerHTML),'55 311,00 ₽','T15 премия Q1 2027 = 55 311,00');
  eq(r.$('stGross').textContent,F2(2353110.05),'T15 гросс 2 353 110,05');
}
// ---- T16 тег «снижена отсутствиями» в таблице
{
  const r=boot(S_CHG.concat(B_Q3,ABS_JUL));
  const rows=tbodyRows(r);
  ok(txt(rows[9]).indexOf('&darr; премия: отсутствие 5 дн.')>=0,'T16 тег премии квартала в октябре');
  ok(txt(rows[6]).indexOf('&darr; отсутствие 5 дн.')>=0,'T16 тег базы в июле');
  contains(r.$('tbody').innerHTML,'&uarr; премия +50%','T16 зелёный тег буста');
  contains(r.$('tbody').innerHTML,'tag green','T16 тег с классом green');
  contains(r.$('tbody').innerHTML,'tag red','T16 тег с классом red');
  contains(SRC,'rel="manifest" href="manifest.webmanifest"','T17 ссылка на манифест');
  contains(SRC,"serviceWorker.register('./sw.js')",'T17 регистрация SW');
  contains(SRC,"location.protocol==='https:'",'T17 guard протокола (file:// не регистрирует)');
}
// ---- T17 выбор года сохраняется и применяется при загрузке
{
  const r=boot([['salcalc-ranges-v1',JSON.stringify({ranges:[],sections:{},year:2027})]]);
  eq(r.$('absYear').value,'2027','T17 год восстановлен из хранилища');
  eq(r.$('h-cal').textContent,'Производственный календарь 2027','T17 календарь 2027 при загрузке');
  const r2=boot([['salcalc-ranges-v1',JSON.stringify({ranges:[],sections:{},year:2025})]]);
  r2.$('calYear').value='2027'; r2.fire('calYear','change');
  eq(r2.$('absYear').value,'2027','T17 переключение calYear синхронизирует absYear');
  contains(txt(r2.$('cal').innerHTML),'Всего — 247 раб. дн.','T17 после переключения всего 247');
}
// ---- T18 PWA: SW-регистрация с guard вернулась (sw.js отдельно), inline-PWA-механики нет
{
  ok(SRC.indexOf('serviceWorker')>=0,'T18 SW-регистрация в файле (guard https/localhost)');
  ok(SRC.indexOf('Установка на главный экран')<0,'T18 в файле нет PWA-блока');
  ok(SRC.indexOf('installManifest')<0,'T18 в файле нет installManifest');
  ok(SRC.indexOf('manifest.webmanifest')>=0,'T18 ссылка на внешний манифест');
}

// ---- T33 фикс wdReal: рабочая суббота не удваивается (февраль 2027)
{
  const R27F=[['salcalc-ranges-v1',JSON.stringify({ranges:[{from:'2027-02-02',to:'2027-02-05'}],sections:{},year:2027})]];
  const r=boot(S_NOVAC.concat(R27F));
  eq(r.ctx.baseMonths()[1].toFixed(2),'157894.74','T33 факт-база февраля 2027 = 157 894,74 (из 19 р. дн.)');
  contains(txt(r.$('narr').innerHTML),'из 19','T33 нарратив февраля: из 19');
  contains(txt(r.$('narr').innerHTML),'157 894,74','T33 нарратив: база февраля 157 894,74');
  contains(nz(txt(tbodyRows(r)[1])),'157 894,74 ₽','T33 таблица: февраль 157 894,74');
}
// ---- T34 impact без undefined при изменении вне года и при равной сумме
{
  const CHG_OUT=[['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'0',vacMonth:'6',changes:[{from:'2027-06-01',amount:250000}]})]];
  const r=boot(CHG_OUT);
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'на расчёт этого года не влияет','T34 изменение вне года — пояснение');
  notContains(imp,'undefined','T34 impact без undefined');
  contains(imp,'с 01.06.2027','T34 chgTxt: год в дате другого года');
  contains(nz(r.$('boostSrcChg').textContent),'с 01.06.2027 — 250 000 ₽','T34 boostSrcChg с годом');
}
{
  const CHG_EQ=[['salcalc-v1',JSON.stringify({base:'200000',sharePct:'80',bonusQPct:'10',bonusYPct:'10',qMode:'3',vacPay:'0',vacMonth:'6',changes:[{from:'2026-06-01',amount:200000}]})]];
  const r=boot(CHG_EQ);
  const imp=txt(r.$('impact').innerHTML);
  contains(imp,'сумма совпадает с текущей базой','T34b равная сумма — пояснение');
  notContains(imp,'undefined','T34b impact без undefined');
}
// ---- T35 статика: футер 6 ячеек, один theme-color, CSS-переменные и .tag.blue
{
  const tfoot=SRC.slice(SRC.indexOf('<tfoot>'),SRC.indexOf('</tfoot>'));
  eq((tfoot.match(/<td/g)||[]).length,6,'T35 в футере ровно 6 ячеек');
  eq(SRC.split('name="theme-color"').length-1,1,'T35 theme-color один');
  ok(SRC.indexOf('--panel:#ffffff')>=0&&SRC.indexOf('--warn:#b45309')>=0&&SRC.indexOf('--warn-soft:#fef3c7')>=0,'T35 переменные panel/warn определены в :root');
  ok(SRC.indexOf('.tag.blue')>=0,'T35 есть CSS для .tag.blue');
  ok(SRC.indexOf('class="abs"')<0,'T35 мёртвый класс tr.abs убран');
}
// ---- T36 installHint: обработчик beforeinstallprompt добавлен
{
  ok(SRC.indexOf('beforeinstallprompt')>=0,'T36 обработчик beforeinstallprompt в файле');
  ok(SRC.indexOf("getElementById('installHint')")>=0,'T36 installHint привязан к элементу');
}
// ---- T37 fillExample сбрасывает отсутствия, отпускные и ручные премии
{
  const r=boot(S1.concat([ABS_JUL]));
  setupOtx(r,6,88733.28);
  r.$('premQ1').value='72070'; r.fire('premQ1','change');
  r.fire('fillExample','click');
  const am=r.ctx.absenceMonths();
  ok(Object.keys(am||{}).length===0,'T37 отсутствия сброшены');
  eq(r.$('otxList').innerHTML,'','T37 отпускные сброшены');
  eq(r.$('premQ1').value,'','T37 ручная премия сброшена');
  eq(r.$('vacMonth').value,'6','T37 матпомощь — июль');
  eq(r.$('stGross').textContent,F2(2500000),'T37 контроль примера восстановлен');
}
// ---- T38 один рендер на событие ввода
{
  const r=boot(S1);
  let rc=0;const tb=r.els.get('tbody');const d=Object.getOwnPropertyDescriptor(tb,'innerHTML');
  Object.defineProperty(tb,'innerHTML',{get:d.get,set(v){rc++;d.set.call(tb,v);}});
  r.$('base').value='210000'; r.fire('base','input');
  eq(rc,1,'T38 один рендер на input');
  r.$('base').value='220000'; r.fire('base','change');
  eq(rc,2,'T38 один рендер на change (итого 2)');
}
// ---- T39 предупреждение splitAll при слишком длинном периоде
{
  const r=boot(S_NOVAC.concat([['salcalc-ranges-v1',JSON.stringify({ranges:[{from:'2010-01-01',to:'2026-12-31'}],sections:{},year:2026})]]));
  eq(r.$('absGuardNote').hidden,false,'T39 предупреждение об обрезке показано');
}
{
  const r=boot(S1.concat([ABS_JUL]));
  eq(r.$('absGuardNote').hidden,true,'T39b обычные периоды — предупреждение скрыто');
}

console.log('');
console.log('ИТОГО: '+passed+' PASS, '+failed+' FAIL');
process.exit(failed?1:0);
