module.exports = function draw(canvas) {
  canvas.width = 2400; canvas.height = 1500;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.scale(2, 2);
  let seed = 7919;
  const rand = (n = 1) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * n;
  function grad(y, h, ...colors) {
    const p = g.createLinearGradient(0, y, 0, h);
    colors.forEach((v, i) => p.addColorStop(i / (colors.length - 1), v));
    return p;
  }
  function rect(color, x, y, w, h) { g.fillStyle = color; g.fillRect(x, y, w, h); }
  function oval(color, x, y, w, h) {
    g.fillStyle = color; g.beginPath(); g.ellipse(x, y, w, h, 0, 0, 7); g.fill();
  }
  function path(color, pts, noise = 0, stroke = 0) {
    function edge(x, y, u, v) {
      const d = Math.hypot(x-u, y-v);
      if (!noise || d < 3) return g.lineTo(u, v);
      const n = Math.min(8, d * .14) * noise;
      const a = (x+u)/2 + (rand()-.5)*n, b = (y+v)/2 + (rand()-.5)*n;
      edge(x,y,a,b); edge(a,b,u,v);
    }
    g.beginPath(); g.moveTo(...pts[0]);
    for (let i=1; i<pts.length; i++) edge(...pts[i-1], ...pts[i]);
    if (stroke) { g.strokeStyle = color; g.lineWidth = stroke; g.stroke(); }
    else { if (noise) edge(...pts.at(-1), ...pts[0]); g.fillStyle = color; g.fill(); }
  }
  rect(grad(0,405,'#8ac9cb','#fcebc6','#ffd89a'),0,0,1200,750);
  const glow = g.createRadialGradient(553,218,60,553,218,290);
  glow.addColorStop(0,'#fff4c4'); glow.addColorStop(1,'#ffda8f00');
  rect(glow,0,0,1200,435);
  oval('#fffde3',553,218,85,85);
  function cloud(x,y,w) {
    for (let j=0;j<32;j++) {
      const t = rand(), s = 1-Math.abs(t-.5)*2, a = x+t*w, b = y-w*(t*.095+rand(.08)*s);
      const r = (rand(.25)+.05)*w;
      path('#fff8de8c',[[a-r,b+r*.075],[a-r*.28,b],[a,b-r*.035],[a+r,b-r*.1],[a,b+r*.018]],.2);
    }
  }
  cloud(-100,143,488); cloud(192,118,284); cloud(761,182,390); cloud(442,288,208); cloud(905,126,420);
  path('#efb582',[[0,271],[230,198],[382,297],[445,264],[515,325],[591,296],[630,324],[762,228],[930,298],[1200,94],[1200,470],[0,470]],2);
  path('#bcaaa0',[[0,328],[252,217],[361,317],[437,292],[532,346],[569,332],[629,376],[712,317],[775,295],[865,209],[1200,184],[1200,470],[0,470]],1.7);
  path('#889ca0',[[0,282],[268,234],[427,367],[488,352],[639,411],[695,370],[771,345],[845,287],[1200,212],[1200,470],[0,470]],1.4);
  function peak(x,y,w,h,mirror,fade) {
    g.save(); g.translate(x,y); g.scale(w/300 * mirror,h/300);
    const pale = fade ? '#83a4ab' : '#578697', blue = fade ? '#577e91' : '#295773';
    const snow = fade ? '#fff2d4' : '#fff6e1', ice = fade ? '#c7d5cf' : '#a2c7ce';
    const rim = [[-300,210],[-185,96],[-161,112],[-118,42],[-85,69],[-53,42],[-38,47],[0,0],[38,64],[51,56],[133,160],[152,140],[238,228],[300,266]];
    path(grad(20,300,blue,pale),[...rim,[300,330],[-300,330]],1.55);
    g.save(); g.clip();
    path(pale,[[0,-5],[-33,118],[-91,158],[-148,250],[-136,186],[-223,276],[-32,10]],2);
    path(ice,[[-118,37],[-195,154],[-126,97],[-153,144],[-110,111],[-72,78]],1.8);
    path(ice,[[0,-5],[29,114],[13,89],[19,135],[-22,185],[-4,113],[-63,151],[-19,68],[-9,55]],2);
    path(snow,[[-3,-7],[55,72],[99,160],[57,118],[75,173],[33,128],[9,58],[13,97],[-6,56],[-28,95]],1.95);
    path(snow,[[-118,32],[-70,63],[-51,105],[-90,82],[-78,112],[-101,89],[-103,101]],1.5);
    path(ice,[[48,47],[102,101],[151,161],[195,219],[138,185],[148,208],[102,174]],1.6);
    path(snow,[[149,134],[253,221],[213,213],[199,224],[171,192]],1.6);
    for (let j=0;j<220;j++) {
      const u = rand(390)-194, v = rand(128)+Math.abs(u)*.72, t = rand(35)*Math.sign(u);
      path(rand()>.5 ? '#fffee2ac' : '#1943606e',[[u,v],[u+t,v+Math.abs(t)*1.7],[u+rand(5),v+rand(7)]],.85);
    }
    g.restore(); g.restore();
  }
  peak(395,232,249,200,1,true); peak(817,213,247,216,-1,true);
  peak(216,127,365,306,1,false); peak(1001,143,371,289,-1,false);
  path('#628491',[[210,356],[410,374],[578,407],[676,393],[926,363],[910,431],[295,431]],1.2);
  rect(grad(380,445,'#ffe7bb00','#ffe1b681'),0,380,1200,66);
  rect(grad(424,750,'#bfebe0','#24bec3','#047f90','#044764'),0,424,1200,326);
  for (let i=0;i<4600;i++) {
    const x=rand(1200), y=rand(326), r=rand(24)*(1+y/150);
    const sun = Math.abs(x-552)<rand(12+y*.52);
    rect(sun ? '#fffad5ad' : rand()>.5 ? '#b6fff12b' : '#00446324',x,424+y,r,.5+rand(y/160));
  }
  function shore(color,points,size) {
    const [end, base] = points.at(-2), [start, depth] = points.at(-1);
    for (let i=0;i<370;i++) {
      const t = rand(), x = end + (start-end)*t;
      rect(color+'39',x,base+(depth-base)*t+rand(t*60),rand(18),rand(3));
    }
    path(color,points,.52);
    for (let i=1;i<points.length-1;i++) {
      const [u,v] = points[i-1], [x,y] = points[i];
      for (let t=0;t<1;t+=.9/Math.abs(x-u)) {
        const a=u+t*(x-u), b=v+t*(y-v)+3, h=rand(size)*Math.min(1,Math.abs(a-end)/35)+3;
        path(color,[[a,b-h],[a+h*.19,b+1],[a-h*.19,b+1]],.6);
      }
    }
  }
  shore('#467780',[[-2,301],[199,380],[241,360],[329,406],[421,401],[531,423],[-2,443]],6);
  shore('#427178',[[1202,283],[1044,346],[977,338],[838,406],[768,403],[692,424],[1202,454]],6);
  shore('#125061',[[-2,339],[130,358],[198,412],[288,423],[371,460],[-2,499]],14);
  shore('#114258',[[1202,278],[1003,382],[907,426],[800,456],[1202,493]],15);
  shore('#092f40',[[-2,398],[102,467],[200,483],[253,522],[-2,558]],29);
  shore('#082d3d',[[1202,363],[1057,471],[929,493],[888,527],[1202,581]],25);
  shore('#082937',[[-3,559],[122,635],[193,629],[440,754],[-3,795]],74);
  shore('#092b39',[[1203,518],[1066,631],[993,640],[807,758],[1203,790]],70);
  // The canopy is lofted between two elliptical arcs, with suspension lines fanning from the harness.
  g.save(); g.translate(666,171); g.rotate(-.22);
  const arc=(t,lower=0)=>[109*Math.sin(t),-60*Math.cos(t)+lower*(7+25*Math.cos(t))];
  const pilot=[-21,116];
  for (let i=0;i<=12;i++) {
    const t=-1.5+i*.25, hub=[-17+Math.sin(t)*38,65-14*Math.cos(t)];
    path('#202e36a0',[pilot,hub],0,.68);
    for (let j=-1;j<=1;j++) path('#202e36a0',[hub,arc(t+j*.064,.86)],0,.46);
  }
  for (let i=0;i<36;i++) {
    const a=-1.57+i*3.14/36, b=a+3.14/36, m=(a+b)/2;
    const band=(c,r,s)=>path(c,[arc(a,r),arc(m,r-.025),arc(b+.002,r),arc(b+.002,s),arc(m,s+.03),arc(a,s)]);
    band(i%2 ? '#ff6327' : '#ff702a',0,1);
    band('#ffac45',.015,.14);
    band(i%2 ? '#be2418' : '#cf301c',.47+.2*Math.sin(m*2),1);
    if (i>25 || i<6) band('#ffefc6',.47,.56);
    path('#90222061',[arc(a),arc(a,1)],0,.65);
  }
  g.translate(...pilot); g.rotate(.22);
  const ink='#132b38';
  oval(ink,0,0,4.2,4.6); oval('#ff7825',.7,-2,3.5,2);
  path(ink,[[-4,2],[1,3],[5,10],[18,12],[11,17],[-4,16],[-9,12]]);
  path(ink,[[-10,-8],[-7,5],[-2,7],[5,4],[9,-6]],0,2.3);
  path(ink,[[9,13],[17,16],[22,13]],0,2.6); g.restore();
  const paper=g.getImageData(0,0,2400,1500), p=paper.data;
  for (let i=0;i<p.length;i+=4) {
    const v=rand(14)+rand(14)-14;
    p[i]+=v; p[i+1]+=v; p[i+2]+=v;
  }
  g.putImageData(paper,0,0);
};
