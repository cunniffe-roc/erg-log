// Keep one way to read and write a monitor time across entry, editing and goals.
import { html, raw } from '../lib/html.js';
export function fieldValues(ms) {
  if (!Number.isFinite(ms) || ms<=0) return {fMin:'',fSec:'',fTenth:''};
  const tenths=Math.round(ms/100);
  return {fMin:String(Math.floor(tenths/600)),fSec:String(Math.floor(tenths/10)%60).padStart(2,'0'),fTenth:String(tenths%10)};
}
export function timeFields(d, {name='f',error=null,title='Time'}={}) {
  const field=(id,label,n,hint)=>html`<label class="part" for="${name}-${id}">
    <span>${label}</span>
    <input class="input num ${error?'bad':''}" type="text" inputmode="numeric" autocomplete="off"
      id="${name}-${id}" data-input="${name}" data-field="${id}" aria-label="${label}"
      ${raw(error ? `aria-invalid="true" aria-describedby="${name}-time-msg"` : '')}
      placeholder="${hint}" value="${d[id]}" maxlength="${n}" enterkeyhint="${id==='fTenth'?'done':'next'}" />
  </label>`;
  return html`<fieldset class="clock-fields" data-key="clock-${name}">
    <legend>${title}</legend>
    <div class="clock-inputs">${field('fMin','Minutes',3,'0')}<b aria-hidden="true">:</b>
      ${field('fSec','Seconds',2,'00')}<b aria-hidden="true">.</b>${field('fTenth','Tenths',1,'0')}</div>
    ${error ? html`<p role="alert" class="field-msg err" id="${name}-time-msg">${error}</p>` : ''}
  </fieldset>`;
}
