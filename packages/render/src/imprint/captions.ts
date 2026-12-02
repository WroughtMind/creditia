import { fmt, type Model } from '../data.ts';
import { T } from '../pieces/common.ts';

/** The chart retains its own scale, denominator and hit regions. Its headline states a fact from that same series. */
export function printCaption(piece: string, m: Model, original: string): string {
  switch (piece) {
    case 'donut':
      return T(m, fmt(m.linesAdded) + ' 行代码，各占多少？', 'How do ' + fmt(m.linesAdded) + ' lines break down?');
    case 'waffle':
      return T(m, '把全部新增摊成一百格。', 'All additions in a hundred squares.');
    case 'survival':
      return T(m, '写下的代码，留下了 ' + fmt(m.linesSurviving) + ' 行。', fmt(m.linesSurviving) + ' lines are still here.');
    case 'stream': {
      const weeks = m.weeks.map((w) => Object.values(w.by).reduce((a, b) => a + b, 0));
      return T(
        m,
        '最忙的一周添了 ' + fmt(Math.max(...weeks)) + ' 行。',
        'The busiest week added ' + fmt(Math.max(...weeks)) + ' lines.',
      );
    }
    case 'lanes': {
      const intervals = m.timeline.filter(s => s.start && s.end);
      const work = intervals.filter(s => !s.review).length, reviews = intervals.length - work;
      return reviews
        ? T(m, fmt(work) + ' 次工作会话，' + fmt(reviews) + ' 次审阅。', fmt(work) + ' work sessions and ' + fmt(reviews) + ' reviews.')
        : T(m, fmt(work) + ' 次工作会话。', fmt(work) + (work === 1 ? ' work session.' : ' work sessions.'));
    }
    case 'evidence':
      return T(m, '哪些行能找回日志？', 'Which lines have matching logs?');
    case 'areas':
      return T(m, '这些模块，各由谁执笔？', 'Who worked on each part?');
    case 'mosaic':
      return T(m, '把文件按行数铺开。', 'Every file gets its share of the page.');
    default:
      return original;
  }
}
