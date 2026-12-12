const strokes = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  film: 'M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10 2 6l18-4 1 4ZM7 5l3 3m3-4 3 3',
  dining: 'M4 3v5a4 4 0 0 0 8 0V3M8 3v18m12 0V3c-3 1-4 5-4 9h4',
  users:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7A4 4 0 1 1 4.5 7a4 4 0 0 1 8 0ZM16 3.5a4 4 0 0 1 0 7.4M18 14a5 5 0 0 1 4 5v2',
  spark:
    'M10 4c1.5 6 2 7 8 8.5-6 1.5-6.5 2-8 8.5-1.5-6.5-2-7-8-8.5C8 11 8.5 10 10 4ZM19 2v6m-3-3h6M19 17v4m-2-2h4',
  moon: 'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14ZM18 2v6m-3-3h6',
  sun: 'M16.5 12A4.5 4.5 0 1 1 7.5 12a4.5 4.5 0 0 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  shield: 'M12 2c3 2 5 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c4 0 6-1 9-3ZM8.5 12l2.5 2.5 5-5',
  unlock: 'M16 10V7a4 4 0 0 0-8 0M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
  lock: 'M8 10V7a4 4 0 0 1 8 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
  sofa: 'M5 10V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M4 18v2m16-2v2M2 12a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v4q0 2-2 2H4q-2 0-2-2Z',
  lamp: 'M12 2v6m-8 8a8 8 0 0 1 16 0H4ZM10 19a2 2 0 0 0 4 0',
  cup: 'M3 9h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 10h2a3 3 0 0 1 0 6h-2M7 3v2m4-3v3m4-2v2',
  tv: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM8 21h8',
  wind: 'M3 8h8a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3',
  music:
    'M9 17V5l12-3v14M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0ZM21 16a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0ZM9 9l12-3',
  bulb: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4',
  tree: 'M12 21v-8m-4 4c-6 0-7-7-3-9a7 7 0 0 1 14 0c4 2 3 9-3 9M9 21h6',
  bell: 'M5 9a7 7 0 0 1 14 0v4l2 4H3l2-4ZM10 20a2 2 0 0 0 4 0',
  bed: 'M3 19V7q0-2 2-2h14q2 0 2 2v12M3 17h18M3 12h18M7 12V9h10v3m-5 0V9',
  drop: 'M12 2c-3 4-8 9-8 13a8 7 0 0 0 16 0c0-4-5-9-8-13ZM8 15q0 3 3 3',
  bot: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 17h6',
  list: 'M9 5h10q2 0 2 2v13q0 2-2 2H5q-2 0-2-2V7q0-2 2-2h3M8 3h8v4H8ZM8 12h8m-8 5h5',
  volume: 'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3ZM17 9l5 6m0-6-5 6',
  full: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  small: 'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hidden: 'M3 3l18 18M9 5q7-2 13 7l-3 3M5 7l-3 5q7 10 15 6M10 10a3 3 0 0 0 4 4',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  fit: 'M2 12h5m10 0h5M12 2v5m0 10v5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z',
  replay: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  next: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  close: 'M5 5l14 14M5 19 19 5',
  grid: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  export: 'M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  layers: 'm2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
  device: 'M2 4h13v12H2ZM6 20h5M18 8h4v12h-4Zm-11 4h3',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.2',
  check: 'm4 12 5 5 11-11',
  arrow: 'M3 12h18m-7-7 7 7-7 7',
  play: 'M7 4.8Q7 3 9 4l12 7q1.6 1 0 2L9 20q-2 1-2-.8Z',
  pause: 'M6 5h4v14H6ZM14 5h4v14h-4Z',
  temp: 'M9 13V5a3 3 0 0 1 6 0v8a5 5 0 1 1-6 0ZM12 9v9',
  curtain: 'M2 4h20M4 5v15h5l-2-8 3-7m10 0v15h-5l2-8-3-7M4 12h3m10 0h3',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6',
  panel: 'M4 4h16v16H4ZM8 9h8m-8 5h4',
};
function icon(key, size = 20) {
  const solid = key === 'play' || key === 'pause';
  return (
    '<svg class="ico" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="' +
    (solid ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="' +
    (solid ? 0 : 1.7) +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    strokes[key] +
    '"/></svg>'
  );
}
const waves = '<span class="waves" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
