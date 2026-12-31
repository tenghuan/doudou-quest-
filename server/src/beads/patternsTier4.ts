import { drawGrid, type PixelGrid } from './pixelGridBuilder';
import type { RawTierPattern } from './patternsTier1';

function drawTier4(draw: (g: PixelGrid) => void, backdropKey = 'Z'): string[] {
  return drawGrid(50, 50, (g) => {
    // Framed collectible medallion (~1280 cells) for flagship 50x50 masterpieces
    g.fillCircle(24.5, 24.5, 20.2, backdropKey);
    draw(g);
  });
}

const FRAME_SKY = { hex: '#E3F1FB', label: '晴空底色' };
const FRAME_NIGHT = { hex: '#4B5A87', label: '星夜底色' };
const FRAME_BLUSH = { hex: '#FBE8EF', label: '樱雾底色' };
const FRAME_CREAM = { hex: '#F8F0E3', label: '暖米底色' };
const FRAME_SEA = { hex: '#CFEAF7', label: '深海浅蓝' };

export const NEW_TIER4_PATTERNS: RawTierPattern[] = [
  {
    id: 't4-starlight-castle',
    title: '梦幻星光城堡',
    palette: {
      Z: FRAME_NIGHT,
      W: { hex: '#FFFBF5', label: '大理石白' },
      P: { hex: '#F4A6C0', label: '塔尖粉' },
      V: { hex: '#B49AE6', label: '梦幻紫' },
      B: { hex: '#7FBCEB', label: '穹顶蓝' },
      Y: { hex: '#FAD86E', label: '星光金' },
      C: { hex: '#C68E5E', label: '拱门棕' },
      G: { hex: '#86C494', label: '花园绿' },
    },
    rows: drawTier4((g) => {
      g.fillRect(11, 23, 28, 17, 'W');
      g.fillRect(9, 18, 6, 22, 'W');
      g.fillRect(35, 18, 6, 22, 'W');
      g.fillRect(20, 12, 10, 28, 'W');
      g.fillTriangle(8, 18, 12, 10, 16, 18, 'P');
      g.fillTriangle(34, 18, 38, 10, 42, 18, 'P');
      g.fillTriangle(18, 12, 25, 4, 32, 12, 'V');
      g.fillRoundedRect(21, 30, 8, 10, 3, 'C');
      g.fillCircle(25, 20, 2.8, 'B');
      g.fillRect(14, 27, 4, 5, 'Y').fillRect(32, 27, 4, 5, 'Y');
      g.fillRect(10, 22, 3, 4, 'B').fillRect(37, 22, 3, 4, 'B');
      g.fillRect(11, 40, 28, 3, 'G');
      g.fillStar(13, 8, 2.6, 1.1, 5, 'Y');
      g.fillStar(37, 8, 2.6, 1.1, 5, 'Y');
    }),
  },
  {
    id: 't4-koi-waves',
    title: '锦鲤跃浪图',
    palette: {
      Z: FRAME_SEA,
      R: { hex: '#EF6D63', label: '锦鲤红' },
      O: { hex: '#F6A55C', label: '鎏金橘' },
      W: { hex: '#FFFDF8', label: '浪花白' },
      B: { hex: '#6BAEE0', label: '碧波蓝' },
      D: { hex: '#3E79B0', label: '深海蓝' },
      K: { hex: '#343A46', label: '墨点黑' },
    },
    rows: drawTier4((g) => {
      g.fillEllipse(25, 37, 17, 6, 'D');
      g.fillEllipse(25, 35, 16, 4.5, 'B');
      g.fillCircle(14, 33, 3.6, 'W');
      g.fillCircle(25, 32, 3.8, 'W');
      g.fillCircle(36, 33, 3.6, 'W');
      g.fillEllipse(24, 21, 12.5, 7.6, 'W');
      g.fillEllipse(21, 19, 7.8, 5.6, 'R');
      g.fillEllipse(28, 23, 5.6, 4.0, 'O');
      g.fillTriangle(34, 21, 43, 12, 41, 22, 'R');
      g.fillTriangle(34, 21, 43, 30, 40, 21, 'O');
      g.fillTriangle(20, 13, 27, 7, 29, 14, 'O');
      g.fillCircle(15, 19, 1.5, 'K');
      g.set(18, 23, 'K').set(26, 17, 'K');
    }),
  },
  {
    id: 't4-astro-cat',
    title: '宇航员小猫',
    palette: {
      Z: FRAME_NIGHT,
      W: { hex: '#FFFDF9', label: '宇航服白' },
      B: { hex: '#7DC3EE', label: '面罩蓝' },
      L: { hex: '#D4EFFD', label: '面罩反光' },
      O: { hex: '#F3A05C', label: '橘猫毛' },
      P: { hex: '#F59BB8', label: '星际粉' },
      Y: { hex: '#FAD970', label: '星光黄' },
      K: { hex: '#3B3942', label: '猫眼黑' },
    },
    rows: drawTier4((g) => {
      g.fillCircle(25, 20, 12.5, 'W');
      g.fillCircle(25, 20, 9.5, 'B');
      g.fillEllipse(25, 21, 7.0, 5.8, 'O');
      g.fillTriangle(19, 17, 20, 12, 23, 16, 'O');
      g.fillTriangle(31, 17, 30, 12, 27, 16, 'O');
      g.fillCircle(22, 20, 1.3, 'K').fillCircle(28, 20, 1.3, 'K');
      g.fillCircle(25, 22, 1.1, 'P');
      g.fillCircle(19, 14, 2.0, 'L');
      g.fillRoundedRect(16, 31, 18, 11, 5, 'W');
      g.fillRect(21, 35, 8, 4, 'P');
      g.fillCircle(12, 13, 3.0, 'P');
      g.fillStar(38, 12, 3.0, 1.3, 5, 'Y');
      g.fillStar(12, 34, 2.4, 1.1, 5, 'Y');
    }),
  },
  {
    id: 't4-sunflower-bouquet',
    title: '向日葵花束',
    palette: {
      Z: FRAME_CREAM,
      Y: { hex: '#FAD75A', label: '向日葵黄' },
      O: { hex: '#EB9D3E', label: '暖橙瓣' },
      B: { hex: '#76503B', label: '花盘棕' },
      G: { hex: '#6FB480', label: '花叶绿' },
      P: { hex: '#F5B5C6', label: '包装纸粉' },
      R: { hex: '#E47694', label: '丝带红' },
    },
    rows: drawTier4((g) => {
      g.fillTriangle(12, 24, 38, 24, 25, 43, 'P');
      g.fillEllipse(15, 24, 5.8, 3.8, 'G');
      g.fillEllipse(35, 24, 5.8, 3.8, 'G');
      g.fillStar(17, 17, 7.6, 4.8, 10, 'Y');
      g.fillCircle(17, 17, 3.8, 'B');
      g.fillStar(33, 17, 7.6, 4.8, 10, 'O');
      g.fillCircle(33, 17, 3.8, 'B');
      g.fillStar(25, 12, 8.0, 5.2, 10, 'Y');
      g.fillCircle(25, 12, 4.0, 'B');
      g.fillRoundedRect(21, 32, 8, 4, 1.5, 'R');
      g.drawLine(23, 36, 20, 42, 'R', 1.2);
      g.drawLine(27, 36, 30, 42, 'R', 1.2);
    }),
  },
  {
    id: 't4-sakura-bridge',
    title: '樱花神社桥',
    palette: {
      Z: FRAME_BLUSH,
      R: { hex: '#E4666E', label: '朱红桥' },
      P: { hex: '#F6B2C6', label: '樱花粉' },
      W: { hex: '#FFF7F9', label: '花瓣白' },
      B: { hex: '#86C3EB', label: '溪水蓝' },
      D: { hex: '#5493C4', label: '深水蓝' },
      C: { hex: '#8E6448', label: '树干棕' },
    },
    rows: drawTier4((g) => {
      g.fillRect(10, 34, 30, 8, 'B');
      g.fillRect(12, 39, 26, 3, 'D');
      g.fillEllipse(25, 34, 16, 8, 'R');
      g.fillEllipse(25, 37, 12, 6, 'B');
      g.fillRect(10, 25, 30, 3, 'R');
      g.fillRect(12, 25, 3, 9, 'R').fillRect(35, 25, 3, 9, 'R');
      g.fillRect(23, 25, 4, 7, 'R');
      g.drawLine(11, 25, 15, 11, 'C', 1.6);
      g.fillCircle(16, 12, 6.8, 'P');
      g.fillCircle(24, 10, 6.2, 'P');
      g.fillCircle(32, 13, 6.0, 'P');
      g.fillCircle(19, 15, 2.8, 'W');
      g.fillCircle(29, 11, 2.5, 'W');
    }),
  },
  {
    id: 't4-coral-whale',
    title: '海底珊瑚鲸梦',
    palette: {
      Z: FRAME_SEA,
      B: { hex: '#639FD4', label: '大鲸蓝' },
      D: { hex: '#3E6FA2', label: '深海蓝' },
      W: { hex: '#F9F6EE', label: '鲸腹白' },
      P: { hex: '#F48CA4', label: '珊瑚粉' },
      O: { hex: '#F6AF6B', label: '海星橘' },
      G: { hex: '#68B496', label: '海草绿' },
    },
    rows: drawTier4((g) => {
      g.fillEllipse(22, 20, 14.5, 9.0, 'B');
      g.fillEllipse(20, 24, 11.8, 4.3, 'W');
      g.fillTriangle(34, 20, 43, 12, 41, 22, 'D');
      g.fillTriangle(34, 21, 43, 30, 39, 21, 'D');
      g.fillCircle(13, 19, 1.4, 'D');
      g.fillCircle(14, 11, 2.0, 'W').fillCircle(18, 8, 1.6, 'W');
      g.fillRect(11, 38, 28, 4, 'O');
      g.drawLine(14, 38, 12, 29, 'P', 1.6);
      g.drawLine(14, 34, 18, 30, 'P', 1.4);
      g.drawLine(34, 38, 36, 29, 'G', 1.6);
      g.drawLine(29, 38, 28, 31, 'G', 1.4);
      g.fillStar(23, 37, 3.4, 1.6, 5, 'P');
    }),
  },
  {
    id: 't4-magic-treehouse',
    title: '魔法森林树屋',
    palette: {
      Z: FRAME_SKY,
      C: { hex: '#A9754F', label: '树干棕' },
      G: { hex: '#6BB47F', label: '树冠绿' },
      L: { hex: '#A4DAAC', label: '嫩叶绿' },
      W: { hex: '#FFF8EA', label: '木屋米白' },
      R: { hex: '#E47284', label: '屋顶红' },
      Y: { hex: '#FAD96E', label: '暖灯黄' },
    },
    rows: drawTier4((g) => {
      g.fillRoundedRect(19, 24, 12, 18, 3, 'C');
      g.fillCircle(16, 18, 9.5, 'G');
      g.fillCircle(34, 18, 9.5, 'G');
      g.fillCircle(25, 13, 10.2, 'G');
      g.fillCircle(20, 12, 4.0, 'L').fillCircle(30, 15, 3.8, 'L');
      g.fillRoundedRect(18, 17, 14, 10, 1.5, 'W');
      g.fillTriangle(16, 17, 25, 10, 34, 17, 'R');
      g.fillCircle(25, 22, 2.5, 'Y');
      g.fillRoundedRect(22, 34, 6, 8, 2, 'Y');
      g.fillRect(12, 41, 26, 3, 'L');
    }),
  },
  {
    id: 't4-unicorn-garden',
    title: '彩虹独角兽花园',
    palette: {
      Z: FRAME_SKY,
      R: { hex: '#F394A4', label: '彩虹粉' },
      Y: { hex: '#FAD972', label: '彩虹黄' },
      M: { hex: '#8ED6B4', label: '彩虹绿' },
      B: { hex: '#86C7EE', label: '彩虹蓝' },
      W: { hex: '#FFFDF8', label: '云朵白' },
      V: { hex: '#C0A4EC', label: '紫罗兰' },
    },
    rows: drawTier4((g) => {
      g.fillRing(25, 30, 18, 15, 'R');
      g.fillRing(25, 30, 15, 12, 'Y');
      g.fillRing(25, 30, 12, 9, 'M');
      g.fillRing(25, 30, 9, 6, 'B');
      g.fillRect(7, 30, 36, 12, 'Z');
      g.fillCircle(14, 32, 5.5, 'W');
      g.fillCircle(20, 33, 5.0, 'W');
      g.fillCircle(36, 32, 5.5, 'W');
      g.fillCircle(30, 33, 5.0, 'W');
      g.fillCircle(25, 34, 5.5, 'W');
      g.fillStar(25, 23, 4.0, 1.8, 5, 'Y');
      g.fillCircle(14, 14, 2.4, 'V').fillCircle(36, 14, 2.4, 'V');
    }),
  },
  {
    id: 't4-moon-phoenix',
    title: '月夜凤凰展翅',
    palette: {
      Z: FRAME_NIGHT,
      R: { hex: '#EC6A74', label: '朱雀红' },
      O: { hex: '#F5A552', label: '流火橘' },
      Y: { hex: '#FBE074', label: '金羽黄' },
      V: { hex: '#7A67B0', label: '夜幕紫' },
      W: { hex: '#FFFDF5', label: '月华白' },
    },
    rows: drawTier4((g) => {
      g.fillCircle(25, 17, 9.8, 'Y');
      g.fillCircle(25, 17, 7.6, 'W');
      g.fillTriangle(25, 23, 8, 13, 13, 29, 'R');
      g.fillTriangle(25, 23, 42, 13, 37, 29, 'R');
      g.fillTriangle(25, 24, 11, 17, 16, 28, 'O');
      g.fillTriangle(25, 24, 39, 17, 34, 28, 'O');
      g.fillEllipse(25, 26, 4.5, 6.8, 'R');
      g.fillCircle(25, 17, 3.2, 'O');
      g.fillTriangle(23, 32, 27, 32, 25, 43, 'O');
      g.fillTriangle(21, 31, 24, 33, 18, 41, 'Y');
      g.fillTriangle(29, 31, 26, 33, 32, 41, 'Y');
      g.fillStar(13, 36, 2.4, 1.1, 5, 'Y');
      g.fillStar(37, 36, 2.4, 1.1, 5, 'Y');
    }),
  },
  {
    id: 't4-aurora-cabin',
    title: '雪境极光小屋',
    palette: {
      Z: FRAME_NIGHT,
      M: { hex: '#78D8B8', label: '极光绿' },
      V: { hex: '#A992E6', label: '极光紫' },
      W: { hex: '#FFFDF9', label: '雪地白' },
      C: { hex: '#B98256', label: '木屋棕' },
      R: { hex: '#DE6E7A', label: '屋顶红' },
      Y: { hex: '#FBE074', label: '暖窗黄' },
      G: { hex: '#5BA078', label: '松树绿' },
    },
    rows: drawTier4((g) => {
      g.drawLine(10, 15, 24, 9, 'M', 2.8);
      g.drawLine(24, 9, 39, 14, 'V', 2.8);
      g.fillRoundedRect(15, 25, 20, 14, 1.5, 'C');
      g.fillTriangle(12, 25, 25, 15, 38, 25, 'R');
      g.fillTriangle(15, 25, 25, 17, 35, 25, 'W');
      g.fillRect(19, 29, 4, 4, 'Y').fillRect(27, 29, 4, 4, 'Y');
      g.fillRect(23, 33, 4, 6, 'R');
      g.fillTriangle(11, 26, 7, 38, 15, 38, 'G');
      g.fillTriangle(39, 26, 35, 38, 43, 38, 'G');
      g.fillEllipse(25, 40, 17, 3.8, 'W');
    }),
  },
];
