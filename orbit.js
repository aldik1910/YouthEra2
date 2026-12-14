/* Кольцо карточек вокруг пингвина на главной.
   Каждая карточка разрезана на узкие вертикальные полосы, поставленные по кругу радиуса R,
   поэтому она изгибается вместе с кольцом. Кольцо крутится вокруг вертикальной оси и наклонено к зрителю.
   Чистое украшение: aria-hidden, клики не ловит. Удалить: убрать <script src="orbit.js"> и orbit.css. */
(()=>{
  const img=document.querySelector('#p-home .example .summit');
  if(!img||!('IntersectionObserver' in window))return;

  // [угол центра, дуга в градусах, сдвиг по вертикали (доля R), цвет значка, ключ текста]
  const P=[
    [0,  48,-.02,'b','calc'],
    [60, 46, .15,'g','map'],
    [120,46,-.06,'o','req'],
    [180,46, .12,'t','try'],
    [240,46,-.04,'k','cmp'],
    [300,46, .14,'y','data'],
  ];
  const TXT={
    ru:{calc:['Расчёт','Что останется в месяц'],map:['Карта','Организации твоей сферы'],req:['Обращение','Напиши в организацию'],
        try:['Пробы','Попробуй профессию'],cmp:['Сравнение','Плюсы и минусы города'],data:['Данные','Цифры БНС с источником']},
    kk:{calc:['Есеп','Айына не қалады'],map:['Карта','Саладағы ұйымдар'],req:['Хат','Ұйымға жаз'],
        try:['Сынама','Мамандықты байқап көр'],cmp:['Салыстыру','Қаланың артығы мен кемі'],data:['Деректер','ҰСБ сандары, дереккөзімен']},
  };
  const ICON='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.3C3.2 1.3 1.2 3.1 1.2 5.4c0 1.2.6 2.3 1.6 3l-.4 2 2.1-1.1c.5.1 1 .2 1.5.2 2.8 0 4.8-1.8 4.8-4.1S8.8 1.3 6 1.3z" fill="#fff"/></svg>';

  const scene=document.createElement('div');scene.className='orb-scene';scene.setAttribute('aria-hidden','true');
  const world=document.createElement('div');world.className='orb-world';
  const tilt=document.createElement('div');tilt.className='orb-tilt';
  const spin=document.createElement('div');spin.className='orb-spin';
  img.replaceWith(scene);scene.append(world);world.append(img,tilt);tilt.append(spin);

  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const SPEED=360/60; // один оборот за 60 с
  let panels=[],angle=-18,R=0,raf=0,last=0,visible=false,vel=0;

  const panelHTML=(c,k,W,H)=>{
    const [t,s]=(TXT[document.documentElement.lang==='kk'?'kk':'ru'])[k];
    return `<div class="orb-pn" style="width:${W}px;height:${H}px"><i class="ic-${c}">${ICON}</i><b>${t}</b><small>${s}</small></div>`;
  };

  function build(){
    const w=scene.clientWidth||300;
    R=Math.max(120,Math.min(w*.47,250));
    scene.style.setProperty('--R',R+'px');scene.classList.toggle('sm',R<170);
    spin.innerHTML='';
    const rad=Math.PI/180,H=Math.round(R*.25);
    panels=P.map(([phi,arc,y,c,k])=>{
      const n=Math.ceil(arc/3),d=arc/n,W=R*arc*rad,slice=W/n,chord=2*R*Math.sin(d*rad/2)+1.2,inner=panelHTML(c,k,W.toFixed(1),H);
      const el=document.createElement('div');el.className='orb-p';
      let h='';
      for(let i=0;i<n;i++){
        const a=phi-arc/2+d*(i+.5);
        h+=`<div class="orb-st" style="width:${chord.toFixed(2)}px;height:${H}px;left:${(-chord/2).toFixed(2)}px;top:${(y*R-H/2).toFixed(1)}px;transform:rotateY(${a.toFixed(2)}deg) translateZ(${(R*Math.cos(d*rad/2)).toFixed(2)}px)"><div style="position:absolute;top:0;left:${(-(i*slice)-(chord-slice)/2).toFixed(2)}px">${inner}</div></div>`;
      }
      el.innerHTML=h;spin.append(el);
      return{el,phi,f:-1};
    });
    place();
  }
  function place(){
    spin.style.transform=`rotateY(${angle.toFixed(2)}deg)`;
    /* плавный переход «лицом ↔ спиной»: f от 0 (сзади) до 1 (спереди), без резкого щелчка класса */
    for(const p of panels){const c=Math.cos((p.phi+angle)*Math.PI/180),x=Math.min(1,Math.max(0,(c+.12)/.4)),f=Math.round(x*x*(3-2*x)*100)/100;
      if(f!==p.f){p.f=f;p.el.style.setProperty('--f',f);p.el.classList.toggle('bk',f<.02)}}
  }
  function tick(now){
    const dt=last?Math.min(50,now-last)/1000:0;
    vel+=(SPEED-vel)*(1-Math.exp(-dt/.9)); // мягкий разгон, без рывка при появлении
    angle+=vel*dt;
    last=now;place();raf=requestAnimationFrame(tick);
  }
  function run(){
    cancelAnimationFrame(raf);raf=0;last=0;if(!visible)vel=0;
    if(visible&&!still.matches&&!document.hidden)raf=requestAnimationFrame(tick);
  }

  new IntersectionObserver(e=>{visible=e[0].isIntersecting;run()}).observe(scene);
  document.addEventListener('visibilitychange',run);
  still.addEventListener?.('change',run);
  new MutationObserver(build).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  let rw=0;new ResizeObserver(()=>{const w=scene.clientWidth;if(w&&Math.abs(w-rw)>4){rw=w;build()}}).observe(scene);
  build();
})();
