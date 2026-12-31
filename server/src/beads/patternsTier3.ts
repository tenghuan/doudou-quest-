import { drawGrid, type PixelGrid } from './pixelGridBuilder';
import type { RawTierPattern } from './patternsTier1';

function drawTier3(draw: (g: PixelGrid) => void, backdropKey = 'Z'): string[] {
  return drawGrid(30, 30, (g) => {
    // Soft pastel circular coaster backdrop (~415 cells) so floating elements connect cleanly like real Perler art
    g.fillCircle(14.5, 14.5, 11.4, backdropKey);
    draw(g);
  });
}

const BACKDROP_CREAM = { hex: '#F9F2E7', label: '底板奶白' };
const BACKDROP_SKY = { hex: '#E5F2FB', label: '晴空浅蓝' };
const BACKDROP_NIGHT = { hex: '#596894', label: '星夜蓝灰' };
const BACKDROP_BLUSH = { hex: '#FCEAF0', label: '樱雾浅粉' };
const BACKDROP_MINT = { hex: '#E6F5EC', label: '薄荷浅绿' };

export const NEW_TIER3_PATTERNS: RawTierPattern[] = [
  {
    id: 't3-magic-owl',
    title: '魔法猫头鹰',
    palette: {
      Z: BACKDROP_NIGHT,
      V: { hex: '#9D86C9', label: '魔法紫' },
      L: { hex: '#D3C5ED', label: '浅薰衣草' },
      W: { hex: '#FFFBF3', label: '羽绒白' },
      Y: { hex: '#F9D76B', label: '星光金' },
      K: { hex: '#3D3542', label: '夜空黑' },
      O: { hex: '#F09D51', label: '小喙橘' },
    },
    rows: drawTier3((g) => {
      g.fillTriangle(7, 10, 14.5, 3, 22, 10, 'V');
      g.fillRect(6, 9, 18, 2, 'Y');
      g.fillEllipse(14.5, 17, 8.8, 8.2, 'V');
      g.fillEllipse(14.5, 20, 5.8, 4.8, 'L');
      g.fillCircle(10.8, 14.5, 3.0, 'W');
      g.fillCircle(18.2, 14.5, 3.0, 'W');
      g.fillCircle(10.8, 14.5, 1.4, 'K');
      g.fillCircle(18.2, 14.5, 1.4, 'K');
      g.fillTriangle(13, 17, 16, 17, 14.5, 19.5, 'O');
      g.fillRect(10, 24, 3, 2, 'O').fillRect(17, 24, 3, 2, 'O');
      g.fillStar(23, 6, 2.3, 1.0, 5, 'Y');
    }),
  },
  {
    id: 't3-dream-unicorn',
    title: '星梦独角兽',
    palette: {
      Z: BACKDROP_BLUSH,
      W: { hex: '#FFFBF7', label: '云朵白' },
      P: { hex: '#F6A4C2', label: '鬃毛粉' },
      V: { hex: '#C2A8EC', label: '梦幻紫' },
      B: { hex: '#88CAF0', label: '星河蓝' },
      Y: { hex: '#FAD972', label: '独角金' },
      K: { hex: '#433B46', label: '星眸黑' },
    },
    rows: drawTier3((g) => {
      g.fillTriangle(13, 9, 15, 2, 17, 9, 'Y');
      g.fillEllipse(15, 15, 8.2, 6.5, 'W');
      g.fillEllipse(10, 17, 4.5, 3.8, 'W');
      g.fillRoundedRect(13, 19, 9, 7, 3, 'W');
      g.fillCircle(20, 11, 3.2, 'P');
      g.fillCircle(22, 15, 3.1, 'V');
      g.fillCircle(21.5, 19, 2.9, 'B');
      g.fillCircle(12, 14, 1.4, 'K');
      g.set(11, 13, 'W');
      g.fillCircle(9, 18, 1.2, 'P');
      g.fillStar(6, 8, 2.2, 1.0, 5, 'Y');
    }),
  },
  {
    id: 't3-berry-sundae',
    title: '草莓冰淇淋圣代',
    palette: {
      Z: BACKDROP_CREAM,
      P: { hex: '#F6A3B9', label: '草莓粉' },
      W: { hex: '#FFF9F0', label: '香草白' },
      R: { hex: '#E85F78', label: '鲜草莓红' },
      G: { hex: '#7BC08C', label: '薄荷叶' },
      C: { hex: '#DFA974', label: '脆筒棕' },
      B: { hex: '#A5D3EE', label: '玻璃杯蓝' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(14.5, 6, 2.8, 'R');
      g.fillEllipse(17.5, 4.5, 2.2, 1.2, 'G');
      g.fillCircle(11, 11, 4.5, 'P');
      g.fillCircle(18, 11, 4.5, 'W');
      g.fillCircle(14.5, 9.5, 4.8, 'P');
      g.fillTriangle(7, 14, 22, 14, 14.5, 25, 'B');
      g.fillTriangle(9, 15, 20, 15, 14.5, 23, 'W');
      g.fillRect(10, 25, 9, 2, 'B');
      g.drawLine(19, 8, 24, 3, 'C', 1);
    }),
  },
  {
    id: 't3-sakura-teacup',
    title: '樱花下午茶',
    palette: {
      Z: BACKDROP_BLUSH,
      P: { hex: '#F5B0C4', label: '樱花粉' },
      R: { hex: '#E27A9A', label: '深樱粉' },
      W: { hex: '#FFFBF5', label: '骨瓷白' },
      G: { hex: '#90C49B', label: '抹茶绿' },
      Y: { hex: '#F7D87C', label: '金边黄' },
    },
    rows: drawTier3((g) => {
      g.fillRoundedRect(6, 11, 15, 11, 4, 'W');
      g.fillRing(21.5, 16, 3.8, 1.8, 'W');
      g.fillEllipse(13.5, 12, 6.2, 2.2, 'G');
      g.fillEllipse(14, 23.5, 10.5, 2.2, 'P');
      g.fillRect(6, 14, 15, 2, 'Y');
      g.fillCircle(13.5, 18, 2.2, 'P');
      g.set(13.5, 18, 'R');
      g.fillCircle(10, 6, 1.8, 'P');
      g.fillCircle(15, 4.5, 2.0, 'R');
      g.fillCircle(19, 7, 1.6, 'P');
    }),
  },
  {
    id: 't3-ocean-dolphin',
    title: '跃浪小海豚',
    palette: {
      Z: BACKDROP_SKY,
      B: { hex: '#6CB8E6', label: '海豚蓝' },
      L: { hex: '#BEE6FA', label: '肚皮浅蓝' },
      D: { hex: '#4384B8', label: '深海蓝' },
      W: { hex: '#FFFFFF', label: '浪花白' },
      K: { hex: '#344154', label: '海豚眼' },
    },
    rows: drawTier3((g) => {
      g.fillEllipse(15, 14, 9.5, 5.8, 'B');
      g.fillEllipse(16, 16, 6.5, 3.2, 'L');
      g.fillTriangle(13, 8, 17, 4, 18, 10, 'D');
      g.fillTriangle(22, 15, 27, 11, 26, 17, 'D');
      g.fillTriangle(22, 16, 27, 21, 25, 16, 'D');
      g.fillEllipse(6.5, 14.5, 3.2, 1.6, 'B');
      g.fillCircle(9.5, 13, 1.0, 'K');
      g.fillEllipse(14.5, 22.5, 10.5, 3.0, 'D');
      g.fillCircle(8, 21, 1.8, 'W');
      g.fillCircle(14.5, 20.5, 2.0, 'W');
      g.fillCircle(21, 21, 1.8, 'W');
    }),
  },
  {
    id: 't3-moon-fairy',
    title: '月光星河猫',
    palette: {
      Z: BACKDROP_NIGHT,
      Y: { hex: '#F9DE7E', label: '新月黄' },
      O: { hex: '#EAB854', label: '琥珀金' },
      W: { hex: '#FFFBF4', label: '白猫绒' },
      P: { hex: '#F5A5BB', label: '耳内粉' },
      B: { hex: '#88B4E3', label: '星夜蓝' },
      K: { hex: '#433C46', label: '猫眼黑' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(14.5, 15, 10.2, 'Y');
      g.fillCircle(18.5, 12.5, 8.2, 'Z');
      g.fillCircle(15.5, 17.5, 5.2, 'W');
      g.fillTriangle(11, 14, 12, 9.5, 15, 13, 'W');
      g.fillTriangle(16, 13, 19, 9.5, 20, 14, 'W');
      g.set(12.5, 11.5, 'P').set(18.5, 11.5, 'P');
      g.set(13.5, 16.5, 'K').set(17.5, 16.5, 'K').set(15.5, 18, 'P');
      g.fillStar(22, 8, 2.4, 1.0, 5, 'O');
      g.fillStar(8, 7, 1.8, 0.8, 5, 'B');
    }),
  },
  {
    id: 't3-forest-deer',
    title: '森林小梅花鹿',
    palette: {
      Z: BACKDROP_MINT,
      C: { hex: '#D49A6A', label: '小鹿棕' },
      D: { hex: '#8E6244', label: '鹿角深棕' },
      W: { hex: '#FFF7EC', label: '梅花斑白' },
      G: { hex: '#7DB889', label: '草地绿' },
      K: { hex: '#3F3430', label: '鹿眼黑' },
      P: { hex: '#F3A7B5', label: '腮红粉' },
    },
    rows: drawTier3((g) => {
      g.drawLine(11, 9, 8, 4, 'D', 0.8);
      g.drawLine(9, 6, 12, 5, 'D', 0.6);
      g.drawLine(18, 9, 21, 4, 'D', 0.8);
      g.drawLine(20, 6, 17, 5, 'D', 0.6);
      g.fillEllipse(14.5, 14, 6.8, 5.5, 'C');
      g.fillEllipse(14.5, 21, 7.2, 4.8, 'C');
      g.fillEllipse(14.5, 16.2, 2.5, 1.8, 'W');
      g.set(11.5, 13.5, 'K').set(17.5, 13.5, 'K').set(14.5, 15.5, 'K');
      g.set(10, 15, 'P').set(19, 15, 'P');
      g.fillCircle(11, 20.5, 1.1, 'W').fillCircle(18, 20.5, 1.1, 'W').fillCircle(14.5, 22.5, 1.1, 'W');
      g.fillRect(7, 24, 16, 2, 'G');
    }),
  },
  {
    id: 't3-crystal-globe',
    title: '雪花水晶球',
    palette: {
      B: { hex: '#90C9EC', label: '玻璃蓝' },
      L: { hex: '#D8F1FD', label: '冰晶浅蓝' },
      W: { hex: '#FFFFFF', label: '雪花白' },
      G: { hex: '#63A87A', label: '圣诞树绿' },
      C: { hex: '#B98358', label: '木底座棕' },
      Y: { hex: '#F9D86E', label: '树顶星黄' },
    },
    rows: drawGrid(30, 30, (g) => {
      g.fillCircle(14.5, 13, 10.5, 'B');
      g.fillCircle(14.5, 13, 9.2, 'L');
      g.fillTriangle(14.5, 6, 9, 17, 20, 17, 'G');
      g.fillStar(14.5, 6, 2.1, 0.9, 5, 'Y');
      g.fillEllipse(14.5, 19, 7.5, 2.5, 'W');
      g.fillRoundedRect(7, 22, 15, 5, 1.5, 'C');
      g.set(9, 9, 'W').set(20, 10, 'W').set(8, 14, 'W').set(21, 15, 'W');
    }),
  },
  {
    id: 't3-whale-island',
    title: '鲸鱼浮空岛',
    palette: {
      Z: BACKDROP_SKY,
      B: { hex: '#6FA1CE', label: '海鲸蓝' },
      D: { hex: '#4B74A0', label: '深鲸蓝' },
      W: { hex: '#F9F6EE', label: '肚皮白' },
      G: { hex: '#7DC08B', label: '岛草绿' },
      P: { hex: '#F5A5BB', label: '樱花树粉' },
      C: { hex: '#9E7352', label: '树干棕' },
    },
    rows: drawTier3((g) => {
      g.fillEllipse(14, 19, 10.0, 5.8, 'B');
      g.fillEllipse(13, 21, 7.8, 2.8, 'W');
      g.fillTriangle(23, 19, 27, 14, 26, 21, 'D');
      g.fillEllipse(13.5, 13, 7.0, 2.4, 'G');
      g.fillRect(13, 8, 2, 5, 'C');
      g.fillCircle(14, 6.5, 3.6, 'P');
      g.fillCircle(11, 8, 2.4, 'P');
      g.fillCircle(17, 8, 2.4, 'P');
      g.set(8, 19, 'D');
    }),
  },
  {
    id: 't3-spell-book',
    title: '星光魔法书',
    palette: {
      V: { hex: '#886BB8', label: '书皮深紫' },
      L: { hex: '#C6B1EC', label: '魔法浅紫' },
      W: { hex: '#FFF9ED', label: '羊皮纸白' },
      Y: { hex: '#F9D66B', label: '金箔星黄' },
      R: { hex: '#E8738E', label: '书签红' },
    },
    rows: drawGrid(30, 30, (g) => {
      g.fillRoundedRect(5, 6, 20, 19, 2, 'V');
      g.fillRoundedRect(7, 8, 16, 15, 1.5, 'L');
      g.fillRect(5, 22, 20, 3, 'W');
      g.fillRect(5, 6, 3, 19, 'V');
      g.fillStar(15.5, 15, 5.2, 2.2, 5, 'Y');
      g.fillRect(18, 23, 3, 5, 'R');
    }),
  },
  {
    id: 't3-paper-crane',
    title: '许愿千纸鹤',
    palette: {
      Z: BACKDROP_SKY,
      P: { hex: '#F6A5BC', label: '和纸粉' },
      R: { hex: '#E37496', label: '折影玫红' },
      W: { hex: '#FFF7FA', label: '高光白' },
      Y: { hex: '#F9DD82', label: '星点金' },
    },
    rows: drawTier3((g) => {
      g.fillTriangle(14, 14, 4, 7, 11, 20, 'P');
      g.fillTriangle(15, 14, 25, 7, 18, 20, 'P');
      g.fillTriangle(10, 16, 19, 16, 14.5, 24, 'R');
      g.drawLine(10, 17, 6, 12, 'R', 1.2);
      g.fillTriangle(6, 12, 3, 13, 7, 10, 'R');
      g.drawLine(19, 17, 24, 12, 'R', 1.1);
      g.fillTriangle(14, 14, 7, 9, 12, 17, 'W');
      g.fillStar(14.5, 6, 2.2, 1.0, 5, 'Y');
    }),
  },
  {
    id: 't3-cherry-fox',
    title: '樱花九尾狐',
    palette: {
      Z: BACKDROP_BLUSH,
      W: { hex: '#FFF9F4', label: '白狐毛' },
      P: { hex: '#F5A5BC', label: '樱尾粉' },
      R: { hex: '#E57494', label: '绯红印' },
      K: { hex: '#43383E', label: '狐眼黑' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(8, 19, 4.5, 'P');
      g.fillCircle(21, 19, 4.5, 'P');
      g.fillCircle(6, 14, 3.8, 'W');
      g.fillCircle(23, 14, 3.8, 'W');
      g.fillTriangle(10, 11, 11, 4, 14, 10, 'W');
      g.fillTriangle(19, 11, 18, 4, 15, 10, 'W');
      g.set(11.5, 7, 'R').set(17.5, 7, 'R');
      g.fillEllipse(14.5, 14.5, 6.2, 5.2, 'W');
      g.fillEllipse(14.5, 22, 5.2, 4.5, 'W');
      g.set(12, 14, 'K').set(17, 14, 'K').set(14.5, 16, 'R');
    }),
  },
  {
    id: 't3-rainbow-cake',
    title: '彩虹双层蛋糕',
    palette: {
      Z: BACKDROP_CREAM,
      W: { hex: '#FFFBF3', label: '奶油白' },
      P: { hex: '#F5A3B8', label: '草莓层' },
      Y: { hex: '#F9DE80', label: '柠檬层' },
      M: { hex: '#94D7BA', label: '薄荷层' },
      B: { hex: '#8AC8EE', label: '蓝莓层' },
      R: { hex: '#E8637A', label: '烛火红' },
    },
    rows: drawTier3((g) => {
      g.fillRect(14, 4, 2, 4, 'W');
      g.fillCircle(14.5, 3, 1.5, 'R');
      g.fillRoundedRect(9, 8, 12, 7, 1.5, 'W');
      g.fillRect(9, 11, 12, 2, 'P');
      g.fillRect(9, 13, 12, 2, 'Y');
      g.fillRoundedRect(6, 15, 18, 10, 2, 'W');
      g.fillRect(6, 18, 18, 2, 'M');
      g.fillRect(6, 21, 18, 2, 'B');
      g.fillRect(6, 23, 18, 2, 'P');
    }),
  },
  {
    id: 't3-music-box',
    title: '音符八音盒',
    palette: {
      Z: BACKDROP_CREAM,
      C: { hex: '#D8A274', label: '木盒暖棕' },
      L: { hex: '#F4DFC4', label: '盒内米白' },
      Y: { hex: '#F9D66B', label: '黄铜金' },
      P: { hex: '#F499B8', label: '音符粉' },
      V: { hex: '#B79CED', label: '音符紫' },
    },
    rows: drawTier3((g) => {
      g.fillRoundedRect(6, 15, 18, 10, 2, 'C');
      g.fillRect(8, 17, 14, 6, 'L');
      g.fillCircle(15, 20, 2.3, 'Y');
      g.fillRect(24, 19, 3, 2, 'Y');
      g.fillRoundedRect(7, 8, 16, 7, 1.5, 'C');
      g.fillCircle(12, 11, 2.0, 'P');
      g.drawLine(14, 11, 14, 5, 'P', 0.6);
      g.fillCircle(19, 10, 2.0, 'V');
      g.drawLine(21, 10, 21, 4, 'V', 0.6);
      g.drawLine(14, 5, 21, 4, 'V', 0.6);
    }),
  },
  {
    id: 't3-summer-boat',
    title: '夏日西瓜小船',
    palette: {
      Z: BACKDROP_SKY,
      G: { hex: '#6CB882', label: '瓜皮绿' },
      W: { hex: '#FFFBF2', label: '风帆白' },
      R: { hex: '#EF6D7E', label: '西瓜红' },
      B: { hex: '#7AC2EC', label: '海水蓝' },
      Y: { hex: '#F9DC74', label: '太阳黄' },
      C: { hex: '#A87852', label: '桅杆棕' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(22, 7, 2.5, 'Y');
      g.fillEllipse(15, 18, 10.0, 5.5, 'G');
      g.fillRect(4, 12, 22, 6, 'Z');
      g.fillEllipse(15, 18, 8.2, 4.1, 'R');
      g.fillRect(4, 12, 22, 6, 'Z');
      g.fillRect(14, 6, 2, 12, 'C');
      g.fillTriangle(16, 7, 16, 16, 24, 16, 'W');
      g.fillTriangle(14, 9, 14, 16, 7, 16, 'W');
      g.fillRect(5, 23, 20, 3, 'B');
    }),
  },
  {
    id: 't3-galaxy-jelly',
    title: '星河水母灯',
    palette: {
      Z: BACKDROP_NIGHT,
      V: { hex: '#A78CE0', label: '星云紫' },
      B: { hex: '#7EC4F0', label: '荧光蓝' },
      P: { hex: '#F5A1C0', label: '霞光粉' },
      Y: { hex: '#FAE07E', label: '星尘黄' },
      W: { hex: '#FFFFFF', label: '高光白' },
    },
    rows: drawTier3((g) => {
      g.fillEllipse(14.5, 10.5, 9.4, 6.6, 'V');
      g.fillRect(4, 14, 22, 10, 'Z');
      g.fillEllipse(14.5, 10, 6.8, 4.4, 'P');
      g.fillRect(4, 14, 22, 10, 'Z');
      g.fillCircle(11, 8, 1.6, 'W');
      g.drawLine(8, 14, 7, 23, 'B', 0.9);
      g.drawLine(11.5, 14, 10.5, 24, 'P', 0.9);
      g.drawLine(15, 14, 15.5, 25, 'V', 0.9);
      g.drawLine(18.5, 14, 19.5, 24, 'B', 0.9);
      g.drawLine(21.5, 14, 22.5, 22, 'P', 0.9);
      g.set(17, 7, 'Y').set(9, 12, 'Y').set(20, 11, 'Y');
    }),
  },
  {
    id: 't3-ribbon-clip',
    title: '珍珠蝴蝶结发卡',
    palette: {
      Z: BACKDROP_BLUSH,
      P: { hex: '#F59BB8', label: '丝绒粉' },
      R: { hex: '#DF6B92', label: '暗玫红' },
      W: { hex: '#FFFDF8', label: '珍珠白' },
      Y: { hex: '#F7D774', label: '金属金' },
    },
    rows: drawTier3((g) => {
      g.fillEllipse(8.5, 13, 5.8, 5.4, 'P');
      g.fillEllipse(20.5, 13, 5.8, 5.4, 'P');
      g.fillEllipse(8.5, 13, 3.0, 2.6, 'R');
      g.fillEllipse(20.5, 13, 3.0, 2.6, 'R');
      g.fillTriangle(14, 16, 7, 24, 12, 24, 'P');
      g.fillTriangle(15, 16, 22, 24, 17, 24, 'P');
      g.fillCircle(14.5, 13, 3.0, 'W');
      g.fillRing(14.5, 13, 3.5, 2.5, 'Y');
    }),
  },
  {
    id: 't3-honey-bear',
    title: '蜂蜜罐小熊',
    palette: {
      Z: BACKDROP_CREAM,
      B: { hex: '#D49E6A', label: '小熊棕' },
      L: { hex: '#F5DAB8', label: '奶米白' },
      Y: { hex: '#FAD65E', label: '蜂蜜黄' },
      O: { hex: '#E69B3E', label: '琥珀橙' },
      K: { hex: '#463832', label: '豆豆眼' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(9, 7, 2.8, 'B');
      g.fillCircle(20, 7, 2.8, 'B');
      g.fillCircle(9, 7, 1.3, 'L');
      g.fillCircle(20, 7, 1.3, 'L');
      g.fillEllipse(14.5, 12.5, 7.0, 5.6, 'B');
      g.fillEllipse(14.5, 14.5, 2.7, 1.9, 'L');
      g.set(11.5, 11.5, 'K').set(17.5, 11.5, 'K').set(14.5, 13.5, 'K');
      g.fillRoundedRect(8, 18, 13, 8, 3, 'Y');
      g.fillRect(9, 17, 11, 2, 'O');
      g.fillCircle(14.5, 22, 2.0, 'O');
    }),
  },
  {
    id: 't3-hot-air-castle',
    title: '云端热气球',
    palette: {
      Z: BACKDROP_SKY,
      P: { hex: '#F59CB8', label: '粉红条' },
      B: { hex: '#86C7EE', label: '晴空蓝' },
      Y: { hex: '#FAD974', label: '暖阳黄' },
      W: { hex: '#FFFDF8', label: '云朵白' },
      C: { hex: '#C28C5C', label: '藤篮棕' },
    },
    rows: drawTier3((g) => {
      g.fillCircle(14.5, 11, 8.2, 'P');
      g.fillEllipse(14.5, 11, 5.0, 8.0, 'Y');
      g.fillEllipse(14.5, 11, 2.0, 7.9, 'B');
      g.drawLine(11.5, 19, 12, 22, 'C', 0.6);
      g.drawLine(17.5, 19, 17, 22, 'C', 0.6);
      g.fillRoundedRect(11, 22, 7, 4, 1, 'C');
      g.fillCircle(6, 20, 2.4, 'W').fillCircle(8.5, 21, 2.0, 'W');
      g.fillCircle(23, 17, 2.4, 'W').fillCircle(20.5, 18, 2.0, 'W');
    }),
  },
  {
    id: 't3-strawberry-house',
    title: '草莓小木屋',
    palette: {
      R: { hex: '#EA697F', label: '草莓顶红' },
      G: { hex: '#76BA86', label: '绿叶帽' },
      W: { hex: '#FFF9EE', label: '墙壁白' },
      C: { hex: '#C78E5D', label: '木门棕' },
      Y: { hex: '#FAE07E', label: '暖窗黄' },
    },
    rows: drawGrid(30, 30, (g) => {
      g.fillEllipse(14.5, 10.5, 10.5, 7.0, 'R');
      g.fillRect(3, 14, 24, 12, '.');
      g.fillStar(14.5, 4.5, 4.2, 2.0, 6, 'G');
      g.set(10, 9, 'Y').set(19, 9, 'Y').set(14.5, 11, 'Y');
      g.fillRoundedRect(7, 14, 15, 12, 1.5, 'W');
      g.fillRoundedRect(12, 19, 5, 7, 1, 'C');
      g.fillCircle(9.5, 18, 1.6, 'Y');
      g.fillCircle(19.5, 18, 1.6, 'Y');
      g.fillRect(4, 26, 22, 2, 'G');
    }),
  },
];
