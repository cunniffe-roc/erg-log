// A real file picker for the camera and one for existing pictures.
// No photo or image URL ever enters the profile, history, logbook or local storage. The picture is let go as
// soon as the screen is left; the numbers read from it live in the draft, with what he still has to confirm.
import { html, raw } from '../lib/html.js';
import { icon } from './icons.js';
import { readMonitor } from '../domain/monitor.js';
import { recognizePM5 } from '../domain/pm5-photo.js';
import { readDisplay } from '../domain/pm5-display.js';

export function pictureError(file) {
  if (!file || !file.size) return 'That picture is empty. Try another photo.';
  if (file.size > 32 * 1024 * 1024) return 'That file is too big. Crop it to the screen in Photos and try again.';
  if (!(file.type ? /^image\/(?:jpeg|pjpeg|png|webp|heic|heif|avif|bmp|gif|tiff|x-png)$/i.test(file.type)
                  : /\.(?:jpe?g|png|webp|hei[cf]|avif|bmp|gif|tiff?)$/i.test(file.name || '')))
    return 'Choose a picture of your monitor, or take a new one.';
  return '';
}

export function frameSize(w, h) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || Math.min(w,h)<1) return null;
  const scale=Math.min(1,1800/Math.max(w,h));
  return {width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale))};
}

// A photo needs the distance visible as well as time and average. No inferred totals.
export function confirmedNumbers(text) {
  if (typeof text!=='string' || !text.trim() || text.length>4096) return null;
  const r=readMonitor(text);
  return r && !r.distanceInferred ? r : null;
}

let current=null;
export function picture() { return current; }
export function forgetPhoto() {
  const old=current;
  current=null;
  if(!old) return;
  if(old.cancel) old.cancel();
  if(old.url) URL.revokeObjectURL(old.url);
  old.url='';
}

function decode(job) {
  return new Promise((resolve,reject)=>{
    const img=new Image();
    const end=(result)=>{
      clearTimeout(timer);
      job.cancel=null;
      img.onload=img.onerror=null;
      if(result) resolve(result);
      else { img.removeAttribute('src'); reject(new Error('decode')); }
    };
    const timer=setTimeout(()=>end(null),14000);
    job.cancel=()=>end(null);
    img.onload=()=>end(img);
    img.onerror=()=>end(null);
    img.src=job.url;
  });
}

function pixels(img) {
  const size=frameSize(img.naturalWidth, img.naturalHeight);
  if(!size) throw new Error('empty');
  const canvas=document.createElement('canvas');
  canvas.width=size.width;canvas.height=size.height;
  try {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,size.width,size.height);
    ctx.drawImage(img,0,0,size.width,size.height);
    return {...size,data:ctx.getImageData(0,0,size.width,size.height).data};
  } finally { canvas.width=canvas.height=1; img.removeAttribute('src'); }
}

// A phone held sideways: try the picture as it is, then turned each way. A wrong turn can't slip through,
// because the numbers still have to agree with each other.
export function quarterTurn({width,height,data}) {
  const from=new Uint32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  const to=new Uint32Array(from.length);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) to[x*height+(height-1-y)]=from[y*width+x];
  return {width:height,height:width,data:new Uint8ClampedArray(to.buffer)};
}
export function readEitherWay(frame,read,turn) {
  const first=read(frame,5000);
  if(first) return first;
  const right=turn(frame), over=turn(right);
  return read(right,2200) || read(turn(over),2200) || read(over,2200);
}

// Two readers: a quick one for a clear table of blocky digits, and one made for the monitor's own screen.
// A whole table that adds up wins. A single line from the quick one is only ever a last resort.
export function readBoth(frame,budget,quick,display) {
  const a=quick(frame);
  if(a.includes('\n')) return a;
  return display(frame,budget) || a;
}

// Run only the bundled digit reader. A worker lets him cancel while it is reading.
export function workerProgram() {
  return `'use strict';const quick=(${recognizePM5.toString()});const display=(${readDisplay.toString()});const both=(${readBoth.toString()});const turn=(${quarterTurn.toString()});const either=(${readEitherWay.toString()});self.onmessage=e=>self.postMessage(either(e.data,(f,ms)=>both(f,ms,quick,display),turn));`;
}
async function localRead(frame,job) {
  if (typeof Worker==='function') {
    let script, worker;
    try {
      script=URL.createObjectURL(new Blob([workerProgram()], {type:'text/javascript'}));
      worker=new Worker(script);
      const result=await new Promise(resolve=>{
        const timer=setTimeout(()=>end(''),18000);
        const end=value=>{clearTimeout(timer);job.cancel=null;resolve(value);};
        job.cancel=()=>end('');
        worker.onmessage=e=>end(e.data);
        worker.onerror=e=>{ e.preventDefault();end(null); };
        worker.postMessage(frame);
      });
      if(result!==null) return result;
    } catch { /* A browser that blocks inline workers can run the same reader locally. */ }
    finally {worker?.terminate(); if(script)URL.revokeObjectURL(script);}
  }
  if(current!==job) return '';
  return readEitherWay(frame,(f,ms)=>readBoth(f,ms,recognizePM5,readDisplay),quarterTurn);
}

export async function readPicture(file,update,onResult) {
  if(!file) return;
  forgetPhoto();
  const job={url:'', expanded:false, busy:true, error:pictureError(file)};
  current=job;
  try {
    if(job.error) return;
    job.url=URL.createObjectURL(file);
    update();
    const img=await decode(job);
    if (current!==job) return;
    const frame=pixels(img);
    const numbers=confirmedNumbers(await localRead(frame,job));
    if (current!==job) return;
    if (numbers) onResult(numbers);
    else job.error='I couldn’t read the whole result. Retake it, or type it in below.';
  } catch {
    if (current!==job) return;
    if (job.url) URL.revokeObjectURL(job.url);
    job.url='';
    job.error='I couldn’t open that picture. Try a screenshot, a JPEG or another photo.';
  } finally {
    if(current===job) {job.busy=false;update();}
  }
}

function picker(camera,again=false) {
  const title=camera?(again?'Retake':'Take a photo'):(again?'Choose another':'Choose a photo');
  return html`<label class="photo-pick ${camera?'photo-cam':'photo-file'}">
    ${icon(camera?'camera':'photo',{size:21})}<span>${title}</span>
    <input type="file" accept="image/*" ${raw(camera?'capture="environment"':'')} data-change="row-photo"
      aria-label="${title}" data-key="${camera?'open-camera':'open-library'}"/>
  </label>`;
}

export function photoPreview() {
  const p=current;
  return p?.url?html`<button class="photo-preview ${p.expanded?'is-full':''}" data-act="photo-zoom" aria-expanded="${String(p.expanded)}" aria-label="${p.expanded?'Shrink photo':'Enlarge photo'}">
      <img alt="Your monitor photo" src="${p.url}"/><span>${p.expanded?'Smaller':'Enlarge'}</span>
    </button>`:'';
}

/** Take it again, pick another, or go back to a blank form. */
export function photoAgain(leave='Start over') {
  return html`<div class="photo-again"><div class="snap-options again">${picker(true,true)}${picker(false,true)}</div>
    <button class="btn-text photo-cancel" data-act="photo-clear">${leave}</button></div>`;
}

/** Before a picture is read: the two pickers, the wait, or what went wrong. The review itself is in add.js. */
export function photoBlock(sample=false) {
  const p=current;
  if(!p) return html`<div class="photo-tools" data-key="photo-tools">
    <div class="snap-options">${picker(true)}${picker(false)}</div>
    <p class="photo-guide">Fill the frame with the finished row in Memory.</p>
    ${sample?html`<button class="btn-text sample-photo" data-act="sample-photo">Try a sample photo</button>`:''}
  </div>`;
  return html`<div class="photo-tools" data-key="photo-review">
    ${photoPreview()}
    <p class="photo-check ${p.error?'warn':''}" role="status">${p.busy?'Reading your photo on this device…':p.error}</p>
    ${p.busy?html`<button class="btn-text photo-cancel" data-act="photo-clear">Cancel</button>`:photoAgain('Close photo')}
  </div>`;
}
