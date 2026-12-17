/**
 * Renderer-local colour tokens. Visuals reference tokens rather than raw hex
 * so the orbital-habitat palette stays small and consistent. Text and UI
 * accessibility tokens live with the DOM UI, not here.
 */
export const RENDER_PALETTE = {
  space: '#070c17',
  spaceDeep: '#04070f',

  starWhite: '#f4f7ff',
  starBlue: '#b9d2ff',
  starWarm: '#ffe3b3',

  rockDark: '#1b202a',
  rock: '#262d3a',
  rockMid: '#303948',
  rockLight: '#3e4859',
  rockWarm: '#38312e',

  steelDark: '#36404e',
  steel: '#5f6e80',
  steelLight: '#8d9db0',
  cream: '#e4d9c0',
  creamDim: '#b7ac94',
  hullWhite: '#d5d0c4',

  padBase: '#0f1622',
  pad: '#192333',
  padAlt: '#1e2a3c',
  padLine: '#31445d',
  hazard: '#d09a38',
  hazardDark: '#3a2c17',

  amber: '#ffbe5c',
  amberBright: '#ffe2a6',
  amberDim: '#c3873a',
  orange: '#ff8b3a',
  ember: '#ff6a2c',
  emberBright: '#ffb35a',

  cyan: '#79e2ff',
  cyanBright: '#c9f6ff',
  cyanDim: '#3a9bb8',
  ice: '#a6e6f4',
  icePale: '#e3faff',
  iceDeep: '#2c6d84',
  glass: '#3d8094',

  rust: '#a05733',
  rustDark: '#683a26',
  copper: '#cc8450',
  copperDim: '#875630',
  oreDark: '#47301f',

  green: '#3d9a61',
  greenBright: '#7bd393',
  greenDark: '#255d3c',
  crop: '#5bc27d',

  tradeWhite: '#e7f0fa',
  tradeBlue: '#679fd4',
  tradeBlueDark: '#335b86',
  tradeBlueLight: '#b3d3ee',
  solar: '#24466f',
  solarLight: '#4b7bb5',

  derelictDark: '#13161c',
  derelict: '#20242d',
  derelictMid: '#2d323c',
  derelictLight: '#424752',
  derelictBeacon: '#b9593d',
  derelictBeaconDim: '#6b3428',

  engineCyan: '#a6f3ff',
  engineWarm: '#ffb45c',

  selection: '#9df1ff',
  ghost: '#8feaff',

  routeIce: '#4fa6c2',
  routeOre: '#a86e45',
  routeTrade: '#78a9dc',
  routeDerelict: '#80686a',
} as const;

export type ColorToken = keyof typeof RENDER_PALETTE;
