import type { PatternPaletteEntryDTO } from '@doudou/shared';
import { drawGrid } from './pixelGridBuilder';
import type { RawTierPattern } from './patternsTier1';

export const NEW_TIER2_PATTERNS: RawTierPattern[] = [
  {
    id: 'cream-bear',
    title: '奶油小熊',
    palette: {
      B: { hex: '#D6A476', label: '奶茶棕' },
      L: { hex: '#F3D6B3', label: '奶油米' },
      K: { hex: '#4B3A32', label: '可可眼' },
      P: { hex: '#F4A6B8', label: '腮红粉' },
    },
    rows: drawGrid(14, 14, (g) => {
      g.fillCircle(3.2, 3.2, 2.1, 'B');
      g.fillCircle(10.8, 3.2, 2.1, 'B');
      g.fillCircle(3.2, 3.2, 1.0, 'L');
      g.fillCircle(10.8, 3.2, 1.0, 'L');
      g.fillEllipse(7, 7.2, 5.2, 4.6, 'B');
      g.fillEllipse(7, 8.6, 2.3, 1.7, 'L');
      g.set(5, 6.5, 'K').set(9, 6.5, 'K').set(7, 8, 'K');
      g.set(3.5, 8, 'P').set(10.5, 8, 'P');
    }),
  },
  {
    id: 'boba-tea',
    title: '珍珠奶茶',
    palette: {
      C: { hex: '#E4BD91', label: '奶茶棕' },
      W: { hex: '#FFF9F0', label: '奶盖白' },
      K: { hex: '#4B3A36', label: '黑糖珍珠' },
      P: { hex: '#F49FB5', label: '吸管粉' },
      L: { hex: '#D8CFC4', label: '杯壁灰' },
    },
    rows: drawGrid(14, 16, (g) => {
      g.fillRect(6, 1, 2, 4, 'P');
      g.fillRoundedRect(3, 4, 8, 2, 1, 'W');
      g.fillRoundedRect(3, 6, 8, 9, 1.5, 'C');
      g.drawLine(3, 6, 3, 14, 'L');
      g.drawLine(10, 6, 10, 14, 'L');
      g.fillCircle(5, 13, 0.8, 'K');
      g.fillCircle(7, 13, 0.8, 'K');
      g.fillCircle(9, 13, 0.8, 'K');
      g.fillCircle(6, 11.5, 0.7, 'K');
      g.fillCircle(8, 11.5, 0.7, 'K');
    }),
  },
  {
    id: 'little-fox',
    title: '橘子小狐狸',
    palette: {
      O: { hex: '#EE8C55', label: '狐狸橘' },
      W: { hex: '#FFF7EC', label: '绒毛白' },
      K: { hex: '#423632', label: '墨水棕' },
      P: { hex: '#F6B4C0', label: '耳内粉' },
    },
    rows: drawGrid(14, 14, (g) => {
      g.fillTriangle(2, 6, 3, 1, 6, 5, 'O');
      g.fillTriangle(11, 6, 10, 1, 7, 5, 'O');
      g.set(3, 3, 'P').set(10, 3, 'P');
      g.fillEllipse(6.5, 7.5, 4.8, 4.0, 'O');
      g.fillTriangle(2.5, 8, 6.5, 12, 10.5, 8, 'W');
      g.set(4.5, 7, 'K').set(8.5, 7, 'K').set(6.5, 9.5, 'K');
    }),
  },
  {
    id: 'pink-jellyfish',
    title: '果冻小水母',
    palette: {
      P: { hex: '#F5A5C2', label: '水母粉' },
      L: { hex: '#FAD6E4', label: '浅粉光' },
      V: { hex: '#C7B0EC', label: '触手紫' },
      K: { hex: '#4A3F4B', label: '豆豆眼' },
    },
    rows: drawGrid(14, 16, (g) => {
      g.fillEllipse(6.5, 5.2, 4.8, 3.8, 'P');
      g.fillRect(1, 7, 12, 8, '.');
      g.fillEllipse(5, 4, 1.5, 1.1, 'L');
      g.set(5, 6, 'K').set(8, 6, 'K');
      g.drawLine(3, 7, 2.5, 14, 'V');
      g.drawLine(5.5, 7, 5, 15, 'P');
      g.drawLine(8, 7, 8.5, 15, 'V');
      g.drawLine(10.5, 7, 11, 14, 'P');
    }),
  },
  {
    id: 'blue-butterfly',
    title: '蓝闪蝴蝶',
    palette: {
      B: { hex: '#77BCEB', label: '晴空蓝' },
      D: { hex: '#4789C4', label: '深海蓝' },
      W: { hex: '#F5FAFF', label: '星点白' },
      K: { hex: '#4A434C', label: '蝶身黑' },
    },
    rows: drawGrid(15, 13, (g) => {
      g.fillCircle(4, 4.5, 3.2, 'B');
      g.fillCircle(10, 4.5, 3.2, 'B');
      g.fillCircle(4.5, 8.5, 2.3, 'D');
      g.fillCircle(9.5, 8.5, 2.3, 'D');
      g.set(3, 4, 'W').set(11, 4, 'W').set(4, 9, 'W').set(10, 9, 'W');
      g.fillRect(7, 3, 1, 7, 'K');
      g.set(6, 2, 'K').set(8, 2, 'K');
    }),
  },
  {
    id: 'mini-cactus',
    title: '盆栽仙人掌',
    palette: {
      G: { hex: '#7EC090', label: '仙人掌绿' },
      D: { hex: '#559668', label: '深绿纹' },
      P: { hex: '#F596B0', label: '小花粉' },
      T: { hex: '#D88D69', label: '陶盆橘' },
    },
    rows: drawGrid(14, 15, (g) => {
      g.fillRoundedRect(5, 3, 4, 7, 2, 'G');
      g.fillRoundedRect(2, 5, 3, 3, 1, 'G');
      g.fillRoundedRect(9, 4, 3, 3, 1, 'G');
      g.set(6, 2, 'P').set(7, 2, 'P');
      g.set(6, 5, 'D').set(7, 7, 'D');
      g.fillRoundedRect(3, 10, 8, 4, 1, 'T');
    }),
  },
  {
    id: 'sunflower-mini',
    title: '微笑向日葵',
    palette: {
      Y: { hex: '#F9D65C', label: '花瓣黄' },
      O: { hex: '#EBAC42', label: '暖橙黄' },
      B: { hex: '#7A543E', label: '花盘棕' },
      G: { hex: '#79B684', label: '花茎绿' },
    },
    rows: drawGrid(14, 16, (g) => {
      g.fillStar(6.5, 5.5, 5.3, 3.6, 10, 'Y');
      g.fillCircle(6.5, 5.5, 2.7, 'B');
      g.set(5.5, 5, 'O').set(7.5, 5, 'O');
      g.fillRect(6, 10, 1, 5, 'G');
      g.fillEllipse(4.5, 13, 1.8, 1.0, 'G');
      g.fillEllipse(8.5, 13, 1.8, 1.0, 'G');
    }),
  },
  {
    id: 'watermelon-slice',
    title: '冰镇西瓜',
    palette: {
      R: { hex: '#EF6F7D', label: '西瓜红' },
      W: { hex: '#FAF4E8', label: '瓜瓤白' },
      G: { hex: '#6FB57E', label: '西瓜绿' },
      K: { hex: '#3F3536', label: '西瓜籽' },
    },
    rows: drawGrid(15, 12, (g) => {
      g.fillEllipse(7, 3, 6.4, 7.2, 'G');
      g.fillRect(0, 0, 15, 4, '.');
      g.fillEllipse(7, 3.2, 5.5, 6.1, 'W');
      g.fillRect(0, 0, 15, 4, '.');
      g.fillEllipse(7, 3.4, 4.9, 5.2, 'R');
      g.fillRect(0, 0, 15, 4, '.');
      g.set(5, 6, 'K').set(7, 7, 'K').set(9, 6, 'K').set(6, 8, 'K').set(8, 8, 'K');
    }),
  },
  {
    id: 'magic-wand',
    title: '星月魔法棒',
    palette: {
      Y: { hex: '#F9DB76', label: '星光金' },
      P: { hex: '#F499B8', label: '魔杖粉' },
      W: { hex: '#FFFDF7', label: '高光白' },
      V: { hex: '#C6AEEB', label: '缎带紫' },
    },
    rows: drawGrid(14, 16, (g) => {
      g.fillStar(6.5, 4.5, 5.2, 2.5, 5, 'Y');
      g.fillCircle(6.5, 4.5, 1.3, 'W');
      g.fillRect(6, 8, 2, 7, 'P');
      g.fillEllipse(4, 9.5, 2.1, 1.5, 'V');
      g.fillEllipse(9.5, 9.5, 2.1, 1.5, 'V');
      g.set(2, 2, 'W').set(11, 2, 'W');
    }),
  },
  {
    id: 'rainbow-macaron',
    title: '莓果马卡龙',
    palette: {
      P: { hex: '#F6A8C0', label: '马卡龙粉' },
      V: { hex: '#CDB6EC', label: '香芋紫' },
      W: { hex: '#FFF8F0', label: '奶油夹心' },
      R: { hex: '#E8738F', label: '覆盆子红' },
    },
    rows: drawGrid(14, 12, (g) => {
      g.fillEllipse(6.5, 3.8, 5.2, 2.2, 'P');
      g.fillRect(2, 5, 10, 2, 'W');
      g.fillEllipse(6.5, 8.2, 5.2, 2.2, 'V');
      g.set(4, 3, 'R').set(9, 3, 'R').set(6.5, 5.5, 'R');
    }),
  },
  {
    id: 'little-penguin',
    title: '围巾企鹅',
    palette: {
      B: { hex: '#5D7B9D', label: '企鹅蓝灰' },
      W: { hex: '#FFFDF8', label: '肚皮白' },
      R: { hex: '#EC7687', label: '红围巾' },
      O: { hex: '#F4A950', label: '小脚橘' },
      K: { hex: '#38343B', label: '豆豆眼' },
    },
    rows: drawGrid(14, 15, (g) => {
      g.fillEllipse(6.5, 7.5, 4.8, 5.6, 'B');
      g.fillEllipse(6.5, 8.8, 3.2, 4.0, 'W');
      g.fillRect(3, 7, 8, 2, 'R');
      g.fillRect(8, 8, 2, 3, 'R');
      g.set(5, 5, 'K').set(8, 5, 'K').set(6.5, 6, 'O');
      g.fillRect(4, 13, 2, 1, 'O').fillRect(8, 13, 2, 1, 'O');
    }),
  },
  {
    id: 'pastel-camera',
    title: '复古拍立得',
    palette: {
      M: { hex: '#9FD8C4', label: '薄荷机身' },
      W: { hex: '#FFFBF5', label: '机身白' },
      K: { hex: '#49464E', label: '镜头深灰' },
      B: { hex: '#7EC4EA', label: '镜头反光' },
      P: { hex: '#F49CB4', label: '快门粉' },
    },
    rows: drawGrid(15, 13, (g) => {
      g.fillRoundedRect(1, 2, 13, 9, 2, 'W');
      g.fillRect(1, 5, 13, 3, 'M');
      g.fillCircle(7, 6.5, 2.7, 'K');
      g.fillCircle(7, 6.5, 1.4, 'B');
      g.fillRect(3, 1, 2, 1, 'P');
      g.fillRect(10, 3, 2, 1, 'P');
    }),
  },
  {
    id: 'cat-coffee',
    title: '猫咪咖啡杯',
    palette: {
      W: { hex: '#FFF9F2', label: '瓷杯白' },
      C: { hex: '#C69163', label: '拿铁棕' },
      P: { hex: '#F4A6BA', label: '猫耳粉' },
      K: { hex: '#4A3F3D', label: '拉花棕' },
    },
    rows: drawGrid(15, 14, (g) => {
      g.fillTriangle(3, 5, 4, 2, 6, 5, 'W');
      g.fillTriangle(10, 5, 9, 2, 7, 5, 'W');
      g.set(4, 3, 'P').set(9, 3, 'P');
      g.fillRoundedRect(2, 5, 9, 7, 2, 'W');
      g.fillRing(11.5, 8.2, 2.1, 1.0, 'W');
      g.fillRect(3, 6, 7, 2, 'C');
      g.set(5, 9, 'K').set(8, 9, 'K').set(6.5, 10, 'P');
    }),
  },
  {
    id: 'pastel-balloon',
    title: '糖果热气球',
    palette: {
      P: { hex: '#F59BB6', label: '气球粉' },
      Y: { hex: '#F9DE80', label: '阳光黄' },
      B: { hex: '#88C8EE', label: '晴空蓝' },
      C: { hex: '#C99666', label: '吊篮棕' },
    },
    rows: drawGrid(14, 16, (g) => {
      g.fillEllipse(6.5, 5.5, 4.8, 4.5, 'P');
      g.fillEllipse(6.5, 5.5, 2.5, 4.3, 'Y');
      g.fillRect(6, 1, 1, 9, 'B');
      g.drawLine(5, 10, 5, 12, 'C');
      g.drawLine(8, 10, 8, 12, 'C');
      g.fillRoundedRect(5, 12, 4, 3, 1, 'C');
    }),
  },
  {
    id: 'lucky-koala',
    title: '抱树考拉',
    palette: {
      G: { hex: '#AEB5BE', label: '考拉灰' },
      W: { hex: '#FAF7F2', label: '耳毛白' },
      K: { hex: '#444148', label: '考拉鼻' },
      L: { hex: '#88C294', label: '桉树叶' },
    },
    rows: drawGrid(15, 14, (g) => {
      g.fillCircle(3, 4.5, 2.4, 'G');
      g.fillCircle(11, 4.5, 2.4, 'G');
      g.fillCircle(3, 4.5, 1.2, 'W');
      g.fillCircle(11, 4.5, 1.2, 'W');
      g.fillEllipse(7, 7.2, 4.5, 4.2, 'G');
      g.fillEllipse(7, 7.8, 1.2, 1.8, 'K');
      g.set(4.5, 6.5, 'K').set(9.5, 6.5, 'K');
      g.fillEllipse(10.5, 11.5, 2.2, 1.2, 'L');
    }),
  },
  {
    id: 'diamond-gem',
    title: '星光宝石',
    palette: {
      B: { hex: '#79C4F2', label: '冰晶蓝' },
      D: { hex: '#4D96D6', label: '宝石蓝' },
      L: { hex: '#CBEBFD', label: '高光浅蓝' },
      W: { hex: '#FFFFFF', label: '折射白' },
    },
    rows: drawGrid(14, 13, (g) => {
      g.fillRect(3, 2, 8, 3, 'L');
      g.fillTriangle(1, 5, 12, 5, 6.5, 11, 'B');
      g.fillTriangle(3, 2, 1, 5, 5, 5, 'B');
      g.fillTriangle(10, 2, 12, 5, 8, 5, 'D');
      g.fillTriangle(6.5, 5, 12, 5, 6.5, 11, 'D');
      g.set(4, 3, 'W').set(5, 3, 'W').set(4, 6, 'W');
    }),
  },
];
