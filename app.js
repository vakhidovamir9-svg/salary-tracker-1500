/**
 * Домашний учёт финансов
 * Vanilla JS, localStorage, no dependencies.
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // CONSTANTS
  // --------------------------------------------------
  const STORAGE_KEYS = {
    operations: 'finance.operations.v1',
    views: 'finance.views.v1',
    settings: 'finance.settings.v1',
    seeded: 'finance.seeded.v1',
  };

  const CURRENCIES = {
    RUB: { symbol: '₽', locale: 'ru-RU', code: 'RUB' },
    USD: { symbol: '$', locale: 'ru-RU', code: 'USD' },
    EUR: { symbol: '€', locale: 'ru-RU', code: 'EUR' },
    KZT: { symbol: '₸', locale: 'ru-RU', code: 'KZT' },
  };

  const CATEGORIES = {
    expense: [
      { name: 'Аренда', icon: 'home' },
      { name: 'Коммуналка', icon: 'bolt' },
      { name: 'Продукты', icon: 'cart' },
      { name: 'Подписки', icon: 'repeat' },
      { name: 'Транспорт', icon: 'bus' },
      { name: 'Связь', icon: 'phone' },
      { name: 'Здоровье', icon: 'heart' },
      { name: 'Развлечения', icon: 'film' },
      { name: 'Одежда', icon: 'shirt' },
      { name: 'Образование', icon: 'book' },
      { name: 'Кафе и рестораны', icon: 'coffee' },
      { name: 'Прочие расходы', icon: 'dots' },
    ],
    income: [
      { name: 'Зарплата', icon: 'briefcase' },
      { name: 'Подработка', icon: 'laptop' },
      { name: 'Премия', icon: 'star' },
      { name: 'Фриланс', icon: 'code' },
      { name: 'Подарок', icon: 'gift' },
      { name: 'Возврат долга', icon: 'undo' },
      { name: 'Инвестиции', icon: 'chart' },
      { name: 'Прочие доходы', icon: 'dots' },
    ],
  };

  const ALL_CATEGORIES = [...CATEGORIES.expense, ...CATEGORIES.income];
  const CATEGORY_MAP = new Map(ALL_CATEGORIES.map((c) => [c.name, c]));

  const DONUT_COLORS = [
    '#4D7CFE', // blue
    '#8B5CF6', // violet
    '#FFB020', // amber
    '#FF5C7A', // expense/coral
    '#22D3EE', // cyan
    '#F471B5', // magenta
    '#A3E635', // lime
    '#6B7694', // others (ink-2-ish)
  ];

  const DEFAULT_SETTINGS = { theme: 'light', currency: 'RUB' };

  // --------------------------------------------------
  // STATE
  // --------------------------------------------------
  const state = {
    operations: [],
    views: [],
    settings: { ...DEFAULT_SETTINGS },
    filters: {
      type: 'all',      // all | income | expense
      category: 'all',
      month: 'all',     // 'YYYY-MM' or 'all'
      query: '',
    },
    sort: { key: 'date', dir: 'desc' }, // key: date|category|amount
    selectedIds: new Set(),
    activeViewId: null,
    editingId: null, // form editing id (inline form)
    drawer: { open: false, mode: null, opId: null }, // mode: details|edit|create
    storageAvailable: true,
    lastSavedAt: null,
    // runtime
    searchTimer: null,
    undo: null, // {type:'delete'|'viewDelete', items, view, timerId, toastId, remaining, startedAt}
    lastRenderedIds: new Set(),
    countUpAnims: new Map(),
  };

  // --------------------------------------------------
  // UTILITIES
  // --------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  };

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const todayISO = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const pad2 = (n) => String(n).padStart(2, '0');
  const monthKeyFromDate = (isoDate) => String(isoDate || '').slice(0, 7);
  const currentMonthKey = () => monthKeyFromDate(todayISO());
  const prevMonthKey = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  };
  const shiftMonthKey = (ym, offset) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + offset, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  };

  const parseDateLocal = (iso) => {
    // iso YYYY-MM-DD -> local Date
    const [y, m, d] = (iso || '').split('-').map(Number);
    if (!y || !m || !d) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  };

  const formatDateLong = (iso) => {
    const dt = parseDateLocal(iso);
    if (!dt) return '—';
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(dt);
  };
  const formatDateShort = (iso) => {
    const dt = parseDateLocal(iso);
    if (!dt) return '—';
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(dt);
  };
  const formatMonthLabel = (ym) => {
    if (!ym || ym === 'all') return 'Все месяцы';
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(y, m - 1, 1);
    const month = new Intl.DateTimeFormat('ru-RU', { month: 'long' }).format(dt);
    return month.charAt(0).toUpperCase() + month.slice(1) + ' ' + y;
  };
  const formatMonthShort = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(y, m - 1, 1);
    let month = new Intl.DateTimeFormat('ru-RU', { month: 'short' }).format(dt);
    month = month.replace('.', '');
    return month;
  };
  const formatWeekdayShort = (iso) => {
    const dt = parseDateLocal(iso);
    if (!dt) return '';
    return new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(dt).replace('.', '');
  };
  const formatRelativeDateGroup = (iso) => {
    const t = todayISO();
    if (iso === t) return 'Сегодня';
    const yesterday = (() => {
      const d = parseDateLocal(t);
      d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    })();
    if (iso === yesterday) return 'Вчера';
    const dt = parseDateLocal(iso);
    if (!dt) return iso;
    const dayMonth = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(dt);
    const wd = formatWeekdayShort(iso);
    return `${dayMonth}, ${wd}`;
  };
  const formatHeaderDate = (date = new Date()) => {
    const formatted = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  };
  const formatTime = (ts) => {
    if (!ts) return '—';
    return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  };
  const formatDateTime = (ts) => {
    if (!ts) return '—';
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  };

  const escapeHTML = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const normalizeText = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();

  const debounce = (fn, ms) => {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  const isReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const getCurrency = () => CURRENCIES[state.settings.currency] || CURRENCIES.RUB;
  const currencySymbol = () => getCurrency().symbol;

  const formatMoney = (minor, opts = {}) => {
    const { sign = 'auto' } = opts; // auto|always|never
    const abs = Math.abs(Number(minor) || 0);
    const hasKopeks = abs % 100 !== 0;
    const value = abs / 100;
    const formatter = new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: hasKopeks ? 2 : 0,
      maximumFractionDigits: hasKopeks ? 2 : 0,
    });
    let prefix = '';
    if (sign === 'always') prefix = (Number(minor) >= 0 ? '+' : '−');
    else if (sign === 'minus') prefix = '−';
    else if (sign === 'auto' && Number(minor) < 0) prefix = '−';
    return `${prefix}${formatter.format(value)} ${currencySymbol()}`;
  };

  const parseAmountToMinor = (raw) => {
    if (raw == null) return { ok: false, error: 'Введите сумму' };
    let s = String(raw).trim();
    if (!s) return { ok: false, error: 'Введите сумму' };
    s = s.replace(/\s+/g, '').replace(/₽|\$|€|₸/g, '').replace(',', '.');
    // allow only digits and one dot
    if (!/^\d+(\.\d+)?$/.test(s)) {
      // handle case like ".5" or "5." as invalid-ish but try to be strict
      if (!/^\d+(\.\d{1,})?$/.test(s)) return { ok: false, error: 'Сумма должна быть больше нуля' };
    }
    const num = Number(s);
    if (!Number.isFinite(num)) return { ok: false, error: 'Сумма должна быть больше нуля' };
    if (num <= 0) return { ok: false, error: 'Сумма должна быть больше нуля' };
    if (num > 999999999) return { ok: false, error: 'Слишком большая сумма' };
    // round to 2 decimals (kopeks) silently as per spec
    const minor = Math.round(num * 100);
    if (minor <= 0) return { ok: false, error: 'Сумма должна быть больше нуля' };
    if (minor > 999999999 * 100) return { ok: false, error: 'Слишком большая сумма' };
    return { ok: true, minor };
  };

  const minorToInput = (minor) => {
    if (!minor) return '';
    const abs = Math.abs(minor);
    const rub = Math.floor(abs / 100);
    const kop = abs % 100;
    if (kop === 0) return String(rub);
    return `${rub},${String(kop).padStart(2, '0')}`;
  };

  const getCategoryIcon = (name) => (CATEGORY_MAP.get(name) && CATEGORY_MAP.get(name).icon) || 'dots';
  const getCategory = (name) => CATEGORY_MAP.get(name) || { name, icon: 'dots' };

  const makeDateForMonthOffset = (monthOffset, day) => {
    const base = new Date();
    const d = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const lastDay = new Date(y, m + 1, 0).getDate();
    const baseToday = new Date();
    const isCurrentMonth = monthOffset === 0;
    let safeDay = clamp(day, 1, lastDay);
    if (isCurrentMonth && safeDay > baseToday.getDate()) {
      safeDay = baseToday.getDate();
    }
    return `${y}-${pad2(m + 1)}-${pad2(safeDay)}`;
  };

  const sortOperations = (ops, sort) => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    const arr = ops.slice();
    arr.sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'amount') {
        cmp = a.amountMinor - b.amountMinor;
      } else if (sort.key === 'category') {
        cmp = a.category.localeCompare(b.category, 'ru', { sensitivity: 'base' });
      } else { // date
        cmp = a.date.localeCompare(b.date);
      }
      if (cmp === 0) {
        // tie-breaker: date desc, then createdAt desc
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return -dateCmp;
        return (a.createdAt || 0) - (b.createdAt || 0);
      }
      // For date default desc feels natural; dir already applied
      if (sort.key === 'date') return cmp * dir;
      // For amount/category also apply dir, but tie-breakers keep newest first
      if (cmp !== 0) return cmp * dir;
      return 0;
    });
    // Special case: when sorting by date desc we want newest first; asc oldest first.
    // Already handled. For non-date sorts, tie-break is date desc then createdAt desc (newest first) which is good.
    if (sort.key !== 'date') {
      // Stable-ish tie-break already present; but ensure deterministic: if cmp equal, keep newer first.
      // Our comparator above returns tie-break when cmp===0 (after dir) which is wrong. Fix by restructuring:
    }
    return arr;
  };

  const sortOperationsStable = (ops, sort) => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    return ops.slice().sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'amount') cmp = a.amountMinor - b.amountMinor;
      else if (sort.key === 'category') cmp = a.category.localeCompare(b.category, 'ru', { sensitivity: 'base' });
      else cmp = a.date.localeCompare(b.date);

      if (cmp !== 0) return cmp * dir;
      // tie-breakers: date desc, createdAt desc
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  };

  // --------------------------------------------------
  // STORAGE
  // --------------------------------------------------
  function storageAvailable() {
    try {
      const k = '__finance_test__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadJSON(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    if (!state.storageAvailable) return false;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      state.lastSavedAt = Date.now();
      return true;
    } catch (e) {
      showStorageBanner();
      state.storageAvailable = false;
      return false;
    }
  }

  function showStorageBanner() {
    const banner = $('#storageBanner');
    if (banner) banner.style.display = 'flex';
  }

  function persistOperations() {
    saveJSON(STORAGE_KEYS.operations, state.operations);
    renderFooterMeta();
  }
  function persistViews() { saveJSON(STORAGE_KEYS.views, state.views); }
  function persistSettings() { saveJSON(STORAGE_KEYS.settings, state.settings); }

  // --------------------------------------------------
  // SEED DATA
  // --------------------------------------------------
  function buildSeedOperations() {
    const specs = [
      // current month (0)
      [0, 1, 'expense', 'Аренда', 25000, 'Аренда квартиры'],
      [0, 3, 'expense', 'Коммуналка', 6200, 'Электричество, вода, отопление'],
      [0, 4, 'expense', 'Подписки', 299, 'Яндекс Плюс'],
      [0, 4, 'expense', 'Подписки', 199, 'iCloud 200 ГБ'],
      [0, 5, 'expense', 'Продукты', 3420, 'Пятёрочка, закупка на неделю'],
      [0, 6, 'expense', 'Транспорт', 1200, 'Пополнение тройки'],
      [0, 7, 'expense', 'Кафе и рестораны', 890, 'Обед с коллегами'],
      [0, 8, 'expense', 'Продукты', 2180, 'ВкусВилл'],
      [0, 9, 'income', 'Фриланс', 25000, 'Лендинг для кофейни'],
      [0, 10, 'income', 'Зарплата', 60000, 'Аванс'],
      [0, 11, 'expense', 'Связь', 650, 'Мобильная связь'],
      [0, 12, 'expense', 'Развлечения', 1500, 'Кино'],
      [0, 13, 'expense', 'Продукты', 2760, 'Рынок, овощи и фрукты'],
      [0, 14, 'expense', 'Здоровье', 1800, 'Аптека'],
      // previous month (-1)
      [-1, 1, 'expense', 'Аренда', 25000, 'Аренда квартиры'],
      [-1, 3, 'expense', 'Коммуналка', 5900, 'Ноябрь'],
      [-1, 4, 'expense', 'Подписки', 299, 'Яндекс Плюс'],
      [-1, 4, 'expense', 'Подписки', 199, 'iCloud'],
      [-1, 5, 'expense', 'Продукты', 3150, 'Закупка'],
      [-1, 8, 'expense', 'Одежда', 4900, 'Зимняя куртка'],
      [-1, 10, 'income', 'Зарплата', 60000, 'Аванс'],
      [-1, 12, 'expense', 'Транспорт', 1200, 'Проездной'],
      [-1, 15, 'expense', 'Продукты', 2890, 'Супермаркет'],
      [-1, 18, 'income', 'Премия', 20000, 'Квартальная премия'],
      [-1, 20, 'expense', 'Образование', 3500, 'Курс английского'],
      [-1, 22, 'expense', 'Кафе и рестораны', 1240, 'Ужин'],
      [-1, 25, 'income', 'Зарплата', 95000, 'Зарплата'],
      [-1, 27, 'expense', 'Продукты', 3310, 'Закупка'],
      // two months ago (-2)
      [-2, 1, 'expense', 'Аренда', 25000, 'Аренда квартиры'],
      [-2, 3, 'expense', 'Коммуналка', 5400, 'Октябрь'],
      [-2, 5, 'expense', 'Продукты', 2980, 'Закупка'],
      [-2, 10, 'income', 'Зарплата', 60000, 'Аванс'],
      [-2, 14, 'income', 'Подработка', 12000, 'Сборка мебели'],
      [-2, 16, 'expense', 'Здоровье', 2600, 'Стоматолог'],
      [-2, 20, 'expense', 'Продукты', 3050, 'Супермаркет'],
      [-2, 25, 'income', 'Зарплата', 95000, 'Зарплата'],
      [-2, 28, 'income', 'Подарок', 5000, 'День рождения'],
    ];

    const baseTs = Date.now() - 1000 * 60 * 60 * 24 * 10;
    return specs.map((s, i) => {
      const [offset, day, type, category, amount, comment] = s;
      const date = makeDateForMonthOffset(offset, day);
      const ts = baseTs + i * 60000;
      return {
        id: uid(),
        type,
        amountMinor: Math.round(amount * 100),
        category,
        date,
        comment,
        createdAt: ts,
        updatedAt: ts,
      };
    });
  }

  function seedIfNeeded() {
    const seeded = loadJSON(STORAGE_KEYS.seeded, null);
    const ops = loadJSON(STORAGE_KEYS.operations, null);
    if (seeded === '1' && Array.isArray(ops)) {
      state.operations = sanitizeOperations(ops);
      state.views = sanitizeViews(loadJSON(STORAGE_KEYS.views, []));
      state.settings = sanitizeSettings(loadJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS));
      return;
    }
    // First run or corrupted seed flag: seed demo data
    state.settings = sanitizeSettings(loadJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS));
    state.views = sanitizeViews(loadJSON(STORAGE_KEYS.views, []));
    state.operations = buildSeedOperations();
    persistOperations();
    persistViews();
    persistSettings();
    saveJSON(STORAGE_KEYS.seeded, '1');
  }

  function resetDemoData() {
    state.operations = buildSeedOperations();
    state.selectedIds.clear();
    state.activeViewId = null;
    state.filters = { type: 'all', category: 'all', month: 'all', query: '' };
    state.sort = { key: 'date', dir: 'desc' };
    persistOperations();
    saveJSON(STORAGE_KEYS.seeded, '1');
    clearUndo(true);
    syncFilterControls();
    renderAll();
    showToast('Демо-данные восстановлены', 'success');
  }

  // --------------------------------------------------
  // SANITIZATION / VALIDATION
  // --------------------------------------------------
  function sanitizeSettings(raw) {
    const s = { ...DEFAULT_SETTINGS };
    if (raw && typeof raw === 'object') {
      if (raw.theme === 'light' || raw.theme === 'dark') s.theme = raw.theme;
      if (CURRENCIES[raw.currency]) s.currency = raw.currency;
    }
    return s;
  }

  function isValidDateISO(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    return !!parseDateLocal(iso);
  }

  function sanitizeOperation(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'income' || raw.type === 'expense' ? raw.type : null;
    if (!type) return null;
    const amountMinor = Number(raw.amountMinor);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > 999999999 * 100) return null;
    const category = typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : null;
    if (!category) return null;
    const date = isValidDateISO(raw.date) ? raw.date : null;
    if (!date) return null;
    const comment = typeof raw.comment === 'string' ? raw.comment.slice(0, 200) : '';
    const createdAt = Number(raw.createdAt) || Date.now();
    const updatedAt = Number(raw.updatedAt) || createdAt;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : uid();
    return { id, type, amountMinor, category, date, comment, createdAt, updatedAt };
  }

  function sanitizeOperations(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const op = sanitizeOperation(item);
      if (!op) continue;
      if (seen.has(op.id)) op.id = uid();
      seen.add(op.id);
      out.push(op);
    }
    return out;
  }

  function sanitizeViews(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const names = new Set();
    for (const v of raw) {
      if (!v || typeof v !== 'object') continue;
      const name = typeof v.name === 'string' ? v.name.trim().slice(0, 30) : '';
      if (!name || names.has(name.toLowerCase())) continue;
      const filters = v.filters && typeof v.filters === 'object' ? v.filters : {};
      const sort = v.sort && typeof v.sort === 'object' ? v.sort : {};
      const view = {
        id: typeof v.id === 'string' && v.id ? v.id : uid(),
        name,
        filters: {
          type: ['all', 'income', 'expense'].includes(filters.type) ? filters.type : 'all',
          category: typeof filters.category === 'string' && filters.category ? filters.category : 'all',
          month: typeof filters.month === 'string' && filters.month ? filters.month : 'all',
          query: typeof filters.query === 'string' ? filters.query.slice(0, 100) : '',
        },
        sort: {
          key: ['date', 'category', 'amount'].includes(sort.key) ? sort.key : 'date',
          dir: sort.dir === 'asc' ? 'asc' : 'desc',
        },
        createdAt: Number(v.createdAt) || Date.now(),
      };
      names.add(name.toLowerCase());
      out.push(view);
    }
    return out;
  }

  // --------------------------------------------------
  // FILTERING / DERIVED DATA
  // --------------------------------------------------
  function getFilteredOperations() {
    const q = normalizeText(state.filters.query);
    return state.operations.filter((op) => {
      if (state.filters.type !== 'all' && op.type !== state.filters.type) return false;
      if (state.filters.category !== 'all' && op.category !== state.filters.category) return false;
      if (state.filters.month !== 'all' && monthKeyFromDate(op.date) !== state.filters.month) return false;
      if (q) {
        const hay = normalizeText(op.category + ' ' + (op.comment || ''));
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getDisplayedOperations() {
    return sortOperationsStable(getFilteredOperations(), state.sort);
  }

  function computeTotals(ops) {
    let income = 0;
    let expense = 0;
    for (const op of ops) {
      if (op.type === 'income') income += op.amountMinor;
      else expense += op.amountMinor;
    }
    return { income, expense, balance: income - expense, count: ops.length };
  }

  function computeBalanceAllTime() {
    let total = 0;
    for (const op of state.operations) total += op.type === 'income' ? op.amountMinor : -op.amountMinor;
    return total;
  }

  function getMonthTotals(ym) {
    let income = 0;
    let expense = 0;
    for (const op of state.operations) {
      if (monthKeyFromDate(op.date) !== ym) continue;
      if (op.type === 'income') income += op.amountMinor;
      else expense += op.amountMinor;
    }
    return { income, expense };
  }

  function getDeltaInfo() {
    // Compare selected month with previous calendar month.
    // If "all months" selected, compare current month with previous.
    const baseMonth = state.filters.month !== 'all' ? state.filters.month : currentMonthKey();
    const prev = prevMonthKey(baseMonth);
    const curTotals = getMonthTotals(baseMonth);
    const prevTotals = getMonthTotals(prev);
    return { baseMonth, prevMonth: prev, curTotals, prevTotals };
  }

  function percentDelta(cur, prev) {
    if (prev === 0) return null;
    return ((cur - prev) / prev) * 100;
  }

  function getAvailableMonths() {
    const set = new Set();
    for (const op of state.operations) {
      const mk = monthKeyFromDate(op.date);
      if (/^\d{4}-\d{2}$/.test(mk)) set.add(mk);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }
  function getAvailableCategoriesForType(type) {
    // from data, filtered by type; fallback to known categories
    const set = new Set();
    for (const op of state.operations) {
      if (type === 'all' || op.type === type) set.add(op.category);
    }
    // Ensure base categories present for the selected type context
    if (type === 'income') CATEGORIES.income.forEach(c => set.add(c.name));
    else if (type === 'expense') CATEGORIES.expense.forEach(c => set.add(c.name));
    else ALL_CATEGORIES.forEach(c => set.add(c.name));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }
  // --------------------------------------------------
  // DOM REFS
  // --------------------------------------------------
  const refs = {
    header: $('#appHeader'),
    navLinks: $$('.nav-link[data-nav]'),
    currencySelect: $('#currencySelect'),
    themeToggle: $('#themeToggle'),
    addOpBtn: $('#addOpBtn'),
    fabAdd: $('#fabAdd'),
    exportBtn: $('#exportBtn'),
    exportDropdown: $('#exportDropdown'),
    importBtn: $('#importBtn'),
    importInput: $('#importInput'),
    footerExportJson: $('#footerExportJson'),
    footerExportCsv: $('#footerExportCsv'),
    footerImport: $('#footerImport'),
    resetDemoBtn: $('#resetDemoBtn'),

    balanceValue: $('#balanceValue'),
    balanceNote: $('#balanceNote'),
    balanceSpark: $('#balanceSpark'),
    incomeValue: $('#incomeValue'),
    expenseValue: $('#expenseValue'),
    incomeDelta: $('#incomeDelta'),
    expenseDelta: $('#expenseDelta'),
    savingsValue: $('#savingsValue'),
    savingsAmountValue: $('#savingsAmountValue'),
    savingsBar: $('#savingsBar'),
    savingsNote: $('#savingsNote'),
    operationsCountLabel: $('#operationsCountLabel'),
    periodLabel: $('#periodLabel'),
    periodPill: $('#periodPill'),
    currentDateLabel: $('#currentDateLabel'),
    yearLabel: $('#yearLabel'),

    form: $('#operationForm'),
    formTitle: $('#formTitle'),
    formModeBadge: $('#formModeBadge'),
    opId: $('#opId'),
    amountInput: $('#opAmount'),
    amountSuffix: $('#amountSuffix'),
    categorySelect: $('#opCategory'),
    categoryLeadingIcon: $('#categoryLeadingIcon'),
    dateInput: $('#opDate'),
    commentInput: $('#opComment'),
    commentCounter: $('#commentCounter'),
    submitOpBtn: $('#submitOpBtn'),
    submitOpLabel: $('#submitOpLabel'),
    cancelEditBtn: $('#cancelEditBtn'),
    amountError: $('#amountError'),
    categoryError: $('#categoryError'),
    dateError: $('#dateError'),
    commentError: $('#commentError'),

    searchInput: $('#searchInput'),
    filterCategory: $('#filterCategory'),
    filterMonth: $('#filterMonth'),
    resetFiltersBtn: $('#resetFiltersBtn'),
    typeRadios: $$('input[name="filterType"]'),
    opTypeRadios: $$('input[name="opType"]'),

    viewsChips: $('#viewsChips'),
    saveViewBtn: $('#saveViewBtn'),
    saveViewPopover: $('#saveViewPopover'),
    viewNameInput: $('#viewNameInput'),
    confirmSaveViewBtn: $('#confirmSaveViewBtn'),
    cancelSaveViewBtn: $('#cancelSaveViewBtn'),
    viewNameError: $('#viewNameError'),

    tableWrap: $('#tableWrap'),
    ledgerBody: $('#ledgerBody'),
    cardsList: $('#cardsList'),
    emptyState: $('#emptyState'),
    emptyTitle: $('#emptyTitle'),
    emptyText: $('#emptyText'),
    emptyActionBtn: $('#emptyActionBtn'),
    emptyActionLabel: $('#emptyActionLabel'),
    selectAllCheckbox: $('#selectAllCheckbox'),
    sortButtons: $$('.sort-btn[data-sort]'),
    sortHeaders: $$('th.sortable[data-sort]'),

    bulkBar: $('#bulkBar'),
    bulkCount: $('#bulkCount'),
    bulkDeleteBtn: $('#bulkDeleteBtn'),
    bulkClearBtn: $('#bulkClearBtn'),

    drawerOverlay: $('#drawerOverlay'),
    drawerBody: $('#drawerBody'),
    drawerTitle: $('#drawerTitle'),
    drawerEyebrow: $('#drawerEyebrow'),
    drawerClose: $('#drawerClose'),

    modalOverlay: $('#modalOverlay'),
    modalIconWrap: $('#modalIconWrap'),
    modalTitle: $('#modalTitle'),
    modalMessage: $('#modalMessage'),
    modalExtra: $('#modalExtra'),
    modalCancel: $('#modalCancel'),
    modalConfirm: $('#modalConfirm'),

    toastContainer: $('#toastContainer'),
    storageBanner: $('#storageBanner'),

    donutChart: $('#donutChart'),
    donutSlices: $('#donutSlices'),
    donutLabels: $('#donutLabels'),
    donutTotal: $('#donutTotal'),
    donutLegend: $('#donutLegend'),
    donutEmpty: $('#donutEmpty'),
    donutTooltip: $('#donutTooltip'),
    donutPeriodLabel: $('#donutPeriodLabel'),
    barsChart: $('#barsChart'),
    barTooltip: $('#barTooltip'),
    topCategories: $('#topCategories'),
    topEmpty: $('#topEmpty'),
    expenseCategoryTable: $('#expenseCategoryTable'),
    incomeCategoryTable: $('#incomeCategoryTable'),
    incomePeriodLabel: $('#incomePeriodLabel'),
    calendarGrid: $('#calendarGrid'),
    calendarMonthLabel: $('#calendarMonthLabel'),

    footerCount: $('#footerCount'),
    footerSaved: $('#footerSaved'),
  };

  // --------------------------------------------------
  // TOASTS
  // --------------------------------------------------
  function showToast(message, type = 'info', opts = {}) {
    const { duration = 4000, actionLabel = null, onAction = null, progress = false, id = null } = opts;
    const container = refs.toastContainer;
    while (container.children.length >= 3) container.removeChild(container.firstElementChild);

    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    if (id) el.dataset.toastId = id;
    const iconMap = { success: 'check', danger: 'alert', info: 'info' };
    el.innerHTML = `
      <div class="toast-row">
        <div class="toast-icon"><svg class="icon" aria-hidden="true"><use href="#i-${iconMap[type] || 'info'}"/></svg></div>
        <div class="toast-content">
          <div class="toast-message">${escapeHTML(message)}</div>
          ${actionLabel ? '<div class="toast-actions"><button type="button" class="toast-action-btn"></button></div>' : ''}
        </div>
        <button type="button" class="toast-close" aria-label="Закрыть уведомление"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>
      </div>
      ${progress ? '<div class="toast-progress"><div class="toast-progress-bar"></div></div>' : ''}
    `;
    const closeBtn = $('.toast-close', el);
    closeBtn.addEventListener('click', () => dismissToast(el));
    if (actionLabel) {
      const actionBtn = $('.toast-action-btn', el);
      actionBtn.textContent = actionLabel;
      actionBtn.addEventListener('click', () => { if (onAction) onAction(); });
    }

    let remaining = duration;
    let started = Date.now();
    let timer = null;
    const progressBar = $('.toast-progress-bar', el);

    const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const start = () => {
      clearTimer();
      if (!duration || duration <= 0) return;
      started = Date.now();
      timer = setTimeout(() => dismissToast(el), remaining);
      if (progressBar) {
        progressBar.style.transition = 'none';
        progressBar.style.transform = 'scaleX(' + (remaining / duration) + ')';
        progressBar.getBoundingClientRect();
        progressBar.style.transition = 'transform ' + remaining + 'ms linear';
        progressBar.style.transform = 'scaleX(0)';
      }
    };
    const pause = () => {
      if (!timer) return;
      clearTimer();
      const elapsed = Date.now() - started;
      remaining = Math.max(0, remaining - elapsed);
      if (progressBar) {
        progressBar.style.transition = 'none';
        progressBar.style.transform = 'scaleX(' + (remaining / duration) + ')';
      }
    };
    if (duration && duration > 0) {
      el.addEventListener('mouseenter', pause);
      el.addEventListener('mouseleave', start);
      el.addEventListener('focusin', pause);
      el.addEventListener('focusout', start);
    }
    container.appendChild(el);
    start();
    return { el, dismiss: () => dismissToast(el), pause, start, getRemaining: () => remaining };
  }

  function dismissToast(el) {
    if (!el || el._leaving) return;
    el._leaving = true;
    el.classList.add('is-leaving');
    const remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
    el.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 250);
  }


  // --------------------------------------------------
  // RENDER: SUMMARY
  // --------------------------------------------------
  function animateCountUp(el, from, to, formatter) {
    if (!el) return;
    if (el._raf) cancelAnimationFrame(el._raf);
    if (isReducedMotion()) {
      el.textContent = formatter(to);
      return;
    }
    const start = performance.now();
    const dur = 500;
    const tick = (now) => {
      const t = clamp((now - start) / dur, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatter(from + (to - from) * eased);
      if (t < 1) el._raf = requestAnimationFrame(tick);
      else el._raf = null;
    };
    el._raf = requestAnimationFrame(tick);
  }

  function renderSummary() {
    const filtered = getFilteredOperations();
    const totals = computeTotals(filtered);
    const balance = computeBalanceAllTime();
    const prevBalance = refs.balanceValue._value ?? balance;

    refs.balanceValue._value = balance;
    animateCountUp(refs.balanceValue, prevBalance, balance, (v) => formatMoney(Math.round(v)));
    refs.balanceValue.classList.toggle('balance-negative', balance < 0);
    refs.balanceNote.textContent = `Доходы минус расходы по всем ${state.operations.length} операциям`;

    animateCountUp(refs.incomeValue, refs.incomeValue._value ?? totals.income, totals.income, (v) => formatMoney(Math.round(v)));
    refs.incomeValue._value = totals.income;
    animateCountUp(refs.expenseValue, refs.expenseValue._value ?? totals.expense, totals.expense, (v) => formatMoney(Math.round(v)));
    refs.expenseValue._value = totals.expense;

    const { curTotals, prevTotals } = getDeltaInfo();
    const incomeDelta = percentDelta(curTotals.income, prevTotals.income);
    const expenseDelta = percentDelta(curTotals.expense, prevTotals.expense);

    renderDelta(refs.incomeDelta, incomeDelta, 'income');
    renderDelta(refs.expenseDelta, expenseDelta, 'expense');

    const savingsAmount = totals.income - totals.expense;
    const prevSavingsAmount = refs.savingsAmountValue._value ?? savingsAmount;
    refs.savingsAmountValue._value = savingsAmount;
    animateCountUp(refs.savingsAmountValue, prevSavingsAmount, savingsAmount, (v) => formatMoney(Math.round(v)));

    const savingsPct = totals.income > 0 ? (savingsAmount / totals.income) * 100 : null;
    if (savingsPct === null) {
      refs.savingsValue.textContent = '—';
      refs.savingsBar.style.width = '0%';
      refs.savingsBar.className = 'savings-bar-fill';
      refs.savingsNote.textContent = 'Доходов за период нет';
    } else {
      animateCountUp(refs.savingsValue, refs.savingsValue._value ?? savingsPct, savingsPct, (v) => `${v >= 0 ? '' : '−'}${Math.abs(v).toFixed(1).replace('.', ',')} %`);
      refs.savingsValue._value = savingsPct;
      const w = clamp(Math.abs(savingsPct), 0, 100);
      refs.savingsBar.style.width = `${w}%`;
      refs.savingsBar.className = 'savings-bar-fill' + (savingsPct < 0 ? ' is-negative' : savingsPct >= 20 ? ' is-good' : '');
      refs.savingsNote.textContent = savingsPct >= 0 ? 'Доля свободных средств за период' : 'Расходы превысили доходы';
    }

    const n = totals.count;
    refs.operationsCountLabel.textContent = `${n} ${pluralRu(n, 'операция', 'операции', 'операций')}`;
    const period = state.filters.month !== 'all' ? formatMonthLabel(state.filters.month) : 'все месяцы';
    refs.periodLabel.textContent = `период: ${period}`;
    refs.periodPill.textContent = period;
  }

  function pluralRu(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function renderDelta(el, pct, kind) {
    el.innerHTML = '';
    if (pct === null) {
      el.innerHTML = '<span class="delta-muted">— к прошлому месяцу</span>';
      return;
    }
    const up = pct >= 0;
    const isBad = kind === 'expense' ? up : !up;
    const cls = isBad
      ? (kind === 'expense' ? 'delta-up-expense' : 'delta-down-income')
      : (kind === 'expense' ? 'delta-down-expense' : 'delta-up-income');
    const icon = up ? 'arrow-up' : 'arrow-down';
    const sign = up ? '▲' : '▼';
    const abs = Math.abs(pct).toFixed(1).replace('.', ',');
    const span = document.createElement('span');
    span.className = cls;
    span.innerHTML = `<svg class="icon delta-icon" aria-hidden="true"><use href="#i-${icon}"/></svg> ${sign} ${abs} % <span class="delta-muted">к прошлому мес.</span>`;
    el.appendChild(span);
  }

  // --------------------------------------------------
  // RENDER: FILTER CONTROLS
  // --------------------------------------------------
  function syncFilterControls() {
    refs.typeRadios.forEach((r) => { r.checked = r.value === state.filters.type; });
    refs.searchInput.value = state.filters.query;
    updateFilterCategoryOptions();
    updateFilterMonthOptions();
    refs.resetFiltersBtn.style.display = filtersActive() ? '' : 'none';
  }

  function filtersActive() {
    const f = state.filters;
    return f.type !== 'all' || f.category !== 'all' || f.month !== 'all' || !!f.query;
  }

  function updateFilterCategoryOptions() {
    const cats = getAvailableCategoriesForType(state.filters.type);
    const prev = refs.filterCategory.value;
    refs.filterCategory.innerHTML = '<option value="all">Все категории</option>' + cats
      .map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    if (state.filters.category !== 'all' && cats.includes(state.filters.category)) {
      refs.filterCategory.value = state.filters.category;
    } else {
      if (state.filters.category !== 'all') {
        state.filters.category = 'all';
      }
      refs.filterCategory.value = 'all';
    }
    void prev;
  }

  function updateFilterMonthOptions() {
    const months = getAvailableMonths();
    refs.filterMonth.innerHTML = '<option value="all">Все месяцы</option>' + months
      .map((m) => `<option value="${m}">${escapeHTML(formatMonthLabel(m))}</option>`).join('');
    if (state.filters.month !== 'all' && months.includes(state.filters.month)) {
      refs.filterMonth.value = state.filters.month;
    } else {
      if (state.filters.month !== 'all') state.filters.month = 'all';
      refs.filterMonth.value = 'all';
    }
  }

  // --------------------------------------------------
  // RENDER: TABLE / CARDS
  // --------------------------------------------------
  function highlightText(text, query) {
    if (!query) return escapeHTML(text);
    const safe = escapeHTML(text);
    const q = escapeHTML(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safe.replace(new RegExp(`(${q})`, 'gi'), '<mark class="search-hit">$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  function categoryIconHTML(op, cssClass = 'cat-icon') {
    const cat = getCategory(op.category);
    const income = op.type === 'income';
    return `<span class="${cssClass} ${income ? 'is-income' : 'is-expense'}"><svg class="icon" aria-hidden="true"><use href="#i-${cat.icon}"/></svg></span>`;
  }

  function amountHTML(op, className = '') {
    const cls = op.type === 'income' ? 'amount-income' : 'amount-expense';
    const sign = op.type === 'income' ? '+' : '−';
    return `<span class="amount-cell ${cls} ${className}">${sign}${formatMoney(op.amountMinor)}</span>`;
  }

  function renderLedger() {
    const ops = getDisplayedOperations();
    const q = state.filters.query;
    const groupingEnabled = state.sort.key === 'date';

    const tableFrag = document.createDocumentFragment();
    const cardFrag = document.createDocumentFragment();

    // Pre-compute group summaries so headers can be rendered before their rows.
    const groupMeta = new Map();
    if (groupingEnabled) {
      for (const op of ops) {
        let g = groupMeta.get(op.date);
        if (!g) {
          g = { key: op.date, label: formatRelativeDateGroup(op.date), count: 0, net: 0 };
          groupMeta.set(op.date, g);
        }
        g.count += 1;
        g.net += op.type === 'income' ? op.amountMinor : -op.amountMinor;
      }
    }
    let currentGroup = null;

    const appendGroupHeader = (group) => {
      const tr = document.createElement('tr');
      tr.className = 'group-row';
      tr.innerHTML = `
        <td colspan="7">
          <div class="group-row-inner">
            <span class="group-label">${escapeHTML(group.label)} <span class="group-count">· ${group.count}</span></span>
            <span class="group-sum">${group.count ? `${group.net >= 0 ? '+' : '−'}${formatMoney(Math.abs(group.net))}` : ''}</span>
          </div>
        </td>`;
      tableFrag.appendChild(tr);
    };

    for (const op of ops) {
      const selected = state.selectedIds.has(op.id);
      const isNew = state.lastRenderedIds.size && !state.lastRenderedIds.has(op.id) && state.flashIds && state.flashIds.has(op.id);
      const flashCls = isNew ? ` flash-${op.type}` : '';

      // Grouping row — inserted before the first row of the group.
      if (groupingEnabled) {
        const groupKey = op.date;
        if (!currentGroup || currentGroup.key !== groupKey) {
          currentGroup = groupMeta.get(groupKey);
          appendGroupHeader(currentGroup);
        }
      }

      // Desktop table row
      const tr = document.createElement('tr');
      tr.dataset.id = op.id;
      tr.className = (selected ? 'is-selected ' : '') + (isNew ? `is-new${flashCls}` : '');
      tr.innerHTML = `
        <td class="col-check">
          <label class="checkbox-wrap">
            <input type="checkbox" data-select="${op.id}" ${selected ? 'checked' : ''} aria-label="Выбрать операцию ${escapeHTML(op.category)}">
            <span class="checkbox-custom" aria-hidden="true"></span>
          </label>
        </td>
        <td class="col-date date-cell" data-open="${op.id}">
          <span class="date-main">${escapeHTML(formatDateShort(op.date))}</span>
          <span class="date-sub">${escapeHTML(formatWeekdayShort(op.date))}</span>
        </td>
        <td class="col-category" data-open="${op.id}">
          <div class="cat-cell">${categoryIconHTML(op)}<span class="cat-name">${highlightText(op.category, q)}</span></div>
        </td>
        <td class="col-comment" data-open="${op.id}">
          <span class="comment-text ${op.comment ? '' : 'comment-empty'}">${op.comment ? highlightText(op.comment, q) : '—'}</span>
        </td>
        <td class="col-type" data-open="${op.id}">
          <span class="type-badge type-badge-${op.type}">${op.type === 'income' ? 'Доход' : 'Расход'}</span>
        </td>
        <td class="col-amount" data-open="${op.id}">${amountHTML(op)}</td>
        <td class="col-actions">
          <div class="row-actions">
            <button class="row-action-btn" type="button" data-action="edit" data-id="${op.id}" aria-label="Редактировать" title="Редактировать"><svg class="icon" aria-hidden="true"><use href="#i-edit"/></svg></button>
            <button class="row-action-btn" type="button" data-action="duplicate" data-id="${op.id}" aria-label="Дублировать" title="Дублировать"><svg class="icon" aria-hidden="true"><use href="#i-copy"/></svg></button>
            <button class="row-action-btn row-action-delete" type="button" data-action="delete" data-id="${op.id}" aria-label="Удалить" title="Удалить"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
          </div>
        </td>`;
      tableFrag.appendChild(tr);

      // Mobile card
      const card = document.createElement('div');
      card.className = 'op-card' + (selected ? ' is-selected' : '') + (isNew ? ` is-new${flashCls}` : '');
      card.dataset.cardId = op.id;
      card.innerHTML = `
        <div class="op-card-top">
          <div class="op-card-left">
            <label class="checkbox-wrap op-card-check">
              <input type="checkbox" data-select="${op.id}" ${selected ? 'checked' : ''} aria-label="Выбрать операцию ${escapeHTML(op.category)}">
              <span class="checkbox-custom" aria-hidden="true"></span>
            </label>
            <div class="op-card-info">
              <div class="op-card-cat">${categoryIconHTML(op)}<span class="op-card-cat-name">${highlightText(op.category, q)}</span></div>
              <div class="op-card-date">${escapeHTML(formatDateShort(op.date))}, ${escapeHTML(formatWeekdayShort(op.date))} · ${op.type === 'income' ? 'Доход' : 'Расход'}</div>
            </div>
          </div>
          ${amountHTML(op, 'op-card-amount')}
        </div>
        <div class="op-card-bottom">
          <div class="op-card-comment">${op.comment ? highlightText(op.comment, q) : 'Без комментария'}</div>
          <div class="op-card-actions">
            <button class="row-action-btn" type="button" data-action="edit" data-id="${op.id}" aria-label="Редактировать"><svg class="icon" aria-hidden="true"><use href="#i-edit"/></svg></button>
            <button class="row-action-btn" type="button" data-action="duplicate" data-id="${op.id}" aria-label="Дублировать"><svg class="icon" aria-hidden="true"><use href="#i-copy"/></svg></button>
            <button class="row-action-btn row-action-delete" type="button" data-action="delete" data-id="${op.id}" aria-label="Удалить"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
          </div>
        </div>`;
      cardFrag.appendChild(card);
    }

    refs.ledgerBody.replaceChildren(tableFrag);
    refs.cardsList.replaceChildren(cardFrag);

    // Empty state
    const noOpsAtAll = state.operations.length === 0;
    const nothingFound = state.operations.length > 0 && ops.length === 0;
    refs.emptyState.style.display = (noOpsAtAll || nothingFound) ? 'flex' : 'none';
    if (noOpsAtAll) {
      refs.emptyTitle.textContent = 'Операций пока нет';
      refs.emptyText.textContent = 'Добавьте первую запись, чтобы увидеть баланс, аналитику и историю.';
      refs.emptyActionLabel.textContent = 'Добавить первую';
      refs.emptyActionBtn.dataset.mode = 'create';
    } else if (nothingFound) {
      refs.emptyTitle.textContent = 'Ничего не найдено';
      refs.emptyText.textContent = 'Попробуйте изменить поиск или сбросить фильтры.';
      refs.emptyActionLabel.textContent = 'Сбросить фильтры';
      refs.emptyActionBtn.dataset.mode = 'reset';
    }

    updateBulkBar();
    updateSortIndicators();
    state.lastRenderedIds = new Set(ops.map((o) => o.id));
    if (state.flashIds) state.flashIds.clear();
  }

  function updateSortIndicators() {
    for (const th of refs.sortHeaders) {
      const key = th.dataset.sort;
      const active = state.sort.key === key;
      th.setAttribute('aria-sort', active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
      const icon = $('.sort-icon use', th);
      if (icon) icon.setAttribute('href', active ? (state.sort.dir === 'asc' ? '#i-arrow-up' : '#i-arrow-down') : '#i-sort');
    }
  }

  function updateBulkBar() {
    const visibleIds = new Set(getDisplayedOperations().map((o) => o.id));
    state.selectedIds.forEach((id) => { if (!visibleIds.has(id)) state.selectedIds.delete(id); });
    const n = state.selectedIds.size;
    refs.bulkBar.classList.toggle('is-visible', n > 0);
    refs.bulkBar.setAttribute('aria-hidden', String(n === 0));
    refs.bulkCount.textContent = `Выбрано: ${n}`;
    const all = refs.selectAllCheckbox;
    if (n === 0) {
      all.checked = false;
      all.indeterminate = false;
    } else if (n >= visibleIds.size) {
      all.checked = true;
      all.indeterminate = false;
    } else {
      all.checked = false;
      all.indeterminate = true;
    }
    $$('[data-select]').forEach((cb) => { cb.checked = state.selectedIds.has(cb.dataset.select); });
  }


  // --------------------------------------------------
  // RENDER: SAVED VIEWS
  // --------------------------------------------------
  function renderViews() {
    const frag = document.createDocumentFragment();
    if (state.views.length === 0) {
      const hint = document.createElement('span');
      hint.style.cssText = 'font-size:12px;color:var(--ink-2)';
      hint.textContent = 'Сохраните текущие фильтры, чтобы возвращаться к ним в один клик';
      frag.appendChild(hint);
    }
    for (const view of state.views) {
      const active = state.activeViewId === view.id;
      const chip = document.createElement('div');
      chip.className = 'view-chip' + (active ? ' is-active' : '');
      chip.draggable = true;
      chip.dataset.viewId = view.id;
      chip.setAttribute('aria-label', `Представление ${view.name}${active ? ', активно' : ''}`);
      chip.innerHTML = `
        <span class="view-chip-handle" title="Перетащите или используйте стрелки" aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-grip"/></svg></span>
        <button class="view-chip-main" type="button" data-view-action="apply" title="Применить представление">${escapeHTML(view.name)}</button>
        <button class="view-chip-btn" type="button" data-view-action="move-left" aria-label="Переместить влево" title="Переместить влево"><svg class="icon" aria-hidden="true"><use href="#i-chevron-left"/></svg></button>
        <button class="view-chip-btn" type="button" data-view-action="move-right" aria-label="Переместить вперёд" title="Переместить вперёд"><svg class="icon" aria-hidden="true"><use href="#i-chevron-right"/></svg></button>
        <button class="view-chip-btn" type="button" data-view-action="delete" aria-label="Удалить представление" title="Удалить"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>`;
      frag.appendChild(chip);
    }
    refs.viewsChips.replaceChildren(frag);
  }

  function applyView(view) {
    state.filters = { ...view.filters };
    state.sort = { ...view.sort };
    state.activeViewId = view.id;
    syncFilterControls();
    state.selectedIds.clear();
    renderAll();
  }

  function clearActiveViewIfFiltersChanged() {
    if (!state.activeViewId) return;
    const view = state.views.find((v) => v.id === state.activeViewId);
    if (!view) { state.activeViewId = null; return; }
    const f = view.filters;
    const s = view.sort;
    const same =
      f.type === state.filters.type &&
      f.category === state.filters.category &&
      f.month === state.filters.month &&
      normalizeText(f.query) === normalizeText(state.filters.query) &&
      s.key === state.sort.key && s.dir === state.sort.dir;
    if (!same) state.activeViewId = null;
  }

  function saveCurrentView(name) {
    const trimmed = String(name || '').trim().slice(0, 30);
    if (!trimmed) { refs.viewNameError.textContent = 'Введите название'; refs.viewNameInput.focus(); return false; }
    if (state.views.some((v) => v.name.toLowerCase() === trimmed.toLowerCase())) {
      refs.viewNameError.textContent = 'Вид с таким названием уже есть';
      refs.viewNameInput.focus();
      return false;
    }
    const view = {
      id: uid(),
      name: trimmed,
      filters: { ...state.filters },
      sort: { ...state.sort },
      createdAt: Date.now(),
    };
    state.views.push(view);
    state.activeViewId = view.id;
    persistViews();
    refs.viewNameError.textContent = '';
    refs.viewNameInput.value = '';
    closeSaveViewPopover();
    renderViews();
    showToast(`Представление В«${trimmed}В» сохранено`, 'success');
    return true;
  }

  function deleteView(viewId) {
    const idx = state.views.findIndex((v) => v.id === viewId);
    if (idx < 0) return;
    const [removed] = state.views.splice(idx, 1);
    if (state.activeViewId === viewId) state.activeViewId = null;
    persistViews();
    renderViews();
    showToast(`Представление В«${removed.name}В» удалено`, 'info', {
      duration: 6000, progress: true,
      actionLabel: 'Отменить',
      onAction: () => {
        state.views.splice(Math.min(idx, state.views.length), 0, removed);
        persistViews();
        renderViews();
        showToast('Представление восстановлено', 'success');
      },
    });
  }

  function moveView(viewId, delta) {
    const idx = state.views.findIndex((v) => v.id === viewId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= state.views.length) return;
    const [v] = state.views.splice(idx, 1);
    state.views.splice(target, 0, v);
    persistViews();
    renderViews();
  }

  function closeSaveViewPopover() {
    refs.saveViewPopover.classList.remove('is-open');
    refs.saveViewPopover.setAttribute('aria-hidden', 'true');
  }
  function openSaveViewPopover() {
    refs.viewNameError.textContent = '';
    refs.saveViewPopover.classList.add('is-open');
    refs.saveViewPopover.setAttribute('aria-hidden', 'false');
    refs.viewNameInput.value = '';
    refs.viewNameInput.focus();
  }

  // --------------------------------------------------
  // RENDER: CHARTS
  // --------------------------------------------------
  function getDonutData() {
    const filtered = getFilteredOperations();
    const map = new Map();
    for (const op of filtered) {
      if (op.type !== 'expense') continue;
      map.set(op.category, (map.get(op.category) || 0) + op.amountMinor);
    }
    const arr = Array.from(map, ([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
    if (arr.length <= 7) return arr.map((x, i) => ({ ...x, color: DONUT_COLORS[i], others: false }));
    const top = arr.slice(0, 7).map((x, i) => ({ ...x, color: DONUT_COLORS[i], others: false }));
    const rest = arr.slice(7).reduce((s, x) => s + x.amount, 0);
    top.push({ name: 'Остальные', amount: rest, color: DONUT_COLORS[7], others: true });
    return top;
  }

  function getBreakdownData(type) {
    const filtered = getFilteredOperations();
    const map = new Map();
    for (const op of filtered) {
      if (op.type !== type) continue;
      map.set(op.category, (map.get(op.category) || 0) + op.amountMinor);
    }
    const arr = Array.from(map, ([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
    if (arr.length <= 7) return arr.map((x, i) => ({ ...x, color: DONUT_COLORS[i], others: false }));
    const top = arr.slice(0, 7).map((x, i) => ({ ...x, color: DONUT_COLORS[i], others: false }));
    const rest = arr.slice(7).reduce((s, x) => s + x.amount, 0);
    top.push({ name: 'Остальные', amount: rest, color: DONUT_COLORS[7], others: true });
    return top;
  }

  function renderCategoryRows(tbody, data) {
    if (!tbody) return;
    const total = data.reduce((s, d) => s + d.amount, 0);
    if (!data.length || !total) {
      tbody.innerHTML = '<tr class="report-empty-row"><td colspan="3">Нет данных за выбранный период</td></tr>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const d of data) {
      const pct = (d.amount / total) * 100;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><span class="report-swatch" style="background:${d.color}"></span>${escapeHTML(d.name)}</td>
        <td class="report-pct">${pct.toFixed(1).replace('.', ',')} %</td>
        <td class="report-sum">${formatMoney(d.amount)}</td>`;
      frag.appendChild(tr);
    }
    tbody.replaceChildren(frag);
  }

  function renderReportTables() {
    renderCategoryRows(refs.expenseCategoryTable, getDonutData());
    renderCategoryRows(refs.incomeCategoryTable, getBreakdownData('income'));
    const period = state.filters.month !== 'all' ? formatMonthLabel(state.filters.month) : 'за выбранный период';
    if (refs.incomePeriodLabel) refs.incomePeriodLabel.textContent = period;
  }

  function renderCalendar() {
    if (!refs.calendarGrid) return;
    const monthKey = state.filters.month !== 'all' ? state.filters.month : currentMonthKey();
    const [year, month] = monthKey.split('-').map(Number);
    const days = new Date(year, month, 0).getDate();
    const first = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const totals = new Map();
    for (const op of state.operations) {
      if (op.date.slice(0, 7) !== monthKey) continue;
      const day = Number(op.date.slice(8, 10));
      const prev = totals.get(day) || { income: 0, expense: 0 };
      if (op.type === 'income') prev.income += op.amountMinor;
      else prev.expense += op.amountMinor;
      totals.set(day, prev);
    }
    if (refs.calendarMonthLabel) refs.calendarMonthLabel.textContent = formatMonthLabel(monthKey);

    const frag = document.createDocumentFragment();
    for (const label of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']) {
      const el = document.createElement('div');
      el.className = 'calendar-weekday';
      el.textContent = label;
      frag.appendChild(el);
    }
    for (let i = 0; i < first; i++) {
      const el = document.createElement('div');
      el.className = 'calendar-day is-empty';
      frag.appendChild(el);
    }
    for (let day = 1; day <= days; day++) {
      const t = totals.get(day) || { income: 0, expense: 0 };
      const net = t.income - t.expense;
      const el = document.createElement('div');
      el.className = 'calendar-day' + (net ? ' has-ops' : '') + (net > 0 ? ' is-income-day' : net < 0 ? ' is-expense-day' : '');
      el.innerHTML = `<span class="calendar-day-num">${day}</span>${net ? `<span class="calendar-day-sum">${net > 0 ? '+' : '−'}${formatMoney(Math.abs(net))}</span>` : ''}`;
      frag.appendChild(el);
    }
    refs.calendarGrid.replaceChildren(frag);
  }

  function polar(cx, cy, r, angleDeg) {
    const a = (angleDeg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  }

  function donutArcPath(cx, cy, rOuter, rInner, startAngle, endAngle) {
    const sweep = endAngle - startAngle;
    const segments = Math.max(1, Math.ceil(sweep / 90));
    const parts = [];
    for (let i = 0; i < segments; i++) {
      const a0 = startAngle + (sweep / segments) * i;
      const a1 = startAngle + (sweep / segments) * (i + 1);
      const p1 = polar(cx, cy, rOuter, a0);
      const p2 = polar(cx, cy, rOuter, a1);
      parts.push(`${i === 0 ? 'M' : 'L'} ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`, `A ${rOuter} ${rOuter} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`);
    }
    for (let i = segments - 1; i >= 0; i--) {
      const a0 = startAngle + (sweep / segments) * i;
      const a1 = startAngle + (sweep / segments) * (i + 1);
      const p3 = polar(cx, cy, rInner, a1);
      const p4 = polar(cx, cy, rInner, a0);
      parts.push(`L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`, `A ${rInner} ${rInner} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`);
    }
    parts.push('Z');
    return parts.join(' ');
  }

  function renderDonut() {
    const data = getDonutData();
    const total = data.reduce((s, d) => s + d.amount, 0);
    const hasData = data.length > 0 && total > 0;
    refs.donutChart.style.display = hasData ? '' : 'none';
    refs.donutLegend.style.display = hasData ? '' : 'none';
    refs.donutEmpty.style.display = hasData ? 'none' : '';
    refs.donutTotal.textContent = formatMoney(total);
    refs.donutPeriodLabel.textContent = state.filters.month !== 'all' ? formatMonthLabel(state.filters.month) : 'за выбранный период';

    const slicesFrag = document.createDocumentFragment();
    const labelsFrag = document.createDocumentFragment();
    if (hasData) {
      let angle = 0;
      const cx = 130, cy = 130, rOuter = 108, rInner = 68;
      for (const d of data) {
        const pct = d.amount / total;
        const sweep = pct * 360;
        const start = angle;
        const end = angle + sweep;
        angle = end;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', donutArcPath(cx, cy, rOuter, rInner, start, end));
        path.setAttribute('fill', d.color);
        path.setAttribute('class', 'donut-slice');
        path.dataset.name = d.name;
        path.dataset.amount = String(d.amount);
        path.dataset.pct = String(pct * 100);
        if (!isReducedMotion()) {
          path.style.opacity = '0';
          requestAnimationFrame(() => {
            path.style.transition = 'opacity 220ms ease';
            path.style.opacity = '1';
          });
        }
        slicesFrag.appendChild(path);

        if (pct * 100 >= 4) {
          const mid = (start + end) / 2;
          const pos = polar(cx, cy, rOuter + 14, mid);
          const lineStart = polar(cx, cy, rOuter + 2, mid);
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', String(lineStart.x)); line.setAttribute('y1', String(lineStart.y));
          line.setAttribute('x2', String(pos.x)); line.setAttribute('y2', String(pos.y));
          line.setAttribute('class', 'donut-label-line');
          labelsFrag.appendChild(line);
          const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          text.setAttribute('x', String(pos.x));
          text.setAttribute('y', String(pos.y + 4));
          text.setAttribute('text-anchor', pos.x < cx ? 'end' : pos.x > cx ? 'start' : 'middle');
          text.setAttribute('class', 'donut-label');
          text.textContent = `${(pct * 100).toFixed(0)} %`;
          labelsFrag.appendChild(text);
        }
      }
    }
    refs.donutSlices.replaceChildren(slicesFrag);
    refs.donutLabels.replaceChildren(labelsFrag);

    const legendFrag = document.createDocumentFragment();
    for (const d of data) {
      const pct = total ? (d.amount / total) * 100 : 0;
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `
        <span class="legend-swatch" style="background:${d.color}"></span>
        <span class="legend-name">${escapeHTML(d.name)}</span>
        <span class="legend-amount">${formatMoney(d.amount)}</span>
        <span class="legend-sub"><span class="legend-meta">${escapeHTML(formatMoney(d.amount))}</span><span class="legend-share">${pct.toFixed(1).replace('.', ',')} %</span></span>`;
      legendFrag.appendChild(item);
    }
    refs.donutLegend.replaceChildren(legendFrag);
  }

  function renderBars() {
    const months = [];
    const base = currentMonthKey();
    for (let i = 5; i >= 0; i--) months.push(shiftMonthKey(base, -i));
    const values = months.map((m) => {
      const t = getMonthTotals(m);
      return { month: m, income: t.income, expense: t.expense };
    });
    const max = Math.max(1, ...values.flatMap((v) => [v.income, v.expense]));

    const W = 720, H = 340;
    const padL = 56, padR = 16, padT = 34, padB = 46;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const slot = chartW / months.length;
    const barW = Math.min(22, slot / 3.2);
    const groupGap = 6;

    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs = {}, text = null) => {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      if (text != null) node.textContent = text;
      return node;
    };
    const frag = document.createDocumentFragment();

    // grid lines
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const y = padT + (chartH / steps) * i;
      frag.appendChild(el('line', { x1: padL, y1: y, x2: W - padR, y2: y, class: 'bar-grid' }));
      const val = max - (max / steps) * i;
      frag.appendChild(el('text', { x: padL - 10, y: y + 4, 'text-anchor': 'end', class: 'bar-value' }, formatCompactMoney(val)));
    }
    frag.appendChild(el('line', { x1: padL, y1: H - padB, x2: W - padR, y2: H - padB, class: 'bar-axis' }));

    values.forEach((v, i) => {
      const cx = padL + slot * i + slot / 2;
      const xIn = cx - barW - groupGap / 2;
      const xEx = cx + groupGap / 2;
      const hIn = (v.income / max) * chartH;
      const hEx = (v.expense / max) * chartH;
      const yIn = H - padB - hIn;
      const yEx = H - padB - hEx;

      const group = el('g', { class: 'bar-group', 'data-month': v.month, tabindex: '0', role: 'button', 'aria-label': `${formatMonthLabel(v.month)}: доходы ${formatMoney(v.income)}, расходы ${formatMoney(v.expense)}. Нажмите, чтобы отфильтровать.` });
      const hit = el('rect', { x: cx - slot / 2 + 2, y: padT, width: slot - 4, height: chartH, fill: 'transparent' });
      group.appendChild(hit);
      if (v.income > 0) {
        group.appendChild(el('rect', { x: xIn, y: yIn, width: barW, height: Math.max(hIn, 2), rx: 5, fill: 'var(--income)', class: 'bar-rect', 'data-kind': 'income' }));
        group.appendChild(el('text', { x: xIn + barW / 2, y: yIn - 8, 'text-anchor': 'middle', class: 'bar-value' }, formatCompactMoney(v.income)));
      }
      if (v.expense > 0) {
        group.appendChild(el('rect', { x: xEx, y: yEx, width: barW, height: Math.max(hEx, 2), rx: 5, fill: 'var(--expense)', class: 'bar-rect', 'data-kind': 'expense' }));
        group.appendChild(el('text', { x: xEx + barW / 2, y: yEx - 8, 'text-anchor': 'middle', class: 'bar-value' }, formatCompactMoney(v.expense)));
      }
      group.appendChild(el('text', { x: cx, y: H - padB + 22, 'text-anchor': 'middle', class: 'bar-label' }, formatMonthShort(v.month)));
      frag.appendChild(group);
    });

    refs.barsChart.replaceChildren(frag);
  }

  function formatCompactMoney(minor) {
    const v = minor / 100;
    if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace('.', ',')} млн`;
    if (v >= 1000) return `${Math.round(v / 1000)} тыс`;
    return String(Math.round(v));
  }

  function renderTopCategories() {
    const data = getDonutData().filter((d) => !d.others).slice(0, 5);
    const total = data.reduce((s, d) => s + d.amount, 0);
    refs.topEmpty.style.display = data.length ? 'none' : '';
    refs.topCategories.style.display = data.length ? '' : 'none';
    const frag = document.createDocumentFragment();
    data.forEach((d, i) => {
      const cat = getCategory(d.name);
      const pct = total ? (d.amount / total) * 100 : 0;
      const item = document.createElement('div');
      item.className = 'top-item';
      item.innerHTML = `
        <div class="top-rank"><svg class="icon" aria-hidden="true"><use href="#i-${cat.icon}"/></svg></div>
        <div class="top-info">
          <div class="top-row"><span class="top-name">${escapeHTML(d.name)}</span><span class="top-amount">${formatMoney(d.amount)}</span></div>
          <div class="top-bar"><div class="top-bar-fill" style="width:${clamp(pct, 0, 100)}%;background:${d.color}"></div></div>
        </div>
        <span class="top-share">${pct.toFixed(0)} %</span>`;
      frag.appendChild(item);
    });
    refs.topCategories.replaceChildren(frag);
  }

  // tooltip handlers (delegated once)
  function setupChartTooltips() {
    const showTip = (tooltip, html, evt) => {
      tooltip.innerHTML = html;
      tooltip.classList.add('is-visible');
      tooltip.style.left = '0px';
      tooltip.style.top = '0px';
      const wrap = tooltip.parentElement;
      const rect = wrap.getBoundingClientRect();
      let x = evt.clientX - rect.left + 14;
      let y = evt.clientY - rect.top + 14;
      x = clamp(x, 4, rect.width - tooltip.offsetWidth - 4);
      y = clamp(y, 4, rect.height - tooltip.offsetHeight - 4);
      tooltip.style.left = x + 'px';
      tooltip.style.top = y + 'px';
    };
    const hideTip = (tooltip) => tooltip.classList.remove('is-visible');

    refs.donutSlices.addEventListener('mousemove', (e) => {
      const p = e.target.closest('.donut-slice');
      if (!p) return;
      showTip(refs.donutTooltip, `<div class="tooltip-title">${escapeHTML(p.dataset.name)}</div><div class="tooltip-row">${formatMoney(Number(p.dataset.amount))}</div><div class="tooltip-row">${Number(p.dataset.pct).toFixed(1).replace('.', ',')} % от расходов</div>`, e);
    });
    refs.donutSlices.addEventListener('mouseleave', () => hideTip(refs.donutTooltip));

    refs.barsChart.addEventListener('mousemove', (e) => {
      const g = e.target.closest('.bar-group');
      if (!g) return;
      const month = g.dataset.month;
      const t = getMonthTotals(month);
      showTip(refs.barTooltip, `<div class="tooltip-title">${escapeHTML(formatMonthLabel(month))}</div><div class="tooltip-row">Доходы: ${formatMoney(t.income)}</div><div class="tooltip-row">Расходы: ${formatMoney(t.expense)}</div>`, e);
    });
    refs.barsChart.addEventListener('mouseleave', () => hideTip(refs.barTooltip));
  }


  // --------------------------------------------------
  // FORM (inline + drawer reuse)
  // --------------------------------------------------
  function currentFormType() {
    const checked = refs.opTypeRadios.find((r) => r.checked);
    return checked ? checked.value : 'expense';
  }

  function setFormType(type) {
    refs.opTypeRadios.forEach((r) => { r.checked = r.value === type; });
    updateFormTypeUI();
    populateFormCategories(type);
  }

  function populateFormCategories(type, selected = null) {
    const cats = CATEGORIES[type] || CATEGORIES.expense;
    refs.categorySelect.innerHTML = cats.map((c) => `<option value="${escapeHTML(c.name)}">${escapeHTML(c.name)}</option>`).join('');
    if (selected && cats.some((c) => c.name === selected)) refs.categorySelect.value = selected;
    updateCategoryIcon();
  }

  function updateCategoryIcon() {
    const icon = getCategoryIcon(refs.categorySelect.value);
    const use = $('#categoryLeadingIcon use', refs.form);
    if (use) use.setAttribute('href', `#i-${icon}`);
  }

  function updateFormTypeUI() {
    const type = currentFormType();
    const isIncome = type === 'income';
    refs.submitOpBtn.className = `btn btn-submit ${isIncome ? 'btn-submit-income' : 'btn-submit-expense'}`;
    refs.submitOpLabel.textContent = state.editingId ? 'Сохранить изменения' : (isIncome ? 'Добавить доход' : 'Добавить расход');
    const iconUse = $('#submitOpBtn .icon use');
    if (iconUse) iconUse.setAttribute('href', state.editingId ? '#i-check' : '#i-plus');
    refs.amountSuffix.textContent = currencySymbol();
  }

  function clearFormErrors() {
    [refs.amountError, refs.categoryError, refs.dateError, refs.commentError].forEach((e) => { e.textContent = ''; });
    [refs.amountInput, refs.categorySelect, refs.dateInput].forEach((e) => { e.classList.remove('has-error'); e.setAttribute('aria-invalid', 'false'); });
  }

  function setFieldError(el, errorEl, message) {
    errorEl.textContent = message;
    if (el) { el.classList.add('has-error'); el.setAttribute('aria-invalid', 'true'); }
  }

  function resetForm(keepType = true, keepDate = true) {
    const type = keepType ? currentFormType() : 'expense';
    const date = keepDate ? refs.dateInput.value : todayISO();
    state.editingId = null;
    refs.opId.value = '';
    refs.amountInput.value = '';
    refs.commentInput.value = '';
    refs.commentCounter.textContent = '0 / 200';
    refs.dateInput.value = date || todayISO();
    setFormType(type);
    refs.formTitle.textContent = 'Новая операция';
    refs.formModeBadge.textContent = 'добавление';
    refs.formModeBadge.classList.remove('is-edit');
    refs.cancelEditBtn.style.display = 'none';
    clearFormErrors();
    updateFormTypeUI();
  }

  function fillFormForEdit(op) {
    state.editingId = op.id;
    refs.opId.value = op.id;
    setFormType(op.type);
    refs.amountInput.value = minorToInput(op.amountMinor);
    refs.categorySelect.value = op.category;
    refs.dateInput.value = op.date;
    refs.commentInput.value = op.comment || '';
    refs.commentCounter.textContent = `${(op.comment || '').length} / 200`;
    updateCategoryIcon();
    refs.formTitle.textContent = 'Редактировать операцию';
    refs.formModeBadge.textContent = 'изменение';
    refs.formModeBadge.classList.add('is-edit');
    refs.cancelEditBtn.style.display = '';
    clearFormErrors();
    updateFormTypeUI();
  }

  function validateForm() {
    clearFormErrors();
    const firstErrors = [];
    const amountRes = parseAmountToMinor(refs.amountInput.value);
    if (!amountRes.ok) {
      setFieldError(refs.amountInput, refs.amountError, amountRes.error);
      firstErrors.push(refs.amountInput);
    }
    if (!refs.categorySelect.value) {
      setFieldError(refs.categorySelect, refs.categoryError, 'Выберите категорию');
      firstErrors.push(refs.categorySelect);
    }
    if (!isValidDateISO(refs.dateInput.value)) {
      setFieldError(refs.dateInput, refs.dateError, 'Укажите дату операции');
      firstErrors.push(refs.dateInput);
    }
    // comment maxlength enforced by DOM; count updated separately
    if ((refs.commentInput.value || '').length > 200) {
      refs.commentInput.value = refs.commentInput.value.slice(0, 200);
      refs.commentCounter.textContent = '200 / 200';
    }
    if (firstErrors.length) {
      firstErrors[0].focus();
      return null;
    }
    return {
      type: currentFormType(),
      amountMinor: amountRes.minor,
      category: refs.categorySelect.value,
      date: refs.dateInput.value,
      comment: (refs.commentInput.value || '').slice(0, 200),
    };
  }

  function submitFormFromInline(e) {
    if (e) e.preventDefault();
    const data = validateForm();
    if (!data) return;

    if (state.editingId) {
      const idx = state.operations.findIndex((o) => o.id === state.editingId);
      if (idx >= 0) {
        const updated = { ...state.operations[idx], ...data, updatedAt: Date.now() };
        state.operations[idx] = updated;
        persistOperations();
        state.flashIds = state.flashIds || new Set();
        state.flashIds.add(updated.id);
        renderAll();
        showToast(`Изменено: ${data.type === 'income' ? '+' : '−'}${formatMoney(data.amountMinor)} · ${data.category}`, 'success');
      }
      resetForm(true, true);
      refs.amountInput.focus();
      return;
    }

    const now = Date.now();
    const op = { id: uid(), ...data, createdAt: now, updatedAt: now };
    state.operations.push(op);
    persistOperations();
    state.flashIds = state.flashIds || new Set();
    state.flashIds.add(op.id);
    renderAll();
    showToast(`${data.type === 'income' ? 'Доход' : 'Расход'} добавлен: ${data.type === 'income' ? '+' : '−'}${formatMoney(data.amountMinor)} · ${data.category}`, 'success');
    resetForm(true, true);
    refs.amountInput.focus();
  }

  // --------------------------------------------------
  // DRAWER (details / edit / mobile create)
  // --------------------------------------------------
  let drawerReturnFocus = null;
  let drawerActive = false;

  function openDrawer(mode, opId = null, initiator = null) {
    drawerReturnFocus = initiator || document.activeElement;
    state.drawer = { open: true, mode, opId };
    drawerActive = true;
    refs.drawerOverlay.classList.add('is-open');
    refs.drawerOverlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    if (mode === 'details') renderDrawerDetails(opId);
    else renderDrawerForm(mode === 'edit' ? opId : null);
    setTimeout(() => {
      const focusTarget = mode === 'edit' || mode === 'create' ? $('#drawerAmount', refs.drawerBody) : $('#drawerClose');
      if (focusTarget) focusTarget.focus();
    }, 60);
  }

  function closeDrawer() {
    if (!state.drawer.open) return;
    state.drawer.open = false;
    drawerActive = false;
    refs.drawerOverlay.classList.remove('is-open');
    refs.drawerOverlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    refs.drawerBody.innerHTML = '';
    if (drawerReturnFocus && document.contains(drawerReturnFocus)) drawerReturnFocus.focus();
  }

  function renderDrawerDetails(opId) {
    const op = state.operations.find((o) => o.id === opId);
    if (!op) { closeDrawer(); return; }
    refs.drawerEyebrow.textContent = 'Операция';
    refs.drawerTitle.textContent = 'Детали операции';
    const cat = getCategory(op.category);
    const cls = op.type === 'income' ? 'is-income' : 'is-expense';
    const sign = op.type === 'income' ? '+' : '−';
    refs.drawerBody.innerHTML = `
      <div class="detail-card">
        <div>
          <div class="detail-amount ${cls}">${sign}${formatMoney(op.amountMinor)}</div>
          <div class="detail-badges">
            <span class="type-badge type-badge-${op.type}">${op.type === 'income' ? 'Доход' : 'Расход'}</span>
            <span class="summary-badge">${escapeHTML(op.category)}</span>
          </div>
        </div>
        <div class="detail-grid">
          <div class="detail-row"><span class="detail-label">Категория</span><span class="detail-value">${categoryIconHTML(op)} ${escapeHTML(op.category)}</span></div>
          <div class="detail-row"><span class="detail-label">Дата</span><span class="detail-value">${escapeHTML(formatDateLong(op.date))}</span></div>
          <div class="detail-row"><span class="detail-label">Комментарий</span><span class="detail-value detail-value-muted">${op.comment ? escapeHTML(op.comment) : '—'}</span></div>
        </div>
        ${op.comment ? `<div class="detail-comment">${escapeHTML(op.comment)}</div>` : ''}
        <div class="detail-grid">
          <div class="detail-row"><span class="detail-label">Создано</span><span class="detail-value detail-value-muted">${escapeHTML(formatDateTime(op.createdAt))}</span></div>
          <div class="detail-row"><span class="detail-label">Изменено</span><span class="detail-value detail-value-muted">${escapeHTML(formatDateTime(op.updatedAt))}</span></div>
        </div>
        <div class="detail-actions">
          <button class="btn btn-primary" type="button" data-drawer-action="edit" data-id="${op.id}"><svg class="icon" aria-hidden="true"><use href="#i-edit"/></svg>Редактировать</button>
          <button class="btn btn-ghost" type="button" data-drawer-action="duplicate" data-id="${op.id}"><svg class="icon" aria-hidden="true"><use href="#i-copy"/></svg>Дублировать</button>
          <button class="btn btn-ghost btn-danger-text" type="button" data-drawer-action="delete" data-id="${op.id}"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>Удалить</button>
        </div>
      </div>`;
    // Category icon inside detail value should be inline sized
    const icon = $('.detail-value .cat-icon', refs.drawerBody);
    if (icon) { icon.style.display = 'inline-flex'; icon.style.verticalAlign = 'middle'; icon.style.width = '22px'; icon.style.height = '22px'; }
  }

  function renderDrawerForm(opId = null) {
    const op = opId ? state.operations.find((o) => o.id === opId) : null;
    refs.drawerEyebrow.textContent = op ? 'Редактирование' : 'Новая запись';
    refs.drawerTitle.textContent = op ? 'Редактировать операцию' : 'Новая операция';
    const type = op ? op.type : 'expense';
    const cats = CATEGORIES[type];
    refs.drawerBody.innerHTML = `
      <form class="op-form" id="drawerForm" novalidate>
        <input type="hidden" id="drawerOpId" value="${op ? op.id : ''}">
        <div class="field">
          <span class="field-label" id="drawerTypeLabel">Тип операции</span>
          <div class="segmented" role="radiogroup" aria-labelledby="drawerTypeLabel">
            <label class="segmented-option"><input type="radio" name="drawerType" value="expense" ${type === 'expense' ? 'checked' : ''}><span class="segmented-control"><svg class="icon" aria-hidden="true"><use href="#i-trend-down"/></svg>Расход</span></label>
            <label class="segmented-option"><input type="radio" name="drawerType" value="income" ${type === 'income' ? 'checked' : ''}><span class="segmented-control"><svg class="icon" aria-hidden="true"><use href="#i-trend-up"/></svg>Доход</span></label>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="drawerAmount">Сумма</label>
          <div class="amount-input-wrap">
            <input class="input input-amount" id="drawerAmount" type="text" inputmode="decimal" placeholder="0" autocomplete="off">
            <span class="amount-suffix">${currencySymbol()}</span>
          </div>
          <p class="field-error" id="drawerAmountError" role="status"></p>
        </div>
        <div class="field">
          <label class="field-label" for="drawerCategory">Категория</label>
          <div class="select-wrap">
            <span class="select-leading-icon" id="drawerCatIcon" aria-hidden="true"><svg class="icon"><use href="#i-cart"/></svg></span>
            <select class="input select-input select-with-icon" id="drawerCategory">${cats.map((c) => `<option value="${escapeHTML(c.name)}" ${op && op.category === c.name ? 'selected' : ''}>${escapeHTML(c.name)}</option>`).join('')}</select>
            <svg class="icon select-caret" aria-hidden="true"><use href="#i-chevron-down"/></svg>
          </div>
          <p class="field-error" id="drawerCategoryError" role="status"></p>
        </div>
        <div class="field">
          <label class="field-label" for="drawerDate">Дата</label>
          <div class="input-icon-wrap">
            <svg class="icon input-icon" aria-hidden="true"><use href="#i-calendar"/></svg>
            <input class="input input-with-icon" id="drawerDate" type="date" value="${op ? op.date : todayISO()}">
          </div>
          <p class="field-error" id="drawerDateError" role="status"></p>
        </div>
        <div class="field">
          <div class="field-label-row"><label class="field-label" for="drawerComment">Комментарий</label><span class="char-counter" id="drawerCounter">${op ? (op.comment || '').length : 0} / 200</span></div>
          <textarea class="input input-textarea" id="drawerComment" rows="3" maxlength="200" placeholder="Необязательно">${op ? escapeHTML(op.comment || '') : ''}</textarea>
          <p class="field-error" id="drawerCommentError" role="status"></p>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-submit btn-submit-${op && op.type === 'income' ? 'income' : 'expense'}" id="drawerSubmit">
            <svg class="icon" aria-hidden="true"><use href="#i-${op ? 'check' : 'plus'}"/></svg>
            <span>${op ? 'Сохранить изменения' : (type === 'income' ? 'Добавить доход' : 'Добавить расход')}</span>
          </button>
        </div>
        <p class="form-hint"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> — сохранить</p>
      </form>`;

    const drawerAmount = $('#drawerAmount', refs.drawerBody);
    if (op) drawerAmount.value = minorToInput(op.amountMinor);
    updateDrawerCatIcon();
  }

  function updateDrawerCatIcon() {
    const sel = $('#drawerCategory', refs.drawerBody);
    const use = $('#drawerCatIcon use', refs.drawerBody);
    if (sel && use) use.setAttribute('href', `#i-${getCategoryIcon(sel.value)}`);
  }

  function currentDrawerType() {
    const r = $('input[name="drawerType"]:checked', refs.drawerBody);
    return r ? r.value : 'expense';
  }

  function updateDrawerTypeUI() {
    const type = currentDrawerType();
    const submit = $('#drawerSubmit', refs.drawerBody);
    const label = $('#drawerSubmit span', refs.drawerBody);
    const use = $('#drawerSubmit .icon use', refs.drawerBody);
    const isEdit = !!$('#drawerOpId', refs.drawerBody)?.value;
    submit.className = `btn btn-submit ${type === 'income' ? 'btn-submit-income' : 'btn-submit-expense'}`;
    label.textContent = isEdit ? 'Сохранить изменения' : (type === 'income' ? 'Добавить доход' : 'Добавить расход');
    if (use) use.setAttribute('href', isEdit ? '#i-check' : '#i-plus');
    const cats = CATEGORIES[type];
    const sel = $('#drawerCategory', refs.drawerBody);
    sel.innerHTML = cats.map((c) => `<option value="${escapeHTML(c.name)}">${escapeHTML(c.name)}</option>`).join('');
    updateDrawerCatIcon();
  }

  function submitDrawerForm(e) {
    if (e) e.preventDefault();
    const id = $('#drawerOpId', refs.drawerBody)?.value || null;
    const amountRaw = $('#drawerAmount', refs.drawerBody).value;
    const category = $('#drawerCategory', refs.drawerBody).value;
    const date = $('#drawerDate', refs.drawerBody).value;
    const comment = ($('#drawerComment', refs.drawerBody).value || '').slice(0, 200);
    const type = currentDrawerType();

    const errs = [];
    const amountRes = parseAmountToMinor(amountRaw);
    const setErr = (field, errId, msg) => {
      const input = $(field, refs.drawerBody);
      const err = $(errId, refs.drawerBody);
      if (err) err.textContent = msg;
      if (input) { input.classList.add('has-error'); input.setAttribute('aria-invalid', 'true'); }
      errs.push(input);
    };
    $$('.field-error', refs.drawerBody).forEach((x) => { x.textContent = ''; });
    $$('.has-error', refs.drawerBody).forEach((x) => { x.classList.remove('has-error'); x.setAttribute('aria-invalid', 'false'); });
    if (!amountRes.ok) setErr('#drawerAmount', '#drawerAmountError', amountRes.error);
    if (!category) setErr('#drawerCategory', '#drawerCategoryError', 'Выберите категорию');
    if (!isValidDateISO(date)) setErr('#drawerDate', '#drawerDateError', 'Укажите дату операции');
    if (errs.length) { errs[0]?.focus(); return; }

    if (id) {
      const idx = state.operations.findIndex((o) => o.id === id);
      if (idx >= 0) {
        const updated = { ...state.operations[idx], type, amountMinor: amountRes.minor, category, date, comment, updatedAt: Date.now() };
        state.operations[idx] = updated;
        persistOperations();
        state.flashIds = state.flashIds || new Set();
        state.flashIds.add(updated.id);
        renderAll();
        showToast(`Изменено: ${type === 'income' ? '+' : '−'}${formatMoney(amountRes.minor)} · ${category}`, 'success');
      }
    } else {
      const now = Date.now();
      const op = { id: uid(), type, amountMinor: amountRes.minor, category, date, comment, createdAt: now, updatedAt: now };
      state.operations.push(op);
      persistOperations();
      state.flashIds = state.flashIds || new Set();
      state.flashIds.add(op.id);
      renderAll();
      showToast(`${type === 'income' ? 'Доход' : 'Расход'} добавлен: ${type === 'income' ? '+' : '−'}${formatMoney(amountRes.minor)} · ${category}`, 'success');
    }
    closeDrawer();
  }


  // --------------------------------------------------
  // DELETE / UNDO / DUPLICATE
  // --------------------------------------------------
  function clearUndo(immediate = false) {
    if (state.undo) {
      if (state.undo.timerId) clearTimeout(state.undo.timerId);
      if (state.undo.toastHandle && !immediate) state.undo.toastHandle.dismiss();
      state.undo = null;
    }
  }

  function deleteOperations(ids, opts = {}) {
    const { skipConfirm = false } = opts;
    const set = new Set(ids);
    const removed = state.operations.filter((o) => set.has(o.id));
    if (!removed.length) return;

    const applyDelete = () => {
      state.operations = state.operations.filter((o) => !set.has(o.id));
      set.forEach((id) => state.selectedIds.delete(id));
      persistOperations();
      if (state.drawer.open && state.drawer.opId && set.has(state.drawer.opId)) closeDrawer();
      renderAll();
      showUndoToast(removed);
    };

    if (removed.length > 1 && !skipConfirm) {
      openConfirm({
        title: `Удалить ${removed.length} ${pluralRu(removed.length, 'операцию', 'операции', 'операций')}?`,
        message: 'Действие можно отменить в течение 6 секунд.',
        confirmLabel: 'Удалить',
        onConfirm: applyDelete,
      });
    } else {
      applyDelete();
    }
  }

  function showUndoToast(removed) {
    if (state.undo) {
      if (state.undo.timerId) clearTimeout(state.undo.timerId);
      if (state.undo.toastHandle) state.undo.toastHandle.dismiss();
      state.undo = null;
    }
    const toastId = 'undo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const undoData = {
      type: 'delete',
      removed,
      toastId,
      toastHandle: null,
      timerId: null,
    };
    const toast = showToast(`Удалено операций: ${removed.length}`, 'danger', {
      duration: 6000,
      progress: true,
      actionLabel: 'Отменить',
      id: toastId,
      onAction: () => {
        if (state.undo !== undoData) return;
        if (undoData.timerId) clearTimeout(undoData.timerId);
        if (undoData.toastHandle) undoData.toastHandle.dismiss();
        state.undo = null;
        restoreDeleted(undoData.removed);
      },
    });
    undoData.toastHandle = toast;
    undoData.timerId = setTimeout(() => {
      if (state.undo === undoData) state.undo = null;
    }, 6000);
    state.undo = undoData;
  }
  function restoreDeleted(removed) {
    const existing = new Set(state.operations.map((o) => o.id));
    for (const op of removed) {
      if (!existing.has(op.id)) state.operations.push(op);
    }
    persistOperations();
    renderAll();
    showToast('Операции восстановлены', 'success');
  }

  function duplicateOperation(id) {
    const op = state.operations.find((o) => o.id === id);
    if (!op) return;
    const now = Date.now();
    const copy = { ...op, id: uid(), date: todayISO(), createdAt: now, updatedAt: now };
    state.operations.push(copy);
    persistOperations();
    state.flashIds = state.flashIds || new Set();
    state.flashIds.add(copy.id);
    renderAll();
    showToast(`Дублировано: ${copy.type === 'income' ? '+' : '−'}${formatMoney(copy.amountMinor)} · ${copy.category}`, 'success');
    if (state.drawer.open && state.drawer.mode === 'details') {
      openDrawer('details', copy.id, $('#drawerClose'));
    }
  }

  // --------------------------------------------------
  // CONFIRM MODAL
  // --------------------------------------------------
  let confirmHandler = null;
  let modalReturnFocus = null;

  function openConfirm({ title, message, confirmLabel = 'Подтвердить', extraHTML = '', info = false, onConfirm }) {
    modalReturnFocus = document.activeElement;
    confirmHandler = onConfirm;
    refs.modalTitle.textContent = title;
    refs.modalMessage.textContent = message;
    refs.modalConfirm.textContent = confirmLabel;
    refs.modalExtra.innerHTML = extraHTML || '';
    refs.modalIconWrap.className = 'modal-icon-wrap' + (info ? ' is-info' : '');
    refs.modalOverlay.classList.add('is-open');
    refs.modalOverlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    setTimeout(() => refs.modalCancel.focus(), 40);
  }

  function closeConfirm() {
    confirmHandler = null;
    refs.modalOverlay.classList.remove('is-open');
    refs.modalOverlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    if (modalReturnFocus && document.contains(modalReturnFocus)) modalReturnFocus.focus();
  }

  // --------------------------------------------------
  // FOCUS TRAP
  // --------------------------------------------------
  function trapFocus(e, container) {
    if (e.key !== 'Tab' || !container) return;
    const focusables = $$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', container)
      .filter((el) => !el.disabled && el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  }

  // --------------------------------------------------
  // EXPORT / IMPORT
  // --------------------------------------------------
  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJSON() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      operations: state.operations,
      views: state.views,
      settings: state.settings,
    };
    const d = new Date();
    const name = `finance-backup-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.json`;
    downloadBlob(JSON.stringify(payload, null, 2), name, 'application/json;charset=utf-8');
    showToast('JSON-бэкап скачан', 'success');
  }

  function csvEscape(str) {
    const s = String(str ?? '');
    if (/[;"\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCSV() {
    const ops = getFilteredOperations();
    const lines = ['Дата;Тип;Категория;Сумма;Комментарий'];
    for (const op of ops) {
      const amount = (op.amountMinor / 100).toFixed(2).replace('.', ',');
      lines.push([
        op.date,
        op.type === 'income' ? 'Доход' : 'Расход',
        op.category,
        amount,
        op.comment || '',
      ].map(csvEscape).join(';'));
    }
    const d = new Date();
    const name = `finance-operations-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.csv`;
    downloadBlob('\uFEFF' + lines.join('\r\n'), name, 'text/csv;charset=utf-8');
    showToast(`CSV выгружено: ${ops.length} ${pluralRu(ops.length, 'операция', 'операции', 'операций')}`, 'success');
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch (e) {
        showToast('Не удалось прочитать файл: ожидался JSON бэкапа', 'danger');
        refs.importInput.value = '';
        return;
      }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.operations)) {
        showToast('Не удалось прочитать файл: ожидался JSON бэкапа', 'danger');
        refs.importInput.value = '';
        return;
      }
      const incoming = sanitizeOperations(parsed.operations);
      const incomingViews = sanitizeViews(parsed.views || []);
      const incomingSettings = sanitizeSettings(parsed.settings || state.settings);

      openConfirm({
        title: 'Импорт данных',
        message: `Найдено операций: ${incoming.length}. Выберите, как добавить их в текущие данные.`,
        confirmLabel: 'Добавить к текущим',
        info: true,
        extraHTML: `
          <div class="import-options">
            <label class="radio-card"><input type="radio" name="importMode" value="merge" checked><span><span class="radio-card-title">Добавить к текущим</span><span class="radio-card-desc">Операции с существующими ID будут пропущены. Текущие данные сохранятся.</span></span></label>
            <label class="radio-card"><input type="radio" name="importMode" value="replace"><span><span class="radio-card-title">Заменить всё</span><span class="radio-card-desc">Текущие операции, представления и настройки будут заменены полностью.</span></span></label>
          </div>`,
        onConfirm: () => {
          const mode = ($('input[name="importMode"]:checked', refs.modalExtra) || {}).value || 'merge';
          if (mode === 'replace') {
            openConfirm({
              title: 'Заменить все данные?',
              message: 'Текущие операции и представления будут удалены. Это действие нельзя отменить.',
              confirmLabel: 'Заменить всё',
              onConfirm: () => {
                applyImport('replace', incoming, incomingViews, incomingSettings);
              },
            });
          } else {
            applyImport('merge', incoming, incomingViews, incomingSettings);
          }
        },
      });
      refs.importInput.value = '';
    };
    reader.onerror = () => {
      showToast('Не удалось прочитать файл: ожидался JSON бэкапа', 'danger');
      refs.importInput.value = '';
    };
    reader.readAsText(file, 'utf-8');
  }

  function applyImport(mode, incoming, incomingViews, incomingSettings) {
    if (mode === 'replace') {
      state.operations = incoming;
      state.views = incomingViews;
      state.settings = incomingSettings;
      state.filters = { type: 'all', category: 'all', month: 'all', query: '' };
      state.sort = { key: 'date', dir: 'desc' };
      state.activeViewId = null;
      state.selectedIds.clear();
      saveJSON(STORAGE_KEYS.seeded, '1');
      applyTheme();
      syncCurrencyUI();
    } else {
      const existing = new Set(state.operations.map((o) => o.id));
      let added = 0;
      for (const op of incoming) {
        if (!existing.has(op.id)) { state.operations.push(op); existing.add(op.id); added++; }
      }
      const viewNames = new Set(state.views.map((v) => v.name.toLowerCase()));
      for (const v of incomingViews) {
        if (!viewNames.has(v.name.toLowerCase())) { state.views.push(v); viewNames.add(v.name.toLowerCase()); }
      }
      void added;
    }
    persistOperations();
    persistViews();
    persistSettings();
    clearUndo();
    syncFilterControls();
    renderAll();
    showToast(`Импорт завершён: ${mode === 'replace' ? incoming.length : incoming.length} ${pluralRu(incoming.length, 'операция', 'операции', 'операций')}`, 'success');
  }

  // --------------------------------------------------
  // THEME / CURRENCY
  // --------------------------------------------------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    const light = state.settings.theme === 'light';
    refs.themeToggle.setAttribute('aria-pressed', String(light));
    refs.themeToggle.setAttribute('aria-label', light ? 'Включить тёмную тему' : 'Включить светлую тему');
    const meta = $('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', light ? 'light dark' : 'dark light');
    // charts use CSS variables so they recolor automatically
    renderCharts();
  }

  function syncCurrencyUI() {
    refs.currencySelect.value = state.settings.currency;
    refs.amountSuffix.textContent = currencySymbol();
    renderAll();
  }

  function toggleTheme() {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    persistSettings();
    applyTheme();
    showToast(state.settings.theme === 'light' ? 'Светлая тема включена' : 'Тёмная тема включена', 'info');
  }

  // --------------------------------------------------
  // RENDER PIPELINE
  // --------------------------------------------------
  function renderCharts() {
    renderDonut();
    renderBars();
    renderTopCategories();
    renderReportTables();
    renderCalendar();
  }

  function renderFooterMeta() {
    const n = state.operations.length;
    refs.footerCount.textContent = `${n} ${pluralRu(n, 'операция', 'операции', 'операций')}`;
    refs.footerSaved.textContent = `последнее сохранение: ${formatTime(state.lastSavedAt)}`;
  }

  function renderAll() {
    clearActiveViewIfFiltersChanged();
    renderSummary();
    renderViews();
    renderLedger();
    renderCharts();
    renderFooterMeta();
  }


  // --------------------------------------------------
  // EVENT WIRING (listeners attached once)
  // --------------------------------------------------
  function setupEvents() {
    // Header
    refs.themeToggle.addEventListener('click', toggleTheme);
    refs.currencySelect.addEventListener('change', () => {
      state.settings.currency = refs.currencySelect.value;
      persistSettings();
      syncCurrencyUI();
      showToast(`Валюта: ${currencySymbol()}`, 'info');
    });

    const openCreate = (initiator) => {
      if (window.matchMedia('(max-width: 1100px)').matches) {
        openDrawer('create', null, initiator);
      } else {
        resetForm(false, true);
        $('#overview').scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        setTimeout(() => $('#operations').scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'start' }), 10);
        refs.amountInput.focus({ preventScroll: true });
      }
    };
    refs.addOpBtn.addEventListener('click', (e) => openCreate(e.currentTarget));
    refs.fabAdd.addEventListener('click', (e) => openDrawer('create', null, e.currentTarget));

    // Export dropdown
    const closeExport = () => {
      refs.exportDropdown.classList.remove('is-open');
      refs.exportBtn.setAttribute('aria-expanded', 'false');
    };
    refs.exportBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !refs.exportDropdown.classList.contains('is-open');
      refs.exportDropdown.classList.toggle('is-open', open);
      refs.exportBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!refs.exportDropdown.contains(e.target)) closeExport();
      if (!refs.saveViewPopover.contains(e.target) && !refs.saveViewBtn.contains(e.target)) closeSaveViewPopover();
    });
    $$('[data-export]').forEach((btn) => btn.addEventListener('click', () => {
      if (btn.dataset.export === 'json') exportJSON(); else exportCSV();
      closeExport();
    }));

    refs.importBtn.addEventListener('click', () => refs.importInput.click());
    refs.footerImport.addEventListener('click', () => refs.importInput.click());
    refs.importInput.addEventListener('change', () => handleImportFile(refs.importInput.files[0]));
    refs.footerExportJson.addEventListener('click', exportJSON);
    refs.footerExportCsv.addEventListener('click', exportCSV);
    refs.resetDemoBtn.addEventListener('click', () => {
      openConfirm({
        title: 'Сбросить демо-данные?',
        message: 'Текущие операции будут удалены, а демо-данные восстановлены заново.',
        confirmLabel: 'Сбросить',
        onConfirm: resetDemoData,
      });
    });

    // Form events
    refs.opTypeRadios.forEach((r) => r.addEventListener('change', () => {
      updateFormTypeUI();
      populateFormCategories(currentFormType());
    }));
    refs.form.addEventListener('submit', submitFormFromInline);
    refs.categorySelect.addEventListener('change', updateCategoryIcon);
    refs.commentInput.addEventListener('input', () => {
      refs.commentCounter.textContent = `${refs.commentInput.value.length} / 200`;
    });
    refs.cancelEditBtn.addEventListener('click', () => {
      resetForm(true, true);
      refs.amountInput.focus();
    });
    refs.amountInput.addEventListener('input', () => {
      refs.amountError.textContent = '';
      refs.amountInput.classList.remove('has-error');
      refs.amountInput.setAttribute('aria-invalid', 'false');
    });

    // Filters
    const debouncedSearch = debounce((value) => {
      state.filters.query = value;
      clearActiveViewIfFiltersChanged();
      state.selectedIds.clear();
      renderAll();
    }, 200);
    refs.searchInput.addEventListener('input', () => {
      refs.searchInput.value = refs.searchInput.value.slice(0, 100);
      debouncedSearch(refs.searchInput.value);
      refs.resetFiltersBtn.style.display = filtersActive() ? '' : 'none';
    });
    refs.typeRadios.forEach((r) => r.addEventListener('change', () => {
      state.filters.type = r.value;
      clearActiveViewIfFiltersChanged();
      state.selectedIds.clear();
      syncFilterControls();
      renderAll();
    }));
    refs.filterCategory.addEventListener('change', () => {
      state.filters.category = refs.filterCategory.value;
      clearActiveViewIfFiltersChanged();
      state.selectedIds.clear();
      refs.resetFiltersBtn.style.display = filtersActive() ? '' : 'none';
      renderAll();
    });
    refs.filterMonth.addEventListener('change', () => {
      state.filters.month = refs.filterMonth.value;
      clearActiveViewIfFiltersChanged();
      state.selectedIds.clear();
      refs.resetFiltersBtn.style.display = filtersActive() ? '' : 'none';
      renderAll();
    });
    refs.resetFiltersBtn.addEventListener('click', () => {
      state.filters = { type: 'all', category: 'all', month: 'all', query: '' };
      state.activeViewId = null;
      state.selectedIds.clear();
      syncFilterControls();
      renderAll();
    });

    // Sorting (delegated on sort buttons)
    $$('.sort-btn').forEach((btn) => btn.addEventListener('click', () => {
      const key = btn.dataset.sort;
      if (state.sort.key === key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
      else state.sort = { key, dir: key === 'date' ? 'desc' : 'asc' };
      clearActiveViewIfFiltersChanged();
      renderLedger();
      renderViews();
    }));

    // Views
    refs.saveViewBtn.addEventListener('click', () => {
      if (refs.saveViewPopover.classList.contains('is-open')) closeSaveViewPopover();
      else openSaveViewPopover();
    });
    refs.confirmSaveViewBtn.addEventListener('click', () => saveCurrentView(refs.viewNameInput.value));
    refs.cancelSaveViewBtn.addEventListener('click', closeSaveViewPopover);
    refs.viewNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveCurrentView(refs.viewNameInput.value); }
    });
    refs.viewNameInput.addEventListener('input', () => { refs.viewNameError.textContent = ''; });

    refs.viewsChips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-action]');
      if (!btn) return;
      const chip = btn.closest('.view-chip');
      const id = chip && chip.dataset.viewId;
      const action = btn.dataset.viewAction;
      const view = state.views.find((v) => v.id === id);
      if (!view) return;
      if (action === 'apply') {
        if (state.activeViewId === id) {
          // toggle off
          state.activeViewId = null;
          refilterWithoutView(view);
        } else applyView(view);
      } else if (action === 'move-left') moveView(id, -1);
      else if (action === 'move-right') moveView(id, 1);
      else if (action === 'delete') deleteView(id);
    });

    // Drag & drop reorder chips
    let draggedId = null;
    refs.viewsChips.addEventListener('dragstart', (e) => {
      const chip = e.target.closest('.view-chip');
      if (!chip) return;
      draggedId = chip.dataset.viewId;
      chip.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', draggedId); } catch (_) { /* noop */ }
    });
    refs.viewsChips.addEventListener('dragend', () => {
      $$('.view-chip', refs.viewsChips).forEach((c) => c.classList.remove('dragging', 'drag-over'));
      draggedId = null;
    });
    refs.viewsChips.addEventListener('dragover', (e) => {
      const chip = e.target.closest('.view-chip');
      if (!chip || !draggedId || chip.dataset.viewId === draggedId) return;
      e.preventDefault();
      $$('.view-chip', refs.viewsChips).forEach((c) => c.classList.remove('drag-over'));
      chip.classList.add('drag-over');
    });
    refs.viewsChips.addEventListener('drop', (e) => {
      const chip = e.target.closest('.view-chip');
      if (!chip || !draggedId || chip.dataset.viewId === draggedId) return;
      e.preventDefault();
      const from = state.views.findIndex((v) => v.id === draggedId);
      const to = state.views.findIndex((v) => v.id === chip.dataset.viewId);
      if (from < 0 || to < 0) return;
      const [moved] = state.views.splice(from, 1);
      state.views.splice(to, 0, moved);
      persistViews();
      renderViews();
    });

    // Table / cards delegated events
    const handleRowAction = (e) => {
      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        e.stopPropagation();
        const id = actionBtn.dataset.id;
        const action = actionBtn.dataset.action;
        if (action === 'edit') {
          if (window.matchMedia('(max-width: 1100px)').matches) openDrawer('edit', id, actionBtn);
          else {
            const op = state.operations.find((o) => o.id === id);
            if (op) { fillFormForEdit(op); $('#operations').scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'start' }); refs.amountInput.focus({ preventScroll: true }); }
          }
        } else if (action === 'duplicate') duplicateOperation(id);
        else if (action === 'delete') deleteOperations([id]);
        return;
      }
      const checkbox = e.target.closest('[data-select]');
      if (checkbox) {
        e.stopPropagation();
        if (checkbox.checked) state.selectedIds.add(checkbox.dataset.select);
        else state.selectedIds.delete(checkbox.dataset.select);
        updateBulkBar();
        syncRowSelectionUI();
        return;
      }
      const openTarget = e.target.closest('[data-open]');
      if (openTarget) {
        openDrawer('details', openTarget.dataset.open, openTarget);
        return;
      }
      const card = e.target.closest('[data-card-id]');
      if (card) {
        openDrawer('details', card.dataset.cardId, card);
      }
    };
    refs.ledgerBody.addEventListener('click', handleRowAction);
    refs.cardsList.addEventListener('click', handleRowAction);
    refs.ledgerBody.addEventListener('change', handleRowAction);
    refs.cardsList.addEventListener('change', handleRowAction);

    refs.selectAllCheckbox.addEventListener('change', () => {
      const visible = getDisplayedOperations();
      if (refs.selectAllCheckbox.checked) visible.forEach((op) => state.selectedIds.add(op.id));
      else visible.forEach((op) => state.selectedIds.delete(op.id));
      syncRowSelectionUI();
      updateBulkBar();
    });
    refs.bulkClearBtn.addEventListener('click', () => {
      state.selectedIds.clear();
      syncRowSelectionUI();
      updateBulkBar();
    });
    refs.bulkDeleteBtn.addEventListener('click', () => {
      deleteOperations(Array.from(state.selectedIds));
    });
    refs.emptyActionBtn.addEventListener('click', () => {
      if (refs.emptyActionBtn.dataset.mode === 'reset') {
        state.filters = { type: 'all', category: 'all', month: 'all', query: '' };
        state.activeViewId = null;
        syncFilterControls();
        renderAll();
      } else openCreate(refs.emptyActionBtn);
    });

    // Drawer
    refs.drawerClose.addEventListener('click', closeDrawer);
    refs.drawerOverlay.addEventListener('mousedown', (e) => {
      if (e.target === refs.drawerOverlay) closeDrawer();
    });
    refs.drawerBody.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-drawer-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.drawerAction;
      if (action === 'edit') renderDrawerForm(id);
      else if (action === 'duplicate') duplicateOperation(id);
      else if (action === 'delete') deleteOperations([id]);
    });
    refs.drawerBody.addEventListener('change', (e) => {
      if (e.target.name === 'drawerType') updateDrawerTypeUI();
      if (e.target.id === 'drawerCategory') updateDrawerCatIcon();
    });
    refs.drawerBody.addEventListener('input', (e) => {
      if (e.target.id === 'drawerComment') {
        const c = $('#drawerCounter', refs.drawerBody);
        if (c) c.textContent = `${e.target.value.length} / 200`;
      }
      if (e.target.id === 'drawerAmount') {
        const err = $('#drawerAmountError', refs.drawerBody);
        if (err) err.textContent = '';
        e.target.classList.remove('has-error');
        e.target.setAttribute('aria-invalid', 'false');
      }
    });
    refs.drawerBody.addEventListener('submit', (e) => {
      if (e.target.id === 'drawerForm') { e.preventDefault(); submitDrawerForm(e); }
    });

    // Modal
    refs.modalCancel.addEventListener('click', closeConfirm);
    refs.modalConfirm.addEventListener('click', () => {
      const handler = confirmHandler;
      closeConfirm();
      if (handler) handler();
    });
    refs.modalOverlay.addEventListener('mousedown', (e) => {
      if (e.target === refs.modalOverlay) closeConfirm();
    });

    // Charts
    setupChartTooltips();
    refs.barsChart.addEventListener('click', (e) => {
      const g = e.target.closest('.bar-group');
      if (!g) return;
      const month = g.dataset.month;
      state.filters.month = month;
      state.activeViewId = null;
      state.selectedIds.clear();
      syncFilterControls();
      renderAll();
      $('#operations').scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
    refs.barsChart.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = e.target.closest('.bar-group');
      if (!g) return;
      e.preventDefault();
      g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Global keyboard
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (refs.modalOverlay.classList.contains('is-open')) { closeConfirm(); return; }
        if (drawerActive) { closeDrawer(); return; }
        if (refs.saveViewPopover.classList.contains('is-open')) { closeSaveViewPopover(); return; }
        if (refs.exportDropdown.classList.contains('is-open')) { closeExport(); return; }
        if (state.selectedIds.size) {
          state.selectedIds.clear();
          syncRowSelectionUI();
          updateBulkBar();
          return;
        }
      }

      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (drawerActive) { e.preventDefault(); submitDrawerForm(); return; }
        if (refs.modalOverlay.classList.contains('is-open')) return;
        if (typing || state.editingId || document.activeElement === refs.amountInput) {
          e.preventDefault(); submitFormFromInline(); return;
        }
      }

      if (drawerActive) { trapFocus(e, $('.drawer')); return; }
      if (refs.modalOverlay.classList.contains('is-open')) { trapFocus(e, $('.modal')); return; }
      if (typing) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openCreate(refs.addOpBtn);
      } else if (e.key === '/') {
        e.preventDefault();
        refs.searchInput.focus();
      }
    });

    // Scrollspy
    setupScrollSpy();

    // Resize -> re-render charts for crisp SVG sizing
    const onResize = debounce(() => { renderCharts(); }, 120);
    window.addEventListener('resize', onResize);
  }

  function refilterWithoutView(view) {
    // toggle off: clear only the filters/sort that the view had applied
    state.filters = { type: 'all', category: 'all', month: 'all', query: '' };
    state.sort = { key: 'date', dir: 'desc' };
    syncFilterControls();
    state.selectedIds.clear();
    renderAll();
    void view;
  }

  function syncRowSelectionUI() {
    $$('[data-select]').forEach((cb) => { cb.checked = state.selectedIds.has(cb.dataset.select); });
    $$('tr[data-id]').forEach((tr) => tr.classList.toggle('is-selected', state.selectedIds.has(tr.dataset.id)));
    $$('[data-card-id]').forEach((card) => card.classList.toggle('is-selected', state.selectedIds.has(card.dataset.cardId)));
  }

  function setupScrollSpy() {
    if (!('IntersectionObserver' in window)) return;
    const sections = ['overview', 'operations', 'analytics'].map((id) => document.getElementById(id)).filter(Boolean);
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (!visible.length) return;
      const id = visible[0].target.id;
      refs.navLinks.forEach((link) => link.classList.toggle('is-active', link.dataset.nav === id));
    }, { rootMargin: '-70px 0px -55% 0px', threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    sections.forEach((s) => observer.observe(s));
  }

  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function init() {
    state.storageAvailable = storageAvailable();
    if (!state.storageAvailable) showStorageBanner();

    seedIfNeeded();
    applyTheme();
    syncCurrencyUI();
    refs.currentDateLabel.textContent = formatHeaderDate();
    if (refs.yearLabel) refs.yearLabel.textContent = String(new Date().getFullYear());
    refs.dateInput.value = todayISO();
    refs.dateInput.max = (() => {
      const d = new Date();
      d.setFullYear(d.getFullYear() + 1);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    })();
    populateFormCategories('expense');
    updateCategoryIcon();
    updateFormTypeUI();
    syncFilterControls();
    setupEvents();

    // entrance staging
    if (!isReducedMotion()) {
      const stages = [
        ['.app-header', 0],
        ['.section-head-hero', 40],
        ['.summary-card', 100],
        ['.form-panel', 160],
        ['.ledger-panel', 200],
        ['.chart-panel', 260],
      ];
      stages.forEach(([selector, delay]) => {
        $$(selector).forEach((el, i) => {
          el.classList.add('reveal');
          el.style.animationDelay = `${delay + i * 60}ms`;
        });
      });
    }

    renderAll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

