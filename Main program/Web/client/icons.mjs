const paths={
  picture:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM2 17l6-6 5 5 3-3 6 6M16 8a2 2 0 1 0 0 .01',
  music:'M9 17V5l11-2v12M9 9l11-2M9 17a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0M20 15a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0',
  pauseMusic:'M6 4h4v16H6zM14 4h4v16h-4z',
  nextMusic:'M5 5l11 7-11 7zM19 5v14',
  pickArea:'M4 8V4h4m4 0h3m4 0h1v4m0 4v2M8 20H4v-4m0-4v-1m6-1 11 5-5 1.5L14 22z',
  boxSelect:'M3 8V4h4m4 0h2m4 0h4v4m0 3v2m0 3v4h-4m-4 0h-2m-4 0H3v-4m0-3v-2',
  lasso:'M9 17C5 16 2 13 3 9 4 4 12 2 17 5c6 3 6 10-1 12l-3 .5M9 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 1q2 4 7 3',
  undo:'M9 5 3 11l6 6M4 11h10q7 0 7 8',
  signals:'M10.5 4c0 4-2.5 7-7.5 8 5 1 7.5 4 7.5 8 0-4 2.5-7 7.5-8-5-1-7.5-4-7.5-8ZM18 2v5m-2.5-2.5h5M19 17v4m-2-2h4',
  pan:'M6 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v8q0 6-5 6h-2q-3 0-5-3l-4-6q-.7-2 1.4-2L6 12Z',
  shuffle:'M3 6h2q4 0 7 6t7 6h2m-3-3 3 3-3 3M3 18h2q3 0 5-3m4-6q2-3 5-3h2m-3-3 3 3-3 3',
  plane:'m12 5 10 7-10 7-10-7zM7 9l10 6M7 15l10-6',
  sphere:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 2c-6 4-6 16 0 20 6-4 6-16 0-20M2 12h20',
  universe:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M5 12C-6 22 7 20 17 12S20 4 17 5M20 2v4m-2-2h4',
  settings:'M10 2h4l.6 2.8 2.1 1.3 2.8-.9 2 3.6-2.1 1.9v2.6l2.1 1.9-2 3.6-2.8-.9-2.1 1.3L14 22h-4l-.6-2.8-2.1-1.3-2.8.9-2-3.6 2.1-1.9v-2.6L2.5 8.8l2-3.6 2.8.9 2.1-1.3ZM15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0',
  tag:'M3 3h9l9 9-9 9-9-9ZM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  type:'M3 19 9 5l6 14M5.5 14h7M21 19v-7a3 3 0 0 0-5 0M21 15c-8-2-6 7 0 3',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  stats:'M4 20V9m5 11V4m6 16v-7m5 7V6',
  legend:'M3 6h3M3 12h3M3 18h3M10 6h11M10 12h11M10 18h11',
  import:'M4 15v5h16v-5M12 16V3M7 8l5-5 5 5',
  export:'M4 15v5h16v-5M12 3v13M7 11l5 5 5-5',
  fold:'M5 4l7 6 7-6M5 20l7-6 7 6',
  folderPlus:'M2 6q0-2 2-2h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM12 10v7m-3.5-3.5h7',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  add:'M12 5v14M5 12h14',minus:'M5 12h14',close:'M6 6l12 12M6 18L18 6',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  sidebar:'M4 4h16q1 0 1 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 1-2ZM9 4v16',
  left:'m14 6-6 6 6 6',right:'m10 6 6 6-6 6',down:'m6 9 6 6 6-6',
  graph:'M9 6a3 3 0 1 1 6 0 3 3 0 1 1-6 0M2 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0M16 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0M6 15l4-6m4 0 4 6M8 18h8',
  star:'m12 3 2.9 5.8 6.3 1-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.3-1Z',
  review:'M4 5h16l2 10v4q0 1-1 1H3q-1 0-1-1v-4ZM2.5 14H8l2 3h4l2-3h5.5M9 9l2 2 4-4',
  file:'M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6m-6 4h5',
  folder:'M2 6q0-2 2-2h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2Z',
  book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  layers:'m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5m-20 4 10 5 10-5',
  filter:'M3 7h3m4 0h11M3 17h11m4 0h3M6 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M14 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  fit:'M9 3H4q-1 0-1 1v5m12-6h5q1 0 1 1v5M3 15v5q0 1 1 1h5m12-6v5q0 1-1 1h-5',
  focus:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 2v4m0 12v4M2 12h4m12 0h4M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  edit:'m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  link:'M10 14l4-4m-4-2 4-4a4.24 4.24 0 0 1 6 6l-4 4m-2 2-4 4a4.24 4.24 0 1 1-6-6l4-4',
  expand:'M14 4h6v6M4 14v6h6M20 4l-7 7m-2 2-7 7',
  shrink:'M4 10h6V4m4 16v-6h6M4 4l6 6m4 4 6 6',
  history:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v6l4 2',
  arrow:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6-6-6 6 6 6',
  check:'m4 12 5 5L20 6',newtab:'M12 5H4v15h15v-8M14 3h7v7m0-7L10 14',
  rotate:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.3',
  route:'M2 17a3 3 0 1 1 6 0 3 3 0 1 1-6 0M16 7a3 3 0 1 1 6 0 3 3 0 1 1-6 0M8 17h10c3 0 3-5 0-5H6C2 12 2 7 6 7h10',
  library:'M4 4v16M9 4v16M14 5l5 14',
  copy:'M8 8h12v13H8ZM4 16V3h11',
  more:'M5 12h.2M12 12h.2M19 12h.2',
  code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18'
};
export function icon(name,size=18) {
    return `<svg width="${size}" height="${size}" class="icon i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3.6:1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
export function esc(value='') {
    return String(value).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
}
export function btn(name,title,action=name,extra='',label='',hint=true) {
    return `<button type="button" data-action="${action}" ${hint?'title="'+esc(title)+'"':''} aria-label="${esc(title)}" ${extra}>${icon(name)}${label}</button>`;
}
export const colors=['#a78df0','#62bde1','#f1aa68','#45c8a0','#ed87af','#b9ca67','#6c9bea'];
export const kind=n=>n?.facets?.kind?.[0]??'Note';
export const secondary=n=>n?.facets?.secondaryFields??[];
export const field=n=>n?.facets?.field?.[0]??'Unfiled';
