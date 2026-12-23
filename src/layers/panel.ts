import { h } from '../ui/dom';
import type { Ctx } from '../core/types';
import type { Manifest } from './types';

const panels = new WeakMap<Ctx, HTMLElement>();
/** Give this body to the HUD's existing sheet and focus stack. */
export function activitiesPanel(ctx: Ctx) {
  return panels.get(ctx) ?? h('p', {text:'Activities are unavailable on this ride.'});
}

export function panel(ctx: Ctx, host: HTMLElement) {
  const body = h('div', { style:'overflow-wrap:anywhere' },
    h('p', {class:'sub', text:'Choose any mix. Turn everything off for a free ride. This browser remembers your choices and best results.'}));
  const status = h('div', {role:'status', 'aria-live':'polite'});
  const ride = h('div', {style:'display:flex;flex-direction:column;gap:4px;max-width:100%;width:330px;font-size:calc(14px * var(--fs));overflow-wrap:anywhere'});
  ride.append(status);
  (host.querySelector?.('.guidance') ?? host).append(ride);
  panels.set(ctx, body);

  function row(m: Manifest, toggle: (on: boolean) => void) {
    const id = 'activity-' + m.id;
    const description = h('p', {id:id+'-about',class:'sub',text:m.description});
    const best = h('div', {id:id+'-best',style:'color:var(--good);font-variant-numeric:tabular-nums'});
    const message = h('div', {role:'status',style:'color:var(--accent)'});
    const input = h('input', {type:'checkbox',role:'switch', 'aria-describedby':description.id+' '+best.id,
      style:'width:24px;height:24px;flex:none;accent-color:var(--accent);cursor:pointer',
      onchange:()=>toggle(input.checked)});
    // The whole label is a touch target. Core input leaves native inputs alone.
    const title = h('label', {style:'display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;cursor:pointer'},
      h('strong',{text:m.title}),input);
    const choices = h('div',{});
    body.append(h('section',{style:'border-top:1px solid var(--line);padding:6px 0 16px'},
      title,description,choices,best,message));
    return {
      best, message, choices,
      enabled(value: boolean) { input.checked=value; },
      choice(label: string, items: string[], select: (i:number)=>void) {
        const group = h('fieldset',{style:'margin:0 0 10px;padding:0;min-width:0;border:none'},h('legend',{text:label}));
        const list = h('div',{style:'display:flex;flex-wrap:wrap;gap:6px'});
        items.forEach((text,i) => {
          const radio = h('input',{type:'radio',name:id,checked:i===0,style:'accent-color:var(--accent)',
            onchange:()=>{ if (radio.checked) select(i); }});
          list.append(h('label',{class:'btn', style:'padding:0 10px;max-width:100%'},radio,text));
        });
        group.append(list);
        choices.replaceChildren(group);
      },
    };
  }
  return {
    body, ride, row,
    error(text: string) { status.className='chip'; status.style.padding='8px 12px'; status.textContent=text; },
    clear() { status.className=''; status.style.padding=''; status.textContent=''; },
    dispose() { panels.delete(ctx); body.remove(); ride.remove(); },
  };
}

export function notes(parent: HTMLElement) {
  const prompt = h('div',{class:'chip',hidden:true,style:'padding:7px 11px;border-left:3px solid var(--accent)'});
  const live = h('div',{class:'sr',role:'status'});
  const cards = h('div',{'aria-live':'polite',style:'min-height:0;overflow:auto;pointer-events:auto'});
  parent.append(prompt,live,cards);
  return {
    prompt(text:string, announce=true) {
      if (prompt.textContent===text) return;
      prompt.textContent=text;
      prompt.hidden=!text;
      // The readout can include a changing distance after the last separator.
      if (announce) live.textContent=text.replace(/ · [0-9]+ ft [NSEW]+$/, '');
    },
    card(title:string,text:string,link?:string) {
      const close = h('button',{class:'btn',type:'button','aria-label':'Close '+title,text:'Close',
        style:'float:right;padding:0;width:60px;margin-left:8px',onclick:()=>card.remove()});
      close.addEventListener('keydown',e=>{ if(e.code==='Space') e.stopPropagation(); });
      const card = h('article',{class:'chip',style:'padding:10px 12px;max-height:27dvh;overflow:auto;pointer-events:auto'},
        close,h('strong',{text:title}),h('div',{text}));
      if (link && /^https?:\/\//i.test(link)) card.append(h('a',{text:'Source','aria-label':'Source for '+title,href:link,rel:'noopener noreferrer',
        target:'_blank',style:'display:inline-flex;align-items:center;min-height:44px;color:var(--accent)'}));
      cards.replaceChildren(card);
      return () => card.remove();
    },
    dispose() { prompt.remove(); live.remove(); cards.remove(); },
  };
}
