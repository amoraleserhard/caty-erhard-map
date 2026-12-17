// Run with Node on macOS. All art, type and map data come from the local project.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path));
const json = path => JSON.parse(read(path));
const {meta, zones, streets, landmarks} = json('data/san-pedro-map-data.json');
const {phone, email, handle} = meta.contact;
for (const [key, rows, id, count] of [['zones', zones, 'zone', 15], ['streets', streets, 'number', 38]]) {
  assert.equal(rows.length, count);
  assert.deepEqual(rows.map(item => [item[id], item.name]),
    json('source/caty-deck/' + key + '.json').map(item => [item[id], item.name]));
  rows.forEach((item, i) => assert.equal(item[id], i+1));
}
const dataURI = (path, mime) => 'data:' + mime + ';base64,' + read(path).toString('base64');
const fonts = [400,500,600].map(w => `@font-face{font-family:Montserrat;font-weight:${w};
  src:url("${dataURI('video/node_modules/@fontsource/montserrat/files/montserrat-latin-'+w+'-normal.woff2','font/woff2')}") format("woff2")}`).join('');
const logo = dataURI('public/assets/brand/ametria-logo.png', 'image/png');
const seal = '<div class="seal">CE</div>';
const footer = `<footer><strong>${meta.credit}</strong>
<span class="micro">Clasificación propia de 15 zonas y 38 calles creada por Caty Erhard · Referencia informativa (división oficial municipal: 6 sectores).</span></footer>`;
const header = (label, folio) => `<header><span>Caty Erhard</span>${label}<span>0${folio}</span></header>`;
const coords = points => points.map(p => p.join(',')).join(' ');
const polygon = z => `<polygon points="${coords(z.polygonPx)}"/>`;
const badge = ([x,y], n, r, dark=true) => `<g transform="translate(${x} ${y})">
  <circle r="${r}" fill="var(--${dark?'ink':'paper'})"/>
  <text text-anchor="middle" y="${r*.43}" font-size="${r*1.22}" font-weight="600"
  fill="var(--${dark?'paper':'ink'})">${n}</text></g>`;

// Overview numbers identify zones. The close-ups use the street directory numbers instead.
const overview = `<svg viewBox="66 42 1280 720" aria-label="Mapa de las 15 zonas">
  ${zones.map(z=>`<g stroke="var(--paper)" stroke-width="3" fill="var(--${z.zone<=3?'ink':'linen'})">${polygon(z)}</g>`).join('')}
  <defs><clipPath id="limits">${zones.map(polygon).join('')}</clipPath></defs>
  <g fill="none" stroke="var(--paper)" clip-path="url(#limits)" opacity=".52" stroke-width="2">
    ${streets.map(s=>`<polyline points="${coords(s.pathPx)}"/>`).join('')}
  </g>
  ${zones.map(z=>badge(z.centerPx,z.zone,24,z.zone>3)).join('')}
  <text transform="translate(706 420) rotate(-12)" text-anchor="middle" font-size="94" font-weight="600" letter-spacing="16" fill="var(--ink)" opacity=".11">CATY ERHARD</text>
  <g transform="translate(1215 109)" fill="var(--ink)">
    <text y="-16" text-anchor="middle" font-size="27" font-weight="500">N</text>
    <path d="M0 0L-14 51L0 39L14 51Z"/></g>
</svg>`;
const insets = [
  {box:[916,186,448,352], width:280, markers:[[1202,354],[1254,416],[1114,414]]},
  {box:[842,282,478,444], width:280, markers:[[1026,434],[1096,356],[1118,608],[1180,582],[963,344]]},
  {box:[853,309,179,244], width:294, markers:[[928.5,350.75],[928,470.2],[920,514.33],[972,406],[910,412]]}
];
function detail(n) {
  const {box,width,markers} = insets[n-1];
  const zone=zones[n-1], scale=box[2]/width;
  const order=zone.scriptAvenueOrder.map(a => a.streetNumber);
  const line = (id, weight, color) => `<polyline points="${coords(streets[id-1].pathPx)}"
    fill="none" stroke="var(--${color})" stroke-width="${weight*scale}" stroke-linejoin="round" stroke-linecap="round"/>`;
  return `<svg width="${width}" height="${box[3]/scale}" viewBox="${box.join(' ')}" aria-label="${zone.shortName}">
    <g fill="var(--linen)" stroke="var(--ink)" stroke-width="${scale}">${polygon(zone)}</g>
    ${order.map(id=>line(id,5,'paper')).join('')}${order.map(id=>line(id,2.4,'ink')).join('')}
    ${order.map((id,i)=>badge(markers[i],id,11.5*scale)).join('')}
    ${n===3 ? landmarks.filter(l=>['arboleda','punto-central'].includes(l.id)).map(l=>
      badge(l.px, l.id==='arboleda'?'A':'B',11*scale,false)).join(''):''}
    <text transform="translate(${box[0]+box[2]*0.5} ${box[1]+box[3]*0.54}) rotate(-12)" text-anchor="middle" font-size="${22*scale}" font-weight="600" letter-spacing="${3.5*scale}" fill="var(--ink)" opacity=".12">CATY ERHARD</text>
  </svg>`;
}
const key = n => `<b class="key">${n}</b> `;
const row = (n, name, icon='') => `<li>${icon}<b>${String(n).padStart(2,'0')}</b><span>${name}</span></li>`;
const silhouette = z => {
  const {minX,minY,width,height}=z.bboxPx;
  return `<svg width="37" height="29" fill="var(--ink)" viewBox="${minX} ${minY} ${width} ${height}">${polygon(z)}</svg>`;
};
const column = items => `<ol>${items.map(s=>row(s.number,s.name)).join('')}</ol>`;
const html = `<!doctype html><html lang="es-MX"><meta charset="utf-8">
<title>Mi guía de las 15 zonas de San Pedro Garza García · Caty Erhard</title>
<style>
${fonts}
@page {size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#1F2A44;--paper:#F7F3EC;--linen:#E6D9C6;--gold:#A88B5C;--body:#2E2A27;
  --rule:1px solid var(--gold);print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{font:400 12pt/1.44 Montserrat;color:var(--body);font-synthesis:none}
section{background:var(--paper);width:210mm;height:296.8mm;padding:46px 52px 42px;display:flex;
  flex-direction:column;break-after:page}
section:last-child{break-after:auto}
section>*{flex-shrink:0}
h1,h2,h3,strong,b,header,.caps,a{font-weight:600;color:var(--ink)}
h1,h2,h3{line-height:1.15;letter-spacing:-.025em}
h1{font-size:30pt;line-height:1.18;letter-spacing:.025em}
h2{font-size:26pt;margin:30px 0 18px}
h3{font-size:15pt;margin-bottom:7px}
header,.caps{text-transform:uppercase;letter-spacing:.13em;font-size:10.5pt;line-height:1.3}
header{border-bottom:var(--rule);display:flex;justify-content:space-between;padding-bottom:15px}
footer{border-top:var(--rule);padding-top:12px;margin-top:auto;font-size:11pt;line-height:1.35}
footer strong{display:block;margin-bottom:3px;font-size:11.5pt}
footer .micro{display:block;font-size:7.8pt;opacity:.7;font-weight:400;line-height:1.3}
.seal{display:grid;place-items:center;width:82px;height:82px;color:var(--gold);border:var(--rule);
  border-radius:50%;font-size:34px;font-weight:500;letter-spacing:-.065em;padding-right:.065em;margin:0 auto}
.cover,.contact{text-align:center}
.cover{padding-top:65px}
.cover h1{margin:39px 0 20px}
.cover p{font-size:13pt;line-height:1.55}
.cover svg{margin:38px 0 18px;width:100%}
.legend{display:flex;gap:36px;justify-content:center;color:var(--ink);font-weight:500}
.legend span:before{content:'';display:inline-block;width:16px;height:16px;background:var(--ink);margin-right:10px;vertical-align:-2px}
.legend span+span:before{background:var(--linen)}
ol{list-style:none}
li{display:flex;align-items:center;line-height:1.24;border-bottom:1px solid var(--linen)}
li b{min-width:39px;font-variant-numeric:tabular-nums}
.zones{margin:22px 0}
.zones li{height:36px;font-size:12.5pt}
.zones svg{margin-right:22px}
aside{background:var(--linen);padding:19px 22px}
.directory{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:25px}
.directory li{min-height:36px;padding:7px 0;align-items:flex-start}
.directory li b{min-width:35px}
.ficha{display:grid;grid-template-columns:280px 1fr;gap:26px;align-items:center}
.ficha p+p,.third p+p{margin-top:11px}
.pair h2{font-size:24pt;margin:25px 0 14px}
.pair article+article{border-top:var(--rule);margin-top:24px}
.pair article{line-height:1.37}
.pair article+article h2{display:flex;gap:21px;margin-top:19px}
.visit{margin-top:15px;padding:13px 17px}
.key{display:inline-grid;place-items:center;height:22px;width:22px;background:var(--ink);color:var(--paper);
  border-radius:50%;font-size:10.5pt;line-height:1;vertical-align:1px}
.third .ficha{grid-template-columns:294px 1fr;gap:38px;margin:18px 0 24px}
.third .ficha li{height:39px;border:none}
.third .ficha ol{border-bottom:var(--rule);margin-bottom:15px;padding:6px 0 14px}
.third .key{margin-right:11px;min-width:26px;height:26px}
.key.light{background:var(--linen);color:var(--ink)}
.third aside{margin:22px 0}
.contact{align-items:center;padding:94px 0 0;color:var(--ink);font-size:15pt}
.contact h1{font-size:32pt;letter-spacing:.11em;margin:43px 0 11px}
.contact .motto{margin:50px auto 44px;border-top:var(--rule);border-bottom:var(--rule);
  padding:29px 0;width:75%;font-weight:500;font-size:17pt}
a{text-decoration:none}
.phone{font-size:28pt;letter-spacing:.055em;margin:6px 0 16px}
.social{display:flex;gap:17px;align-items:center;font-size:14pt}
.social a{font-weight:500}
.site{margin-top:70px;font-size:13pt}
.site a{display:block;font-size:18pt;margin-top:7px}
.brand{margin-top:auto;background:var(--ink);width:100%;display:grid;place-items:center;height:156px}
.brand img{width:182px}
</style>
<section class="cover">
  ${seal}
  <h1>MI GUÍA DE LAS 15 ZONAS<br>DE SAN PEDRO GARZA GARCÍA</h1>
  <p>Clasificación propia de oriente a poniente · Edición Episodio 1<br>(Zonas 1, 2 y 3)</p>
  ${overview}
  <div class="legend"><span>En este episodio</span><span>Las demás zonas</span></div>
  ${footer}
</section>
<section>
  ${header('De oriente a poniente',2)}
  <h2>El mapa de las 15 zonas</h2>
  <p>Cuando empecé a ver San Pedro desde arriba, pensé en cómo explicarte por dónde nos movemos. ¡Hay cientos de colonias! Por eso las agrupé en 15 zonas. Empieza a la derecha del mapa, en Valle Oriente, y sigue los números hacia el poniente.</p>
  <ol class="zones">${zones.map(z=>row(z.zone,z.name,silhouette(z))).join('')}</ol>
  <aside><h3>¿Por dónde empezarías tu día?</h3>
  Ubica tu casa, el colegio y la oficina. Haz el recorrido a la hora en que saldrías y fíjate por dónde regresarías. Luego camina al parque o al súper. ¿Te resulta práctico hacerlo así todos los días?</aside>
  ${footer}
</section>
<section>
  ${header('Directorio',3)}
  <h2>Las 38 avenidas principales</h2>
  <p>En las siguientes páginas, cada número en un círculo señala una calle de esta lista. Así puedes seguir conmigo el recorrido de cada zona.</p>
  <div class="directory">${column(streets.slice(0,18))}${column(streets.slice(18))}</div>
  ${footer}
</section>
<section class="pair">
  ${header('Episodio 1   ·   Zonas 1 y 2',4)}
  <article>
  <h2>1 &nbsp; Valle Oriente</h2>
  <div class="ficha">${detail(1)}
    <div><p>${key(1)}Lázaro Cárdenas te lleva hacia Loma Larga, Gómez Morín y Vasconcelos. Fundadores se convierte en ${key(2)}Eugenio Garza Lagüera y luego en Alfonso Reyes. ${key(3)}Real San Agustín va del túnel a Colorines.</p>
    <p>Hay casas en terrenos compactos, condominios horizontales y departamentos. Cerca están los colegios y el Parque Rufino Tamayo.</p>
    <p><strong>Para quién es ideal</strong> · Familias jóvenes y quienes quieren vivir cerca de la oficina.</p></div>
  </div>
  <aside class="visit"><strong>En tu visita</strong> · ¿Qué salida te conviene para ir al trabajo? ¿Puedes llegar caminando al parque desde la casa que te gustó?</aside>
  </article>
  <article>
  <h2><span>2</span><span>Campestre /<br>Antiguo Camino San Agustín</span></h2>
  <div class="ficha">${detail(2)}
    <div><p>Ubica ${key(9)}Alfonso Reyes y ${key(3)}Real San Agustín, hacia Colorines y ${key(7)}Antiguo Camino a San Agustín (poniente). Luego, Jardines de San Agustín, ${key(5)}Alejandría y ${key(10)}Ricardo Margáin.</p>
    <p>Por Antiguo Camino hay casas amplias. Conoce los camellones de San Patricio, frente al Club Campestre de Monterrey, y el Parque de los Hoyos.</p>
    <p><strong>Para quién es ideal</strong> · Familias que buscan privacidad y árboles junto a la montaña.</p></div>
  </div>
  <aside class="visit"><strong>En tu visita</strong> · ¿Cómo se pone la entrada a la hora del colegio? ¿Qué tanta privacidad tienes en el jardín?</aside>
  </article>
  ${footer}
</section>
<section class="third">
  ${header('Episodio 1   ·   Zona 3',5)}
  <h2>3 &nbsp; Arboleda / Vereda Alta</h2>
  <p>Si te gusta salir a cenar caminando, te quiero enseñar Arboleda. Y si prefieres una casa grande en una privada familiar, aquí mismo puedes conocer Vereda Alta.</p>
  <div class="ficha">${detail(3)}
    <div><h3>Para ubicarte</h3>
      <ol>${zones[2].scriptAvenueOrder.map(a=>`<li>${key(a.streetNumber)}${a.displayName}</li>`).join('')}</ol>
      <p><b class="key light">A</b>Arboleda</p><p><b class="key light">B</b>Punto Central</p>
      <p>En Arboleda hay departamentos, restaurantes, locales y un kínder. Date una vuelta por el Parque de Arboleda.</p>
    </div>
  </div>
  <aside><h3>¿Dónde queda cada torre?</h3>
  En la sección privada de Arboleda con Casa Club están Cássea, Dahlia, Magnolia, Uvah, El Árbol, La Nube y Aérea. Cruzando la calle están Luna y Roble 700. Dana queda aparte, arriba de la zona comercial.</aside>
  <p><strong>Para quién es ideal</strong> · Para ti si quieres tener cerca de casa la oficina, el súper y los restaurantes. Prueba hacer a pie la vuelta que más repites en la semana.</p>
  <p><strong>En tu visita</strong> · ¿Por dónde sales de la torre para ir al parque? ¿Qué áreas puedes usar desde ese departamento? Si vas a Vereda Alta, ¿qué harías en carro?</p>
  ${footer}
</section>
<section class="contact">
  ${seal}
  <h1>CATY ERHARD</h1>
  <p>Cuarta generación en bienes raíces.</p>
  <p class="motto">Vendo propiedades. Asesoro personas.</p>
  <div class="caps">WhatsApp</div>
  <a class="phone" href="https://wa.me/52${phone.replaceAll(' ','')}">${phone}</a>
  <div class="social"><a href="mailto:${email}">${email}</a> · <a href="https://www.instagram.com/${handle.slice(1)}/">${handle}</a></div>
  <div class="site">Explora el mapa 3D interactivo en<a href="https://catyerhard.com/">catyerhard.com</a></div>
  <div class="brand"><img alt="AMETRÍA" src="${logo}"></div>
</section></html>`;

// Draw the actual printed PDF pages, including embedded type, at twice their point size.
const render = String.raw`
import PDFKit
import AppKit
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let document = PDFDocument(url: dir.appendingPathComponent("guide.pdf"))!
precondition(document.pageCount == 6, "Unexpected page break")
for index in 0..<document.pageCount {
    let page = document.page(at: index)!
    let box = page.bounds(for: .mediaBox)
    let text = page.string ?? ""
    precondition(text.contains(index == 5 ? "catyerhard.com" : "Asesora inmobiliaria certificada"))
    let name = String(format: "page-%02d", index+1)
    try text.write(to: dir.appendingPathComponent(name+".txt"), atomically:true, encoding:.utf8)
    let width = Int(box.width * 2), height = Int(box.height * 2)
    let ctx = CGContext(data:nil, width:width, height:height, bitsPerComponent:8,
        bytesPerRow:0, space:CGColorSpaceCreateDeviceRGB(), bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.scaleBy(x:2, y:2)
    page.draw(with:.mediaBox, to:ctx)
    let png = NSBitmapImageRep(cgImage:ctx.makeImage()!).representation(using:.png, properties:[:])!
    try png.write(to:dir.appendingPathComponent(name+".png"))
}
`;
const out=join(root,'deliverables/para-caty');
const temp=mkdtempSync(join(tmpdir(),'guia-caty-'));
try {
  writeFileSync(join(temp,'render.swift'),render);
  await printGuide(temp);
  execFileSync('swift',[join(temp,'render.swift'),temp],{stdio:'inherit'});
  const text = n => readFileSync(join(temp,'page-0'+n+'.txt'),'utf8').replace(/\s+/g,' ');
  for(const [page,items] of [[2,zones],[3,streets]]) {
    const printed=text(page);
    for(const {name} of items) assert(printed.includes(name), 'Missing from directory: '+name);
  }
  for(let n=1;n<=5;n++) {
    const printed=text(n);
    assert(printed.includes(meta.credit) && printed.includes('Caty Erhard')
      && printed.includes('6 sectores'), 'Missing attribution on page '+n);
  }
  const contact=text(6);
  for(const label of ['CATY ERHARD',phone,email,handle,'catyerhard.com']) assert(contact.includes(label),label);
  mkdirSync(join(out,'guia-previews'),{recursive:true});
  const file=join(out,'guia-15-zonas-caty-erhard.pdf');
  copyFileSync(join(temp,'guide.pdf'),file);
  for (let n=1;n<=6;n++) {
    const name='page-0'+n+'.png';
    copyFileSync(join(temp,name),join(out,'guia-previews',name));
  }
  console.log(file, statSync(file).size, 'bytes · 6 páginas · 6 vistas previas');
} finally {
  rmSync(temp,{recursive:true,force:true,maxRetries:4,retryDelay:200});
}

// On headless Macs Brave can leave the print CLI idle without a display.
// Drive the same print job through its private DevTools pipe and await font loading.
async function printGuide(dir) {
  const pdf = join(dir,'guide.pdf');
  const browser = spawn('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',[
    '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-extensions','--remote-debugging-pipe','--user-data-dir='+join(dir,'profile'),
    '--no-pdf-header-footer','--print-to-pdf='+pdf,'about:blank'
  ],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending=new Map();
  const closed=new Promise(resolve=>browser.once('exit',resolve));
  let id=0, buffer='';
  function call(method,params={},sessionId) {
    return new Promise((resolve,reject)=>{
      pending.set(++id,{resolve,reject});
      browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
    const messages=(buffer+chunk).split('\0');
    buffer=messages.pop();
    for(const message of messages) {
      const {id,result,error}=JSON.parse(message);
      const job=pending.get(id);
      if(!job) continue;
      if(error) job.reject(new Error(error.message));
      else job.resolve(result);
      pending.delete(id);
    }
  });
  const timer=setTimeout(()=>browser.kill('SIGKILL'),45000);
  closed.then(()=>{for(const job of pending.values()) job.reject(new Error('Brave stopped before printing'));});
  try {
    const {targetId}=await call('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
    const page=(method,params)=>call(method,params,sessionId);
    const {frameTree}=await page('Page.getFrameTree');
    await page('Page.setDocumentContent',{frameId:frameTree.frame.id,html});
    const ready=await page('Runtime.evaluate',{expression:`(async()=>{
      await Promise.all([...document.images].map(i=>i.decode()));
      await document.fonts.ready;
      return [...document.fonts].every(font=>font.status==='loaded')
    })()`,awaitPromise:true,returnByValue:true});
    assert(ready.result.value,'Check embedded fonts and logo');
    const fit=await page('Runtime.evaluate',{expression:`[...document.querySelectorAll("section")].map(s=>{
      const foot=s.querySelector('footer');
      return foot ? Math.round(foot.getBoundingClientRect().top-foot.previousElementSibling.getBoundingClientRect().bottom) : 0
    })`,returnByValue:true});
    assert(fit.result.value.slice(0,5).every(px=>px>=18),'Insufficient clearance before page credits');
    const {data}=await page('Page.printToPDF',{printBackground:true,displayHeaderFooter:false,preferCSSPageSize:true,
      marginTop:0,marginBottom:0,marginLeft:0,marginRight:0});
    writeFileSync(pdf,Buffer.from(data,'base64'));
  } finally {
    browser.kill();
    await closed;
    clearTimeout(timer);
  }
}
