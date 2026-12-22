// Local PM5 Memory-table reader. Only a complete time / meters / average row
// with visible punctuation is eligible. The numbers must then pass readMonitor.
// No guesses about dates, missing digits, or whether the piece was a test.
// Keep all dependencies inside this function so it can run in a local worker.
export function recognizePM5({width:w,height:h,data}={}) {
  if(!Number.isInteger(w) || !Number.isInteger(h) || w<100 || h<40 || w>2400 || h>2400 ||
      !data || data.length!==w*h*4)return '';
  const GX=12, GY=16;
  // Five-pixel-wide LCD glyphs, encoded one row per integer. Alternate forms
  // include a slashed zero and a straight one. These are glyphs, not workout data.
  const alphabet=[
    [14,17,17,17,17,17,14], [4,12,4,4,4,4,14], [14,17,1,2,4,8,31], [30,1,1,14,1,1,30],
    [2,6,10,18,31,2,2], [31,16,16,30,1,1,30], [6,8,16,30,17,17,14], [31,1,2,4,8,8,8],
    [14,17,17,14,17,17,14], [14,17,17,15,1,2,12],
    [14,17,19,21,25,17,14], [4,12,4,4,4,4,31], [14,17,1,6,8,16,31], [31,2,4,2,1,17,14],
    [18,18,18,31,2,2,2], [31,16,30,1,1,17,14], [14,17,16,30,17,17,14], [31,1,1,2,4,8,8],
    [14,17,17,14,17,17,14], [14,17,17,15,1,17,14],
  ];

  // Normalize the mask after correcting for the tilt of the row. Subpixel
  // samples keep thin strokes visible on small screens.
  function shape(pixels, stride, start, end, slope) {
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(let i=start;i<end;i++){
      const x=pixels[i]%stride, y=Math.floor(pixels[i]/stride);
      const u=x+slope*y, v=y-slope*x;
      x0=Math.min(x0,u); x1=Math.max(x1,u); y0=Math.min(y0,v); y1=Math.max(y1,v);
    }
    const width=x1-x0+1, height=y1-y0+1;
    const grid=new Float32Array(GX*GY);
    for(let i=start;i<end;i++){
      const x=pixels[i]%stride, y=Math.floor(pixels[i]/stride);
      const u=(x+slope*y-x0+.5)*GX/width-.5;
      const v=(y-slope*x-y0+.5)*GY/height-.5;
      const a=Math.floor(u), b=Math.floor(v);
      for(let j=b;j<=b+1;j++) for(let k=a;k<=a+1;k++){
        if(k>=0 && k<GX && j>=0 && j<GY) grid[j*GX+k]+=(1-Math.abs(v-j))*(1-Math.abs(u-k));
      }
    }
    const scale=GX*GY/(width*height);
    for(let i=0;i<grid.length;i++) grid[i]=Math.min(grid[i]*scale,1);
    return {grid,aspect:width/height};
  }

  let glyphs;
  function templates() {
    if(glyphs) return glyphs;
    const all=[];
    function add(digit,w,h,on){
      const mask=[];
      for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(on(x,y)) mask.push(y*w+x);
      if(mask.length) all.push({...shape(mask,w,0,mask.length,0),digit});
    }
    alphabet.forEach((rows,i)=>add(i%10,30,42,(x,y)=>rows[Math.floor(y/6)] & (16>>Math.floor(x/6))));
    // Optional local font samples also cover smoother displays. No remote fonts
    // or OCR services are needed. The block glyphs also work without a canvas.
    try{
      const c=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(52,64):document.createElement('canvas');
      c.width=52; c.height=64;
      const ctx=c.getContext('2d',{willReadFrequently:true});
      for(const family of ['Arial','Courier New','Menlo','Helvetica Neue','Verdana'])
        for(const weight of [400,700]){
          ctx.font=weight+' 48px "'+family+'", sans-serif';
          for(let n=0;n<10;n++){
            ctx.clearRect(0,0,52,64);ctx.fillText(String(n),5,52);
            const a=ctx.getImageData(0,0,52,64).data;
            add(n,52,64,(x,y)=>a[4*(y*52+x)+3]>120);
          }
        }
    }catch{ /* JavaScript-only runtimes can use the LCD glyphs. */ }
    glyphs=all;
    return all;
  }

  function identify(sample) {
    if(sample.aspect<.26) return '1';
    const costs=new Float32Array(10).fill(Infinity);
    for(const g of templates()){
      let err=0;
      for(let k=0;k<g.grid.length;k++) err+=(sample.grid[k]-g.grid[k])**2;
      const score=err/g.grid.length+.05*(g.aspect-sample.aspect)**2;
      costs[g.digit]=Math.min(costs[g.digit],score);
    }
    const best=Math.min(...costs), d=costs.indexOf(best);
    costs[d]=Infinity;
    return best<.157 && Math.min(...costs)-best>.005 ? String(d) : '?';
  }

  // Local average threshold handles uneven light across the display. The integral
  // buffer doubles as the flood-fill queue and as storage for each glyph's pixels.
  function components(gray,w,h,r,contrast,join) {
    const pitch=w+1, buf=new Uint32Array(pitch*(h+1)), mask=new Uint8Array(w*h);
    for(let y=0,i=0;y<h;y++){
      let s=0;
      for(let x=1;x<=w;x++) buf[(y+1)*pitch+x]=buf[y*pitch+x]+(s+=gray[i++]);
    }
    for(let y=1;y<h-1;y++){
      const a=Math.max(y-r,0), b=Math.min(y+r+1,h);
      for(let x=1;x<w-1;x++) {
        const l=Math.max(x-r,0), m=Math.min(x+r+1,w);
        const sum=buf[b*pitch+m]-buf[b*pitch+l]-buf[a*pitch+m]+buf[a*pitch+l];
        // Blur only on fallback passes, filling the gaps between LCD pixels.
        let value=gray[y*w+x];
        if(join && x>=join && y>=join && x<w-join && y<h-join){
          const s=(y-join)*pitch, t=(y+join+1)*pitch;
          value=(buf[t+x+join+1]-buf[t+x-join]-buf[s+x+join+1]+buf[s+x-join])/((2*join+1)**2);
        }
        if((value+contrast)*(b-a)*(m-l)<sum) mask[y*w+x]=1;
      }
    }
    if(join===0 && contrast===8){
      for(let i=w+1;i<mask.length-w-1;i++){
        if(!mask[i] && (mask[i-1]*mask[i+1]===1 || mask[i-w]*mask[i+w]===1 ||
            mask[i-w-1]*mask[i+w+1]===1 || mask[i-w+1]*mask[i+w-1]===1)) mask[i]=2;
      }
    }
    const dots=[], chars=[], offsets=[-w-1,-w,-w+1,-1,1,w-1,w,w+1];
    let end=0;
    for(let i=w;i<mask.length-w;i++) {
      if(dots.length>12000 || chars.length>1600)return {dots:[],chars:[],buf};
      if(!mask[i])continue;
      const start=end;
      buf[end++]=i;mask[i]=0;
      let left=w,right=0,top=Math.floor(i/w),bottom=top;
      for(let j=start;j<end;j++){
        const p=buf[j],x=p%w;
        left=Math.min(left,x);right=Math.max(right,x);bottom=Math.max(bottom,Math.floor(p/w));
        for(let k=0;k<8;k++){
          const q=p+offsets[k];
          if(mask[q]) {mask[q]=0;buf[end++]=q;}
        }
      }
      const cw=right-left+1,ch=bottom-top+1;
      if(cw>w/9 || ch>h*.48 || end-start<2) continue;
      const item={x:(left+right)/2,y:(top+bottom)/2,w:cw,h:ch,start,end,left,right};
      const density=(end-start)/(cw*ch);
      if(cw/ch>=.4 && cw/ch<2.3 && density>.34) dots.push(item);
      if(ch>=Math.max(8,w/250) && cw/ch>=.06 && cw/ch<=1.14 && density>.15) chars.push(item);
    }
    return {dots,chars,buf};
  }

  // A row needs at least four digits for time, three for meters and four for
  // average. Find a shared baseline without assuming the camera was level.
  function lines(chars) {
    const rows=[],seen=new Set();
    chars.sort((a,b)=>a.x-b.x);
    if(chars.length>1600) return rows;
    for(let i=0;i<chars.length-10;i++){
      const a=chars[i], near=[];
      for(let j=i;j<chars.length;j++){
        const b=chars[j],dx=b.x-a.x;
        if(dx>a.h*31)break;
        if(b.h>a.h*.72 && b.h<a.h*1.38 && Math.abs(b.y-a.y)<a.h*.34+dx*.26)near.push(b);
      }
      if(near.length<11 || near.length>120) continue;
      for(let j=10;j<near.length;j++){
        const b=near[j], dx=b.x-a.x;
        if(dx<a.h*6)continue;
        const slope=(b.y-a.y)/dx;
        const row=near.filter(p=>Math.abs(p.y-a.y-slope*(p.x-a.x))<a.h*.245);
        if(row.length<11)continue;
        const key=row[0].start+'-'+row[10].start;
        if(seen.has(key))continue;
        seen.add(key);
        rows.push({row,slope});
        if(rows.length>500)return [];
        break;
      }
    }
    return rows;
  }

  function separator(dots,a,b,slope) {
    const h=(a.h+b.h)/2;
    if(b.x-a.x<.42*h || b.x-a.x>2.4*h)return '';
    let low=false,high=false;
    for(const p of dots){
      if(p.x<=a.right-.07*h || p.x>=b.left+.07*h || p.h>.38*h || p.w>.41*h) continue;
      const v=(p.y-a.y-(p.x-a.x)*slope)/h;
      if(v>.09 && v<.56)low=true;
      if(v>-.5 && v<.05)high=true;
    }
    return low ? (high?':':'.') : '';
  }

  function parseLine({row,slope},parts,w) {
    const a=row[0];
    const punct=parts.dots.filter(p=>p.h<a.h*.49 && Math.abs(p.y-a.y-(p.x-a.x)*slope)<a.h*.68);
    const marks=row.map((p,i)=>i?separator(punct,row[i-1],p,slope):'');
    // Fixed clock punctuation prevents confusing an integer column or a
    // running whole-second clock for a completed result.
    const colon=marks.indexOf(':');
    if(colon<1 || colon>2 || marks[colon+2]!=='.')return null;
    const next=marks.indexOf(':',colon+3);
    if(next<0)return null;
    const start=colon+3, stop=next-1;
    if(stop-start<3 || stop-start>5 || marks[next+2]!=='.' || row.length<next+3)return null;
    const digit=p=>{
      if(!p.char)p.char=identify(shape(parts.buf,w,p.start,p.end,slope));
      return p.char;
    };
    const tokens=row.slice(0,next+3).map(digit);
    const text=tokens.map((n,i)=>(i===start||i===stop?' ':'')+marks[i]+n).join('');
    const last=row[next+2];
    const rate=row.slice(next+3,next+5);
    const spm=rate.length===2 && rate[0].x-last.x<a.h*7 && rate[1].x-rate[0].x<a.h*1.45 ? rate.map(digit).join('') : '';
    return {x:a.x,y:a.y,h:a.h,slope,text,spm,endX:last.x};
  }

  // Analyze only the first complete time/distance/average row. Do not let a
  // later split become a replacement total when the first result is illegible.
  function validated(text, segmentLength) {
    if(!/^\d{1,2}:[0-5]\d\.\d \d{3,5} \d:[0-5]\d\.\d$/.test(text))return null;
    const [time,d,avg]=text.split(' '), distanceM=Number(d);
    const milliseconds=t=>Number(t.split(':')[0])*60000+Math.round(Number(t.split(':')[1])*1000);
    const durationMs=milliseconds(time),pace=milliseconds(avg);
    if(distanceM<100 || pace<70000 || pace>300000 ||
       Math.abs(durationMs*500/(segmentLength||distanceM)-pace)>(segmentLength?180:110))return null;
    return {durationMs,distanceM};
  }

  function extract(parts,w) {
    const rows=lines(parts.chars).map(l=>parseLine(l,parts,w)).filter(Boolean);
    rows.sort((a,b)=>a.x-b.x);
    const unique=[];
    for(const r of rows){
      if(unique.some(q=>Math.abs(r.y-q.y)<.5*q.h && Math.abs(r.x-q.x)<q.h*3))continue;
      unique.push(r);
    }
    unique.sort((a,b)=>a.y-b.y);
    const first=unique[0];
    if(!first)return '';
    const total=validated(first.text);
    if(!total)return '';
    // A broken first line may still leave most of its digits visible. Avoid
    // treating the first readable split underneath it as the workout total.
    const above=parts.chars.filter(p=>p.x>first.x-3*first.h && p.x<first.endX+.45*first.h &&
      p.h>.72*first.h && p.h<1.45*first.h).map(p=>({
        p,y:(p.y-first.y-(p.x-first.x)*first.slope)/first.h
      })).filter(v=>v.y<-.7 && v.y>-2.8);
    for(const hit of above){
      const group=above.filter(v=>Math.abs(hit.y-v.y)<.32);
      if(group.length<8)continue;
      let digitCount=0;
      for(const {p} of group){
        if(!p.char)p.char=identify(shape(parts.buf,w,p.start,p.end,first.slope));
        if(p.char!=='?')digitCount++;
      }
      if(digitCount>=8)return '';
    }
    const rest=unique.slice(1);
    if(rest.some(r=>Math.abs(r.x-first.x)>first.h*4 || Math.abs(r.slope-first.slope)>.09))return '';
    if(rest.some(r=>Number(r.text.split(' ')[1])>total.distanceM))return '';
    if(!rest.length || rest.some(r=>r.text.includes('?')))return first.text;
    const rates=unique.every(r=>/^\d\d$/.test(r.spm) && +r.spm>=14 && +r.spm<=60);
    const table=unique.map(r=>r.text+(rates?' '+r.spm:'')).join('\n');
    const length=total.distanceM/rest.length;
    if(rest.length<2 || rest.length>30 || !Number.isInteger(length) || length<100)return first.text;
    let sum=0;
    for(let i=0;i<rest.length;i++){
      const split=validated(rest[i].text,length);
      if(!split || split.distanceM!==(i+1)*length)return first.text;
      sum+=split.durationMs;
    }
    if(Math.abs(sum-total.durationMs)>100+50*rest.length)return first.text;
    return table;
  }

  const gray=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2;
  const r=Math.max(9,Math.round(w/38));
  let fallback='';
  for(const [contrast,join] of [[17,0],[18,1],[8,0],[24,2]]) {
    const result=extract(components(gray,w,h,r,contrast,join),w);
    if(!result)continue;
    if(fallback && !result.startsWith(fallback))return '';
    if(result.includes('\n'))return result;
    fallback=result;
  }
  return fallback;
}
