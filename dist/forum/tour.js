import { icon } from '../icons.js';

const steps = [
  {key:'feed', title:'Find a neighborhood update', copy:'All posts opens the photo feed. Pick an issue such as Potholes to narrow it down, then open a photo to read its thread.'},
  {key:'photo', title:'Start with a photo', copy:'New post opens this composer. Choose a photo from your device or drop it onto the upload area.'},
  {key:'caption', title:'Describe what you noticed', copy:'This field photo shows rain collecting in a pothole. A caption and issue type help neighbors recognize the problem. Add a neighborhood if it helps.'},
  {key:'replies', title:'Follow the conversation', copy:'On a member’s photo, use Reply to add an update or ask a question. This sample shows where your reply would go.'},
  {key:'saved', title:'Keep a thread handy', copy:'Use the bookmark on a member’s post, then open Saved to find the photo and its replies again.'},
  {key:'share', title:'Choose where a photo goes', copy:'On your own post, Share opens the Facebook, Instagram, X, and YouTube options. Review the caption, choose a destination, and decide when to publish.'}
];

function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

export function startTour(board, onExit) {
  const origin = {x:window.scrollX, y:window.scrollY, focus:document.activeElement};
  const modal = document.createElement('dialog');
  modal.className = 'ft-dialog';
  modal.setAttribute('aria-labelledby','ft-title');
  modal.setAttribute('aria-describedby','ft-count ft-copy');
  modal.innerHTML = '<div class="ft-stage" aria-hidden="true" inert></div><div class="ft-ring" aria-hidden="true" hidden></div>' +
    '<section class="ft-pop"><div class="ft-top"><span class="ft-label">' + icon('compass') +
    'Board tour</span><button class="f-close" type="button" aria-label="Exit tour">' + icon('x') + '</button></div>' +
    '<div class="ft-step" role="status" aria-live="polite" aria-atomic="true"><p class="ft-count" id="ft-count"></p>' +
    '<h2 id="ft-title"></h2><p id="ft-copy"></p></div><div class="ft-controls">' +
    '<button class="ft-skip" type="button">Skip tour</button><button class="ft-back btn light" type="button">Back</button>' +
    '<button class="ft-next btn primary" type="button">Next</button></div></section>';
  document.body.append(modal);
  const stage = modal.querySelector('.ft-stage');
  const ring = modal.querySelector('.ft-ring');
  const popover = modal.querySelector('.ft-pop');
  const copy = modal.querySelector('#ft-copy');
  const nextButton = modal.querySelector('.ft-next');
  const backButton = modal.querySelector('.ft-back');
  const events = new AbortController();
  const signal = events.signal;
  let index = 0;
  let finished = false;
  let frame = 0;
  let revealOnFrame = false;
  let target = null;
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule(true)) : null;

  function revealTarget(bounds) {
    if (!target?.isConnected) return;
    const box = target.getBoundingClientRect();
    const panel = stage.firstElementChild;
    if (panel) {
      const visible = panel.getBoundingClientRect();
      if (box.top < visible.top + 6 || box.bottom > visible.bottom - 6) {
        panel.scrollTop += box.top - visible.top + (box.height - visible.height) / 2;
      }
    } else if (box.top < bounds.top + 8 || box.bottom > bounds.bottom - 8) {
      target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    }
  }
  function place(reveal = false) {
    if (finished) return;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0;
    const top = viewport?.offsetTop || 0;
    const right = left + (viewport?.width || document.documentElement.clientWidth);
    const bottom = top + (viewport?.height || window.innerHeight);
    const margin = 12;
    const panel = stage.firstElementChild;
    const card = popover.getBoundingClientRect();
    const cardHeight = Math.ceil(card.height) + 'px';
    if (modal.style.getPropertyValue('--ft-card-height') !== cardHeight) modal.style.setProperty('--ft-card-height',cardHeight);
    if (reveal) revealTarget({top,bottom});
    const rect = target?.isConnected ? target.getBoundingClientRect() : null;
    const clip = panel?.getBoundingClientRect();
    let box = null;
    if (rect && rect.height && rect.width) {
      const x = Math.max(left,rect.left,clip?.left ?? left);
      const y = Math.max(top,rect.top,clip?.top ?? top);
      const x2 = Math.min(right,rect.right,clip?.right ?? right);
      const y2 = Math.min(bottom,rect.bottom,clip?.bottom ?? bottom);
      if (x2 > x && y2 > y) box = {left:x,top:y,right:x2,bottom:y2,width:x2-x,height:y2-y};
    }
    ring.hidden = !box;
    modal.classList.toggle('ft-unanchored', !box);
    let x = (left + right - card.width) / 2;
    let y = (top + bottom - card.height) / 2;
    if (box) {
      Object.assign(ring.style,{left:box.left - 4 + 'px',top:box.top - 4 + 'px',width:box.width + 8 + 'px',height:box.height + 8 + 'px'});
      const beside = box.right + 17;
      const before = box.left - card.width - 17;
      const below = box.bottom + 17;
      const above = box.top - card.height - 17;
      const wideStage = panel && matchMedia('(min-width: 761px)').matches;
      if (wideStage && (beside + card.width <= right - margin || before >= left + margin)) {
        x = beside + card.width <= right - margin ? beside : before;
        y = box.top + (box.height - card.height) / 2;
      } else {
        x = box.left + (box.width - card.width) / 2;
        if (panel && !wideStage) y = bottom - card.height - margin;
        else if (below + card.height <= bottom - margin) y = below;
        else if (above >= top + margin) y = above;
        else y = box.top - top > bottom - box.bottom ? top + margin : bottom - card.height - margin;
      }
    }
    Object.assign(popover.style,{
      left:clamp(x,left + margin,right - margin - card.width) + 'px',
      top:clamp(y,top + margin,bottom - margin - card.height) + 'px'
    });
  }
  function schedule(reveal = false) {
    if (finished) return;
    revealOnFrame ||= reveal;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      const shouldReveal = revealOnFrame;
      revealOnFrame = false;
      place(shouldReveal);
    });
  }
  function showStep(number) {
    index = number;
    const step = steps[index];
    sizes?.disconnect();
    target = board.renderTourStep(step.key,stage);
    modal.querySelector('#ft-count').textContent = 'Step ' + (number + 1) + ' of ' + steps.length;
    modal.querySelector('#ft-title').textContent = step.title;
    copy.textContent = target ? step.copy : 'This control is unavailable in the current view. Continue to the next step or leave the tour.';
    backButton.disabled = number === 0;
    nextButton.textContent = number === steps.length - 1 ? 'Finish tour' : (target ? 'Next' : 'Skip step');
    sizes?.observe(popover);
    if (target) sizes?.observe(target);
    if (stage.firstElementChild) sizes?.observe(stage.firstElementChild);
    place(true);
    nextButton.focus({preventScroll:true});
  }
  function finish(userFinished) {
    if (finished) return;
    finished = true;
    events.abort();
    sizes?.disconnect();
    cancelAnimationFrame(frame);
    if (modal.open) modal.close();
    modal.remove();
    if (userFinished) {
      window.scrollTo({left:origin.x,top:origin.y,behavior:'instant'});
      const restore = origin.focus?.isConnected && origin.focus.getClientRects().length &&
        origin.focus !== document.body ? origin.focus : document.getElementById('replay-tour');
      restore?.focus({preventScroll:true});
    }
    onExit?.(userFinished);
  }
  const advance = () => { if (index < steps.length - 1) showStep(index + 1); else finish(true); };
  nextButton.onclick = advance;
  backButton.onclick = () => { if (index) showStep(index - 1); };
  modal.querySelector('.ft-skip').onclick = () => finish(true);
  modal.querySelector('.f-close').onclick = () => finish(true);
  modal.addEventListener('cancel', e => { e.preventDefault(); finish(true); }, {signal});
  modal.addEventListener('close', () => finish(false), {signal});
  modal.addEventListener('submit', e => e.preventDefault(), {capture:true,signal});
  modal.addEventListener('dragover', e => e.preventDefault(), {signal});
  modal.addEventListener('drop', e => e.preventDefault(), {signal});
  modal.addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
    if (e.key === 'ArrowLeft' && index) { e.preventDefault(); showStep(index - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); advance(); }
  },{signal});
  window.addEventListener('popstate',() => finish(false),{capture:true,signal});
  const resized = () => schedule(true);
  const scrolled = () => schedule();
  window.addEventListener('resize',resized,{passive:true,signal});
  window.addEventListener('scroll',scrolled,{passive:true,capture:true,signal});
  window.visualViewport?.addEventListener('resize',resized,{passive:true,signal});
  window.visualViewport?.addEventListener('scroll',scrolled,{passive:true,signal});
  stage.addEventListener('load',resized,{capture:true,signal});
  modal.showModal();
  showStep(0);
  return {cancel:() => finish(false)};
}
