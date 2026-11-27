// Line icons share an optical size and stroke across the map tools and report controls.
const shapes={
  forum:'<path d="M4 4.5h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-5 4v-4H3v-9a1 1 0 0 1 1-1Z"/><path d="M9 18h6l5 3v-4h1V10"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="m16.5 7.5-2.7 6.3-6.3 2.7 2.7-6.3 6.3-2.7Z"/>',
  user:'<circle cx="12" cy="8" r="3.6"/><path d="M4.7 20c.5-3.7 3.3-5.8 7.3-5.8s6.8 2.1 7.3 5.8"/>',
  bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4V4Z"/>',
  camera:'<path d="M4 7.5h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.6"/>',
  focus:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="3.4"/>',
  scan:'<path d="M8 3H4v5m12-5h4v5M4 16v5h4m12-5v5h-4M3 12h18"/>',
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  locate:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  layers:'<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5m-18 5 9 4 9-4"/>',
  paperplane:'<path d="m21 3-6 18-4-8.5L3 9l18-6Zm-10 9.5L21 3"/>',
  'play-circle':'<circle cx="12" cy="12" r="9"/><path d="m10 8 5.5 4-5.5 4V8Z"/>',
  play:'<path d="m7 4 13 8-13 8V4Z"/>',pause:'<path d="M8.5 5v14m7-14v14" stroke-width="3"/>',plus:'<path d="M12 4v16M4 12h16"/>',
  folder:'<path d="M3 7a1.5 1.5 0 0 1 1.5-1.5h5L12 8h7.5a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7Z"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',check:'<path d="m4 12 5 5 11-11"/>',panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M13 4v16"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.4"/><path d="m4 17 5-5 3 3 3-4 6 6"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',road:'<path d="m7 3-4 18M17 3l4 18M12 4v4m0 5v2m0 4v2"/>',
  light:'<path d="M5 21h6m-3 0V7a4 4 0 0 1 4-4h3m-1 6h7l-2-5h-3l-2 5Zm3 4v1m-4-3-1 1m9-1 1 1"/>',
  waste:'<path d="M4 6h16M9 6V4h6v2M6 6l1 14h10l1-14M10 10v6m4-6v6"/>',
  drain:'<path d="M2 8q2 0 3-1t3 0 4 1 4-1 4 0 2 1M2 13q2 0 3-1t3 0 4 1 4-1 4 0 2 1M2 18q2 0 3-1t3 0 4 1 4-1 4 0 2 1"/>',
  chevron:'<path d="m7 10 5 5 5-5"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  edit:'<path d="m14.5 5.5 4 4m-13 5L16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9.5 18.5 4 20l1.5-5.5Z"/>',file:'<path d="M5 3h9l5 5v13H5V3Zm9 0v5h5M8 13h8m-8 4h6"/>',
  share:'<path d="M12 15V3m-4 4 4-4 4 4M6 10H4v11h16V10h-2"/>',search:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
  lock:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',menu:'<path d="M4 8h16M4 16h16"/>'
};
export function icon(name){return '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||'')+'</svg>';}
export function fillIcons(root=document){root.querySelectorAll('i[data-icon]').forEach(el=>{el.outerHTML=icon(el.dataset.icon);});}
