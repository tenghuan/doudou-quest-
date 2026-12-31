import type { PatternPaletteEntryDTO } from '@doudou/shared';
import { drawGrid } from './pixelGridBuilder';

export interface RawTierPattern {
  id: string;
  title: string;
  palette: Record<string, PatternPaletteEntryDTO>;
  rows: string[];
}

export const NEW_TIER1_PATTERNS: RawTierPattern[] = [
  {
    id: 'peach-heart',
    title: '蜜桃爱心',
    palette: {
      P: { hex: '#F6A8BA', label: '蜜桃粉' },
      R: { hex: '#E8738E', label: '莓果红' },
      W: { hex: '#FFF7F2', label: '高光白' },
    },
    rows: drawGrid(10, 10, (g) => {
      g.fillHeart(4.5, 4.7, 3.8, 'P');
      g.set(3, 3, 'W').set(2, 4, 'W');
      g.set(6, 6, 'R').set(5, 7, 'R').set(4, 7, 'R');
    }),
  },
  {
    id: 'golden-star',
    title: '许愿星星',
    palette: {
      Y: { hex: '#F9DC7E', label: '星光黄' },
      O: { hex: '#EBB655', label: '暖金黄' },
      W: { hex: '#FFFDF5', label: '闪亮白' },
      K: { hex: '#5A4A42', label: '豆豆眼' },
    },
    rows: drawGrid(11, 11, (g) => {
      g.fillStar(5, 5.2, 4.8, 2.2, 5, 'Y');
      g.set(5, 2, 'W').set(4, 4, 'K').set(6, 4, 'K');
      g.set(5, 6, 'O').set(4, 6, 'O').set(6, 6, 'O');
    }),
  },
  {
    id: 'crescent-moon',
    title: '晚安月牙',
    palette: {
      Y: { hex: '#F8DF8C', label: '月光黄' },
      O: { hex: '#E6BD63', label: '琥珀黄' },
      S: { hex: '#A7C7E7', label: '星河蓝' },
    },
    rows: drawGrid(11, 11, (g) => {
      g.fillCircle(5, 5, 4.3, 'Y');
      g.fillCircle(7.2, 4.2, 3.5, '.');
      g.set(8, 2, 'S').set(9, 4, 'S').set(7, 8, 'O').set(3, 8, 'O');
    }),
  },
  {
    id: 'pink-tulip',
    title: '郁金香',
    palette: {
      P: { hex: '#F4A2B8', label: '花瓣粉' },
      R: { hex: '#E27293', label: '深玫红' },
      G: { hex: '#7FB78B', label: '青草绿' },
      L: { hex: '#A9D6AF', label: '嫩叶绿' },
    },
    rows: drawGrid(11, 12, (g) => {
      g.fillEllipse(5, 3.6, 3.1, 2.6, 'P');
      g.set(4, 1, '.').set(6, 1, '.');
      g.fillRect(4, 3, 3, 2, 'R');
      g.fillRect(5, 6, 1, 5, 'G');
      g.fillEllipse(3.3, 8.8, 1.8, 1.1, 'L');
      g.fillEllipse(6.7, 8.8, 1.8, 1.1, 'L');
    }),
  },
  {
    id: 'mini-clover',
    title: '四叶草',
    palette: {
      G: { hex: '#7AC08E', label: '幸运绿' },
      L: { hex: '#B5E2BC', label: '嫩芽绿' },
      D: { hex: '#529468', label: '深叶绿' },
    },
    rows: drawGrid(11, 11, (g) => {
      g.fillCircle(3.5, 3.5, 2.1, 'G');
      g.fillCircle(6.5, 3.5, 2.1, 'G');
      g.fillCircle(3.5, 6.5, 2.1, 'G');
      g.fillCircle(6.5, 6.5, 2.1, 'G');
      g.set(3, 3, 'L').set(7, 3, 'L').set(5, 5, 'D');
      g.drawLine(5, 7, 6, 10, 'D');
    }),
  },
  {
    id: 'sweet-cherry',
    title: '双生樱桃',
    palette: {
      R: { hex: '#E86178', label: '樱桃红' },
      W: { hex: '#FFF5F6', label: '反光白' },
      G: { hex: '#76B583', label: '果柄绿' },
      L: { hex: '#A5D6A7', label: '叶子绿' },
    },
    rows: drawGrid(12, 12, (g) => {
      g.fillCircle(3.6, 8.2, 2.4, 'R');
      g.fillCircle(8.4, 8.4, 2.4, 'R');
      g.set(2.8, 7.2, 'W').set(7.6, 7.4, 'W');
      g.drawLine(4, 6, 6, 2, 'G');
      g.drawLine(8, 6, 6, 2, 'G');
      g.fillEllipse(8.2, 2.5, 2.1, 1.1, 'L');
    }),
  },
  {
    id: 'mint-popsicle',
    title: '薄荷冰棍',
    palette: {
      M: { hex: '#9ADBC5', label: '薄荷蓝绿' },
      L: { hex: '#D0F2E6', label: '冰霜白' },
      C: { hex: '#D6A472', label: '木棒棕' },
      P: { hex: '#F4A6B8', label: '草莓顶' },
    },
    rows: drawGrid(10, 12, (g) => {
      g.fillRoundedRect(2, 1, 6, 7, 2, 'M');
      g.fillRect(2, 1, 6, 2, 'P');
      g.fillRect(3, 3, 1, 4, 'L');
      g.fillRect(4, 8, 2, 3, 'C');
    }),
  },
  {
    id: 'glazed-donut',
    title: '糖霜甜甜圈',
    palette: {
      C: { hex: '#E3B47C', label: '面包棕' },
      P: { hex: '#F5A9C1', label: '草莓糖霜' },
      Y: { hex: '#F8DF81', label: '糖针黄' },
      B: { hex: '#8ECAE6', label: '糖针蓝' },
    },
    rows: drawGrid(12, 12, (g) => {
      g.fillRing(5.5, 5.5, 4.8, 1.8, 'C');
      g.fillRing(5.5, 5.2, 4.5, 2.0, 'P');
      g.set(3, 3, 'Y').set(7, 2, 'B').set(9, 5, 'Y').set(3, 7, 'B').set(8, 8, 'Y');
    }),
  },
  {
    id: 'cute-onigiri',
    title: '微笑饭团',
    palette: {
      W: { hex: '#FFFBF4', label: '米饭白' },
      G: { hex: '#4B5A4E', label: '海苔深绿' },
      K: { hex: '#42393A', label: '豆豆眼' },
      P: { hex: '#F4A9B8', label: '腮红粉' },
    },
    rows: drawGrid(12, 11, (g) => {
      g.fillTriangle(5.5, 1, 1, 9, 10, 9, 'W');
      g.fillRoundedRect(2, 7, 8, 3, 1, 'W');
      g.fillRect(4, 8, 4, 2, 'G');
      g.set(4, 5, 'K').set(7, 5, 'K').set(3, 6, 'P').set(8, 6, 'P');
    }),
  },
  {
    id: 'baby-chick',
    title: '奶黄小鸡',
    palette: {
      Y: { hex: '#FCE07C', label: '小鸡黄' },
      O: { hex: '#F29E52', label: '橘子嘴' },
      W: { hex: '#FFF8E7', label: '肚皮白' },
      K: { hex: '#4A3F3B', label: '豆豆眼' },
    },
    rows: drawGrid(11, 11, (g) => {
      g.fillCircle(5, 5.5, 3.8, 'Y');
      g.fillCircle(5, 7, 2.0, 'W');
      g.set(5, 1, 'Y').set(6, 1, 'Y');
      g.set(3, 5, 'K').set(7, 5, 'K').set(5, 6, 'O');
      g.set(4, 9, 'O').set(6, 9, 'O');
    }),
  },
  {
    id: 'sleepy-panda',
    title: '软萌熊猫',
    palette: {
      W: { hex: '#FFFDF9', label: '糯米白' },
      K: { hex: '#3E383C', label: '墨水黑' },
      P: { hex: '#F5B0C0', label: '腮红粉' },
    },
    rows: drawGrid(12, 11, (g) => {
      g.fillCircle(2.5, 2.5, 1.8, 'K');
      g.fillCircle(8.5, 2.5, 1.8, 'K');
      g.fillEllipse(5.5, 6, 4.3, 3.7, 'W');
      g.fillEllipse(3.6, 5.6, 1.2, 1.4, 'K');
      g.fillEllipse(7.4, 5.6, 1.2, 1.4, 'K');
      g.set(3.6, 5.2, 'W').set(7.4, 5.2, 'W');
      g.set(5.5, 7, 'K').set(2.5, 7.5, 'P').set(8.5, 7.5, 'P');
    }),
  },
  {
    id: 'red-mushroom',
    title: '小红蘑菇',
    palette: {
      R: { hex: '#E86E7C', label: '蘑菇红' },
      W: { hex: '#FFF7EC', label: '白斑点' },
      C: { hex: '#F0DEC6', label: '蘑菇柄' },
    },
    rows: drawGrid(11, 11, (g) => {
      g.fillEllipse(5, 4.5, 4.5, 3.3, 'R');
      g.fillRect(1, 6, 9, 4, '.');
      g.fillRoundedRect(3, 6, 5, 4, 1, 'C');
      g.set(3, 3, 'W').set(7, 3, 'W').set(5, 2, 'W').set(2, 5, 'W').set(8, 5, 'W');
    }),
  },
  {
    id: 'paper-crown',
    title: '闪亮皇冠',
    palette: {
      Y: { hex: '#F8D46B', label: '皇冠金' },
      O: { hex: '#E3A942', label: '深金色' },
      P: { hex: '#F088A4', label: '宝石粉' },
      B: { hex: '#7CC6F2', label: '宝石蓝' },
    },
    rows: drawGrid(12, 10, (g) => {
      g.fillRect(1, 5, 10, 4, 'Y');
      g.fillTriangle(1, 5, 1, 2, 4, 5, 'Y');
      g.fillTriangle(4, 5, 6, 1, 8, 5, 'Y');
      g.fillTriangle(8, 5, 10, 2, 10, 5, 'Y');
      g.fillRect(1, 8, 10, 1, 'O');
      g.set(6, 6, 'P').set(3, 6, 'B').set(9, 6, 'B');
    }),
  },
  {
    id: 'ribbon-bow',
    title: '粉色蝴蝶结',
    palette: {
      P: { hex: '#F6A4BE', label: '缎带粉' },
      R: { hex: '#E36F96', label: '丝带玫红' },
      W: { hex: '#FFF4F7', label: '柔光白' },
    },
    rows: drawGrid(12, 10, (g) => {
      g.fillEllipse(3, 4.5, 2.5, 2.4, 'P');
      g.fillEllipse(8, 4.5, 2.5, 2.4, 'P');
      g.fillCircle(5.5, 4.5, 1.5, 'R');
      g.drawLine(5, 6, 3, 9, 'R');
      g.drawLine(6, 6, 8, 9, 'R');
      g.set(2, 3, 'W').set(9, 3, 'W');
    }),
  },
  {
    id: 'love-letter',
    title: '爱心信封',
    palette: {
      W: { hex: '#FFFBF5', label: '信纸白' },
      L: { hex: '#E7DDD2', label: '折痕灰' },
      R: { hex: '#EC728D', label: '封蜡粉红' },
    },
    rows: drawGrid(12, 10, (g) => {
      g.fillRoundedRect(1, 2, 10, 7, 1, 'W');
      g.drawLine(1, 2, 5.5, 5.5, 'L');
      g.drawLine(10, 2, 5.5, 5.5, 'L');
      g.fillHeart(5.5, 5.5, 1.7, 'R');
    }),
  },
  {
    id: 'pastel-lollipop',
    title: '彩虹棒棒糖',
    palette: {
      P: { hex: '#F59BB6', label: '草莓粉' },
      Y: { hex: '#F9DF86', label: '柠檬黄' },
      M: { hex: '#95D8BD', label: '薄荷绿' },
      W: { hex: '#FFFDF8', label: '糖棍白' },
    },
    rows: drawGrid(11, 12, (g) => {
      g.fillCircle(5, 4.2, 3.6, 'P');
      g.fillCircle(5, 4.2, 2.4, 'Y');
      g.fillCircle(5, 4.2, 1.2, 'M');
      g.fillRect(5, 8, 1, 4, 'W');
    }),
  },
];
