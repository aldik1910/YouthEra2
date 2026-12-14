/* Тамыр · ИИ-пояснение расчёта (сайт → ai-worker → Gemini).
   Сайт НЕ ходит в Gemini напрямую и не отправляет свободный текст: только город, сферу, суммы расчёта
   и названия организаций сферы из каталога (OpenStreetMap). Промпт собирает сервер (ai-worker/src/index.js).
   Пока ASSISTANT_URL пустой, кнопка «Помощник» на сайте скрыта; на localhost и с ?ai=1 она видна для проверки.
   Удалить помощника: убрать <script src="assistant.js"> и assistant.css из index.html. */
(()=>{
  const ASSISTANT_URL='https://tamyr-ai.skeptik-mesta1.workers.dev'; // адрес ai-worker после деплоя, например 'https://tamyr-ai.<аккаунт>.workers.dev'
  const local=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)||new URLSearchParams(location.search).has('ai');
  if(!ASSISTANT_URL&&!local)return;
  if(typeof parseCalc!=='function'||typeof compare!=='function')return;

  const TIMEOUT=60000; // сервер укладывается в 55 с
  const L={
    ru:{open:'Помощник',title:'Помощник Тамыра',sub:'Пояснение расчёта от Gemini',close:'Закрыть',
      intro:'Объясню твой расчёт простыми словами и подскажу три пути в твоей сфере дома. Я беру только цифры Тамыра и организации из каталога — ничего не придумываю.',
      pick:'Сначала выбери во вкладке «Расчёт» родной город, город, куда думаешь уехать, и сферу.',toCalc:'Открыть расчёт',
      go:'Объяснить мой расчёт',again:'Объяснить ещё раз',for:(h,n,s)=>`${h} → ${n}, ${s}`,
      wait:'Думаю… Обычно это занимает 20–40 секунд.',
      off:'Помощник ещё не подключён: команда добавит адрес сервера в assistant.js.',
      err:'Не получилось получить ответ. Попробуй ещё раз через минуту.',slow:'Сервер не ответил за минуту. Попробуй ещё раз.',
      busy:'Gemini сейчас перегружен. Попробуй через минуту.',
      ai:'Ответ ИИ. Он может ошибаться — цифры сверяй в расчёте и во вкладке «Данные».',
      inline:'Объяснить с ИИ'},
    kk:{open:'Көмекші',title:'Тамыр көмекшісі',sub:'Gemini есепті түсіндіреді',close:'Жабу',
      intro:'Есебіңді қарапайым сөзбен түсіндіріп, туған қаладағы салаңда үш жол ұсынамын. Тек Тамыр сандары мен каталогтағы ұйымдарды аламын — ештеңе ойдан шығармаймын.',
      pick:'Алдымен «Есептеу» бөлімінде туған қалаңды, кетуді ойлаған қалаңды және салаңды таңда.',toCalc:'Есепті ашу',
      go:'Менің есебімді түсіндір',again:'Қайта түсіндір',for:(h,n,s)=>`${h} → ${n}, ${s}`,
      wait:'Ойланып жатырмын… Әдетте 20–40 секунд кетеді.',
      off:'Көмекші әлі қосылмаған: команда assistant.js-ке сервер мекенжайын қосады.',
      err:'Жауап алу мүмкін болмады. Бір минуттан соң қайталап көр.',slow:'Сервер бір минутта жауап бермеді. Қайталап көр.',
      busy:'Gemini қазір шамадан тыс жүктелген. Бір минуттан соң қайталап көр.',
      ai:'ЖИ жауабы. Қателесуі мүмкін — сандарды есептен және «Деректер» бөлімінен тексер.',
      inline:'ЖИ-мен түсіндіру'}
  };
  const lg=()=>document.documentElement.lang==='kk'?'kk':'ru',tx=k=>L[lg()][k],idx=()=>lg()==='kk'?1:0;
  const cur=()=>typeof calcState==='function'?parseCalc(calcState()):null;
  const keyOf=c=>c?[c.h,c.n,c.s,c.p,c.j,c.r,lg()].join('|'):'';
  let last=null,busy=false; // last: {key,text} — ответ на текущий расчёт, чтобы не спрашивать дважды

  const ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/><path d="M9 9.5h6M9 12.5h3.5"/></svg>';
  const fab=document.createElement('button');fab.type='button';fab.className='ai-fab';fab.setAttribute('aria-haspopup','dialog');fab.setAttribute('aria-expanded','false');
  const box=document.createElement('section');box.className='ai-box';box.hidden=true;box.setAttribute('role','dialog');box.setAttribute('aria-labelledby','aiTitle');
  box.innerHTML=`<header class="ai-hd"><div><h2 id="aiTitle"></h2><p class="ai-sub"></p></div>
    <button type="button" class="ai-x"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
    <div class="ai-log" aria-live="polite"></div><div class="ai-foot"></div>`;
  document.body.append(fab,box);
  const log=box.querySelector('.ai-log'),foot=box.querySelector('.ai-foot');
  /* Кнопка прямо в результате расчёта */
  const inline=document.createElement('button');inline.type='button';inline.className='cta ghost ai-inline';
  const acts=document.querySelector('#res .acts2');if(acts)acts.append(inline);

  const bubble=(cls,text)=>{const d=document.createElement('div');d.className='ai-m '+cls;d.textContent=text;log.append(d);return d};
  function paint(){
    fab.innerHTML=ICON+`<span>${tx('open')}</span>`;inline.textContent=tx('inline');
    box.querySelector('#aiTitle').textContent=tx('title');box.querySelector('.ai-sub').textContent=tx('sub');
    box.querySelector('.ai-x').setAttribute('aria-label',tx('close'));
    const c=cur();inline.hidden=!c;
    log.innerHTML='';bubble('ai-model',tx('intro'));
    if(!ASSISTANT_URL)bubble('ai-sys',tx('off'));
    if(!c){bubble('ai-sys',tx('pick'));foot.innerHTML=`<a class="cta" href="#compare">${tx('toCalc')}</a>`;
      foot.querySelector('a').onclick=()=>toggle(false);return}
    const i=idx();
    const ctx=document.createElement('p');ctx.className='ai-ctx';ctx.textContent=tx('for')(CITIES[c.h][i],CITIES[c.n][i],SPECS[c.s][i]);log.prepend(ctx);
    const has=last&&last.key===keyOf(c);
    if(has){const b=bubble('ai-model ai-ans',last.text);b.title=tx('ai');bubble('ai-sys',tx('ai'))}
    foot.innerHTML=`<button type="button" class="cta">${has?tx('again'):tx('go')}</button>`;
    const btn=foot.querySelector('button');btn.disabled=busy;btn.onclick=ask;
    if(busy)bubble('ai-model ai-wait',tx('wait'));
    log.scrollTop=log.scrollHeight;
  }

  /* Названия организаций сферы в родном городе — из того же каталога, что и карта (orgs/<город>.json) */
  async function orgNames(c){
    try{const r=await fetch('orgs/'+c.h+'.json');if(!r.ok)return[];const d=await r.json();
      const i=idx();return [...new Set(d.items.filter(x=>x[4]===c.s).map(x=>(i&&x[1])||x[0]).filter(Boolean))].slice(0,15)}
    catch(e){return[]}
  }
  async function ask(){
    const c=cur();if(!c||busy)return;
    if(!ASSISTANT_URL){paint();bubble('ai-sys',tx('off'));return}
    busy=true;paint();
    const R=compare(c),i=idx(),k=v=>th(v);
    const body={lang:lg(),home:CITIES[c.h][i],now:CITIES[c.n][i],spec:SPECS[c.s][i],parents:!!c.p,
      numbers:{salHome:k(R.hs),salNow:k(R.ns),rentHome:k(R.hr),rentNow:k(R.nr),minHome:k(R.hpm),minNow:k(R.npm),leftHome:R.lhK,leftNow:R.lnK},
      orgs:await orgNames(c)};
    /* Gemini иногда ненадолго перегружается: при сбое сервера или сети молча повторяем запрос один раз.
       Ошибки 4xx (неверный запрос, чужой домен) не повторяем — повтор их не исправит. Повтор — только если
       первая попытка заняла меньше RETRY_IF_MS, чтобы общее ожидание не растянулось больше чем на ~2 минуты. */
    const RETRY_IF_MS=45000,start=Date.now();let msg=null;
    for(let attempt=0;attempt<2;attempt++){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),TIMEOUT);let retry=false;msg=null;
      try{
        const r=await fetch(ASSISTANT_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:ctl.signal});
        const d=await r.json().catch(()=>({}));
        if(r.ok&&d.text)last={key:keyOf(c),text:String(d.text)};
        else{msg=/^(429|503)$/.test(String(d.status||''))||(d.tried||[]).some(x=>x.status===503||x.status===429)?tx('busy'):tx('err');retry=r.status>=500}
      }catch(e){msg=e.name==='AbortError'?tx('slow'):tx('err');retry=e.name!=='AbortError'}
      finally{clearTimeout(timer)}
      if(!retry||attempt>0||Date.now()-start>RETRY_IF_MS)break;
      await new Promise(ok=>setTimeout(ok,2000));
    }
    busy=false;
    paint();if(msg)bubble('ai-sys ai-warn',msg);log.scrollTop=log.scrollHeight;
  }

  const toggle=open=>{box.hidden=!open;fab.setAttribute('aria-expanded',String(open));fab.classList.toggle('on',open);
    if(open){paint();(foot.querySelector('button,a')||box.querySelector('.ai-x')).focus()}else fab.focus()};
  fab.onclick=()=>toggle(box.hidden);
  inline.onclick=()=>{toggle(true);if(!(last&&last.key===keyOf(cur())))ask()};
  box.querySelector('.ai-x').onclick=()=>toggle(false);
  box.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false)});
  new MutationObserver(()=>paint()).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  /* Расчёт поменялся — обновляем кнопку в результате и панель */
  document.addEventListener('change',e=>{if(e.target.closest('#p-compare'))setTimeout(paint)});
  document.addEventListener('click',e=>{if(e.target.closest('#p-compare .pick, #savedBox'))setTimeout(paint,50)});
  paint();
})();
