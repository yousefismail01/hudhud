/**
 * Scene colours. Light mode is a clear day; dark mode is the same garden at night.
 * The palette is deliberately grounded: natural greens, earth and stone, with
 * flowers in white, gold and deep red. `flowers[1]` doubles as the gold accent.
 */
export const GardenPalette = {
  light: {
    sky1: '#A9C9DE', sky2: '#F3F0E2', sun: '#F3C55A', cloud: '#FFFFFF', mountain: '#AEBDCF', snow: '#F8F8F5',
    hill1: '#C7D6B6', hill2: '#A4BF94', hill3: '#7BA573', hill4: '#4B7B52',
    trunk: '#7A5238', wood: '#9A6D49', leaf: '#3A7A54', leafLight: '#5F9C6E', leafDark: '#275C3E',
    water: '#7FB2CF', ripple: '#DCEBF2', sand: '#E3D9B8', stone: '#C4BFB3', stoneLight: '#E2DED4', dome: '#FBF8EF',
    flowers: ['#F8F4E8', '#D6A233', '#A23B3B'], wilt: '#B98740', bird: '#33475B', shade: 'rgba(20,60,40,0.2)', night: false,
  },
  dark: {
    sky1: '#060A1E', sky2: '#1A2944', sun: '#F1EDD2', cloud: '#26334F', mountain: '#151F36', snow: '#31405F',
    hill1: '#1D3B35', hill2: '#18332B', hill3: '#132B23', hill4: '#0B1D17',
    trunk: '#553B2B', wood: '#684831', leaf: '#1E6044', leafLight: '#2D7F5A', leafDark: '#123F2E',
    water: '#234E73', ripple: '#6C9CC0', sand: '#283631', stone: '#3A4046', stoneLight: '#4F575D', dome: '#C4CBDB',
    flowers: ['#D9D6C9', '#D2A23A', '#963A3A'], wilt: '#A07232', bird: '#C9D4E8', shade: 'rgba(0,0,0,0.35)', night: true,
  },
} as const;

export type Palette = (typeof GardenPalette)['light'] | (typeof GardenPalette)['dark'];
