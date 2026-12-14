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
      inline:'Объяснить с ИИ',
      rT:'Отчёт Gemini: два города',rLead:'ИИ сравнит города по цифрам Тамыра (БНС, Krisha.kz): деньги, жильё, работа в твоей сфере.',
      rGo:'Сделать отчёт',rAgain:'Обновить отчёт',rWait:'Gemini пишет отчёт… Обычно 20–40 секунд.',
      rHead:['Деньги','Жильё','Работа в сфере','Итог'],rStale:'Расчёт изменился — обнови отчёт.'},
    kk:{open:'Көмекші',title:'Тамыр көмекшісі',sub:'Gemini есепті түсіндіреді',close:'Жабу',
      intro:'Есебіңді қарапайым сөзбен түсіндіріп, туған қаладағы салаңда үш жол ұсынамын. Тек Тамыр сандары мен каталогтағы ұйымдарды аламын — ештеңе ойдан шығармаймын.',
      pick:'Алдымен «Есептеу» бөлімінде туған қалаңды, кетуді ойлаған қалаңды және салаңды таңда.',toCalc:'Есепті ашу',
      go:'Менің есебімді түсіндір',again:'Қайта түсіндір',for:(h,n,s)=>`${h} → ${n}, ${s}`,
      wait:'Ойланып жатырмын… Әдетте 20–40 секунд кетеді.',
      off:'Көмекші әлі қосылмаған: команда assistant.js-ке сервер мекенжайын қосады.',
      err:'Жауап алу мүмкін болмады. Бір минуттан соң қайталап көр.',slow:'Сервер бір минутта жауап бермеді. Қайталап көр.',
      busy:'Gemini қазір шамадан тыс жүктелген. Бір минуттан соң қайталап көр.',
      ai:'ЖИ жауабы. Қателесуі мүмкін — сандарды есептен және «Деректер» бөлімінен тексер.',
      inline:'ЖИ-мен түсіндіру',
      rT:'Gemini есебі: екі қала',rLead:'ЖИ қалаларды Тамыр сандары бойынша салыстырады (ҰСБ, Krisha.kz): ақша, тұрғын үй, салаңдағы жұмыс.',
      rGo:'Есеп жасау',rAgain:'Есепті жаңарту',rWait:'Gemini есеп жазып жатыр… Әдетте 20–40 секунд.',
      rHead:['Ақша','Тұрғын үй','Саладағы жұмыс','Қорытынды'],rStale:'Есеп өзгерді — есепті жаңарт.'}
  };
  const lg=()=>document.documentElement.lang==='kk'?'kk':'ru',tx=k=>L[lg()][k],idx=()=>lg()==='kk'?1:0;
  const cur=()=>typeof calcState==='function'?parseCalc(calcState()):null;
  const keyOf=c=>c?[c.h,c.n,c.s,c.p,c.j,c.r,c.a,lg()].join('|'):'';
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
  /* Запрос к ai-worker. Gemini иногда ненадолго перегружается: при сбое сервера или сети молча повторяем запрос один раз.
     Ошибки 4xx (неверный запрос, чужой домен) не повторяем — повтор их не исправит. Повтор — только если
     первая попытка заняла меньше RETRY_IF_MS, чтобы общее ожидание не растянулось больше чем на ~2 минуты. */
  async function callAI(body){
    const RETRY_IF_MS=45000,start=Date.now();let msg=null;
    for(let attempt=0;attempt<2;attempt++){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),TIMEOUT);let retry=false;msg=null;
      try{
        const r=await fetch(ASSISTANT_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:ctl.signal});
        const d=await r.json().catch(()=>({}));
        if(r.ok&&d.text)return{text:String(d.text)};
        msg=/^(429|503)$/.test(String(d.status||''))||(d.tried||[]).some(x=>x.status===503||x.status===429)?tx('busy'):tx('err');retry=r.status>=500;
      }catch(e){msg=e.name==='AbortError'?tx('slow'):tx('err');retry=e.name!=='AbortError'}
      finally{clearTimeout(timer)}
      if(!retry||attempt>0||Date.now()-start>RETRY_IF_MS)break;
      await new Promise(ok=>setTimeout(ok,2000));
    }
    return{msg};
  }

  async function ask(){
    const c=cur();if(!c||busy)return;
    if(!ASSISTANT_URL){paint();bubble('ai-sys',tx('off'));return}
    busy=true;paint();
    const R=compare(c),i=idx(),k=v=>th(v);
    const body={lang:lg(),home:CITIES[c.h][i],now:CITIES[c.n][i],spec:SPECS[c.s][i],parents:!!c.p,
      numbers:{salHome:k(R.hs),salNow:k(R.ns),rentHome:k(R.hr),rentNow:k(R.nr),minHome:k(R.hpm),minNow:k(R.npm),leftHome:R.lhK,leftNow:R.lnK},
      orgs:await orgNames(c)};
    const res=await callAI(body);
    if(res.text)last={key:keyOf(c),text:res.text};const msg=res.msg;
    busy=false;
    paint();if(msg)bubble('ai-sys ai-warn',msg);log.scrollTop=log.scrollHeight;
  }

  const toggle=open=>{box.hidden=!open;fab.setAttribute('aria-expanded',String(open));fab.classList.toggle('on',open);
    if(open){paint();(foot.querySelector('button,a')||box.querySelector('.ai-x')).focus()}else fab.focus()};
  fab.onclick=()=>toggle(box.hidden);
  inline.onclick=()=>{toggle(true);if(!(last&&last.key===keyOf(cur())))ask()};
  box.querySelector('.ai-x').onclick=()=>toggle(false);
  box.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false)});
  new MutationObserver(()=>paintAll()).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  /* Расчёт поменялся — обновляем кнопку в результате и панель */
  document.addEventListener('change',e=>{if(e.target.closest('#p-compare'))setTimeout(paintAll)});
  document.addEventListener('click',e=>{if(e.target.closest('#p-compare .pick, #savedBox, [data-house]'))setTimeout(paintAll,50)});
  /* Отчёт Gemini: сравнение двух городов. Сайт шлёт только факты (БНС, Krisha.kz), отчёт собирает Worker (mode: report) */
  const rep=document.createElement('section');rep.className='ai-rep sect';rep.setAttribute('aria-labelledby','aiRepT');
  rep.innerHTML='<h3 id="aiRepT"></h3><p class="note ai-rep-lead"></p><div class="ai-rep-out" aria-live="polite"></div><p class="ai-rep-st note"></p><button type="button" class="cta"></button>';
  const resBox=document.getElementById('res');if(resBox)resBox.append(rep);
  const rOut=rep.querySelector('.ai-rep-out'),rSt=rep.querySelector('.ai-rep-st'),rBtn=rep.querySelector('button');
  let repLast=null,repBusy=false,repMsg=null;
  function reportBody(c){
    const R=compare(c),i=idx(),k=v=>th(v),hb=document.querySelector('#house [aria-pressed="true"]'),house=(hb&&hb.textContent.trim())||(lg()==='kk'?'1 бөлмелі пәтер':'1-комн. квартира');
    const one=(key,sal,rent,pm,left,parents)=>{const d=REG_DATA[key]&&REG_DATA[key][c.s];
      return{name:CITIES[key][i],wage:k(city(key).wage),specWage:hasReal(c.s,key)?k(REG_SPEC[key][c.s]):null,staff:d?d[1]:null,
        sal:k(sal),rent:k(rent),pm:k(pm),left,parents}};
    return{mode:'report',lang:lg(),spec:SPECS[c.s][i],housing:house,
      cities:[one(c.h,R.hs,R.hr,R.hpm,R.lhK,!!c.p),one(c.n,R.ns,R.nr,R.npm,R.lnK,false)]};
  }
  /* Ответ модели: строки «Подпись: текст» → карточки; строки без подписи приклеиваем к предыдущему блоку */
  function paintReport(){
    rep.querySelector('h3').textContent=tx('rT');rep.querySelector('.ai-rep-lead').textContent=tx('rLead');
    const c=cur();rep.hidden=!c;if(!c)return;
    const fresh=repLast&&repLast.key===keyOf(c);
    rOut.innerHTML='';
    if(repLast){
      const heads=tx('rHead'),blocks=[];
      for(const line of repLast.text.replace(/\*\*/g,'').split(/\n+/).map(x=>x.trim()).filter(Boolean)){
        const m=line.match(/^([^:]{2,30}):\s*(.*)$/);
        if(m&&heads.some(h=>m[1].toLowerCase().startsWith(h.toLowerCase().slice(0,4))))blocks.push([m[1],m[2].charAt(0).toUpperCase()+m[2].slice(1)]);
        else if(blocks.length)blocks[blocks.length-1][1]+=' '+line;else blocks.push(['',line]);
      }
      for(const [h,b] of blocks){const d=document.createElement('div');d.className='ai-rep-b';
        if(h){const e=document.createElement('b');e.textContent=h;d.append(e)}
        const pp=document.createElement('p');pp.textContent=b;d.append(pp);rOut.append(d)}
      if(!fresh){const w=document.createElement('p');w.className='note ai-rep-stale';w.textContent=tx('rStale');rOut.prepend(w)}
    }
    rSt.textContent=repBusy?tx('rWait'):repMsg||(repLast?tx('ai'):'');
    rSt.classList.toggle('ai-warn',!!repMsg&&!repBusy);rSt.classList.toggle('ai-wait',repBusy);
    rBtn.textContent=repLast?tx('rAgain'):tx('rGo');rBtn.disabled=repBusy;
  }
  rBtn.onclick=async()=>{
    const c=cur();if(!c||repBusy)return;
    if(!ASSISTANT_URL){repMsg=tx('off');paintReport();return}
    repBusy=true;repMsg=null;paintReport();
    const res=await callAI(reportBody(c));
    repBusy=false;if(res.text)repLast={key:keyOf(c),text:res.text};else repMsg=res.msg;
    paintReport();
  };
  const paintAll=()=>{paint();paintReport()};

  /* Помощник объясняет только расчёт: кнопка видна лишь на вкладке «Расчёт», на других вкладках окно закрывается */
  const onRoute=()=>{const show=location.hash==='#compare';fab.hidden=!show;if(!show&&!box.hidden){box.hidden=true;fab.setAttribute('aria-expanded','false');fab.classList.remove('on')}};
  addEventListener('hashchange',onRoute);onRoute();
  paintAll();
})();
