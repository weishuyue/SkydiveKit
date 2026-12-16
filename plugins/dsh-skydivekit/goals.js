// Both the planner and the browser use this catalog. User and model text
// never become URLs, form values, selectors or HTML.
export const books = [
  { id: 'manual', topic: '潮汐', title: '潮汐观测手册', about: '野外记录与测量方法' },
  { id: 'atlas', topic: '潮汐', title: '潮汐图谱', about: '近岸水位与月相变化' },
  { id: 'stars', topic: '星空', title: '星空漫游', about: '四季星座与观星路线' },
  { id: 'photo', topic: '星空', title: '星空摄影入门', about: '夜景曝光与镜头选择' },
];

export function resolveGoal(intent, target) {
  const book = books.find(b => b.title === target);
  if (intent === 'search' && books.some(b => b.topic === target)) {
    return { intent, topic: target, label: '搜索「' + target + '」' };
  }
  if (!book || !['detail', 'save'].includes(intent)) return null;
  const label = intent === 'detail' ? '查看《' + target + '》详情' : '把《' + target + '》加入书架';
  return { intent, topic: book.topic, book, label };
}

export function localGoal(text) {
  const value = text.replace(/[\s《》「」“”。]/gu, '').replace(/^(?:请)?(?:帮我)?/u, '');
  const lookup = /^(?:搜一下|搜索|查找|检索)(.+)$/u.exec(value);
  if (lookup) return resolveGoal('search', lookup[1]);
  const detail = /^(?:查看|打开|看看)(.+?)(?:的)?(?:详情)?$/u.exec(value);
  if (detail) return resolveGoal('detail', detail[1]);
  const save = /^(?:把|将)?(.+?)(?:加入|放进|添加到)(?:我的)?书架$/u.exec(value) ??
    /^收藏(.+)$/u.exec(value);
  return save && resolveGoal('save', save[1]);
}

// A goal is satisfied only by the browser's independently observed state.
// For any page the model can choose among applicable, bounded actions.
export function decide(goal, view) {
  const { topic, book, intent } = goal;
  const click = (id, target) => ({ id, kind: 'click', target, label: '点击「' + target + '」' });
  if (view.page === 'home') {
    if (view.query === topic) return { choices: [click('search', '搜索')] };
    if (view.query !== '') throw Error('unexpected query');
    const choices = [{ id: 'query', kind: 'type', target: '关键词输入框', label: '输入「' + topic + '」' }];
    if (view.shortcut === topic) choices.unshift(click('hot', '热门检索 · ' + topic));
    return { choices };
  }
  if (view.page === 'results' && view.query === topic) {
    if (intent === 'search') return { done: true };
    if (!view.results.includes(book.id)) throw Error('missing book');
    return { choices: [{ id: book.id, kind: 'click', target: book.title + '这一行的查看详情按钮',
      label: '点击《' + book.title + '》的「查看详情」' }] };
  }
  if (view.page === 'detail' && book) {
    if (view.book !== book.id) {
      const actual = books.find(b => b.id === view.book && b.topic === topic);
      if (!actual || !view.canReturn) throw Error('unknown destination');
      return { correction: '打开的是《' + actual.title + '》，目标是《' + book.title + '》。',
        choices: [click('back', '返回结果')] };
    }
    if (intent === 'detail') return { done: true };
    if (view.canSave) return { choices: [click('save', '加入书架')] };
    if (!view.below) throw Error('no safe scroll');
    return { choices: [{ kind: 'scroll', label: '向下滚动一屏' }] };
  }
  if (view.page === 'shelf' && intent === 'save' && view.book === book.id) return { done: true };
  throw Error('unexpected page');
}

// A mistaken detail navigation can be corrected once. A failed write,
// unexpected navigation or unchanged page is never silently replayed.
export function transition(choice, before, after, goal) {
  switch (choice.id) {
    case 'query': return after.page === 'home' && after.query === goal.topic;
    case 'search':
    case 'hot':
    case 'back': return after.page === 'results' && after.query === goal.topic;
    case 'save': return after.page === 'shelf' && after.book === goal.book.id;
    default:
      if (choice.kind === 'scroll') return after.page === 'detail' && before.book === after.book && after.canSave;
      return choice.id === goal.book?.id && after.page === 'detail';
  }
}
