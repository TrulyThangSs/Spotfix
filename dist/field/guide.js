import { icon } from '../icons.js';

const chapters = [
  {
    key: 'capture', label: 'Capture', title: 'Frame the issue.',
    description: 'Photograph the damaged spot or choose a photo you already have. One clear view gives the crew a place to start.',
    visual: 'Example photo of a water-filled pothole framed in a camera viewfinder.',
    action: 'Add a street photo', destination: '/reporter/', icon: 'camera'
  },
  {
    key: 'classify', label: 'Classify', title: 'Read the photo.',
    description: 'On-device vision suggests an issue type. For this photo, the suggestion is a pothole. You can change it before sending.',
    visual: 'Illustration of the pothole photo being scanned and labeled Pothole.',
    action: 'Run the sample scan', destination: '/reporter/#demo/pothole/scan', icon: 'scan'
  },
  {
    key: 'locate', label: 'Locate', title: 'Pin the spot.',
    description: 'Use your current location, move the pin, or type an intersection. The crew gets the location you confirm.',
    visual: 'A street map of downtown Jacksonville with an illustrative pin at the center.',
    action: 'Place a sample pin', destination: '/reporter/#demo/pothole/pin', icon: 'pin'
  },
  {
    key: 'send', label: 'Send', title: 'Review and send.',
    description: 'Check the wording and address, then open your city email or form. You decide when the report goes out.',
    visual: 'A sample 311 maintenance request for road surface repair in downtown Jacksonville.',
    action: 'Read the sample ticket', destination: '/reporter/#demo/pothole/ticket', icon: 'file'
  }
];

const chapterByKey = new Map(chapters.map(chapter => [chapter.key, chapter]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function mountFieldGuide(stage) {
  const picks = stage.querySelector('.stage-picks');
  const detail = stage.querySelector('.field-detail');
  const screen = detail.querySelector('.sample-plate');
  const wording = detail.querySelector('.field-wording');
  const rail = detail.querySelector('.chapter-rail');
  const passWord = stage.querySelector('.stage-type');
  const title = detail.querySelector('#chapter-title');
  const surface = detail.querySelector('.field-wipe');
  const close = detail.querySelector('.cards-close');
  const cards = [...picks.querySelectorAll('.field-pick')];
  const scenes = [...screen.querySelectorAll('[data-scene]')];
  const nav = [...rail.querySelectorAll('[data-card]')];
  const activeAnimations = new Set();
  const ease = 'cubic-bezier(.18,.78,.2,1)';
  let current = null;
  let aimed = null;
  let ghost = null;
  let wipeFrame = 0;
  let touch = null;

  const canAnimate = () => !reduceMotion.matches && document.documentElement.dataset.motion !== 'paused' &&
    !document.hidden && !stage.closest('[hidden]') && typeof screen.animate === 'function';

  function animate(element, frames, time) {
    const anim = element.animate(frames, {duration: time, easing: ease});
    activeAnimations.add(anim);
    anim.finished.then(() => activeAnimations.delete(anim), () => activeAnimations.delete(anim));
    return anim;
  }

  function settle() {
    activeAnimations.forEach(animation => animation.cancel());
    activeAnimations.clear();
    cancelAnimationFrame(wipeFrame);
    wipeFrame = 0;
    surface.hidden = true;
    ghost?.remove();
    ghost = null;
  }

  // One pass of 26 x 17 square cells reveals the incoming scene from bottom to top.
  // Only runs during a scene change; the gallery has no idle JavaScript animation.
  const cells = Array.from({length: surface.width * surface.height}, (_, i) => {
    const row = Math.floor(i / surface.width);
    const noise = ((i * 83 + row * 43 + (i % 7) * 11) % 137) / 137;
    return {x: i % surface.width, y: row, until: .06 + .68 * (1 - row / (surface.height - 1)) + .25 * noise};
  });

  function wipe(color) {
    const context = surface.getContext('2d');
    if (!context) return;
    const start = performance.now();
    surface.hidden = false;
    function paint(now) {
      const progress = (now - start) / 460;
      context.clearRect(0, 0, surface.width, surface.height);
      if (progress >= 1) { surface.hidden = true; wipeFrame = 0; return; }
      context.fillStyle = color;
      for (const {x, y, until} of cells) {
        if (until > progress) context.fillRect(x, y, 1, 1);
      }
      wipeFrame = requestAnimationFrame(paint);
    }
    paint(start);
  }

  function aim(card) {
    if (card === aimed) return;
    if (aimed) {
      delete aimed.dataset.aim;
      for (const name of ['--aim-x', '--aim-y', '--sheen-x']) aimed.style.removeProperty(name);
    }
    aimed = card;
    stage.toggleAttribute('data-aiming', !!card);
    if (card) {
      card.dataset.aim = '';
      stage.style.setProperty('--camera-x', getComputedStyle(card).getPropertyValue('--slot-x'));
    }
  }

  for (const card of cards) {
    card.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch' && !current) aim(card);
    });
    card.addEventListener('pointermove', event => {
      if (aimed !== card || event.pointerType === 'touch' || !canAnimate()) return;
      const box = card.getBoundingClientRect();
      const x = clamp((event.clientX - box.left) / box.width, 0, 1);
      const y = clamp((event.clientY - box.top) / box.height, 0, 1);
      card.style.setProperty('--aim-x', (x * 18 - 9).toFixed(1) + 'deg');
      card.style.setProperty('--aim-y', (8 - y * 16).toFixed(1) + 'deg');
      card.style.setProperty('--sheen-x', (25 + x * 50).toFixed(1) + '%');
    }, {passive: true});
    card.addEventListener('pointerleave', () => { if (aimed === card) aim(null); });
    card.addEventListener('focus', () => { if (!current) aim(card); });
    card.addEventListener('blur', () => { if (aimed === card) aim(null); });
  }

  function previousScreen() {
    const copy = screen.cloneNode(true);
    copy.classList.add('field-ghost');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    copy.querySelector('canvas').remove();
    const box = screen.getBoundingClientRect();
    const base = stage.getBoundingClientRect();
    Object.assign(copy.style, {
      position: 'absolute', top: (box.top - base.top) + 'px', left: (box.left - base.left) + 'px',
      width: box.width + 'px', height: box.height + 'px', pointerEvents: 'none', zIndex: '2'
    });
    const colors = getComputedStyle(screen);
    for (const name of ['--card-lit','--card-base','--card-edge','--card-ink']) {
      copy.style.setProperty(name, colors.getPropertyValue(name));
    }
    stage.append(copy);
    return copy;
  }

  function travel(element, start, end, angle) {
    if (!start.width || !end.width || !end.height) return;
    const dx = start.left + start.width / 2 - end.left - end.width / 2;
    const dy = start.top + start.height / 2 - end.top - end.height / 2;
    const transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) rotate(' + angle + 'deg) scale(' +
      start.width / end.width + ',' + start.height / end.height + ')';
    animate(element, [{transform, opacity: .83}, {transform: getComputedStyle(element).transform, opacity: 1}], 600);
  }

  function open(key, returning) {
    if (key === current) {
      if (returning) detail.querySelector('.chapter-action').focus({preventScroll: true});
      return;
    }
    settle();
    const index = chapters.findIndex(item => item.key === key);
    const chapter = chapters[index];
    const earlier = current;
    const moving = canAnimate();
    const source = cards[index];
    const start = !earlier && moving ? source.firstElementChild.getBoundingClientRect() : null;
    if (earlier && moving) ghost = previousScreen();

    aim(null);
    current = key;
    stage.dataset.view = 'detail';
    stage.dataset.current = key;
    stage.style.setProperty('--camera-x', getComputedStyle(source).getPropertyValue('--slot-x'));
    picks.inert = true;
    picks.setAttribute('aria-hidden','true');
    detail.hidden = false;
    document.dispatchEvent(new CustomEvent('ribbon:inspect', {detail: true}));

    for (const scene of scenes) scene.hidden = scene.dataset.scene !== key;
    for (const link of nav) {
      if (link.dataset.card === key) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    }
    screen.setAttribute('aria-label', chapter.visual);
    detail.querySelector('#chapter-index').textContent = 'Step ' + (index + 1) + ' of 4';
    title.textContent = chapter.title;
    detail.querySelector('#chapter-description').textContent = chapter.description;
    const action = detail.querySelector('.chapter-action');
    action.href = chapter.destination;
    action.innerHTML = icon(chapter.icon) + '<span>' + chapter.action + '</span>';

    if (!earlier) title.focus({preventScroll: true});
    if (!moving) return;
    if (start) {
      travel(screen, start, screen.getBoundingClientRect(), -8);
      passWord.textContent = chapter.label;
      animate(passWord, [
        {transform: 'translate(-50%,-50%) scale(.45)', opacity: 0},
        {offset: .22, opacity: .17},
        {transform: 'translate(-50%,-50%) scale(2.8)', opacity: 0}
      ], 470);
    } else {
      const direction = index > chapters.findIndex(item => item.key === earlier) ? 1 : -1;
      const offset = Math.min(stage.clientWidth * .21, 176) * direction;
      const outgoing = ghost;
      animate(outgoing, [
        {transform: 'none', opacity: 1},
        {transform: 'translateX(' + -offset + 'px) scale(.67) rotate(' + (-7 * direction) + 'deg)', opacity: 0}
      ], 365).finished.then(() => outgoing.remove(), () => outgoing.remove());
      animate(screen, [
        {transform: 'translateX(' + offset + 'px) scale(.78) rotate(' + (6 * direction) + 'deg)', opacity: .14},
        {transform: 'none', opacity: 1}
      ], 480);
    }
    animate(wording, [{transform: 'translateY(9px)', opacity: .12}, {transform: 'none', opacity: 1}], 360);
    wipe(getComputedStyle(screen).getPropertyValue('--card-base').trim());
  }

  function back(restoreFocus) {
    if (!current) return;
    settle();
    const moving = restoreFocus && canAnimate();
    const start = moving ? screen.getBoundingClientRect() : null;
    const target = cards.find(card => card.dataset.card === current);
    current = null;
    detail.hidden = true;
    stage.dataset.view = 'ribbon';
    delete stage.dataset.current;
    picks.inert = false;
    picks.removeAttribute('aria-hidden');
    document.dispatchEvent(new CustomEvent('ribbon:inspect', {detail: false}));
    if (restoreFocus) target.focus({preventScroll: true});
    if (start) travel(target.firstElementChild, start, target.firstElementChild.getBoundingClientRect(), -2);
  }

  // Within the inspection view, replacing the chapter keeps Back a single trip to the cover.
  function switchTo(key) {
    if (key === current) return;
    history.replaceState(history.state, '', '#card/' + key);
    open(key, false);
  }

  rail.addEventListener('click', event => {
    const link = event.target.closest('[data-card]');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    switchTo(link.dataset.card);
  });
  stage.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape' && current) { event.preventDefault(); close.click(); return; }
    const group = current ? nav : cards;
    const anchor = event.target.closest('[data-card]');
    if (!current && !group.includes(anchor)) return;
    const index = current ? chapters.findIndex(chapter => chapter.key === current) : group.indexOf(anchor);
    const last = group.length - 1;
    const to = {ArrowLeft: (index + last) % group.length, ArrowRight: (index + 1) % group.length, Home: 0, End: last}[event.key];
    if (to === undefined) return;
    event.preventDefault();
    if (current) switchTo(group[to].dataset.card);
    const focusTarget = current && !group.includes(anchor) ? title : group[to];
    focusTarget.focus({preventScroll: true});
  });
  screen.addEventListener('pointerdown', event => {
    if (!current || !event.isPrimary || event.button !== 0) return;
    touch = {id: event.pointerId, x: event.clientX, y: event.clientY};
    screen.setPointerCapture(event.pointerId);
  });
  screen.addEventListener('pointercancel', () => { touch = null; });
  screen.addEventListener('pointerup', event => {
    if (!touch || touch.id !== event.pointerId || !current) return;
    const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 38 || Math.abs(dx) <= Math.abs(dy) * 1.35) return;
    const index = chapters.findIndex(item => item.key === current);
    switchTo(chapters[clamp(index + (dx < 0 ? 1 : -1), 0, chapters.length - 1)].key);
  });
  screen.addEventListener('dragstart', event => event.preventDefault());
  document.addEventListener('ribbon:pause', event => { if (event.detail) settle(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) settle(); });
  picks.hidden = false;

  return {
    route(path, returning = false) {
      const key = path.startsWith('card/') ? path.slice(5) : '';
      if (chapterByKey.has(key)) {
        open(key, returning);
        const box = stage.getBoundingClientRect();
        if (box.bottom < 90 || box.top > innerHeight * .68) {
          stage.scrollIntoView({block: 'center', behavior: 'instant'});
        }
        return true;
      }
      back(path === 'cards');
      return path === 'cards';
    },
    suspend: settle
  };
}
