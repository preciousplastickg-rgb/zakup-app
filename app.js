'use strict';
// Интерфейс: экраны, форма закупки и выдачи. Запись и расчёты — в db.js.

const DOC = { ekkm: 'Чек ЭККМ', tov: 'Товарный чек', nakl: 'Накладная', esf: 'ЭСФ', none: 'Без документа' };
const PAY = { cash: 'Наличные', transfer: 'Перевод', debt: 'В долг' };
const MONEY_METHOD = { cash: 'Наличные', transfer: 'Перевод' };   // так отдают деньги: возврат, погашение долга
const ADV_METHOD = { cash: 'Наличные', transfer: 'Перевод на карту' };
const TYPES = { goods: 'Товар', service: 'Услуга' };
const UNITS = ['шт', 'м', 'п.м.', 'м²', 'м³', 'кг', 'т', 'л', 'уп.', 'лист', 'меш.', 'рулон', 'рейс', 'час', 'услуга'];
const VIEWS = ['home', 'new', 'done', 'card', 'search', 'adv', 'items', 'report', 'close', 'more', 'dict', 'restore', 'archive', 'unarchive', 'wipe', 'log', 'list', 'supplier', 'entry', 'repay', 'base', 'find', 'findform'];
const PHOTO_VIEWS = ['card', 'items', 'supplier', 'find'];   // экраны со снимками из базы: ссылки на них живут, пока экран открыт
const TABS = ['home', 'base', 'report', 'more'];
const ANDROID = /Android/.test(navigator.userAgent);
// Телефон, но не установленное приложение: у вкладки браузера своё хранилище, и записи в ней «пропадают» из приложения.
const BROWSER_TAB = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) &&
  navigator.standalone !== true && !matchMedia('(display-mode: standalone)').matches;
// Chrome на Android отклоняет эти файлы в «Поделиться», хотя canShare отвечает true.
const ANDROID_NO_SHARE = /\.(xlsx|zip)$/;
const PHOTO_MAX_SIDE = 1600;
const PHOTO_QUALITY = 0.7;
const DOUBLE_TAP_MS = 600;
const LEAVE_CONFIRM_MS = 4000;
const SUGGEST_LIMIT = 6;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad3 = n => String(n).padStart(3, '0');
const dShort = iso => { const [, m, d] = iso.slice(0, 10).split('-'); return `${d}.${m}`; };
const dFull = iso => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
const radioVal = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
// Число и единица в конце названия не разрываются переносом: иначе последняя строка — одно «м» или «кг».
// Только в конце (или перед запятой, где начинается следующая позиция): «0,45 мм» в середине длинного названия
// не склеивается, иначе целиком уходило бы за многоточие второй строки, и толщину было бы не видно.
// Только при показе: в базе, Excel и PDF название остаётся как введено. \b для кириллицы не работает, отсюда явный конец.
const UNIT_AT_END = /(\d) (?=(?:мм|см|м²|м³|м|п\.м\.|кг|г|т|мл|л|шт|уп\.|лист|меш\.)(?:[,;)]|\s*$))/giu;
const keepUnit = s => String(s ?? '').replace(UNIT_AT_END, '$1\u00a0');

// Опасное действие требует второго нажатия: первое вызывает arm(), а случайный двойной тап за второе не считается.
function pressedTwice(armedAt, arm) {
  if (!armedAt) {
    arm();
    return false;
  }
  return Date.now() - armedAt >= DOUBLE_TAP_MS;
}

function confirmTwice(button, label, confirmLabel, action, armedClass = 'btn warnb full') {
  let armedAt = 0;
  button.textContent = label;
  button.onclick = async () => {
    const armed = pressedTwice(armedAt, () => {
      armedAt = Date.now();
      button.textContent = confirmLabel;
      button.className = armedClass;
    });
    if (!armed) return;
    button.disabled = true;
    await action();
  };
}

// Строка карточки (dl.kv) и строка итогов (.sum).
const kvRow = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
const sumRow = (label, value, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><span>${label}</span><span class="v">${value}</span></div>`;
// Значение-фраза («в копии 3, сейчас 5»): обычным шрифтом, моноширинный сжал бы в ней пробелы.
const textRow = (label, value) => `<div><span>${label}</span><span class="v txt">${value}</span></div>`;

// Цифры в столбцах моноширинные, а № и «сом» — обычным шрифтом: в Plex Mono № похож на ₱.
const noMark = no => `<span class="sans">№</span>${pad3(no)}`;
const som = tyiyn => `${money(tyiyn)}<span class="sans"> сом</span>`;
// Номер в списке тёмный: по нему находят бумажный чек. Дата под ним серая.
const noCell = (no, dt) => `<span class="no"><b>${noMark(no)}</b><br>${dShort(dt)}</span>`;

// Заголовок шапки — не больше двух строк (CSS), длинный чуть мельче. Если шапка его обрезала,
// полное название видно в самом экране: show() открывает строку fullName.
const TITLE_LONG = 24;
function setTopTitle(el, text) {
  el.textContent = keepUnit(text);
  el.classList.toggle('long', text.length > TITLE_LONG);
}
const fullName = text => (text.length > TITLE_LONG ? `<p class="full-name" hidden>${esc(keepUnit(text))}</p>` : '');

function plural(n, one, few, many) {
  const a = n % 100, b = n % 10;
  if (a >= 11 && a <= 14) return many;
  return b === 1 ? one : b >= 2 && b <= 4 ? few : many;
}

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function chips(el, name, options, value, warnKey) {
  el.innerHTML = options.map(([k, label]) =>
    `<label class="chip${k === warnKey ? ' warnchip' : ''}"><input type="radio" name="${name}" value="${esc(k)}"><span>${esc(label)}</span></label>`
  ).join('');
  // Только свойством: WebKit при перерисовке группы игнорирует атрибут checked и оставляет прежний выбор.
  const radio = [...el.querySelectorAll('input')].find(r => r.value === value);
  if (radio) radio.checked = true;
}

let currentView = null;
let viewSnapshot = '';
let leaveWarnedAt = 0;
let peek = null;         // пока соседний экран готовится к свайпу, show только запоминает его
let backArmed = false;   // Android: есть запись в истории, которую заберёт системная кнопка «Назад»
let readyView = null;    // экран, где собрали файл для окна «Файл готов»: на другом экране окно закрывается
let readyPeriod = null;  // период отчёта, из которого эти файлы: в Отчёте другого периода окно тоже закрывается

/* Переходы вглубь: «Должен» → поставщик → закупка. «Назад» возвращает на прошлый экран и на то же место списка. */
const trail = [];        // { view, open, scroll }: экраны, с которых ушли вглубь
let here = null;         // как заново открыть текущий экран
let returning = null;    // запись trail, к которой идёт возврат; при свайпе он ещё может не состояться

function drill(open) {
  trail.push({ view: currentView, open: here, scroll: window.scrollY });
  return open();
}

function goBack() {
  const entry = trail[trail.length - 1];
  if (!entry || !entry.open) return showHome();
  returning = entry;
  return entry.open();
}

// Чеки разбирают подряд: после карточки список остаётся там, где был.
const restoredScroll = view => (returning && returning.view === view ? returning.scroll : 0);

// Значения полей экрана: по ним видно, ввёл ли человек что-то после открытия.
function snapshotView(view) {
  const fields = [...$('v-' + view).querySelectorAll('input:not([type="file"]), textarea, select')];
  return fields.filter(f => (f.type === 'radio' || f.type === 'checkbox' ? f.checked : f.value)).map(f => `${f.id || f.name}=${f.value}`).join('|');
}

// reopen — как открыть этот экран заново, когда на него вернутся «Назад».
function show(view, reopen = NAV[view]) {
  if (peek) {
    peek.view = view;
    peek.reopen = reopen;
    return;
  }
  closeViewer(false);
  const scrollTop = restoredScroll(view);
  if (returning && returning.view === view) trail.pop();
  returning = null;
  if (TABS.includes(view)) trail.length = 0;
  here = reopen;
  VIEWS.forEach(v => { $('v-' + v).hidden = v !== view; });
  growFields($('v-' + view));
  currentView = view;
  viewSnapshot = snapshotView(view);
  leaveWarnedAt = 0;
  $('toast').hidden = true;
  // Окно «Файл готов» относится к экрану, где собирали файл: за человеком на другие экраны оно не идёт.
  if (!$('ready').hidden && view !== readyView) $('ready-close').click();
  $('tabbar').hidden = !TABS.includes(view);
  document.body.classList.toggle('bar-on', !!$('v-' + view).querySelector('.tab-actions'));
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-current', String(t.dataset.go === view)));
  if (!PHOTO_VIEWS.includes(view)) releaseViewPhotos();
  const full = $('v-' + view).querySelector('.full-name');
  if (full) {
    const title = $('v-' + view).querySelector('.top h2');
    full.hidden = title.scrollHeight <= title.clientHeight + 1;
  }
  window.scrollTo(0, scrollTop);
  if (view !== 'home') armSystemBack();
}

/* Поля названий (товар, поставщик, точка) — textarea в одну строку, которая растёт до трёх (по просьбе пользователя):
   длинное имя видно целиком, а отличаются варианты как раз концом — цветом, толщиной, номером контейнера.
   Значение остаётся одной строкой: перевод строки не вводится, Enter ведёт к следующему полю, как раньше. */
function growField(el) {
  el.style.height = '';
  // У скрытого поля высоты нет: его вырастит show(), когда экран откроется.
  if (!el.getClientRects().length) return;
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
function growFields(root) {
  root.querySelectorAll('textarea.grow').forEach(growField);
}
const isGrow = el => !!el.matches && el.matches('textarea.grow');

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && isGrow(e.target)) e.preventDefault();
}, true);
document.addEventListener('beforeinput', e => {
  if (isGrow(e.target) && (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')) e.preventDefault();
}, true);
// Вставленный текст с переводами строк — одной строкой. В фазе захвата: подсказки поля видят уже исправленное значение.
document.addEventListener('input', e => {
  if (!isGrow(e.target)) return;
  if (/[\r\n]/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
  growField(e.target);
}, true);
// Поворот телефона меняет ширину, а с ней и число строк.
let grownWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === grownWidth || !currentView) return;
  grownWidth = window.innerWidth;
  growFields($('v-' + currentView));
});

function armSystemBack() {
  if (!ANDROID || backArmed) return;
  history.pushState(null, '');
  backArmed = true;
}

/* Вкладки не перестраиваются, если с прошлого раза ничего не записано: свайп на соседнюю не ждёт чтения базы.
   Dexie сообщает о каждой записи после её сохранения, в том числе об очистке таблиц и восстановлении. */

let dataVersion = 0;
Dexie.on('storagemutated', () => { dataVersion += 1; });
const tabStamps = {};

// Метка: версия данных, час (дата в шапке, «по сегодня», дни с прошлого бэкапа) и то, что выбрано на вкладке.
// render() возвращает false, если её обогнала более новая отрисовка: тогда на экране не то, что описывает метка.
async function renderTab(tab, extra, render) {
  const stamp = `${dataVersion}|${nowLocal().slice(0, 13)}|${extra}`;
  if (tabStamps[tab] === stamp) return;
  tabStamps[tab] = null;   // если отрисовка прервётся ошибкой, в следующий раз вкладка нарисуется заново
  if ((await render()) !== false) tabStamps[tab] = stamp;
}

async function showHome() {
  await renderTab('home', '', renderHome);
  show('home');
}

const NAV = { home: showHome, base: showBase, report: () => showReport(), more: showMore, card: () => openCard(cardId), search: () => openSearch(), back: goBack };

// Строка списка с data-open="вид:id" открывает свою карточку, а «Назад» вернёт к списку.
const OPEN = {
  card: id => openCard(id),
  advance: id => openEntry('advance', id),
  return: id => openEntry('return', id),
  repayment: id => openEntry('repayment', id),
  supplier: id => openSupplier(id),
  find: id => openFind(id),
  period: id => showReport(id),
};

document.addEventListener('click', e => {
  const target = e.target.closest('[data-open]');
  if (!target) return;
  const [kind, id] = target.dataset.open.split(':');
  drill(() => OPEN[kind](Number(id)));
});

function hasUnsavedInput() {
  return viewSnapshot !== snapshotView(currentView) || (currentView === 'new' && form.photoJobs.length > 0) ||
    (currentView === 'findform' && findForm.changed);
}

const leaveGuarded = () => currentView !== 'search' && hasUnsavedInput() && Date.now() - leaveWarnedAt > LEAVE_CONFIRM_MS;

// Введённое не теряется от случайного нажатия или жеста: сначала предупреждение, выход только по второму разу.
function mustConfirmLeave(hint) {
  if (currentView === 'search' || !hasUnsavedInput()) return false;
  const since = Date.now() - leaveWarnedAt;
  if (since < DOUBLE_TAP_MS) return true;
  if (since <= LEAVE_CONFIRM_MS) return false;
  leaveWarnedAt = Date.now();
  toast(`Введённое не сохранено. ${hint}`);
  return true;
}

document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (!go || (go.classList.contains('back') && mustConfirmLeave('Нажмите «Назад» ещё раз, чтобы выйти.'))) return;
  NAV[go.dataset.go]();
});

/* Свайп: экран идёт за пальцем, соседний въезжает рядом. Вправо на внутреннем экране — это «Назад». */

const SWIPE_COMMIT_SHARE = 0.3;      // палец отпущен дальше этой доли экрана: переход состоится
const SWIPE_FLICK_SPEED = 0.35;      // либо быстрый взмах, пикселей в мс
const SWIPE_STALE_MS = 80;           // палец постоял перед отпусканием: это уже не взмах
const SWIPE_RESIST = 0.3;            // дальше листать некуда: экран лишь немного поддаётся
const SWIPE_SETTLE_MS = [140, 280];  // доезжает тем быстрее, чем быстрее был взмах
const SWIPE_SIDEWAYS_RATIO = 1.5;    // наклонное движение — это прокрутка страницы
// Здесь палец и так ходит вбок: ведут по графику, двигают курсор в поле, листают и закрывают фото на весь экран.
const SWIPE_IGNORE = '.plot, .viewer, input:not([type="radio"]):not([type="checkbox"]), textarea, select';
let swipeStart = null;
let drag = null;

function swipeGoal(dir) {
  if (TABS.includes(currentView)) return TABS[TABS.indexOf(currentView) - dir] || null;
  if (dir < 0) return null;
  const back = $('v-' + currentView).querySelector('.back, [data-go]');
  return back ? back.dataset.go : null;
}

function paintDrag(d) {
  d.frame = 0;
  d.section.style.setProperty('--swipe-x', `${d.x}px`);
  const beside = `${d.x - d.dir * d.width}px`;
  if (d.target) d.target.style.setProperty('--swipe-x', beside);
  if (d.bar) d.bar.style.setProperty('--swipe-x', beside);
}

// Соседний экран заполняется заранее и стоит рядом с текущим. Прокрутка окна при этом не меняется.
async function prepareTarget(d) {
  peek = {};
  try {
    await NAV[d.go]();
    d.view = peek.view;
    d.reopen = peek.reopen;
  } catch (err) {
    console.error(err);
    return;
  } finally {
    peek = null;
  }
  d.target = $('v-' + d.view);
  d.target.style.left = `${d.box.left}px`;
  d.target.style.width = `${d.box.width}px`;
  d.target.style.top = `${d.box.top + window.scrollY - restoredScroll(d.view)}px`;
  d.target.style.position = 'fixed';
  d.target.classList.add('dragging');
  d.target.hidden = false;
  growFields(d.target);
  if (TABS.includes(d.view) && !TABS.includes(currentView)) {
    d.bar = $('tabbar');
    d.bar.classList.add('swipe-bar');
    d.bar.hidden = false;
  }
  paintDrag(d);
}

function beginDrag(dx) {
  const dir = Math.sign(dx);
  const section = $('v-' + currentView);
  let go = swipeGoal(dir);
  // Экран того же вида нельзя заранее поставить рядом: он один. Остаётся кнопка «Назад».
  if (go === 'back' && trail.length && trail[trail.length - 1].view === currentView) go = null;
  drag = {
    dir,
    section,
    go,
    guarded: !TABS.includes(currentView) && leaveGuarded(),
    box: section.getBoundingClientRect(),
    width: window.innerWidth,
    startX: swipeStart.x,
    lastX: swipeStart.x,
    lastAt: performance.now(),
    pull: 0,
    x: 0,
    speed: 0,
    frame: 0,
    released: false,
    view: null,
    reopen: null,
    target: null,
    bar: null,
    ready: Promise.resolve(),
  };
  section.classList.add('dragging');
  if (drag.go && !drag.guarded) drag.ready = prepareTarget(drag);
}

function moveDrag(d, clientX) {
  const now = performance.now();
  if (now > d.lastAt) d.speed = 0.7 * (clientX - d.lastX) / (now - d.lastAt) + 0.3 * d.speed;
  d.lastX = clientX;
  d.lastAt = now;
  d.pull = Math.max((clientX - d.startX) * d.dir, 0);
  const free = d.go && !d.guarded;
  d.x = d.dir * (free ? Math.min(d.pull, d.width) : d.pull * SWIPE_RESIST);
  if (!d.frame) d.frame = requestAnimationFrame(() => paintDrag(d));
}

function finishDrag(d, commit) {
  [d.section, d.target, d.bar].filter(Boolean).forEach(el => {
    el.classList.remove('dragging', 'settling', 'swipe-bar');
    el.style.removeProperty('--swipe-x');
  });
  if (d.target) {
    d.target.style.position = d.target.style.left = d.target.style.width = d.target.style.top = '';
    d.target.hidden = !commit;
  }
  drag = null;
  if (commit) show(d.view, d.reopen);
  else {
    returning = null;
    $('tabbar').hidden = !TABS.includes(currentView);
  }
}

async function releaseDrag(d, lifted) {
  d.released = true;
  cancelAnimationFrame(d.frame);
  await d.ready;
  if (performance.now() - d.lastAt > SWIPE_STALE_MS) d.speed = 0;
  const pulled = lifted && (d.pull > d.width * SWIPE_COMMIT_SHARE || d.speed * d.dir > SWIPE_FLICK_SPEED);
  if (pulled && d.guarded) mustConfirmLeave('Свайпните ещё раз, чтобы выйти.');
  const commit = pulled && !!d.view;
  const end = commit ? d.dir * d.width : 0;
  const [fastest, slowest] = SWIPE_SETTLE_MS;
  const ms = Math.round(Math.min(slowest, Math.max(fastest, Math.abs(end - d.x) / Math.max(Math.abs(d.speed), 0.01))));
  document.documentElement.style.setProperty('--swipe-ms', `${ms}ms`);
  [d.section, d.target, d.bar].filter(Boolean).forEach(el => el.classList.add('settling'));
  d.x = end;
  paintDrag(d);
  setTimeout(() => finishDrag(d, commit), ms + 20);
}

document.addEventListener('touchstart', e => {
  if (drag) {
    if (!drag.released) releaseDrag(drag, false);
    return;
  }
  swipeStart = null;
  if (e.touches.length !== 1 || e.target.closest(SWIPE_IGNORE)) return;
  swipeStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });

// Не passive: направление решается по первому движению, и вбок страница не должна прокручиваться.
document.addEventListener('touchmove', e => {
  if (!swipeStart && !drag) return;
  const { clientX, clientY } = e.touches[0];
  if (!drag) {
    const dx = clientX - swipeStart.x;
    const sideways = e.cancelable && Math.abs(dx) > Math.abs(clientY - swipeStart.y) * SWIPE_SIDEWAYS_RATIO;
    if (sideways) beginDrag(dx);
    swipeStart = null;
    if (!sideways) return;
  }
  if (e.cancelable) e.preventDefault();
  if (!drag.released) moveDrag(drag, clientX);
}, { passive: false });

['touchend', 'touchcancel'].forEach(type => document.addEventListener(type, e => {
  swipeStart = null;
  if (drag && !drag.released) releaseDrag(drag, type === 'touchend');
}, { passive: true }));

// На Android системная кнопка «Назад» работает как «Назад» в приложении и не теряет введённое. На главной она закрывает его.
if (ANDROID) {
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', () => {
    backArmed = false;
    // «Назад» сначала закрывает фото на весь экран, экран под ним остаётся.
    if (!$('viewer').hidden) {
      closeViewer();
      armSystemBack();
      return;
    }
    const go = swipeGoal(1);
    if (!go) {
      toast('Нажмите «Назад» ещё раз, чтобы выйти.');
      return;
    }
    if (drag || (!TABS.includes(currentView) && mustConfirmLeave('Нажмите «Назад» ещё раз, чтобы выйти.'))) {
      armSystemBack();
      return;
    }
    NAV[go]();
  });
}

// iOS держит приложение в памяти днями: дата в шапке не должна застывать.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!$('v-home').hidden) renderHome();
  checkForUpdate().catch(() => {});
});

/* Обновление. Новый service worker сам скачивает файлы и берёт страницу (skipWaiting + claim),
   но уже открытый экран работает на старом коде. Перезагрузку человек выбирает сам: так не пропадёт введённое. */

let swRegistration = null;
let updateArmedAt = 0;

// Без интернета update() отклоняется: это не ошибка, проверим в следующий раз.
const checkForUpdate = () => (swRegistration ? swRegistration.update() : Promise.resolve());

async function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  // Самая первая установка тоже меняет controller, но обновлять там нечего.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    tabStamps.more = null;   // там показан номер версии
    if (hadController) $('update').hidden = false;
  });
  swRegistration = await navigator.serviceWorker.register('./sw.js');
}

$('update-do').onclick = () => {
  const since = Date.now() - updateArmedAt;
  if (currentView && hasUnsavedInput() && (since < DOUBLE_TAP_MS || since > LEAVE_CONFIRM_MS)) {
    if (since > LEAVE_CONFIRM_MS) {
      updateArmedAt = Date.now();
      toast('Введённое не сохранено. Сохраните его или нажмите «Обновить» ещё раз.');
    }
    return;
  }
  location.reload();
};
$('update-later').onclick = () => { $('update').hidden = true; };

// Номер версии — имя кэша service worker: так он записан в одном месте, в sw.js.
async function installedVersion() {
  if (!('caches' in window)) return '';
  const versions = (await caches.keys()).map(key => /^zakup-v(\d+)$/.exec(key)).filter(Boolean).map(m => Number(m[1]));
  return versions.length ? `v${Math.max(...versions)}` : '';
}

$('s-update').onclick = async e => {
  const button = e.currentTarget;
  if (!swRegistration) {
    toast('Обновление проверяется только в установленном приложении.');
    return;
  }
  if (!$('update').hidden) return;
  button.disabled = true;
  try {
    await checkForUpdate();
  } catch {
    toast('Нет связи. Проверьте интернет и попробуйте ещё раз.');
    return;
  } finally {
    button.disabled = false;
  }
  if (swRegistration.installing || swRegistration.waiting) toast('Загружается обновление. Через несколько секунд появится кнопка «Обновить».', 5000);
  else if ($('update').hidden) toast('Установлена последняя версия.');
};

/* Главная */

const methodTag = method => `<span class="tag adv">${method === 'cash' ? 'нал' : 'перевод'}</span>`;

// Сумма закупки в долг: крупно то, что складывается в итог открытого списка.
// Обычно это полная сумма, как на чеке, без мелкой строки: метка «долг N» рядом уже говорит, сколько осталось отдать,
// и второе число со словом «долг» путалось с ней (по просьбе пользователя). В «Израсходовано» крупно — сколько ушло
// из аванса, мелко «в долг …» объясняет разницу с чеком; в «Взято в долг» — часть в долг, мелко «из …», если она не вся сумма.
function purchaseAmount(x, part) {
  const debt = debtOf(x);
  if (!debt || !part) return `−${money(x.amount)}`;
  if (part === 'debt') return `${money(debt)}${debt < x.amount ? `<small>из ${money(x.amount)}</small>` : ''}`;
  const paid = x.amount - debt;
  return `${paid ? `−${money(paid)}` : '0'}<small>в долг ${money(debt)}</small>`;
}

// part — какая часть суммы закупки в долг идёт в итог списка (purchaseAmount).
// byDay — строка под заголовком дня (главная): даты в ней нет, у закупки слева только номер.
function renderOperation({ kind, x, part = '', byDay = false }) {
  const dateCell = iso => `<span class="no">${byDay ? '' : dShort(iso)}</span>`;
  if (kind === 'advance') {
    return `<button class="item" type="button" data-open="advance:${x.id}">${dateCell(x.date)}<span class="body"><span class="t">Выдача аванса${methodTag(x.method)}</span><span class="s">${esc(x.by)}</span></span><span class="a good">+${money(x.amount)}</span></button>`;
  }
  if (kind === 'return') {
    return `<button class="item" type="button" data-open="return:${x.id}">${dateCell(x.dt)}<span class="body"><span class="t">Возврат денег${methodTag(x.method)}</span><span class="s">${esc(x.to)}</span></span><span class="a">−${money(x.amount)}</span></button>`;
  }
  if (kind === 'repayment') {
    return `<button class="item" type="button" data-open="repayment:${x.id}">${dateCell(x.dt)}<span class="body"><span class="t">Погашение долга${methodTag(x.method)}</span><span class="s">${esc(x.supplierName)}${x.no ? ` · за №${pad3(x.no)}` : ''}</span></span><span class="a">−${money(x.amount)}</span></button>`;
  }
  const storno = x.status === 'storno';
  const noDoc = x.docType === 'none';
  // Метки идут первыми: длинное имя поставщика не должно вытеснять их за многоточие.
  const tags = (x.type === 'service' ? '<span class="tag adv">услуга</span>' : '') +
    (storno ? '<span class="tag bad">сторно</span>' : noDoc ? '<span class="tag warn">нет документа</span>' : '') +
    debtTag(x, x.repaid || 0);
  // Поставщик и документ — отдельными блоками: многоточие режет имя поставщика, а тип документа остаётся виден.
  const doc = storno || noDoc ? '' : `<span class="doc">\u00a0· ${DOC[x.docType]}</span>`;
  return `<button class="item${storno ? ' storno' : ''}" type="button" data-open="card:${x.id}">${byDay ? `<span class="no only"><b>${noMark(x.no)}</b></span>` : noCell(x.no, x.dt)}<span class="body"><span class="t">${esc(keepUnit(purchaseTitle(x) || x.supplierName))}</span><span class="s facts">${tags}${tags ? ' ' : ''}<span class="who">${esc(x.supplierName)}</span>${doc}</span></span><span class="a">${purchaseAmount(x, part)}</span></button>`;
}

// Метка долга: сколько ещё отдать поставщику, а после погашения — зелёное «долг погашен».
// Одна и та же в карточке и в списках: по ней видно, кому ещё платить.
function debtTag(x, repaid) {
  const debt = debtOf(x);
  if (!debt) return '';
  const left = debt - repaid;
  return left > 0 ? `<span class="tag warn">долг ${money(left)}</span>` : '<span class="tag good">долг погашен</span>';
}

// Погашено по каждой закупке в долг: для метки «долг …» в строке списка.
async function repaidByPurchase(purchases) {
  const ids = purchases.filter(p => debtOf(p)).map(p => p.id);
  const repaid = new Map();
  if (!ids.length) return repaid;
  (await db.repayments.where('purchaseId').anyOf(ids).toArray())
    .forEach(r => repaid.set(r.purchaseId, (repaid.get(r.purchaseId) || 0) + r.amount));
  return repaid;
}

const supplierNames = async () => new Map((await db.suppliers.toArray()).map(s => [s.id, s.name]));

// Строки списка операций: закупки с именем поставщика, погашения — с закупкой, за которую заплачено.
async function purchaseOps(purchases, extra = () => ({})) {
  const [names, repaid] = await Promise.all([supplierNames(), repaidByPurchase(purchases)]);
  return purchases.map(p => ({ kind: 'purchase', at: p.dt, x: { ...p, supplierName: names.get(p.supplierId), repaid: repaid.get(p.id) || 0, ...extra(p) } }));
}

async function repaymentOps(repayments) {
  const [names, purchases] = await Promise.all([supplierNames(), db.purchases.bulkGet([...new Set(repayments.map(r => r.purchaseId))])]);
  const byId = new Map(purchases.filter(Boolean).map(p => [p.id, p]));
  return repayments.map(r => {
    const p = byId.get(r.purchaseId);
    return { kind: 'repayment', at: r.dt, x: { ...r, no: p ? p.no : 0, supplierName: p ? names.get(p.supplierId) : 'Закупка в архиве' } };
  });
}

const advanceOps = advances => advances.map(a => ({ kind: 'advance', at: a.date + 'T00:00', x: a }));
const returnOps = returns => returns.map(r => ({ kind: 'return', at: r.dt, x: r }));
const sortOps = ops => ops.sort((a, b) => b.at.localeCompare(a.at) || b.x.id - a.x.id);

let homePeriodId = null;   // период плашки: её цифры раскрываются списками

// Цифры плашки нажимаются: за каждой — список записей, из которых она сложилась.
function renderPlate(sum, debt) {
  const cell = (key, label, value, cls = '') =>
    `<button type="button" data-sum="${key}"><span class="label">${label}<span class="chev">›</span></span><b class="${cls}">${money(value)}</b></button>`;
  const cells = [
    cell('issued', 'Выдано', sum.issued),
    cell('spent', 'Израсходовано', sum.spent),
    ...(sum.returned ? [cell('returned', 'Возвращено', sum.returned)] : []),
    cell('debts', 'Должен', debt, debt ? 'debt' : ''),
  ];
  $('h-meta').innerHTML = cells.join('');
}

// Главную рисуют несколько путей сразу: вкладка, возврат в приложение, бэкап. Сначала всё читается,
// потом DOM пишется за один раз и только последней начатой отрисовкой: медленная старая не затрёт новую.
let homeDraw = 0;

async function renderHome() {
  const draw = ++homeDraw;
  // Отрисовка не через renderTab (возврат в приложение, бэкап) делает метку вкладки неверной.
  tabStamps.home = null;
  const period = await getCurrentPeriod();
  const closed = !!period && period.status === 'closed';
  const [sum, debts, org, reminder] = await Promise.all([periodSummary(period), getDebts(), getSetting('org'), backupReminder()]);
  const [purchaseRows, repaymentRows] = await Promise.all([purchaseOps(sum.purchases), repaymentOps(sum.repayments)]);
  const operations = sortOps([...purchaseRows, ...advanceOps(sum.advances), ...returnOps(sum.returns), ...repaymentRows]);
  const totals = await dayTotals(operations, period);
  if (draw !== homeDraw) return false;

  homePeriodId = period ? period.id : null;

  $('h-org').textContent = org;
  $('h-date').textContent = dFull(nowLocal());
  $('h-period').textContent = period ? period.number + (closed ? ' · закрыт' : '') : 'Период не открыт';
  // Закрытый период: в панели внизу одна кнопка — открыть новый.
  $('b-newp').hidden = !closed;
  ['b-new', 'b-adv', 'b-ret'].forEach(id => { $(id).hidden = closed; });
  $('h-bal').innerHTML = `${money(sum.balance)}<small>сом</small><span class="chev">›</span>`;
  $('h-bal').classList.toggle('neg', sum.balance < 0);
  renderPlate(sum, sumLeft(debts));

  // Заметки короткие, по строке: иначе на iPhone SE список операций уходит за экран.
  // Сумма в заметке нажимается, как любая сумма: закрытый период и перерасход ведут в «Итоги», без документов — к этим закупкам.
  const noDocCount = sum.purchases.filter(p => p.status === 'active' && p.docType === 'none').length;
  const notes = [];
  if (BROWSER_TAB) notes.push('<div class="note warn"><span>Это вкладка браузера, а не приложение с экрана «Домой». Записи здесь хранятся отдельно: откройте Подотчёт с иконки на экране «Домой».</span></div>');
  if (closed) notes.push(`<button class="note warn" type="button" data-totals><span>Период закрыт ${dFull(period.closed)}. Возврат в кассу: <b class="tnum">${money(sum.returned)} сом</b>.${sum.balance > 0 ? ` На руках осталось <b class="tnum">${money(sum.balance)} сом</b>, в новый период этот остаток не перейдёт.` : ''}</span><span class="chev">›</span></button>`);
  if (sum.balance < 0) notes.push(`<button class="note bad" type="button" data-totals><span>Перерасход, в отчёте отдельно</span><b class="tnum">${money(-sum.balance)}</b><span class="chev">›</span></button>`);
  if (noDocCount) notes.push(`<button class="note warn" type="button" data-sum="noDoc"><span>Без документов · ${countLabel(noDocCount, 'закупка', 'закупки', 'закупок')}</span><b class="tnum">${money(sum.noDoc)}</b><span class="chev">›</span></button>`);
  if (reminder) notes.push(`<button class="note info act" type="button" id="h-backup"><span>${backupNote(reminder)}</span><span class="act-label">Сохранить</span></button>`);
  $('h-notes').innerHTML = notes.join('');
  if (reminder) $('h-backup').onclick = e => runBackup(e.currentTarget, renderHome);

  $('h-count').textContent = `${sum.count} ${plural(sum.count, 'закупка', 'закупки', 'закупок')}`;
  $('h-list').innerHTML = operations.length
    ? renderByDay(operations, totals)
    : '<div class="list"><div class="empty">Операций пока нет. Начните с выдачи аванса.</div></div>';
  return true;
}

// Напоминание — одна строка 44 pt вместе с «Сохранить»: «+15 закупок» короче «с тех пор 15 закупок», которое переносилось.
// Число и слово неразрывны: на узком экране строка переносится после запятой, а не перед «закупок».
function backupNote({ never, days, count }) {
  const n = countLabel(count, 'закупка', 'закупки', 'закупок').replace(/ /g, '\u00a0');
  return never ? `Копии ещё нет, ${n}` : `Копия ${backupAgo(days)}, +${n}`;
}

// Дни календарные (backupAge): копия, сделанная вчера вечером, утром — «вчера», а не «сегодня».
const backupAgo = days => (days === 0 ? 'сегодня' : days === 1 ? 'вчера' : `${days}\u00a0дн. назад`);

const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// «Сегодня», «Вчера», «4 декабря, чт»; год — только если он не текущий (период бывает через Новый год).
function dayTitle(iso) {
  const today = todayIso();
  if (iso === today) return 'Сегодня';
  if (iso === isoPlusDays(today, -1)) return 'Вчера';
  const d = dateOf(iso);
  return `${d.getDate()} ${MONTHS_OF[d.getMonth()]}${iso.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.getFullYear()}`}, ${WEEKDAYS[d.getDay()]}`;
}

/* Операции главной — по дням (по просьбе пользователя): вечером деньги в кармане сверяют с чеками за день.
   В заголовке дня — действующие закупки и их полная сумма, как «Закуплено» в статистике дня, куда ведёт нажатие.
   Статистика дня идёт через все периоды, поэтому и заголовок считает закупки всех периодов за этот день (dayTotals):
   в день закрытия и открытия нового периода закупки закрытого сюда входят, и заголовок говорит, сколько их там.
   День без закупок (только выдача или сторно) не нажимается: в его статистике нечего смотреть. */
function renderByDay(operations, totals) {
  const days = [];
  operations.forEach(op => {
    const day = op.at.slice(0, 10);
    if (!days.length || days[days.length - 1].day !== day) days.push({ day, ops: [] });
    days[days.length - 1].ops.push(op);
  });
  return days.map(({ day, ops }) => {
    const { count, sum, other } = totals.get(day) || { count: 0, sum: 0, other: 0 };
    const elsewhere = other ? `, ${other} в\u00a0другом периоде` : '';
    const title = `<span><b>${dayTitle(day)}</b>${count ? ` · ${countLabel(count, 'закупка', 'закупки', 'закупок')}${elsewhere}` : ''}</span>`;
    const head = count
      ? `<button class="day-h" type="button" data-day="${day}">${title}<span class="v">−${money(sum)}<span class="chev">›</span></span></button>`
      : `<div class="day-h">${title}</div>`;
    return `${head}<div class="list">${ops.map(op => renderOperation({ ...op, byDay: true })).join('')}</div>`;
  }).join('');
}

// Действующие закупки всех периодов по дням, что видны на главной: { count, sum, other — из других периодов }.
// Одним запросом по индексу dt за даты списка, как purchasesBetween у статистики.
async function dayTotals(operations, period) {
  const totals = new Map();
  if (!operations.length) return totals;
  const days = operations.map(op => op.at.slice(0, 10));
  const [from, to] = [days[days.length - 1], days[0]];   // операции уже от новых к старым
  const list = await db.purchases.where('dt').between(from, `${to}T99`, true, true).toArray();
  list.forEach(p => {
    if (p.status !== 'active') return;
    const day = p.dt.slice(0, 10);
    const t = totals.get(day) || { count: 0, sum: 0, other: 0 };
    t.count += 1;
    t.sum += p.amount;
    if (!period || p.periodId !== period.id) t.other += 1;
    totals.set(day, t);
  });
  return totals;
}

// Статистика одного дня: тот же экран, что Отчёт → Статистика → День, листается ‹ › дальше.
function openDayStats(day) {
  statsRange.mode = 'day';
  statsRange.anchor = day;
  statsRange.moved = day < todayIso();   // прошлый день остаётся выбранным, сегодняшний идёт за датой
  reportView = 'stats';
  tabStamps.report = null;               // диапазон выбран здесь: Отчёт перерисуется с ним
  showReport(homePeriodId);
}

// Остаток раскрывается расчётом: из чего он сложился, по строкам.
function openTotals() {
  if (!homePeriodId) return;
  reportView = 'sum';
  showReport(homePeriodId);
}

$('b-new').onclick = () => drill(() => openNew());
// Панель кнопок закреплена и нажимается с любой глубины списка: «Назад» и сохранение возвращают на то же место.
$('b-adv').onclick = () => drill(() => openAdvance('advance'));
$('b-ret').onclick = () => drill(() => openAdvance('return'));
$('h-meta').addEventListener('click', e => {
  const b = e.target.closest('[data-sum]');
  if (b) drill(() => openList(SUM_LISTS[b.dataset.sum](homePeriodId)));
});
$('h-notes').addEventListener('click', e => {
  const b = e.target.closest('[data-sum], [data-totals]');
  if (!b) return;
  if (b.dataset.sum) drill(() => openList(SUM_LISTS[b.dataset.sum](homePeriodId)));
  else openTotals();
});
$('h-list').addEventListener('click', e => {
  const h = e.target.closest('[data-day]');
  if (h) openDayStats(h.dataset.day);
});
$('h-bal').onclick = openTotals;
$('b-newp').onclick = async () => {
  await openNewPeriod();
  await showHome();
  toast('Открыт новый период. Добавьте выдачу аванса.');
};

/* Новая закупка */

const form = {
  balance: 0,
  suppliers: [],
  bazaars: [],
  history: [],        // действующие и ушедшие из приложения закупки, новые первыми: источник подсказок (getHintHistory)
  lastSaved: null,    // для кнопки «Ещё у этого поставщика»
  touched: {},        // поля, выбранные вручную: подстановка их не трогает
  autoPhone: '',      // телефон, подставленный от поставщика: при смене имени он снимается
  dateRange: null,    // [от, до] для даты закупки в режиме правки
  editing: null,      // закупка в режиме правки, null для новой
  repaid: 0,          // сколько уже погашено по закупке в правке: долг не может стать меньше
  session: {},        // новая форма — новый объект: по нему отсекается фото, дожатое для прошлой формы
  receipts: [],       // [{ blob, url }]
  goods: [],          // [{ blob, url }]
  supplierShots: [],  // [{ blob, url }]
  knownUrls: [],      // прошлые снимки выбранного поставщика
  photoJobs: [],
  saving: false,
};

// Снимки формы: одинаковые ряды для чеков, товара и поставщика.
const FORM_PHOTOS = {
  receipt: { list: 'receipts', box: 'f-photo-list', title: 'f-photo-title', alt: 'Фото чека' },
  goods: { list: 'goods', box: 'f-goods-list', title: 'f-goods-title', alt: 'Фото товара' },
  supplier: { list: 'supplierShots', box: 'f-sp-list', title: 'f-sp-title', alt: 'Фото поставщика' },
};

const KNOWN_SHOTS = 3;   // столько прошлых снимков поставщика видно в форме

function renderPhotos(kind) {
  const { list, box, title, alt } = FORM_PHOTOS[kind];
  $(box).innerHTML = form[list].map((p, i) =>
    `<span class="thumb"><img src="${p.url}" alt="${alt} ${i + 1}" data-view="f-${kind}"><button type="button" data-del-photo="${kind}" data-index="${i}" aria-label="Удалить: ${alt} ${i + 1}"><span>×</span></button></span>`
  ).join('');
  const service = radioVal('type') === 'service';
  const empty = {
    receipt: 'Сфотографировать чек',
    goods: service ? 'Сделать фото' : 'Сфотографировать товар',
    supplier: service ? 'Сфотографировать исполнителя' : 'Сфотографировать поставщика',
  }[kind];
  $(title).textContent = form[list].length ? 'Добавить ещё фото' : empty;
}

function clearPhotos() {
  [...form.receipts, ...form.goods, ...form.supplierShots].forEach(p => URL.revokeObjectURL(p.url));
  form.receipts = [];
  form.goods = [];
  form.supplierShots = [];
  renderPhotos('receipt');
  renderPhotos('goods');
  renderPhotos('supplier');
  showKnownShots([]);
}

function showKnownShots(shots) {
  form.knownUrls.forEach(url => URL.revokeObjectURL(url));
  form.knownUrls = shots.slice(0, KNOWN_SHOTS).map(shot => URL.createObjectURL(shot.blob));
  $('f-sp-known').innerHTML = form.knownUrls.map(url => viewShot({ url, alt: 'Прошлый снимок поставщика', group: 'f-known' })).join('');
  $('f-sp-known-hint').hidden = !shots.length;
}

// По прошлым снимкам вспоминают, какой это был контейнер.
async function updateKnownShots() {
  const name = () => $('f-supplier').value.trim().toLowerCase();
  const query = name();
  const known = !form.editing && form.suppliers.find(s => s.name.toLowerCase() === query);
  const shots = known ? await getSupplierPhotos(known.id) : [];
  if (query === name()) showKnownShots(shots);
}

function renderPlaces(selected) {
  const names = form.bazaars.map(b => b.name);
  if (selected && !names.includes(selected)) names.push(selected);
  chips($('f-place'), 'place', names.map(n => [n, n]), selected);
}

// Услуге (доставке, погрузке) базар обычно не нужен, а подставленный из прошлой закупки был бы ложным.
function applyPurchaseType() {
  const service = radioVal('type') === 'service';
  $('f-name-label').textContent = service ? 'Наименование услуги' : 'Наименование товара';
  $('f-name').placeholder = service ? 'Например, доставка портером' : 'Например, профлист С21';
  $('f-goods-label').textContent = service ? 'Фото' : 'Фото товара';
  $('f-supplier-label').textContent = service ? 'Исполнитель' : 'Поставщик';
  $('f-phone-label').textContent = service ? 'Телефон исполнителя' : 'Телефон поставщика';
  $('f-sp-label').textContent = service ? 'Фото исполнителя' : 'Фото поставщика';
  $('f-place-field').hidden = service;
  renderPhotos('goods');
  renderPhotos('supplier');
  updateSuggestions();
}

$('f-type').addEventListener('change', () => {
  applyPurchaseType();
  applyDocPayDefaults();
});

function fillForm({ editing, no, balance, bazaars, suppliers, history, place, type, docType, payment }) {
  form.editing = editing;
  form.balance = balance;
  form.suppliers = suppliers.filter(s => !s.archived);
  form.bazaars = bazaars.filter(b => b.active);
  form.history = history;
  form.touched = {};
  form.autoPhone = '';
  form.session = {};
  form.photoJobs = [];
  clearPhotos();
  $('f-save').textContent = editing ? 'Сохранить изменения' : 'Сохранить закупку';

  $('n-title').textContent = editing ? 'Правка закупки' : 'Новая закупка';
  $('n-no').innerHTML = noMark(no);
  $('f-back').dataset.go = editing ? 'card' : 'back';
  $('f-receipt-block').hidden = !!editing;
  $('f-goods-field').hidden = !!editing;
  $('f-sp-field').hidden = !!editing;
  $('f-date-field').hidden = !editing;
  const itemized = !!editing && editing.items.length > 0;
  $('f-amount').readOnly = itemized;
  $('f-amount-hint').hidden = !itemized;
  ['f-name', 'f-amount', 'f-paid', 'f-supplier', 'f-phone', 'f-comment', 'f-date'].forEach(id => { $(id).value = ''; });
  $('f-place-new').hidden = true;
  $('f-place-add').hidden = false;
  renderPlaces(place);
  chips($('f-type'), 'type', Object.entries(TYPES), type);
  applyPurchaseType();
  chips($('f-doc'), 'doc', Object.entries(DOC), docType, 'none');
  chips($('f-pay'), 'pay', Object.entries(PAY), payment, 'debt');
  applyPayment();
}

// prefill — кнопки «Ещё у этого поставщика», «Повторить закупку» и «Купить» в базе: остаётся ввести только сумму.
async function openNew(prefill = null) {
  form.repaid = 0;
  const [no, sum, bazaars, suppliers, history] = await Promise.all([
    peekPurchaseNo(),
    getOpenPeriod().then(periodSummary),
    db.bazaars.toArray(),
    db.suppliers.toArray(),
    getHintHistory(),
  ]);
  // Базар — из последней закупки, где он есть: у услуги базара нет.
  const placed = history.find(p => p.place);
  const type = prefill ? prefill.type : 'goods';
  fillForm({
    editing: null,
    no,
    balance: sum.balance,
    bazaars,
    suppliers,
    history,
    place: placed ? placed.place : '',
    type,
    ...docPayDefaults(history, type),
  });
  if (prefill) {
    $('f-name').value = prefill.goodsName || '';
    pickSupplier(prefill.supplierName);
    // Из базы: базар, где товар видели.
    if (prefill.place) renderPlaces(prefill.place);
  }
  updateOverspendNote();
  show('new');
}

async function openEdit(id) {
  const x = await db.purchases.get(id);
  const period = await db.periods.get(x.periodId);
  const [sum, bazaars, suppliers, supplier, history, repaid] = await Promise.all([
    periodSummary(period),
    db.bazaars.toArray(),
    db.suppliers.toArray(),
    db.suppliers.get(x.supplierId),
    getHintHistory(),
    repaidFor(id),
  ]);
  form.repaid = repaid;
  fillForm({
    editing: x,
    no: x.no,
    balance: sum.balance + x.amount - debtOf(x),
    bazaars,
    suppliers,
    history,
    place: x.place,
    type: x.type,
    docType: x.docType,
    payment: x.payment,
  });
  $('f-name').value = x.goodsName;
  $('f-amount').value = money(x.amount);
  if (x.payment === 'debt') $('f-paid').value = x.paidNow ? money(x.paidNow) : '';
  $('f-supplier').value = supplier.name;
  $('f-phone').value = supplier.phone;
  form.autoPhone = supplier.phone;
  $('f-comment').value = x.comment;
  // Номер уникален в пределах года, поэтому дата не выходит за год закупки. Расходы начинаются с открытия периода.
  const yearStart = `${x.year}-01-01`;
  const yearEnd = `${x.year}-12-31`;
  const today = nowLocal().slice(0, 10);
  form.dateRange = [period.opened > yearStart ? period.opened : yearStart, today < yearEnd ? today : yearEnd];
  [$('f-date').min, $('f-date').max] = form.dateRange;
  $('f-date').value = x.dt.slice(0, 10);
  updateSuggestions();
  applyPayment();
  show('new');
}

// Через Image, а не createImageBitmap: так Safari учитывает поворот из EXIF.
function compressPhoto(file, maxSide = PHOTO_MAX_SIDE, quality = PHOTO_QUALITY) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('toBlob вернул null'))), 'image/jpeg', quality);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Фото не открывается'));
    };
    img.src = url;
  });
}

function takePickedFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  return file;
}

function takePickedFiles(input) {
  const files = [...(input.files || [])];
  input.value = '';
  return files;
}

// Снимки сжимаются по одному: несколько полных кадров сразу iPhone может не потянуть по памяти.
function queuePhotos(kind, files) {
  const { session } = form;
  const previous = form.photoJobs[form.photoJobs.length - 1] || Promise.resolve();
  form.photoJobs.push(previous.then(async () => {
    for (const file of files) {
      let blob;
      try {
        blob = await compressPhoto(file);
      } catch {
        toast('Не удалось открыть фото. Попробуйте снять ещё раз.');
        continue;
      }
      if (form.session !== session) return;
      form[FORM_PHOTOS[kind].list].push({ blob, url: URL.createObjectURL(blob) });
      renderPhotos(kind);
    }
  }));
}

[['f-photo', 'receipt'], ['f-photo-lib', 'receipt'], ['f-goods', 'goods'], ['f-goods-lib', 'goods'], ['f-sp', 'supplier'], ['f-sp-lib', 'supplier']].forEach(([id, kind]) => {
  $(id).addEventListener('change', e => {
    const files = takePickedFiles(e.target);
    if (files.length) queuePhotos(kind, files);
  });
});

['f-photo-list', 'f-goods-list', 'f-sp-list'].forEach(id => $(id).addEventListener('click', e => {
  const b = e.target.closest('[data-del-photo]');
  if (!b) return;
  const { delPhoto: kind, index } = b.dataset;
  const [removed] = form[FORM_PHOTOS[kind].list].splice(Number(index), 1);
  URL.revokeObjectURL(removed.url);
  renderPhotos(kind);
}));

// Из аванса уходит только оплаченное сразу. Пустое поле — всё в долг.
function formPaidNow() {
  if (radioVal('pay') !== 'debt') return parseMoney($('f-amount').value) || 0;
  return parseMoney($('f-paid').value) || 0;
}

function updateOverspendNote() {
  const amount = parseMoney($('f-amount').value) || 0;
  const over = formPaidNow() - form.balance;
  $('f-over').innerHTML = amount > 0 && over > 0
    ? `<div class="note bad"><span>${radioVal('pay') === 'debt' ? 'Оплаченное сразу' : 'Сумма'} больше остатка. Перерасход составит <b class="tnum">${money(over)} сом</b>, сохранить можно.</span></div>`
    : '';
  const debt = amount - formPaidNow();
  $('f-debt-hint').textContent = amount && debt > 0
    ? `Долг поставщику: ${money(debt)} сом. В остаток аванса он не входит, погасить можно позже из карточки или со страницы поставщика.`
    : 'Остальное будет долгом поставщику. В остаток аванса он не входит.';
}

function applyPayment() {
  $('f-paid-field').hidden = radioVal('pay') !== 'debt';
  updateOverspendNote();
}

$('f-amount').addEventListener('input', updateOverspendNote);
$('f-paid').addEventListener('input', updateOverspendNote);
$('f-pay').addEventListener('change', applyPayment);

/* Подсказки: повторы вводятся одним касанием и без клавиатуры. */

function renderSuggest(box, options, value, keepExact = false) {
  const query = value.trim().toLowerCase();
  const exact = !keepExact && options.some(o => o.toLowerCase() === query);
  const list = exact ? [] : options.filter(o => o.toLowerCase().includes(query)).slice(0, SUGGEST_LIMIT);
  // Текст в span: две строки с многоточием режет он, у самой кнопки -webkit-line-clamp в WebKit ненадёжен.
  box.innerHTML = list.map(o => `<button type="button" data-value="${esc(o)}"><span>${esc(o)}</span></button>`).join('');
}

const typeOf = p => p.type || 'goods';

function nameOptions() {
  const type = radioVal('type');
  const names = form.history.filter(p => typeOf(p) === type).flatMap(p => [p.goodsName, ...p.items.map(i => i.name)]);
  return [...new Set(names.filter(Boolean))];
}

// Сначала те, у кого такое уже покупали, затем остальные поставщики.
function supplierOptions() {
  const type = radioVal('type');
  const byId = new Map(form.suppliers.map(s => [s.id, s.name]));
  const recent = form.history.filter(p => typeOf(p) === type).map(p => byId.get(p.supplierId)).filter(Boolean);
  return [...new Set([...recent, ...form.suppliers.map(s => s.name)])];
}

function updateSuggestions() {
  renderSuggest($('f-name-suggest'), nameOptions(), $('f-name').value);
  renderSuggest($('f-supplier-suggest'), supplierOptions(), $('f-supplier').value);
}

function setRadio(name, value) {
  const radio = [...document.querySelectorAll(`input[name="${name}"]`)].find(r => r.value === value);
  if (radio) radio.checked = true;
}

const knownSupplier = name => form.suppliers.find(s => s.name.toLowerCase() === name.trim().toLowerCase());

// Поставщик тянет за собой всё, что у него было в прошлый раз: телефон, базар, документ, оплату.
// Новый поставщик — документ и оплата по виду закупки: от прошлого выбранного они ему не достаются.
function applySupplierDefaults(name) {
  const known = knownSupplier(name);
  if (!known) {
    applyDocPayDefaults();
    return;
  }
  if (!$('f-phone').value && known.phone) {
    $('f-phone').value = known.phone;
    form.autoPhone = known.phone;
  }
  const own = form.history.filter(p => p.supplierId === known.id && typeOf(p) === radioVal('type'));
  const place = (own.length && own[0].place) || known.place;
  if (place && !form.touched.place) renderPlaces(place);
  applyDocPayDefaults();
}

/* Документ и оплата — из последней закупки того же вида, у известного поставщика — из его закупки этого вида
   (по просьбе пользователя): иначе грузчики «без документа» делали бы «без документа» следующий товар.
   У записей, оставшихся в базе до версии 7, документа и оплаты нет: берётся прошлая закупка, где они известны.
   В долг берут по договорённости, а не по привычке: «В долг» не подставляется, его выбирают сами. */
function docPayDefaults(history, type, supplierId = null) {
  const same = history.filter(p => typeOf(p) === type);
  const own = supplierId ? same.filter(p => p.supplierId === supplierId) : [];
  const lastDoc = list => (list.find(p => p.docType) || {}).docType;
  const lastPay = list => {
    const p = list.find(x => x.payment);
    return p && p.payment !== 'debt' ? p.payment : '';
  };
  return {
    docType: lastDoc(own) || lastDoc(same) || 'ekkm',
    payment: lastPay(own) || lastPay(same) || 'cash',
  };
}

// При смене вида и поставщика пересчитываются только кнопки, которые не нажимали сами. В правке значения — из закупки.
function applyDocPayDefaults() {
  if (form.editing) return;
  const known = knownSupplier($('f-supplier').value);
  const d = docPayDefaults(form.history, radioVal('type'), known && known.id);
  if (!form.touched.doc) setRadio('doc', d.docType);
  if (!form.touched.pay) setRadio('pay', d.payment);
  applyPayment();
}

// Телефон прошлого поставщика не должен достаться новому. Введённый вручную остаётся.
function dropAutoPhone() {
  if (form.autoPhone && $('f-phone').value === form.autoPhone) $('f-phone').value = '';
  form.autoPhone = '';
}

function pickSupplier(name) {
  dropAutoPhone();
  $('f-supplier').value = name;
  growField($('f-supplier'));
  applySupplierDefaults(name);
  updateSuggestions();
  updateKnownShots();
}

// Известный товар сразу подставляет поставщика, у которого его брали в прошлый раз.
function pickName(name) {
  $('f-name').value = name;
  growField($('f-name'));
  const last = form.history.find(p => p.goodsName === name || p.items.some(i => i.name === name));
  const supplier = last && form.suppliers.find(s => s.id === last.supplierId);
  if (supplier && !$('f-supplier').value) pickSupplier(supplier.name);
  updateSuggestions();
}

// По нажатию, а не change: нажатая заново уже выбранная кнопка — тоже выбор, при смене вида и поставщика её не трогают.
['doc', 'pay', 'place'].forEach(name => $('f-' + name).addEventListener('click', e => {
  if (e.target.matches('input')) form.touched[name] = true;
}));
$('f-name').addEventListener('input', updateSuggestions);
// Документ и оплата — сразу по мере ввода: иначе они пересчитывались бы при уходе из поля, то есть в момент
// нажатия «Сохранить», и сохранилось бы не то, что было на экране. Нажатые самим кнопки не меняются.
$('f-supplier').addEventListener('input', () => {
  dropAutoPhone();
  updateSuggestions();
  updateKnownShots();
  applyDocPayDefaults();
});
// Телефон и базар — не на каждую букву: «ИП Асанов» может оказаться началом имени другого поставщика.
$('f-supplier').addEventListener('change', e => applySupplierDefaults(e.target.value));
/* После подсказки курсор сам идёт к следующему пустому обязательному полю (по просьбе пользователя): чаще выбирают
   подсказкой, а не «Далее» на клавиатуре, и сумму не надо искать прокруткой. Фото и телефон пропускаются.
   focus() — прямо в нажатии: иначе iPhone не откроет клавиатуру. */
function focusField(id) {
  const el = $(id);
  el.focus();
  // Поле с подписью и подсказками — между шапкой и кнопкой «Сохранить», а не под ними.
  const box = el.closest('.field').getBoundingClientRect();
  const top = $('v-new').querySelector('.top').getBoundingClientRect().bottom + 8;
  const bottom = $('f-save').getBoundingClientRect().top - 8;
  if (box.top < top) window.scrollBy(0, box.top - top);
  else if (box.bottom > bottom) window.scrollBy(0, Math.min(box.bottom - bottom, box.top - top));
}

function focusAfterPick(from) {
  const empty = id => !$(id).value.trim() && !$(id).readOnly;
  if (from === 'name' && empty('f-supplier')) focusField('f-supplier');
  else if (empty('f-amount')) focusField('f-amount');
}

$('f-name-suggest').addEventListener('click', e => {
  const b = e.target.closest('[data-value]');
  if (!b) return;
  pickName(b.dataset.value);
  focusAfterPick('name');
});
$('f-supplier-suggest').addEventListener('click', e => {
  const b = e.target.closest('[data-value]');
  if (!b) return;
  pickSupplier(b.dataset.value);
  focusAfterPick('supplier');
});

// Кнопка «Далее» на клавиатуре ведёт к следующему обязательному полю. В поле названия перевод строки не вводится (growField).
// Телефон теперь ниже суммы: Enter в нём просто закрывает клавиатуру.
const NEXT_FIELD = { 'f-name': 'f-supplier', 'f-supplier': 'f-amount' };
$('v-new').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'f-phone') e.target.blur();
  const next = NEXT_FIELD[e.target.id];
  if (!next) return;
  e.preventDefault();
  $(next).focus();
});

$('f-place-add').onclick = () => {
  $('f-place-add').hidden = true;
  $('f-place-new').hidden = false;
  $('f-place-name').value = '';
  $('f-place-name').focus();
};

$('f-place-save').onclick = async () => {
  const name = $('f-place-name').value.trim();
  if (!name) { $('f-place-name').focus(); return; }
  const known = form.bazaars.find(b => b.name.toLowerCase() === name.toLowerCase());
  if (known) {
    renderPlaces(known.name);
  } else {
    try {
      await addBazaar(name);
    } catch (err) {
      // Такой базар есть в архиве: для этой закупки он всё равно подходит.
      if (!(err instanceof NameTakenError)) throw err;
    }
    form.bazaars = (await db.bazaars.toArray()).filter(b => b.active);
    renderPlaces(name);
  }
  $('f-place-new').hidden = true;
  $('f-place-add').hidden = false;
};

async function submitPurchase() {
  if (form.saving) return;
  const goodsName = $('f-name').value.trim();
  const amount = parseMoney($('f-amount').value);
  const supplierName = $('f-supplier').value.trim();
  const docType = radioVal('doc');
  const type = radioVal('type');
  const service = type === 'service';
  if (!goodsName) { toast(`Укажите наименование ${service ? 'услуги' : 'товара'}.`); $('f-name').focus(); return; }
  if (!supplierName) { toast(`Укажите ${service ? 'исполнителя' : 'поставщика'}.`); $('f-supplier').focus(); return; }
  if (!amount) { toast('Введите сумму закупки.'); $('f-amount').focus(); return; }
  const payment = radioVal('pay');
  const paidNow = payment === 'debt' ? parseMoney($('f-paid').value || '0') : 0;
  if (paidNow === null) { toast('Введите, сколько оплачено сразу, или оставьте поле пустым.'); $('f-paid').focus(); return; }
  if (payment === 'debt' && paidNow >= amount) {
    toast('Оплачено всё: выберите «Наличные» или «Перевод».');
    $('f-paid').focus();
    return;
  }
  // Сумма с позициями в правке не меняется, долг считается от неё.
  const finalAmount = form.editing && form.editing.items.length ? form.editing.amount : amount;
  if (form.repaid && (payment !== 'debt' || finalAmount - paidNow < form.repaid)) {
    toast(`По этой закупке уже погашено ${money(form.repaid)} сом: долг не может быть меньше. Сначала удалите лишние погашения.`, 6000);
    return;
  }
  const date = $('f-date').value;
  if (form.editing && (!date || date < form.dateRange[0] || date > form.dateRange[1])) {
    toast(`Дата должна быть от ${dFull(form.dateRange[0])} до ${dFull(form.dateRange[1])}.`);
    $('f-date').focus();
    return;
  }
  const data = {
    type,
    goodsName,
    amount,
    paidNow,
    supplierName,
    phone: $('f-phone').value.trim(),
    place: service ? '' : radioVal('place') || '',
    docType,
    payment,
    comment: $('f-comment').value.trim(),
  };

  form.saving = true;
  $('f-save').disabled = true;
  let saved;
  try {
    if (form.editing) {
      await updatePurchase(form.editing.id, { ...data, date });
    } else {
      await Promise.all(form.photoJobs);
      const photos = [
        ...form.receipts.map(p => ({ kind: 'receipt', blob: p.blob })),
        ...form.goods.map(p => ({ kind: 'goods', blob: p.blob })),
        ...form.supplierShots.map(p => ({ kind: 'supplier', blob: p.blob })),
      ];
      saved = await savePurchase(data, photos);
    }
  } catch (err) {
    console.error(err);
    toast(form.editing ? 'Изменения не сохранились. Попробуйте ещё раз.' : 'Закупка не сохранилась, номер не израсходован. Попробуйте ещё раз.');
    return;
  } finally {
    form.saving = false;
    $('f-save').disabled = false;
  }

  if (form.editing) {
    await openCard(form.editing.id);
    toast('Изменения сохранены');
    return;
  }
  form.lastSaved = { type, supplierName };
  const { balance } = await periodSummary(await db.periods.get(saved.periodId));
  $('d-no').textContent = pad3(saved.no);
  const debt = payment === 'debt' ? amount - paidNow : 0;
  $('d-sum').innerHTML = `<span class="tnum">${money(amount)} сом</span> · ${esc(supplierName)}` +
    (debt ? `<br>В долг: <span class="tnum">${money(debt)} сом</span>` : '') +
    `<br>Остаток: <span class="tnum">${money(balance)} сом</span>${balance < 0 ? ' (перерасход)' : ''}`;
  show('done');
}

$('f-save').onclick = submitPurchase;
$('d-more').onclick = () => openNew();
$('d-same').onclick = () => openNew(form.lastSaved);

/* Журнал */

const AUDIT_FIELDS = {
  type: 'Тип', goodsName: 'Наименование', dt: 'Дата', amount: 'Сумма', supplierId: 'Поставщик', place: 'Базар', purposeId: 'Назначение', docType: 'Документ',
  payment: 'Оплата', paidNow: 'Оплачено сразу', comment: 'Комментарий', items: 'Позиции', status: 'Статус', stornoReason: 'Причина сторно',
  name: 'Название', phone: 'Телефон', archived: 'В архиве', active: 'Действует',
  photoAdded: 'Добавлено фото', photoDeleted: 'Удалено фото', deleted: 'Удалена запись', toArchive: 'В архив', fromArchive: 'Из архива',
  removed: 'Удалены из приложения',
  ret: 'Возврат', closed: 'Дата закрытия', revision: 'Редакция', reopenReason: 'Причина переоткрытия',
};
const AUDIT_STATUS = { active: 'Активна', storno: 'Сторно', open: 'Открыт', closed: 'Закрыт' };

// Имена для записей журнала. Закупки читаются только те, о которых есть записи: всех может быть много.
async function auditContext(entries) {
  const purchaseIds = [...new Set(entries.filter(e => e.entity === 'purchase').map(e => e.entityId))];
  const [suppliers, purposes, bazaars, purchases, periods] = await Promise.all([db.suppliers.toArray(), db.purposes.toArray(), db.bazaars.toArray(), db.purchases.bulkGet(purchaseIds), db.periods.toArray()]);
  const names = list => new Map(list.map(x => [x.id, x.name]));
  return {
    suppliers: names(suppliers),
    purposes: names(purposes),
    bazaars: names(bazaars),
    purchases: new Map(purchases.filter(Boolean).map(p => [p.id, p])),
    periods: new Map(periods.map(p => [p.id, p.number])),
  };
}

function auditValue(field, value, ctx) {
  if (value === null || value === undefined || value === '') return '—';
  switch (field) {
    case 'amount': case 'ret': case 'paidNow': return `${money(value)} сом`;
    case 'closed': case 'dt': return dFull(value);
    case 'supplierId': return ctx.suppliers.get(value);
    case 'purposeId': return ctx.purposes.get(value);
    case 'docType': return DOC[value];
    case 'payment': return PAY[value];
    case 'status': return AUDIT_STATUS[value];
    case 'type': return TYPES[value];
    case 'archived': case 'active': return value ? 'да' : 'нет';
    case 'items': return value.length ? `${value.length} поз. на ${money(value.reduce((s, i) => s + i.sum, 0))} сом` : 'нет';
    default: return value;
  }
}

function auditSubject(e, ctx) {
  if (e.entity === 'archive') return 'Архив';
  if (e.entity === 'periods') return 'Закрытые периоды';
  if (e.entity === 'advance') return 'Выдача аванса';
  if (e.entity === 'return') return 'Возврат денег';
  if (e.entity === 'repayment') return 'Погашение долга';
  if (e.entity === 'purchase') {
    const purchase = ctx.purchases.get(e.entityId);
    return purchase ? `Закупка №${pad3(purchase.no)}` : 'Закупка (удалена)';
  }
  if (e.entity === 'period') return `Период ${ctx.periods.get(e.entityId) || ''}`;
  if (e.entity === 'supplier') return `Поставщик «${ctx.suppliers.get(e.entityId)}»`;
  if (e.entity === 'bazaar') return `Базар «${ctx.bazaars.get(e.entityId)}»`;
  return `Назначение «${ctx.purposes.get(e.entityId)}»`;
}

function renderAudit(e, ctx, withSubject) {
  const change = `${AUDIT_FIELDS[e.field]}: ${auditValue(e.field, e.before, ctx)} → ${auditValue(e.field, e.after, ctx)}`;
  return `<div class="log-row"><span class="when">${dFull(e.at)}, ${e.at.slice(11, 16)}${withSubject ? ' · ' + esc(auditSubject(e, ctx)) : ''}</span>${esc(change)}</div>`;
}

async function openLog() {
  const entries = await db.auditLog.orderBy(':id').reverse().limit(300).toArray();
  const ctx = await auditContext(entries);
  $('l-list').innerHTML = entries.length
    ? entries.map(e => renderAudit(e, ctx, true)).join('')
    : '<div class="empty">Изменений пока не было.</div>';
  show('log');
}

// Кнопки внизу Настроек: «Назад» возвращает к ним, а не к полю ФИО.
$('s-log').onclick = () => drill(openLog);

/* Карточка закупки */

let cardId = null;
let viewPhotoUrls = [];
let stornoSaving = false;

function viewPhotoUrl(blob) {
  const url = URL.createObjectURL(blob);
  viewPhotoUrls.push(url);
  return url;
}

function releaseViewPhotos() {
  // Свайп ещё могут отменить, и тогда текущий экран останется со своими фото.
  if (peek) return;
  viewPhotoUrls.forEach(url => URL.revokeObjectURL(url));
  viewPhotoUrls = [];
}

/* Фото на весь экран. Чек со строками в 8 px читается только увеличенным, а пальцы на странице увеличивали её всю,
   вместе с кнопками. Здесь пальцы и двойное нажатие увеличивают только снимок; свайп вниз или вправо и крестик
   закрывают, влево — следующее фото этой группы. Окно появляется сразу, без анимации. */

const VIEWER_MAX_ZOOM = 5;      // снимок 1600 px на экране в 390 pt: дальше видны только пиксели
const VIEWER_TAP_ZOOM = 2.5;    // двойное нажатие: строки чека читаются
const VIEWER_SLOP = 10;         // столько проходит палец, прежде чем у жеста появится направление
const VIEWER_CLOSE_PX = 80;     // протянули дальше — закрыть
const VIEWER_FLICK_PX = 30;     // или короче, но рывком:
const VIEWER_FLICK_MS = 250;    //   быстрый жест
const VIEWER_FLICK_SPEED = 0.4; //   или быстрое движение в конце, пикселей в мс
const VIEWER_NEXT_SHARE = 0.3;  // к следующему фото — дальше этой доли экрана
const VIEWER_DOUBLE_MS = 300;
const viewer = { items: [], index: 0, scale: 1, x: 0, y: 0, ox: 0, oy: 0, opener: null, gesture: null, lastTap: null, touchedAt: 0 };

// Снимок-кнопка. group — снимки одного вида на экране: между ними листают. id — сохранённый снимок закупки,
// который можно удалить (только в карточке открытого периода).
function viewShot({ url, alt, group, caption = alt, id = 0, wide = false }) {
  return `<button class="shot${wide ? ' wide' : ''}" type="button" data-view="${group}" data-caption="${esc(caption)}"${id ? ` data-photo-id="${id}"` : ''} aria-label="${esc(alt)}, открыть на весь экран"><img src="${url}" alt="${esc(alt)}" loading="lazy" decoding="async"></button>`;
}

function viewerItems(elements) {
  return elements.map(el => {
    const img = el.tagName === 'IMG' ? el : el.querySelector('img');
    return { url: img.currentSrc || img.src, alt: img.alt, caption: el.dataset.caption || img.alt, id: Number(el.dataset.photoId) || 0, group: el.dataset.view };
  });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-view]');
  if (!el || drag) return;
  const group = [...(el.closest('section') || document).querySelectorAll(`[data-view="${el.dataset.view}"]`)];
  openViewer(viewerItems(group), group.indexOf(el), el);
});

function openViewer(items, index, opener) {
  viewer.items = items;
  viewer.opener = opener;
  $('viewer').hidden = false;
  showViewerPhoto(index);
  $('vw-close').focus({ preventScroll: true });
}

function closeViewer(refocus = true) {
  if ($('viewer').hidden) return;
  $('viewer').hidden = true;
  $('vw-img').removeAttribute('src');
  viewer.items = [];
  viewer.gesture = null;
  const { opener } = viewer;
  viewer.opener = null;
  if (refocus && opener && opener.isConnected) opener.focus({ preventScroll: true });
}

function showViewerPhoto(index) {
  const item = viewer.items[index];
  viewer.index = index;
  viewer.lastTap = null;
  setViewerShift(0, 0, false);
  resetViewerZoom(false);
  $('vw-img').src = item.url;
  $('vw-img').alt = item.alt;
  $('vw-cap').textContent = item.caption;
  const many = viewer.items.length > 1;
  $('vw-nav').hidden = !many;
  $('vw-count').textContent = `${index + 1} из ${viewer.items.length}`;
  $('vw-prev').disabled = index === 0;
  $('vw-next').disabled = index === viewer.items.length - 1;
  const del = $('vw-del');
  del.hidden = !item.id;
  if (!item.id) return;
  del.className = 'btn danger full';
  del.disabled = false;
  confirmTwice(del, 'Удалить это фото', 'Нажмите ещё раз: удалить фото', () => removeViewerPhoto(item), 'btn warnb full');
}

// Удаляют обычно подряд: после удаления открыты оставшиеся снимки этого вида, если они есть.
async function removeViewerPhoto(item) {
  const { index } = viewer;
  try {
    await deletePhoto(item.id);
  } catch (err) {
    console.error(err);
    toast('Фото не удалилось. Попробуйте ещё раз.');
    showViewerPhoto(index);
    return;
  }
  closeViewer(false);
  await refreshCard(cardId);
  toast('Фото удалено');
  const rest = [...$('c-body').querySelectorAll(`[data-view="${item.group}"]`)];
  if (currentView === 'card' && rest.length) openViewer(viewerItems(rest), Math.min(index, rest.length - 1), rest[0]);
}

// Где лежит сам снимок внутри поля просмотра (object-fit: contain) при масштабе 1.
function viewerFit() {
  const stage = $('vw-stage').getBoundingClientRect();
  const img = $('vw-img');
  const w0 = img.naturalWidth || stage.width;
  const h0 = img.naturalHeight || stage.height;
  const k = Math.min(stage.width / w0, stage.height / h0);
  return { width: stage.width, height: stage.height, w: w0 * k, h: h0 * k, left: (stage.width - w0 * k) / 2, top: (stage.height - h0 * k) / 2, stage };
}

// Увеличенный снимок не уводится за край: его край не отходит от края экрана, а узкий стоит посередине.
function clampViewer() {
  const f = viewerFit();
  const s = viewer.scale;
  const axis = (pos, size, offset, full) => {
    if (size * s <= full) return (full - size * s) / 2 - offset * s;
    return Math.min(-offset * s, Math.max(full - (offset + size) * s, pos));
  };
  viewer.x = axis(viewer.x, f.w, f.left, f.width);
  viewer.y = axis(viewer.y, f.h, f.top, f.height);
}

function paintViewer(animate) {
  const img = $('vw-img');
  img.classList.toggle('settling', !!animate);
  img.style.transform = `translate3d(${viewer.x + viewer.ox}px, ${viewer.y + viewer.oy}px, 0) scale(${viewer.scale})`;
}

// Точка (cx, cy) на экране остаётся под пальцем, пока снимок увеличивается.
function zoomViewer(scale, cx, cy) {
  const s = Math.min(VIEWER_MAX_ZOOM, Math.max(1, scale));
  viewer.x = cx - (cx - viewer.x) * s / viewer.scale;
  viewer.y = cy - (cy - viewer.y) * s / viewer.scale;
  viewer.scale = s;
  clampViewer();
}

function resetViewerZoom(animate) {
  viewer.scale = 1;
  viewer.x = 0;
  viewer.y = 0;
  paintViewer(animate);
}

// Снимок едет за пальцем, а фон светлеет: видно, что окно закроется.
function setViewerShift(ox, oy, animate) {
  viewer.ox = ox;
  viewer.oy = oy;
  const away = Math.min(1, Math.max(ox, oy, 0) / Math.min(window.innerWidth, window.innerHeight));
  $('viewer').style.setProperty('--vw-fade', String(1 - away * 0.85));
  $('viewer').classList.toggle('settling', !!animate);
  paintViewer(animate);
}

function viewerToggleZoom(cx, cy) {
  if (viewer.scale > 1.01) resetViewerZoom(true);
  else {
    zoomViewer(VIEWER_TAP_ZOOM, cx, cy);
    paintViewer(true);
  }
}

function viewerStep(dir) {
  const next = viewer.index + dir;
  if (next >= 0 && next < viewer.items.length) showViewerPhoto(next);
}

const stagePoint = t => {
  const r = $('vw-stage').getBoundingClientRect();
  return { x: t.clientX - r.left, y: t.clientY - r.top };
};
const midPoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;

$('viewer').addEventListener('touchstart', e => {
  viewer.touchedAt = Date.now();
  if (e.target.closest('button')) return;   // кнопки окна нажимаются как обычно
  if (e.touches.length >= 2) {
    const a = stagePoint(e.touches[0]);
    const b = stagePoint(e.touches[1]);
    setViewerShift(0, 0, false);
    viewer.gesture = { mode: 'pinch', d0: gap(a, b), s0: viewer.scale, m0: midPoint(a, b), x0: viewer.x, y0: viewer.y };
    return;
  }
  const p = stagePoint(e.touches[0]);
  viewer.gesture = { mode: 'none', start: p, startAt: e.timeStamp, last: p, lastAt: e.timeStamp, speed: 0, x0: viewer.x, y0: viewer.y };
}, { passive: true });

// Не passive: страница под окном не прокручивается и не увеличивается.
$('viewer').addEventListener('touchmove', e => {
  if (e.cancelable) e.preventDefault();
  const g = viewer.gesture;
  if (!g) return;
  if (g.mode === 'pinch') {
    if (e.touches.length < 2) return;
    const a = stagePoint(e.touches[0]);
    const b = stagePoint(e.touches[1]);
    const m = midPoint(a, b);
    // Чуть меньше 1 и чуть больше предела — резинка: после отпускания встанет в пределы.
    const s = Math.min(VIEWER_MAX_ZOOM * 1.25, Math.max(0.75, g.s0 * gap(a, b) / g.d0));
    viewer.x = m.x - (g.m0.x - g.x0) * s / g.s0;
    viewer.y = m.y - (g.m0.y - g.y0) * s / g.s0;
    viewer.scale = s;
    paintViewer(false);
    return;
  }
  const p = stagePoint(e.touches[0]);
  const dx = p.x - g.start.x;
  const dy = p.y - g.start.y;
  if (g.mode === 'none') {
    if (Math.hypot(dx, dy) < VIEWER_SLOP) return;
    if (viewer.scale > 1.01) g.mode = 'pan';
    else if (Math.abs(dx) > Math.abs(dy)) g.mode = dx > 0 ? 'close-x' : 'next';
    else g.mode = dy > 0 ? 'close-y' : 'still';
  }
  const axisMove = g.mode === 'close-y' ? p.y - g.last.y : p.x - g.last.x;
  if (e.timeStamp > g.lastAt) g.speed = 0.7 * axisMove / (e.timeStamp - g.lastAt) + 0.3 * g.speed;
  g.last = p;
  g.lastAt = e.timeStamp;
  const slop = d => Math.sign(d) * Math.max(0, Math.abs(d) - VIEWER_SLOP);
  if (g.mode === 'pan') {
    viewer.x = g.x0 + dx;
    viewer.y = g.y0 + dy;
    clampViewer();
    paintViewer(false);
  } else if (g.mode === 'close-x') setViewerShift(Math.max(0, slop(dx)), 0, false);
  else if (g.mode === 'close-y') setViewerShift(0, Math.max(0, slop(dy)), false);
  else if (g.mode === 'next') {
    // Дальше листать некуда: снимок лишь немного поддаётся.
    const pull = Math.min(0, slop(dx));
    viewer.ox = viewer.index < viewer.items.length - 1 ? pull : pull * 0.3;
    paintViewer(false);
  }
}, { passive: false });

function releaseViewerGesture(e, lifted) {
  const g = viewer.gesture;
  viewer.gesture = null;
  if (!g) return;
  if (g.mode === 'pinch') {
    viewer.scale = Math.min(VIEWER_MAX_ZOOM, Math.max(1, viewer.scale));
    clampViewer();
    paintViewer(true);
    return;
  }
  if (g.mode === 'none') {
    if (!lifted) return;
    // Двойное нажатие увеличивает в этом месте, а увеличенный снимок возвращает целиком.
    const last = viewer.lastTap;
    if (last && e.timeStamp - last.at < VIEWER_DOUBLE_MS && Math.hypot(g.start.x - last.x, g.start.y - last.y) < 30) {
      viewer.lastTap = null;
      viewerToggleZoom(g.start.x, g.start.y);
    } else viewer.lastTap = { at: e.timeStamp, x: g.start.x, y: g.start.y };
    return;
  }
  if (g.mode === 'pan' || g.mode === 'still') return;
  const quick = e.timeStamp - g.startAt < VIEWER_FLICK_MS || Math.abs(g.speed) > VIEWER_FLICK_SPEED;
  if (g.mode === 'next') {
    const pull = -viewer.ox;
    const go = lifted && viewer.index < viewer.items.length - 1 && g.speed <= 0 &&
      (pull > window.innerWidth * VIEWER_NEXT_SHARE || (pull > VIEWER_FLICK_PX && quick));
    if (go) showViewerPhoto(viewer.index + 1);
    else setViewerShift(0, 0, true);
    return;
  }
  const pull = Math.max(viewer.ox, viewer.oy);
  if (lifted && g.speed >= 0 && (pull > VIEWER_CLOSE_PX || (pull > VIEWER_FLICK_PX && quick))) closeViewer();
  else setViewerShift(0, 0, true);
}

// После щипка оставшийся палец ничего не двигает, пока его не поднимут: жест уже закончен.
$('viewer').addEventListener('touchend', e => releaseViewerGesture(e, true), { passive: true });
$('viewer').addEventListener('touchcancel', e => releaseViewerGesture(e, false), { passive: true });

// Safari на iPhone увеличивает щипком всю страницу, даже под окном: пока открыт просмотр, это выключено.
['gesturestart', 'gesturechange'].forEach(type => document.addEventListener(type, e => {
  if (!$('viewer').hidden) e.preventDefault();
}));

// Мышь (Mac, тесты): двойной щелчок — то же, что двойное нажатие. После касания он не нужен: его уже обработал touchend.
$('vw-stage').addEventListener('dblclick', e => {
  if (Date.now() - viewer.touchedAt < 800) return;
  const p = stagePoint(e);
  viewerToggleZoom(p.x, p.y);
});
$('vw-close').onclick = () => closeViewer();
$('vw-prev').onclick = () => viewerStep(-1);
$('vw-next').onclick = () => viewerStep(1);
document.addEventListener('keydown', e => {
  if ($('viewer').hidden) return;
  if (e.key === 'Escape') closeViewer();
  else if (e.key === 'ArrowLeft') viewerStep(-1);
  else if (e.key === 'ArrowRight') viewerStep(1);
});
// Поворот телефона меняет поле просмотра: увеличение начинается заново.
window.addEventListener('resize', () => {
  if (!$('viewer').hidden) resetViewerZoom(false);
});

// По этому списку вечером сверяют чек: в строке название и сумма, под ними мелко «36 лист × 1 450».
// Пять столбцов в ряд сливались в одно число и уезжали вбок.
function renderItemsList(x) {
  const rows = x.items.map(i =>
    `<div class="pos"><span>${esc(keepUnit(i.name))}</span><span class="num">${money(i.sum)}</span><span class="pos-calc tnum">${String(i.qty).replace('.', ',')} ${esc(i.unit)} × ${money(i.price)}</span></div>`
  ).join('');
  return `<div class="pos-list">${rows}<div class="pos total"><span>Итого</span><span class="num">${money(x.amount)}</span></div></div>`;
}

async function openCard(id) {
  cardId = id;
  const x = await db.purchases.get(id);
  const [supplier, period, photos, history, repayments] = await Promise.all([
    db.suppliers.get(x.supplierId),
    db.periods.get(x.periodId),
    db.photos.where('purchaseId').equals(id).toArray(),
    db.auditLog.where('entityId').equals(id).filter(e => e.entity === 'purchase').toArray(),
    db.repayments.where('purchaseId').equals(id).toArray(),
  ]);
  const ctx = history.length ? await auditContext(history) : null;
  releaseViewPhotos();
  const saved = photos.map(p => ({ id: p.id, kind: p.kind, url: viewPhotoUrl(p.blob) }));
  const receipts = saved.filter(p => p.kind === 'receipt');
  const goods = saved.filter(p => p.kind === 'goods');
  const supplierShots = saved.filter(p => p.kind === 'supplier');
  const storno = x.status === 'storno';
  const editable = !storno && period.status === 'open';
  const service = x.type === 'service';
  // Деньги за закупку уже у поставщика: сторно и удаление только после удаления погашений.
  const locked = repayments.length > 0;

  const repaid = sumAmounts(repayments);
  // Непогашенный долг — то, зачем сюда пришли по цепочке «Должен → поставщик → закупка»:
  // блок долга и «Погасить долг» сразу под данными, «Позиции» и «Изменить» ниже (по просьбе пользователя).
  const debtOpen = debtOf(x) - repaid > 0;
  const badge = storno ? '<span class="tag bad">сторно</span>'
    : (x.docType === 'none' ? '<span class="tag warn">нет документа</span>' : '') + debtTag(x, repaid);
  const no = pad3(x.no);
  const actions = editable
    ? `<div class="btn-row"><button class="btn${debtOpen ? '' : ' primary'}" type="button" id="c-items">Позиции</button><button class="btn" type="button" id="c-edit">Изменить</button></div><button class="btn full" type="button" id="c-repeat">Повторить закупку</button>`
    : '';
  const debtBlock = debtOf(x) ? renderDebtBlock(x, repayments) : '';
  // Заголовок вида фото — только если такие снимки есть. Документ крупно: по нему вносят позиции, остальное миниатюрами.
  // У снимка в открытом периоде есть id: его можно удалить из просмотра на весь экран.
  const shots = (list, title, alt, caption, wide) => (list.length
    ? `<div class="section-h"><h3>${title}</h3><span class="muted tnum">${list.length > 1 ? list.length : ''}</span></div>` +
      (wide ? '' : '<div class="thumbs">') +
      list.map((p, i) => viewShot({ url: p.url, alt: `${alt} ${i + 1}`, group: p.kind, caption, id: editable ? p.id : 0, wide })).join('') +
      (wide ? '' : '</div>')
    : '');
  const addPhoto = (kind, label, aria) =>
    `<label class="btn" for="c-add-${kind}">${label}</label><input class="file-input" type="file" id="c-add-${kind}" accept="image/*" multiple tabindex="-1" aria-label="${aria}">`;
  $('c-title').innerHTML = `Закупка №<span class="num">${no}</span>`;
  $('c-body').innerHTML =
    `<div class="row"><span class="amount-hero${storno ? ' muted struck' : ''}">${money(x.amount)} сом</span><span class="spacer"></span><span class="badges">${badge}</span></div>` +
    (storno ? `<div class="note bad"><span><b>Сторнирована.</b> ${esc(x.stornoReason)}</span></div>` : '') +
    '<dl class="kv">' +
    kvRow('Дата', `<span class="tnum">${dFull(x.dt)}, ${x.dt.slice(11, 16)}</span>`) +
    (purchaseTitle(x) ? kvRow(service ? 'Услуга' : 'Товар', esc(keepUnit(purchaseTitle(x)))) : '') +
    linkRow(service ? 'Исполнитель' : 'Поставщик', esc(supplier.name), `supplier:${supplier.id}`) +
    (supplier.phone ? telRow(supplier.phone) : '') +
    (x.place ? kvRow('Базар', esc(x.place)) : '') +
    kvRow('Документ', DOC[x.docType]) +
    kvRow('Оплата', PAY[x.payment]) +
    linkRow('Период', esc(period.number), `period:${period.id}`) +
    (x.comment ? kvRow('Комментарий', esc(x.comment)) : '') +
    '</dl>' +
    (debtOpen ? debtBlock + actions : actions + debtBlock) +
    '<div class="section-h"><h3>Позиции</h3></div>' +
    (x.items.length ? renderItemsList(x) : '<div class="ph-none"><span>Позиции не внесены.</span></div>') +
    shots(receipts, 'Фото документа', 'Фото документа', `Документ №${no}`, true) +
    (!receipts.length && !storno && x.docType !== 'none'
      ? `<div class="ph-none"><span>Фото документа нет. На бумажном документе должен стоять номер <b class="tnum">№${no}</b>.</span></div>`
      : '') +
    shots(goods, service ? 'Фото' : 'Фото товара', service ? 'Фото' : 'Фото товара', service ? `Фото, закупка №${no}` : `Товар, закупка №${no}`, false) +
    shots(supplierShots, service ? 'Фото исполнителя' : 'Фото поставщика', service ? 'Фото исполнителя' : 'Фото поставщика', `${supplier.name}, закупка №${no}`, false) +
    // Одна строка кнопок вместо трёх во всю ширину. У услуги документ тоже бывает (накладная за доставку).
    (editable
      ? '<div class="field"><span class="label">Добавить фото</span><div class="add-photos">' +
        addPhoto('receipt', 'Документ', 'Добавить фото документа') +
        addPhoto('goods', service ? 'Фото' : 'Товар', service ? 'Добавить фото' : 'Добавить фото товара') +
        addPhoto('supplier', service ? 'Исполнитель' : 'Поставщик', service ? 'Добавить фото исполнителя' : 'Добавить фото поставщика') +
        '</div></div>'
      : '') +
    (history.length
      ? `<div class="section-h"><h3>История изменений</h3></div><div class="list">${history.map(e => renderAudit(e, ctx, false)).join('')}</div>`
      : '') +
    (locked && period.status === 'open' ? '<p class="muted hint">По закупке есть погашения долга. Чтобы сторнировать или удалить её, сначала удалите погашения.</p>' : '') +
    (editable && !locked ? '<div id="c-storno" class="stack"><button class="btn danger full" type="button" id="c-st-open">Сторнировать</button></div>' : '') +
    (period.status !== 'open' ? '<p class="muted hint">Чтобы изменить или удалить запись закрытого периода, сначала переоткройте его в Отчёте.</p>' : locked ? '' : '<button class="btn danger full" type="button" id="c-delete"></button>');
  const repay = $('c-repay');
  if (repay) repay.onclick = () => drill(() => openRepay([id]));
  if (editable) {
    $('c-items').onclick = () => openItems(id);
    $('c-edit').onclick = () => openEdit(id);
    $('c-repeat').onclick = () => drill(() => openNew({ type: x.type, goodsName: x.goodsName, supplierName: supplier.name }));
    if (!locked) $('c-st-open').onclick = () => openStorno(x);
    $('c-add-receipt').onchange = e => addCardPhotos(id, 'receipt', e.target);
    $('c-add-goods').onchange = e => addCardPhotos(id, 'goods', e.target);
    $('c-add-supplier').onchange = e => addCardPhotos(id, 'supplier', e.target);
  }
  if (period.status === 'open' && !locked) {
    confirmTwice($('c-delete'), 'Удалить запись', `Нажмите ещё раз: удалить №${pad3(x.no)} насовсем`, async () => {
      await deletePurchase(id);
      await goBack();
      toast(`Закупка №${pad3(x.no)} удалена. Этот номер больше не выдаётся.`);
    });
  }
  show('card', () => openCard(id));
}

// Строка карточки, которая открывает связанный экран.
const linkRow = (dt, dd, open) => `<div class="link" role="button" tabindex="0" data-open="${open}"><dt>${dt}</dt><dd>${dd}<span class="chev">›</span></dd></div>`;
// Звонят с рынка одной рукой: вся строка — кнопка во всю ширину, справа номер и трубка.
const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
const telRow = phone => `<div class="link tel"><dt>Телефон</dt><dd><a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}${PHONE_ICON}</a></dd></div>`;

// Долг по порядку, в каком он складывается: сумма − оплачено сразу = взято в долг; взято − погашено = осталось.
// Погасить можно и в закрытом периоде закупки: деньги идут из текущего.
function renderDebtBlock(x, repayments) {
  const debt = debtOf(x);
  const left = debt - sumAmounts(repayments);
  const line = (label, value, cls) => sumRow(label, money(value), cls);
  return '<div class="section-h"><h3>Долг поставщику</h3></div>' +
    '<div class="sum">' +
    // Без оплаты сразу сумма закупки и долг совпадают: строки «сумма» и «оплачено сразу 0» ничего бы не добавили.
    (x.paidNow ? line('Сумма закупки', x.amount) + line('Оплачено сразу', x.paidNow) : '') +
    line('Взято в долг', debt) +
    line('Погашено', debt - left) +
    line(left ? 'Осталось отдать' : 'Долг погашен', left, 'total') +
    '</div>' +
    (left > 0 ? '<button class="btn primary full" type="button" id="c-repay">Погасить долг</button>' : '') +
    (repayments.length
      ? `<div class="list">${[...repayments].sort((a, b) => b.dt.localeCompare(a.dt) || b.id - a.id).map(renderCardRepayment).join('')}</div>`
      : '');
}

// Поставщик и номер у погашения — этой же закупки: в её карточке строка только с датой, способом и суммой.
const renderCardRepayment = r =>
  `<button class="item" type="button" data-open="repayment:${r.id}"><span class="no">${dShort(r.dt)}</span><span class="body"><span class="t">Погашение${methodTag(r.method)}</span>${r.comment ? `<span class="s">${esc(r.comment)}</span>` : ''}</span><span class="a">−${money(r.amount)}</span></button>`;

// Сжатие занимает время: человек мог уже уйти с этой карточки.
// Фото смотрят, пока добавленные сжимаются: просмотр после перерисовки открывается снова на том же снимке.
async function refreshCard(id) {
  if (currentView !== 'card' || cardId !== id) return;
  const y = window.scrollY;
  const seen = !$('viewer').hidden && viewer.items[viewer.index];
  const keep = seen ? { group: seen.group, id: seen.id, index: viewer.index } : null;
  await openCard(id);
  window.scrollTo(0, y);
  if (!keep || currentView !== 'card') return;
  const shots = [...$('c-body').querySelectorAll(`[data-view="${keep.group}"]`)];
  if (!shots.length) return;
  const items = viewerItems(shots);
  const found = keep.id ? items.findIndex(x => x.id === keep.id) : -1;
  const at = found >= 0 ? found : Math.min(keep.index, items.length - 1);
  openViewer(items, at, shots[at]);
}

async function addCardPhotos(id, kind, input) {
  const files = takePickedFiles(input);
  if (!files.length) return;
  const blobs = [];
  for (const file of files) {
    try {
      blobs.push(await compressPhoto(file));
    } catch {
      toast('Не удалось открыть фото. Попробуйте снять ещё раз.');
    }
  }
  if (!blobs.length) return;
  try {
    await addPhotos(id, kind, blobs);
  } catch (err) {
    console.error(err);
    toast('Фото не сохранилось. Попробуйте ещё раз.');
    return;
  }
  await refreshCard(id);
  toast(blobs.length > 1 ? `Добавлено фото: ${blobs.length}` : 'Фото добавлено');
}

/* Выдача, возврат и погашение: короткая карточка с удалением, пока период открыт */

const ENTRY = {
  advance: { table: () => db.advances, title: 'Выдача аванса', what: 'выдачу', remove: deleteAdvance, done: 'Выдача удалена' },
  return: { table: () => db.returns, title: 'Возврат денег', what: 'возврат', remove: deleteReturn, done: 'Возврат удалён' },
  repayment: { table: () => db.repayments, title: 'Погашение долга', what: 'погашение', remove: deleteRepayment, done: 'Погашение удалено, долг снова числится' },
};

async function openEntry(kind, id) {
  const spec = ENTRY[kind];
  const x = await spec.table().get(id);
  const period = await db.periods.get(x.periodId);
  let rows = '';
  if (kind === 'advance') rows = kvRow('Дата', dFull(x.date)) + kvRow('Способ', ADV_METHOD[x.method]) + kvRow('Кто выдал', esc(x.by));
  if (kind === 'return') rows = kvRow('Дата', dFull(x.dt)) + kvRow('Способ', MONEY_METHOD[x.method]) + kvRow('Кому', esc(x.to));
  if (kind === 'repayment') {
    const purchase = await db.purchases.get(x.purchaseId);
    const supplier = purchase && await db.suppliers.get(purchase.supplierId);
    rows = kvRow('Дата', dFull(x.dt)) + kvRow('Способ', MONEY_METHOD[x.method]) +
      (purchase
        ? linkRow('Поставщик', esc(supplier.name), `supplier:${supplier.id}`) + linkRow('За закупку', `№${pad3(purchase.no)} от ${dFull(purchase.dt)}`, `card:${purchase.id}`)
        : kvRow('За закупку', 'убрана в архив'));
  }
  $('e-title').textContent = spec.title;
  $('e-body').innerHTML =
    `<div class="row"><span class="amount-hero">${money(x.amount)} сом</span></div>` +
    '<dl class="kv">' + rows +
    linkRow('Период', esc(period.number), `period:${period.id}`) +
    (x.comment ? kvRow('Комментарий', esc(x.comment)) : '') +
    '</dl>' +
    (period.status === 'open' ? '<button class="btn danger full" type="button" id="e-delete"></button>' : '');
  if (period.status === 'open') {
    confirmTwice($('e-delete'), 'Удалить запись', `Нажмите ещё раз: удалить ${spec.what} насовсем`, async () => {
      await spec.remove(id);
      await goBack();
      toast(spec.done);
    });
  }
  show('entry', () => openEntry(kind, id));
}

function openStorno(x) {
  $('c-storno').innerHTML =
    '<div class="field"><label class="label" for="c-reason">Причина сторно</label><textarea class="input" id="c-reason" placeholder="Необязательно"></textarea></div>' +
    `<div class="btn-row"><button class="btn danger" type="button" id="c-st-do">Сторнировать №${pad3(x.no)}</button><button class="btn" type="button" id="c-st-cancel">Отмена</button></div>` +
    '<p class="muted hint">Номер не освобождается. Закупка останется в отчёте отдельным блоком и не войдёт в сумму.</p>';
  $('c-reason').focus();
  $('c-st-cancel').onclick = () => openCard(x.id);
  $('c-st-do').onclick = async () => {
    if (stornoSaving) return;
    const reason = $('c-reason').value.trim() || null;
    stornoSaving = true;
    try {
      await stornoPurchase(x.id, reason);
    } catch (err) {
      console.error(err);
      toast(err instanceof HasRepaymentsError ? 'По закупке есть погашения долга. Сначала удалите их.' : 'Сторно не сохранилось. Попробуйте ещё раз.');
      return;
    } finally {
      stornoSaving = false;
    }
    await openCard(x.id);
    toast(`Закупка №${pad3(x.no)} сторнирована`);
  };
}

/* Позиции. Вносятся после рынка, по чеку, в уже сохранённую закупку. */

const itemsForm = { purchase: null, balance: 0, repaid: 0, known: new Map(), armedAt: 0, saving: false };

// Каждое наименование один раз, с последней ценой и единицей: вечером это главная экономия времени.
function knownItems(history) {
  const known = new Map();
  history.forEach(p => p.items.forEach(i => {
    const key = i.name.toLowerCase();
    if (!known.has(key)) known.set(key, i);
  }));
  return known;
}

function updateItemSuggest(row) {
  const box = row.querySelector('[data-suggest]');
  const priced = row.querySelector('.i-price').value.trim();
  renderSuggest(box, priced ? [] : [...itemsForm.known.values()].map(i => i.name), row.querySelector('.i-name').value, true);
}

async function openItems(id) {
  const purchase = await db.purchases.get(id);
  const [sum, receipts, history, repaid] = await Promise.all([
    db.periods.get(purchase.periodId).then(periodSummary),
    db.photos.where('purchaseId').equals(id).filter(p => p.kind === 'receipt').toArray(),
    getHintHistory(),
    repaidFor(id),
  ]);
  releaseViewPhotos();
  itemsForm.purchase = purchase;
  itemsForm.balance = sum.balance;
  itemsForm.repaid = repaid;
  itemsForm.known = knownItems(history);
  $('i-no').innerHTML = noMark(purchase.no);
  // Все страницы документа миниатюрами: вторую страницу накладной тоже видно, а читают чек на весь экран.
  $('i-receipt').hidden = !receipts.length;
  $('i-receipt-list').innerHTML = receipts.map((p, i) =>
    viewShot({ url: viewPhotoUrl(p.blob), alt: `Фото документа ${i + 1}`, group: 'receipt', caption: `Документ №${pad3(purchase.no)}` })).join('');
  $('i-rows').innerHTML = '';
  const firstRow = { name: purchase.goodsName, unit: purchase.type === 'service' ? 'услуга' : 'шт' };
  (purchase.items.length ? purchase.items : [firstRow]).forEach(addItemRow);
  resetItemsConfirm();
  updateItemsTotals();
  show('items');
}

function addItemRow(item) {
  const row = document.createElement('div');
  row.className = 'irow';
  row.innerHTML =
    '<input class="input i-name" placeholder="Наименование, например Арматура d12" aria-label="Наименование" autocomplete="off" autocorrect="off" spellcheck="false">' +
    '<div class="suggest" data-suggest></div>' +
    // Подписи над полями не исчезают после ввода: «4» и «2 100» не перепутать. Цена — за единицу, а не итог строки чека.
    // Единица последней: её обычно ставит подсказка, а стрелки клавиатуры ведут от названия к количеству и цене.
    '<div class="igrid">' +
    '<label class="ifield"><span>Кол-во</span><input class="input i-qty" inputmode="decimal" autocomplete="off"></label>' +
    '<label class="ifield"><span>Цена за ед., сом</span><input class="input i-price" inputmode="decimal" autocomplete="off"></label>' +
    `<label class="ifield"><span>Ед.</span><select class="input i-unit">${UNITS.map(u => `<option>${u}</option>`).join('')}</select></label>` +
    '</div>' +
    '<div class="ifoot"><span class="muted">Сумма: <b class="tnum" data-sum>0</b> сом</span><button class="linkbtn bad" type="button" data-del>Удалить</button></div>';
  if (item) row.querySelector('.i-name').value = item.name;
  if (item && item.unit) row.querySelector('.i-unit').value = item.unit;
  if (item && item.qty) {
    row.querySelector('.i-qty').value = String(item.qty).replace('.', ',');
    row.querySelector('.i-price').value = money(item.price);
  }
  $('i-rows').appendChild(row);
  updateItemSuggest(row);
}

function readRow(row) {
  const name = row.querySelector('.i-name').value.trim();
  const qtyText = row.querySelector('.i-qty').value;
  const priceText = row.querySelector('.i-price').value;
  const qty = parseQty(qtyText);
  const price = parseMoney(priceText);
  const priced = qty > 0 && price > 0 && Number.isSafeInteger(Math.round(qty * 1000) * price);
  const sum = priced ? itemSum(qty, price) : 0;
  return {
    row,
    sum,
    blank: !name && !qtyText.trim() && !priceText.trim(),
    item: name && priced ? { name, unit: row.querySelector('.i-unit').value, qty, price, sum } : null,
  };
}

const readRows = () => [...$('i-rows').children].map(readRow);

function updateItemsTotals() {
  const rows = readRows();
  rows.forEach(r => { r.row.querySelector('[data-sum]').textContent = money(r.sum); });
  const total = rows.reduce((sum, r) => sum + r.sum, 0);
  const { amount } = itemsForm.purchase;
  const onDebt = !!debtOf(itemsForm.purchase);
  const diff = total - amount;
  // У закупки в долг разница ложится на долг, а не на аванс.
  const balance = onDebt ? itemsForm.balance : itemsForm.balance - diff;
  const notes = [];
  if (total && diff) {
    notes.push(`<div class="note warn"><span>Сумма закупки <b class="tnum">${money(amount)} сом</b>, по позициям <b class="tnum">${money(total)} сом</b>. Разница <b class="tnum">${diff > 0 ? '+' : ''}${money(diff)} сом</b>${onDebt ? ', на столько изменится долг поставщику' : ''}.</span></div>`);
    if (balance < 0 && diff > 0) notes.push(`<div class="note bad"><span>Перерасход составит <b class="tnum">${money(-balance)} сом</b>.</span></div>`);
  }
  $('i-total').innerHTML = som(total);
  $('i-notes').innerHTML = notes.join('');
}

function resetItemsConfirm() {
  itemsForm.armedAt = 0;
  $('i-save').textContent = 'Сохранить позиции';
  $('i-save').className = 'btn primary full';
}

function itemsChanged() {
  resetItemsConfirm();
  updateItemsTotals();
}

$('i-rows').addEventListener('input', e => {
  updateItemSuggest(e.target.closest('.irow'));
  itemsChanged();
});
$('i-rows').addEventListener('click', e => {
  const pick = e.target.closest('[data-value]');
  if (pick) {
    const row = pick.closest('.irow');
    const item = itemsForm.known.get(pick.dataset.value.toLowerCase());
    row.querySelector('.i-name').value = item.name;
    row.querySelector('.i-unit').value = item.unit;
    row.querySelector('.i-price').value = money(item.price);
    updateItemSuggest(row);
    itemsChanged();
    row.querySelector('.i-qty').focus();
    return;
  }
  if (!e.target.closest('[data-del]')) return;
  e.target.closest('.irow').remove();
  if (!$('i-rows').children.length) addItemRow(null);
  itemsChanged();
});
$('i-add').onclick = () => addItemRow(null);

async function submitItems() {
  if (itemsForm.saving) return;
  const rows = readRows().filter(r => !r.blank);
  if (rows.some(r => !r.item)) { toast('Заполните наименование, количество и цену в каждой позиции.'); return; }
  const items = rows.map(r => r.item);
  const total = items.reduce((sum, i) => sum + i.sum, 0);
  const { purchase } = itemsForm;
  if (items.length && debtOf(purchase) && total - purchase.paidNow < Math.max(itemsForm.repaid, 1)) {
    toast(`По позициям выходит ${money(total)} сом, а поставщику уже отдано ${money(purchase.paidNow + itemsForm.repaid)} сом. Проверьте позиции или удалите лишние погашения.`, 7000);
    return;
  }
  const armReplace = () => {
    itemsForm.armedAt = Date.now();
    $('i-save').textContent = `Заменить сумму на ${money(total)} сом`;
    $('i-save').className = 'btn warnb full';
  };
  if (items.length && total !== itemsForm.purchase.amount && !pressedTwice(itemsForm.armedAt, armReplace)) return;

  const { id } = itemsForm.purchase;
  itemsForm.saving = true;
  $('i-save').disabled = true;
  try {
    await savePurchaseItems(id, items);
  } catch (err) {
    console.error(err);
    toast('Позиции не сохранились. Попробуйте ещё раз.');
    return;
  } finally {
    itemsForm.saving = false;
    $('i-save').disabled = false;
  }
  await openCard(id);
  toast('Позиции сохранены');
}

$('i-save').onclick = submitItems;

/* Поиск по всем закупкам, включая закрытые периоды */

// Длинный список показывается частями, но не обрезается молча: внизу «Показать ещё» с остатком.
const SEARCH_PAGE = 100;
const SEARCH_RECENT = 20;   // без запроса — последние закупки
const search = { entries: null, extra: 0, load: 0 };   // entries: null, пока закупки читаются

const foldText = text => text.toLowerCase().replace(/ё/g, 'е');
const compactMoney = tyiyn => money(tyiyn).replace(/\s/g, '');

function searchEntry(p, supplier) {
  const amounts = [p.amount, ...p.items.flatMap(i => [i.sum, i.price])].map(compactMoney);
  const words = [
    p.goodsName, ...p.items.map(i => i.name), supplier.name, supplier.phone, p.place, p.comment,
    DOC[p.docType], TYPES[p.type], pad3(p.no), dFull(p.dt), ...amounts,
  ];
  return { purchase: { ...p, supplierName: supplier.name }, amounts, date: dFull(p.dt), no: pad3(p.no), text: foldText(words.join(' ')) };
}

// Строка из цифр может быть суммой, датой или номером, поэтому проверяется целиком:
// «12 500» с пробелом — одна сумма, а не два слова.
function entryMatches(entry, query) {
  const q = foldText(query.trim());
  if (!q) return true;
  if (/^[№\d\s.,]+$/.test(q)) {
    const plain = q.replace(/[\s№]/g, '');
    const asMoney = plain.replace('.', ',');
    return entry.date.includes(plain) || entry.no === plain.padStart(3, '0') || entry.amounts.some(a => a.includes(asMoney));
  }
  return q.split(/\s+/).every(word => entry.text.includes(word));
}

function renderSearch() {
  const query = $('q-input').value;
  if (!search.entries) {
    $('q-hint').textContent = 'Загрузка…';
    $('q-list').innerHTML = '';
    $('q-more').hidden = true;
    return;
  }
  const found = search.entries.filter(e => entryMatches(e, query));
  const shown = found.slice(0, (query.trim() ? SEARCH_PAGE : SEARCH_RECENT) + search.extra).map(e => e.purchase);
  const total = sumAmounts(found.map(e => e.purchase).filter(p => p.status === 'active'));
  $('q-hint').textContent = query.trim()
    ? `Найдено: ${found.length}, на сумму ${money(total)} сом`
    : 'Например: профлист, Асанов, 28.10 или 12500. Ниже последние закупки.';
  $('q-list').innerHTML = shown.length
    ? shown.map(x => renderOperation({ kind: 'purchase', x })).join('')
    : (search.entries.length ? '<div class="empty">Ничего не найдено.</div>' : '<div class="empty">Закупок пока нет.</div>');
  showMoreButton($('q-more'), found.length - shown.length, SEARCH_PAGE);
}

// «Показать ещё»: сколько добавится и сколько ещё не показано.
function showMoreButton(button, rest, page) {
  button.hidden = rest <= 0;
  button.textContent = rest > page ? `Показать ещё ${page} из ${rest}` : `Показать ещё ${rest}`;
}

// Открывается сразу: иначе iPhone не покажет клавиатуру, она работает только прямо по нажатию.
// Новый поиск ждёт свежих данных («Загрузка…»): иначе введённое сразу искалось бы по прошлому списку
// и новой закупки там не было бы. При возврате «Назад» прежний список стоит, пока читается свежий: так сохраняется место прокрутки.
async function openSearch(fresh = false) {
  const load = ++search.load;
  if (fresh) {
    $('q-input').value = '';
    search.entries = null;
    search.extra = 0;
    renderSearch();
  }
  show('search');
  if (fresh) $('q-input').focus();
  let purchases, suppliers, repaid;
  try {
    [purchases, suppliers] = await Promise.all([db.purchases.toArray(), db.suppliers.toArray()]);
    repaid = await repaidByPurchase(purchases);
  } catch (err) {
    console.error(err);
    if (load === search.load) $('q-hint').textContent = 'Не удалось прочитать закупки. Откройте поиск ещё раз.';
    return;
  }
  if (load !== search.load) return;
  const byId = new Map(suppliers.map(s => [s.id, s]));
  // Новые по дате первыми, а не по id: архив возвращает старые закупки с новыми id.
  purchases.sort((a, b) => b.dt.localeCompare(a.dt) || b.id - a.id);
  search.entries = purchases.map(p => searchEntry({ ...p, repaid: repaid.get(p.id) || 0 }, byId.get(p.supplierId)));
  renderSearch();
}

$('b-search').onclick = () => drill(() => openSearch(true));
$('q-input').addEventListener('input', () => {
  search.extra = 0;
  renderSearch();
});
$('q-more').onclick = () => {
  search.extra += SEARCH_PAGE;
  renderSearch();
};

/* Списки за цифрами: нажатие на сумму показывает, из чего она сложилась */

// build() каждый раз читает базу заново: после правки в карточке «Назад» покажет свежий список.
async function openList(build) {
  const { title, body, bind } = await build();
  setTopTitle($('ls-title'), title);
  $('ls-body').innerHTML = fullName(title) + body;
  if (bind) bind();
  show('list', () => openList(build));
}

const countLabel = (n, one, few, many) => `${n} ${plural(n, one, few, many)}`;

function listBody({ sub, total, lines = [], ops, empty, after = '' }) {
  const line = ([label, value, cls]) => sumRow(label, value, cls);
  const totalRow = total === undefined ? [] : [['Итого', som(total), 'total']];
  return (sub ? `<p class="muted hint">${sub}</p>` : '') +
    (lines.length || totalRow.length ? `<div class="sum">${[...lines, ...totalRow].map(line).join('')}</div>` : '') +
    after +
    `<div class="list">${ops.length ? ops.map(renderOperation).join('') : `<div class="empty">${empty}</div>`}</div>`;
}

const periodLabel = period => (period ? `Период ${esc(period.number)}` : 'Период не открыт');

async function periodData(periodId) {
  const period = periodId ? await db.periods.get(periodId) : null;
  return { period, sum: await periodSummary(period) };
}

// Закупки периода по условию: строки «в т.ч.» расчёта и плашки.
// part: 'debt' — итог и строки по части в долг, как цифра «взято в долг», которую нажали.
const periodPurchases = (title, filter, empty, { withStorno = false, part = '' } = {}) => periodId => async () => {
  const { period, sum } = await periodData(periodId);
  const list = sum.purchases.filter(p => (withStorno || p.status === 'active') && filter(p));
  return {
    title,
    body: listBody({
      sub: `${periodLabel(period)} · ${countLabel(list.length, 'закупка', 'закупки', 'закупок')}`,
      total: part === 'debt' ? sumDebts(list) : sumAmounts(list),
      ops: sortOps(withPart(await purchaseOps(list), part)),
      empty,
    }),
  };
};

const withPart = (ops, part) => ops.map(op => ({ ...op, part }));

const advancesList = periodId => async () => {
  const { period, sum } = await periodData(periodId);
  const open = period && period.status === 'open';
  return {
    title: 'Выдано авансом',
    body: listBody({
      sub: `${periodLabel(period)} · ${countLabel(sum.advances.length, 'выдача', 'выдачи', 'выдач')}`,
      total: sum.issued,
      ops: sortOps(advanceOps(sum.advances)),
      empty: 'Выдач в этом периоде нет.',
      after: open || !period ? '<button class="btn full" type="button" id="ls-act">+ Выдача аванса</button>' : '',
    }),
    bind: () => { if ($('ls-act')) $('ls-act').onclick = () => drill(() => openAdvance('advance')); },
  };
};

const returnsList = periodId => async () => {
  const { period, sum } = await periodData(periodId);
  const open = period && period.status === 'open';
  return {
    title: 'Возвращено в кассу',
    body: listBody({
      sub: `${periodLabel(period)} · ${countLabel(sum.returns.length, 'возврат', 'возврата', 'возвратов')}`,
      total: sum.returned,
      ops: sortOps(returnOps(sum.returns)),
      empty: 'Возвратов в этом периоде нет.',
      after: open ? '<button class="btn full" type="button" id="ls-act">Возврат денег</button>' : '',
    }),
    bind: () => { if ($('ls-act')) $('ls-act').onclick = () => drill(() => openAdvance('return')); },
  };
};

const repaymentsList = periodId => async () => {
  const { period, sum } = await periodData(periodId);
  return {
    title: 'Погашение долгов',
    body: listBody({
      sub: `${periodLabel(period)} · из аванса этого периода`,
      total: sum.repaid,
      ops: sortOps(await repaymentOps(sum.repayments)),
      empty: 'Погашений в этом периоде нет.',
    }),
  };
};

// Израсходовано из аванса: закупки без их части в долг и погашения долгов.
const spentList = periodId => async () => {
  const { period, sum } = await periodData(periodId);
  const active = sum.purchases.filter(p => p.status === 'active');
  const lines = sum.onDebt || sum.repaid
    ? [
      [`Закупки (${active.length})`, money(sum.bought)],
      ...(sum.onDebt ? [['<span class="muted">минус взятое в долг</span>', `−${money(sum.onDebt)}`]] : []),
      ...(sum.repaid ? [[`Погашение долгов (${sum.repayments.length})`, `+${money(sum.repaid)}`]] : []),
    ]
    : [];
  return {
    title: 'Израсходовано',
    body: listBody({
      sub: periodLabel(period),
      lines,
      total: sum.spent,
      // У закупки в долг строка показывает только оплаченное сразу: так строки складываются в итог.
      ops: sortOps([...withPart(await purchaseOps(active), 'spent'), ...await repaymentOps(sum.repayments)]),
      empty: 'Расходов в этом периоде нет.',
    }),
  };
};

// Кому и сколько должен, по всем периодам. Дальше — поставщик и его закупки в долг.
// С датой — долг на тот день (строка «Долг поставщикам на …» в Итогах закрытого периода): тогда списком
// идут сами закупки, потому что страница поставщика показывает долг на сегодня и цифры бы разошлись.
const debtsList = (until = null) => async () => {
  const [debts, names] = await Promise.all([getDebts(until), supplierNames()]);
  const hint = '<p class="muted hint">Товар взят в долг. Долг не входит в остаток аванса: из аванса уходят только погашения.</p>';
  if (until) return {
    title: `Долг на ${dFull(until)}`,
    body: hint +
      (debts.length ? `<div class="sum"><div class="total"><span>Всего долг</span><span class="v">${som(sumLeft(debts))}</span></div></div>` : '') +
      `<div class="list">${debts.length ? debts.map(d => renderDebtRow(d, names.get(d.supplierId))).join('') : '<div class="empty">Долгов на этот день не было.</div>'}</div>`,
  };
  const bySupplier = new Map();
  debts.forEach(d => {
    const row = bySupplier.get(d.supplierId) || { id: d.supplierId, name: names.get(d.supplierId), left: 0, count: 0 };
    row.left += d.left;
    row.count += 1;
    bySupplier.set(d.supplierId, row);
  });
  const rows = [...bySupplier.values()].sort((a, b) => b.left - a.left);
  const total = sumLeft(debts);
  return {
    title: 'Кому должен',
    body: hint +
      (rows.length ? `<div class="sum"><div class="total"><span>Всего долг</span><span class="v">${som(total)}</span></div></div>` : '') +
      `<div class="list">${rows.length
        ? rows.map(r => `<button class="item plain" type="button" data-open="supplier:${r.id}"><span class="body"><span class="t">${esc(r.name)}</span><span class="s">${countLabel(r.count, 'закупка', 'закупки', 'закупок')} в долг</span></span><span class="a">${money(r.left)}<span class="chev">›</span></span></button>`).join('')
        : '<div class="empty">Долгов нет.</div>'}</div>`,
  };
};

// Цифры плашки и строки расчёта в Отчёте ведут сюда.
const SUM_LISTS = {
  issued: advancesList,
  spent: spentList,
  bought: periodPurchases('Закупки', () => true, 'Закупок в этом периоде нет.'),
  services: periodPurchases('Услуги', p => p.type === 'service', 'Услуг в этом периоде нет.'),
  noDoc: periodPurchases('Без документов', p => p.docType === 'none', 'Все закупки с документами.'),
  onDebt: periodPurchases('Взято в долг', p => debtOf(p) > 0, 'В долг в этом периоде не брали.', { part: 'debt' }),
  storno: periodPurchases('Сторно', p => p.status === 'storno', 'Сторно в этом периоде нет.', { withStorno: true }),
  repaid: repaymentsList,
  returned: returnsList,
  debts: () => debtsList(),   // на сегодня: плашка передаёт номер периода, а не дату
};

/* Поставщик: контакты, долг, все закупки и снимки */

// Строка «в долг …, погашено …» переносится: многоточие не должно резать число на узком экране.
function renderDebtRow(d, who = '') {
  const repaid = d.repaid ? `, погашено ${money(d.repaid)}` : '';
  return `<button class="item" type="button" data-open="card:${d.id}">${noCell(d.no, d.dt)}<span class="body"><span class="t">${esc(keepUnit(purchaseTitle(d)))}</span><span class="s wrap">${who ? `${esc(who)} · ` : ''}в долг ${money(debtOf(d))}${repaid}</span></span><span class="a">${money(d.left)}</span></button>`;
}

async function openSupplier(id) {
  const [supplier, purchases, debts, shots, finds] = await Promise.all([
    db.suppliers.get(id),
    db.purchases.where('supplierId').equals(id).toArray(),
    getDebts(),
    getSupplierPhotos(id),
    db.finds.where('supplierId').equals(id).toArray(),
  ]);
  finds.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
  const own = debts.filter(d => d.supplierId === id);
  const left = sumLeft(own);
  const active = purchases.filter(p => p.status === 'active');
  releaseViewPhotos();
  setTopTitle($('sp-title'), supplier.name);
  $('sp-body').innerHTML =
    fullName(supplier.name) +
    '<dl class="kv">' +
    (supplier.phone ? telRow(supplier.phone) : '') +
    (supplier.place ? kvRow('Базар', esc(supplier.place)) : '') +
    kvRow('Закупки', `${active.length} на ${money(sumAmounts(active))} сом`) +
    (supplier.comment ? kvRow('Комментарий', esc(supplier.comment)) : '') +
    (supplier.archived ? kvRow('В архиве', 'да') : '') +
    '</dl>' +
    (left
      ? `<div class="section-h"><h3>Должен</h3><span class="num">${som(left)}</span></div>` +
        `<div class="list">${own.map(renderDebtRow).join('')}</div>` +
        '<button class="btn primary full" type="button" id="sp-repay">Погасить долг</button>'
      : '') +
    `<div class="section-h"><h3>Все закупки</h3><span class="muted tnum">${purchases.length}</span></div>` +
    `<div class="list">${purchases.length ? sortOps(await purchaseOps(purchases)).map(renderOperation).join('') : '<div class="empty">Закупок пока нет.</div>'}</div>` +
    (finds.length
      ? `<div class="section-h"><h3>В базе</h3><span class="muted tnum">${finds.length}</span></div><div class="list">${finds.map(renderFindRow).join('')}</div>`
      : '') +
    // Миниатюрами в ряд: три снимка во всю ширину занимали тысячу пикселей. Подпись видна на весь экран.
    (shots.length
      ? `<div class="section-h"><h3>Фото поставщика</h3><span class="muted tnum">${shots.length}</span></div><div class="thumbs">` +
        shots.map(({ blob, at, purchase }, i) => {
          const caption = purchase ? `Закупка №${pad3(purchase.no)}, ${dFull(at)}` : `Снято ${dFull(at)}`;
          return viewShot({ url: viewPhotoUrl(blob), alt: `Фото поставщика ${i + 1}`, group: 'supplier', caption });
        }).join('') + '</div>'
      : '') +
    '<button class="btn full" type="button" id="sp-find">Записать товар этой точки</button>' +
    '<button class="btn full" type="button" id="sp-edit">Изменить данные поставщика</button>';
  if (left) $('sp-repay').onclick = () => drill(() => openRepay(own.map(d => d.id)));
  $('sp-find').onclick = () => drill(() => openFindForm({ point: { supplierName: supplier.name, place: '' } }));
  $('sp-edit').onclick = () => drill(() => openDict('supplier', id));
  show('supplier', () => openSupplier(id));
}

/* База: что где продаётся. Запись — один товар у одной точки, точка — из общего списка поставщиков.
   Всё купленное попадает сюда само, из закупок. */

const BASE_PAGE = 100;
const base = { entries: [], last: null, shown: BASE_PAGE };
// Купленное в базе помечено: товар — «куплено», услуга — «услуга». Записанное вручную — без метки.
const boughtTag = type => (type === 'service' ? '<span class="tag adv">услуга</span>' : '<span class="tag good">куплено</span>');

// Базар первым: по нему решают, куда ехать, и многоточие должно съедать длинное имя точки, а не его.
// На странице поставщика точка не повторяется: там у строки только базар.
const whereLine = x => [x.place, x.supplierName].filter(Boolean).map(esc).join(' · ');

function renderFindRow(f) {
  const where = whereLine(f);
  const tags = (f.src ? boughtTag(f.type) : '') + (f.shot ? '<span class="tag adv">фото</span>' : '');
  const price = f.price ? `${money(f.price)}${f.unit ? `<small>за ${esc(f.unit)}</small>` : ''}` : '';
  return `<button class="item" type="button" data-open="find:${f.id}"><span class="no">${dShort(f.at)}</span><span class="body"><span class="t">${esc(keepUnit(f.name))}</span><span class="s">${tags}${tags && where ? ' ' : ''}${where}</span></span><span class="a">${price}</span></button>`;
}

// Купленный товар ведёт в карточку своей закупки.
function renderBoughtRow(b) {
  const where = whereLine(b);
  const price = b.total === undefined ? `${money(b.price)}<small>за ${esc(b.unit)}</small>` : `${money(b.total)}<small>всего</small>`;
  return `<button class="item" type="button" data-open="card:${b.purchaseId}">${noCell(b.no, b.at)}<span class="body"><span class="t">${esc(keepUnit(b.name))}</span><span class="s">${boughtTag(b.type)} ${where}</span></span><span class="a">${price}</span></button>`;
}

const renderBaseRow = e => (e.find ? renderFindRow(e.find) : renderBoughtRow(e.bought));

// Ищется так же, как закупка: по словам, а строка из цифр — по цене, дате или номеру.
function findEntry(f) {
  const amounts = f.price ? [compactMoney(f.price)] : [];
  const words = [f.name, f.supplierName, f.phone, f.place, f.comment, f.unit, f.type === 'service' ? TYPES.service : '', dFull(f.at), ...amounts];
  return { find: f, at: f.at, amounts, date: dFull(f.at), no: '', text: foldText(words.join(' ')) };
}

// Купленный товар или услуга в базе не хранится, а берётся из закупки: правка, сторно и удаление видны сразу.
// Строка на позицию с ценой за единицу, а пока позиций нет — на закупку с её суммой.
function boughtEntries(p, supplier) {
  const common = { purchaseId: p.id, no: p.no, at: p.dt, type: typeOf(p), supplierName: supplier.name, phone: supplier.phone, place: p.place };
  const rows = p.items.length
    ? p.items.map(i => ({ ...common, name: i.name, price: i.price, unit: i.unit }))
    : [{ ...common, name: p.goodsName, total: p.amount }];
  return rows.map(b => {
    // Сумма позиции не ищется: в базе важна цена за единицу, а «1250» не должно находить 11 250.
    const amounts = [b.price, b.total].filter(x => x !== undefined).map(compactMoney);
    const words = [b.name, p.goodsName, b.supplierName, b.phone, b.place, p.comment, b.unit, b.type === 'service' ? TYPES.service : '', dFull(p.dt), ...amounts];
    return { bought: b, at: p.dt, amounts, date: dFull(p.dt), no: pad3(p.no), text: foldText(words.join(' ')) };
  });
}

async function renderBase() {
  const [finds, suppliers, shotKeys, purchases] = await Promise.all([
    db.finds.toCollection().reverse().toArray(),
    db.suppliers.toArray(),
    db.findPhotos.orderBy('findId').keys(),
    getRecentPurchases(),
  ]);
  const byId = new Map(suppliers.map(s => [s.id, s]));
  const withShots = new Set(shotKeys);
  base.entries = [
    ...finds.map(f => {
      const point = byId.get(f.supplierId) || {};
      return findEntry({ ...f, supplierName: point.name || '', phone: point.phone || '', shot: withShots.has(f.id) });
    }),
    // Услуги тоже: кто возит и почём (по просьбе пользователя).
    ...purchases.flatMap(p => boughtEntries(p, byId.get(p.supplierId))),
  ].sort((a, b) => b.at.localeCompare(a.at));   // при равном времени новые записи раньше: оба списка уже от новых к старым
  $('bs-count').textContent = base.entries.length ? countLabel(base.entries.length, 'запись', 'записи', 'записей') : '';
  renderBaseList();
}

// Строк много (у закупки — по строке на позицию), поэтому они показываются частями по 100,
// но не обрезаются молча: старые записи доступны кнопкой «Показать ещё».
function renderBaseList() {
  const query = $('bs-q').value;
  const found = base.entries.filter(e => entryMatches(e, query));
  const shown = found.slice(0, base.shown);
  $('bs-hint').textContent = query.trim() ? `Найдено: ${found.length}` : '';
  $('bs-list').innerHTML = found.length
    ? shown.map(renderBaseRow).join('')
    : `<div class="empty">${base.entries.length ? 'В базе такого нет.' : 'База пока пуста. Сюда попадает всё купленное, а то, что увидели на базаре, можно записать кнопкой «Записать товар» внизу.'}</div>`;
  showMoreButton($('bs-more'), found.length - shown.length, BASE_PAGE);
}

async function showBase() {
  await renderTab('base', '', renderBase);
  $('bs-same').hidden = !base.last;
  if (base.last) $('bs-same').textContent = `Ещё у этой точки: ${base.last.supplierName}`;
  show('base');
}

$('bs-add').onclick = () => drill(() => openFindForm());
$('bs-same').onclick = () => drill(() => openFindForm({ point: base.last }));
$('bs-q').addEventListener('input', () => {
  base.shown = BASE_PAGE;
  renderBaseList();
});
$('bs-more').onclick = () => {
  base.shown += BASE_PAGE;
  renderBaseList();
};

/* Карточка записи базы */

async function openFind(id) {
  const x = await db.finds.get(id);
  if (!x) return showBase();
  const [point, photos] = await Promise.all([db.suppliers.get(x.supplierId), db.findPhotos.where('findId').equals(id).toArray()]);
  releaseViewPhotos();
  setTopTitle($('fd-title'), x.name);
  $('fd-body').innerHTML =
    fullName(x.name) +
    (x.price ? `<div class="row"><span class="amount-hero">${money(x.price)} сом</span>${x.unit ? `<span class="muted">за ${esc(x.unit)}</span>` : ''}</div>` : '') +
    '<dl class="kv">' +
    (point ? linkRow('Точка', esc(point.name), `supplier:${point.id}`) : '') +
    (point && point.phone ? telRow(point.phone) : '') +
    (x.place ? kvRow('Базар', esc(x.place)) : '') +
    kvRow(x.src ? (x.type === 'service' ? 'Заказано' : 'Куплено') : 'Записано', `<span class="tnum">${dFull(x.at)}</span>`) +
    (x.changed ? kvRow('Изменено', `<span class="tnum">${dFull(x.changed)}</span>`) : '') +
    (x.comment ? kvRow('Комментарий', esc(x.comment)) : '') +
    '</dl>' +
    `<div class="btn-row"><button class="btn primary" type="button" id="fd-buy">${x.type === 'service' ? 'Заказать' : 'Купить'}</button><button class="btn" type="button" id="fd-edit">Изменить</button></div>` +
    (point ? '<button class="btn full" type="button" id="fd-same">Ещё товар у этой точки</button>' : '') +
    (photos.length
      ? '<div class="section-h"><h3>Фото</h3></div>' + photos.map((p, i) => viewShot({ url: viewPhotoUrl(p.blob), alt: `${x.name}, фото ${i + 1}`, group: 'find', caption: x.name, wide: true })).join('')
      : '') +
    '<button class="btn danger full" type="button" id="fd-delete"></button>';
  // «Назад» из закупки возвращает к этой карточке и на то же место списка Базы.
  $('fd-buy').onclick = () => drill(() => openNew({ type: x.type || 'goods', goodsName: x.name, supplierName: point ? point.name : '', place: x.place }));
  $('fd-edit').onclick = () => drill(() => openFindForm({ edit: x }));
  // Без перехода вглубь: после сохранения «Назад» ведёт туда, откуда открыли эту карточку.
  if (point) $('fd-same').onclick = () => openFindForm({ point: { supplierName: point.name, place: x.place } });
  confirmTwice($('fd-delete'), 'Удалить из базы', 'Нажмите ещё раз: удалить запись', async () => {
    await deleteFind(id);
    await goBack();
    toast('Запись удалена из базы');
  });
  show('find', () => openFind(id));
}

/* Запись в базу: на базаре, на ходу, поэтому обязательны только товар и точка */

const findForm = {
  edit: null,          // запись в правке, null для новой
  suppliers: [],
  bazaars: [],
  finds: [],           // записи базы, новые первыми: подсказки и базар точки
  history: [],         // действующие закупки, новые первыми
  names: [],
  touchedPlace: false, // базар выбран вручную: точка его не меняет
  autoPhone: '',       // телефон, подставленный от точки: при смене точки он снимается
  session: {},         // новая форма — новый объект: фото, дожатое для прошлой формы, отсекается
  shots: [],           // [{ id?, blob?, url }]: id — уже сохранённый снимок
  removed: [],         // id сохранённых снимков, убранных в правке
  jobs: [],
  changed: false,      // фото добавлены или убраны: выход без сохранения только со второго раза
  saving: false,
};

function renderFindShots() {
  $('ff-list').innerHTML = findForm.shots.map((p, i) =>
    `<span class="thumb"><img src="${p.url}" alt="Фото ${i + 1}" data-view="ff"><button type="button" data-index="${i}" aria-label="Удалить фото ${i + 1}"><span>×</span></button></span>`
  ).join('');
  $('ff-photo-title').textContent = findForm.shots.length ? 'Добавить ещё фото' : 'Сфотографировать';
}

function renderFindPlaces(selected) {
  const names = findForm.bazaars.map(b => b.name);
  if (selected && !names.includes(selected)) names.push(selected);
  chips($('ff-place'), 'ffplace', names.map(n => [n, n]), selected);
}

// Сначала точки, где уже что-то записано или куплено, затем остальные поставщики.
function pointOptions() {
  const byId = new Map(findForm.suppliers.map(s => [s.id, s.name]));
  const recent = [...findForm.finds, ...findForm.history].map(x => byId.get(x.supplierId)).filter(Boolean);
  return [...new Set([...recent, ...findForm.suppliers.map(s => s.name)])];
}

function updateFindSuggest() {
  renderSuggest($('ff-name-suggest'), findForm.names, $('ff-name').value);
  renderSuggest($('ff-point-suggest'), pointOptions(), $('ff-point').value);
}

// Точка подставляет свой телефон и базар, где её видели в прошлый раз.
function applyPointDefaults(name) {
  const query = name.trim().toLowerCase();
  const known = findForm.suppliers.find(s => s.name.toLowerCase() === query);
  if (!known) return;
  if (!$('ff-phone').value && known.phone) {
    $('ff-phone').value = known.phone;
    findForm.autoPhone = known.phone;
  }
  if (findForm.touchedPlace) return;
  const last = findForm.finds.find(f => f.supplierId === known.id && f.place) || findForm.history.find(p => p.supplierId === known.id && p.place);
  const place = (last && last.place) || known.place;
  if (place) renderFindPlaces(place);
}

function dropPointPhone() {
  if (findForm.autoPhone && $('ff-phone').value === findForm.autoPhone) $('ff-phone').value = '';
  findForm.autoPhone = '';
}

function pickPoint(name) {
  dropPointPhone();
  $('ff-point').value = name;
  growField($('ff-point'));
  applyPointDefaults(name);
  updateFindSuggest();
}

// edit — запись в правке. point — точка, у которой записывают ещё товар: { supplierName, place }.
async function openFindForm({ edit = null, point = null } = {}) {
  const [suppliers, bazaars, finds, history, saved] = await Promise.all([
    db.suppliers.toArray(),
    db.bazaars.toArray(),
    db.finds.orderBy('at').reverse().toArray(),
    getRecentPurchases(),
    edit ? db.findPhotos.where('findId').equals(edit.id).toArray() : [],
  ]);
  findForm.shots.forEach(p => URL.revokeObjectURL(p.url));
  const own = edit ? suppliers.find(s => s.id === edit.supplierId) : null;
  Object.assign(findForm, {
    edit,
    suppliers: suppliers.filter(s => !s.archived),
    bazaars: bazaars.filter(b => b.active),
    finds,
    history,
    names: [...new Set([
      ...finds.filter(f => f.type !== 'service').map(f => f.name),
      ...history.filter(p => typeOf(p) === 'goods').flatMap(p => [p.goodsName, ...p.items.map(i => i.name)]),
    ].filter(Boolean))],
    touchedPlace: false,
    autoPhone: own ? own.phone || '' : '',
    session: {},
    shots: saved.map(p => ({ id: p.id, url: URL.createObjectURL(p.blob) })),
    removed: [],
    jobs: [],
    changed: false,
  });
  const lastPlace = (finds.find(f => f.place) || history.find(p => p.place) || {}).place || '';
  $('ff-title').textContent = edit ? 'Правка записи' : 'Запись в базу';
  $('ff-save').textContent = edit ? 'Сохранить изменения' : 'Сохранить в базу';
  $('ff-name').value = edit ? edit.name : '';
  $('ff-price').value = edit && edit.price ? money(edit.price) : '';
  $('ff-unit').value = edit ? edit.unit || '' : '';
  $('ff-point').value = own ? own.name : point ? point.supplierName : '';
  $('ff-phone').value = findForm.autoPhone;
  $('ff-comment').value = edit ? edit.comment : '';
  $('ff-place-new').hidden = true;
  $('ff-place-add').hidden = false;
  renderFindPlaces(edit ? edit.place : (point && point.place) || lastPlace);
  if (point && !edit) applyPointDefaults(point.supplierName);
  renderFindShots();
  updateFindSuggest();
  show('findform');
}

// Снимки сжимаются по одному: несколько полных кадров сразу iPhone может не потянуть по памяти.
function queueFindPhotos(files) {
  const { session } = findForm;
  findForm.changed = true;
  const previous = findForm.jobs[findForm.jobs.length - 1] || Promise.resolve();
  findForm.jobs.push(previous.then(async () => {
    for (const file of files) {
      let blob;
      try {
        blob = await compressPhoto(file);
      } catch {
        toast('Не удалось открыть фото. Попробуйте снять ещё раз.');
        continue;
      }
      if (findForm.session !== session) return;
      findForm.shots.push({ blob, url: URL.createObjectURL(blob) });
      renderFindShots();
    }
  }));
}

['ff-photo', 'ff-photo-lib'].forEach(id => $(id).addEventListener('change', e => {
  const files = takePickedFiles(e.target);
  if (files.length) queueFindPhotos(files);
}));

$('ff-list').addEventListener('click', e => {
  const b = e.target.closest('[data-index]');
  if (!b) return;
  const [removed] = findForm.shots.splice(Number(b.dataset.index), 1);
  URL.revokeObjectURL(removed.url);
  if (removed.id) findForm.removed.push(removed.id);
  findForm.changed = true;
  renderFindShots();
});

$('ff-name').addEventListener('input', updateFindSuggest);
$('ff-point').addEventListener('input', () => {
  dropPointPhone();
  updateFindSuggest();
});
// Не на каждую букву: «Ряд 5» может оказаться началом названия другой точки.
$('ff-point').addEventListener('change', e => applyPointDefaults(e.target.value));
$('ff-place').addEventListener('change', () => { findForm.touchedPlace = true; });
$('ff-name-suggest').addEventListener('click', e => {
  const b = e.target.closest('[data-value]');
  if (!b) return;
  $('ff-name').value = b.dataset.value;
  growField($('ff-name'));
  updateFindSuggest();
});
$('ff-point-suggest').addEventListener('click', e => {
  const b = e.target.closest('[data-value]');
  if (b) pickPoint(b.dataset.value);
});

const FIND_NEXT_FIELD = { 'ff-name': 'ff-price', 'ff-point': 'ff-phone' };
$('v-findform').addEventListener('keydown', e => {
  const next = FIND_NEXT_FIELD[e.target.id];
  if (e.key !== 'Enter' || !next) return;
  e.preventDefault();
  $(next).focus();
});

$('ff-place-add').onclick = () => {
  $('ff-place-add').hidden = true;
  $('ff-place-new').hidden = false;
  $('ff-place-name').value = '';
  $('ff-place-name').focus();
};

$('ff-place-save').onclick = async () => {
  const name = $('ff-place-name').value.trim();
  if (!name) { $('ff-place-name').focus(); return; }
  const known = findForm.bazaars.find(b => b.name.toLowerCase() === name.toLowerCase());
  if (!known) {
    try {
      await addBazaar(name);
    } catch (err) {
      // Такой базар есть в архиве: для этой записи он всё равно подходит.
      if (!(err instanceof NameTakenError)) throw err;
    }
    findForm.bazaars = (await db.bazaars.toArray()).filter(b => b.active);
  }
  renderFindPlaces(known ? known.name : name);
  findForm.touchedPlace = true;
  $('ff-place-new').hidden = true;
  $('ff-place-add').hidden = false;
};

async function submitFind() {
  if (findForm.saving) return;
  const name = $('ff-name').value.trim();
  const supplierName = $('ff-point').value.trim();
  const priceText = $('ff-price').value.trim();
  const price = priceText ? parseMoney(priceText) : null;
  if (!name) { toast('Укажите товар.'); $('ff-name').focus(); return; }
  if (priceText && !price) { toast('Цена — это число, например 1250 или 1250,50.'); $('ff-price').focus(); return; }
  if (!supplierName) { toast('Укажите точку: продавца, ряд или контейнер.'); $('ff-point').focus(); return; }
  const data = {
    name,
    price,
    unit: price ? $('ff-unit').value : '',
    supplierName,
    phone: $('ff-phone').value.trim(),
    place: radioVal('ffplace') || '',
    comment: $('ff-comment').value.trim(),
  };
  const { edit } = findForm;
  findForm.saving = true;
  $('ff-save').disabled = true;
  try {
    await Promise.all(findForm.jobs);
    const blobs = findForm.shots.filter(p => !p.id).map(p => p.blob);
    await saveFind(edit ? edit.id : null, data, blobs, findForm.removed);
  } catch (err) {
    console.error(err);
    toast('Запись не сохранилась. Попробуйте ещё раз.');
    return;
  } finally {
    findForm.saving = false;
    $('ff-save').disabled = false;
  }
  findForm.changed = false;
  if (!edit) {
    base.last = { supplierName, place: data.place };
    // Новая запись встаёт первой, но строка поиска в Базе могла бы её спрятать: запись выглядела бы несохранённой.
    $('bs-q').value = '';
    base.shown = BASE_PAGE;
  }
  await goBack();
  toast(edit ? 'Изменения сохранены' : 'Записано в базу');
}

$('ff-save').onclick = submitFind;

/* Погашение долга: из карточки закупки или со страницы поставщика сразу за несколько */

const repay = { ids: [], left: 0, balance: 0, range: null, saving: false };

async function openRepay(purchaseIds) {
  const debts = (await getDebts()).filter(d => purchaseIds.includes(d.id));
  if (!debts.length) {
    toast('Этот долг уже погашен.');
    return;
  }
  const [open, names] = await Promise.all([getOpenPeriod(), supplierNames()]);
  const { balance } = await periodSummary(open);
  const today = todayIso();
  // Погашение не раньше открытия текущего периода и не раньше самой закупки. Нового периода ещё нет — только сегодня.
  const latest = debts.reduce((max, d) => (d.dt.slice(0, 10) > max ? d.dt.slice(0, 10) : max), '');
  const from = open ? (open.opened > latest ? open.opened : latest) : today;
  repay.ids = debts.map(d => d.id);
  repay.left = sumLeft(debts);
  repay.balance = balance;
  repay.range = [from < today ? from : today, today];
  const suppliers = [...new Set(debts.map(d => names.get(d.supplierId)))];
  $('p-sum').innerHTML =
    `<div><span>${suppliers.length > 1 ? 'Поставщики' : 'Поставщик'}</span><span>${esc(suppliers.join(', '))}</span></div>` +
    `<div><span>${debts.length > 1 ? `Закупки (${debts.length})` : 'Закупка'}</span><span class="tnum">${debts.map(d => '№' + pad3(d.no)).join(', ')}</span></div>` +
    `<div class="total"><span>Осталось отдать</span><span class="v">${som(repay.left)}</span></div>`;
  $('p-amount').value = money(repay.left);
  $('p-comment').value = '';
  [$('p-date').min, $('p-date').max] = repay.range;
  $('p-date').value = today;
  chips($('p-method'), 'pmethod', Object.entries(MONEY_METHOD), 'cash');
  $('p-hint').textContent = (debts.length > 1 ? 'Сумма закроет долги по очереди, начиная со старого. ' : '') +
    `Деньги уйдут из аванса ${open ? `периода ${open.number}` : 'нового периода'}, даже если долг взят раньше.`;
  updateRepayNote();
  show('repay', () => openRepay(purchaseIds));
}

function updateRepayNote() {
  const amount = parseMoney($('p-amount').value) || 0;
  $('p-over').innerHTML = amount > repay.left
    ? `<div class="note bad"><span>Это больше долга. Отдать осталось <b class="tnum">${money(repay.left)} сом</b>.</span></div>`
    : amount > repay.balance
      ? `<div class="note bad"><span>Сумма больше остатка аванса. Перерасход составит <b class="tnum">${money(amount - Math.max(repay.balance, 0))} сом</b>, сохранить можно.</span></div>`
      : '';
}

$('p-amount').addEventListener('input', updateRepayNote);

$('p-save').onclick = async () => {
  if (repay.saving) return;
  const amount = parseMoney($('p-amount').value);
  const date = $('p-date').value;
  if (!amount) { toast('Введите сумму погашения.'); $('p-amount').focus(); return; }
  if (amount > repay.left) { toast(`Отдать осталось ${money(repay.left)} сом.`); $('p-amount').focus(); return; }
  if (!date || date < repay.range[0] || date > repay.range[1]) {
    toast(`Дата должна быть от ${dFull(repay.range[0])} до ${dFull(repay.range[1])}.`);
    $('p-date').focus();
    return;
  }
  repay.saving = true;
  $('p-save').disabled = true;
  try {
    await repayDebts(repay.ids, { amount, method: radioVal('pmethod'), dt: date + nowLocal().slice(10), comment: $('p-comment').value.trim() });
  } catch (err) {
    if (err instanceof LimitError) toast(`Отдать осталось ${money(err.limit)} сом.`);
    else {
      console.error(err);
      toast('Погашение не сохранилось. Попробуйте ещё раз.');
    }
    return;
  } finally {
    repay.saving = false;
    $('p-save').disabled = false;
  }
  await goBack();
  toast(amount === repay.left ? 'Долг погашен' : `Погашено ${money(amount)} сом, осталось ${money(repay.left - amount)} сом`);
};

/* Отдача файлов */

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Safari разрешает «Поделиться» только сразу после нажатия. Если файлы собирались дольше, просим ещё одно.
// opts.label(files) — подпись окна, когда файлов несколько: имена у них длинные и одинаковые в хвосте.
// opts.waiting() — окно открылось: кнопка, которой собирали файлы, может сказать, что они ждут внизу.
// «Закрыть» есть везде: окно закрывает нижние строки экрана, и убрать его иначе можно было только через «Поделиться».
// opts.view и opts.period — экран и период, где начали собирать: если человек ушёл, пока файлы собирались,
// окно не появляется на чужом экране (файлы оттуда всё равно выбросило бы при возврате).
function offerFiles(files, opts) {
  if (opts.view && currentView !== opts.view) return Promise.resolve(false);
  if (!$('ready').hidden) $('ready-close').click();
  return new Promise(resolve => {
    $('ready-name').textContent = opts.label ? opts.label(files) : `Файл готов: ${files[0].name}`;
    $('ready-send').textContent = files.length > 1 ? 'Отправить файлы' : 'Отправить файл';
    $('ready').hidden = false;
    readyView = currentView;
    readyPeriod = opts.period || null;
    if (opts.waiting) opts.waiting(files);
    $('ready-close').onclick = () => {
      $('ready').hidden = true;
      resolve(false);
    };
    $('ready-send').onclick = async () => {
      $('ready').hidden = true;
      resolve(await deliverFiles(files, { ...opts, retried: true }));
    };
  });
}

function saveToDownloads(files) {
  files.forEach(downloadFile);
  const names = files.map(f => f.name).join(', ');
  toast(files.length > 1 ? `Файлы сохранены в «Загрузки»: ${names}. Отправьте их оттуда.` : `Файл сохранён в «Загрузки»: ${names}. Отправьте его оттуда.`, 8000);
  return true;
}

// true, если файлы переданы. Отмена в окне «Поделиться» — не ошибка, а false.
// Несколько файлов уходят одним окном: бухгалтеру их отправляют за один раз.
async function deliverFiles(files, opts = {}) {
  let rest = files;
  if (ANDROID) {
    // Как и по одному: .xlsx и .zip — в «Загрузки», остальное — в «Поделиться».
    const saved = files.filter(f => ANDROID_NO_SHARE.test(f.name));
    if (saved.length) saveToDownloads(saved);
    rest = files.filter(f => !saved.includes(f));
    if (!rest.length) return true;
  }
  const data = { files: rest, title: opts.title || rest[0].name };
  if (!navigator.canShare || !navigator.canShare(data)) {
    rest.forEach(downloadFile);
    return true;
  }
  try {
    await navigator.share(data);
    return true;
  } catch (err) {
    if (err.name === 'AbortError') return false;
    if (err.name === 'NotAllowedError') return ANDROID && opts.retried ? saveToDownloads(rest) : offerFiles(rest, opts);
    throw err;
  }
}

const deliverFile = (file, opts) => deliverFiles([file], opts);

async function exportFile(button, build) {
  if (button.disabled) return;
  button.disabled = true;
  const where = { view: currentView, period: report && report.period.id };
  try {
    const file = await build();
    if (file) await deliverFile(file, where);
    else toast('Фото документов в этом периоде нет.');
  } catch (err) {
    console.error(err);
    toast('Не удалось сформировать файл. Попробуйте ещё раз.');
  } finally {
    button.disabled = false;
  }
}

// Бухгалтерии каждый раз нужны все файлы: они собираются подряд и уходят одним окном «Поделиться»,
// а не тремя кнопками и тремя выборами контакта (по просьбе пользователя). Без фото документов — без фото-PDF.
const SEND_LABEL = 'Отправить бухгалтерии';

async function sendAll(button) {
  if (button.disabled) return;
  const r = report;
  const view = currentView;
  button.disabled = true;
  const names = new Map();
  try {
    for (const [name, build] of [['Excel', reportXlsx], ['PDF', reportPdf], ['фото документов', photosPdf]]) {
      button.textContent = `Собираю ${name}…`;
      const file = await build(r);
      if (file) names.set(file, name);
    }
    const noPhotos = names.size < 3 ? '. Фото документов в периоде нет.' : '';
    button.textContent = 'Отправка…';
    await deliverFiles([...names.keys()], {
      title: `Авансовый отчёт ${r.period.number}`,
      view,
      period: r.period.id,
      label: files => `${files.length > 1 ? 'Файлы готовы' : 'Файл готов'}: ${files.map(f => names.get(f)).join(', ')}${noPhotos}`,
      // На iPhone сборка переживает нажатие, и файлы ждут в окне: «Отправка…» на серой кнопке выглядело бы как зависшая отправка.
      waiting: files => { button.textContent = files.length > 1 ? 'Файлы готовы ↓' : 'Файл готов ↓'; },
    });
  } catch (err) {
    console.error(err);
    toast('Не удалось сформировать файлы. Попробуйте ещё раз.');
  } finally {
    button.disabled = false;
    button.textContent = SEND_LABEL;
  }
}

async function makeBackup() {
  const view = currentView;
  const delivered = await deliverFile(await buildBackup(), { view });
  if (delivered) await setSetting('lastBackupAt', nowLocal());
  return delivered;
}

async function runBackup(button, onDone) {
  button.disabled = true;
  try {
    if (await makeBackup()) await onDone();
  } catch (err) {
    console.error(err);
    toast('Бэкап не создался. Попробуйте ещё раз.');
  } finally {
    button.disabled = false;
  }
}

/* Отчёт */

let report = null;
let reportView = 'stats';

let topView = 'suppliers';

const TOP_VIEWS = { suppliers: 'Поставщики', bazaars: 'Базары', goods: 'Товары' };

function renderMeter(r) {
  if (!r.issued) return '<div class="stat"><h3>Использование аванса</h3><div class="stat-note">Аванс в этом периоде не выдавался.</div></div>';
  const pct = Math.round(r.spent * 100 / r.issued);
  const level = pct > 100 ? 'bad' : pct >= 90 ? 'warn' : '';
  const note = pct > 100
    ? `Перерасход ${money(r.spent - r.issued)} сом`
    : `Потрачено ${money(r.spent)} из ${money(r.issued)} сом`;
  return `<div class="stat"><button class="stat-head" type="button" id="st-meter"><h3>Использование аванса<span class="chev">›</span></h3><span class="stat-big">${pct}%</span></button>` +
    `<div class="meter" role="img" aria-label="Использовано ${pct}% аванса"><i class="${level}" style="width:${Math.min(pct, 100)}%"></i></div>` +
    `<div class="stat-note">${note}</div></div>`;
}

function renderRangeTotal(stats) {
  return `<div class="stat"><button class="stat-head" type="button" id="st-total"><h3>Закуплено<span class="chev">›</span></h3><span class="stat-big">${money(stats.spent)} сом</span></button>` +
    `<div class="stat-note">${stats.count} ${plural(stats.count, 'закупка', 'закупки', 'закупок')}</div></div>`;
}

function renderDays(stats) {
  const { buckets, unit } = stats;
  if (buckets.length < 2) return '';
  const max = Math.max(...buckets.map(b => b.sum));
  if (!max) return '';
  const peak = buckets.findIndex(b => b.sum === max);
  const columns = buckets.map((b, i) =>
    `<span class="col${i === peak ? ' on' : ''}"><i style="height:${b.sum ? Math.max(b.sum / max * 100, 3) : 0}%"></i></span>`
  ).join('');
  const label = buckets.map(b => `${b.label}: ${money(b.sum)} сом`).join(', ');
  return `<div class="stat"><h3>Расходы по ${unit}</h3>` +
    `<button class="linkbtn" type="button" id="st-day">Больше всего: ${buckets[peak].label} — ${money(max)} сом ›</button>` +
    `<div class="plot" id="st-plot" role="img" aria-label="${esc(label)}">${columns}</div>` +
    `<div class="axis"><span>${buckets[0].label}</span><span>${buckets[buckets.length - 1].label}</span></div></div>`;
}

// Касание и ведение пальцем по графику: столбцы слишком узкие, чтобы попадать в каждый.
// Под графиком — выбранный столбец. Нажатие на подпись открывает его закупки.
function bindDays(stats) {
  const plot = $('st-plot');
  if (!plot) return;
  let picked = stats.buckets.findIndex(b => b.sum === Math.max(...stats.buckets.map(x => x.sum)));
  const select = e => {
    const box = plot.getBoundingClientRect();
    const i = Math.min(Math.max(Math.floor((e.clientX - box.left) / box.width * stats.buckets.length), 0), stats.buckets.length - 1);
    picked = i;
    [...plot.children].forEach((c, k) => c.classList.toggle('on', k === i));
    $('st-day').textContent = `${stats.buckets[i].label} — ${money(stats.buckets[i].sum)} сом ›`;
  };
  $('st-day').onclick = () => {
    const { from, to, label } = stats.buckets[picked];
    openStatsList(`Закупки ${label}`, p => p.dt.slice(0, 10) >= from && p.dt.slice(0, 10) <= to);
  };
  plot.addEventListener('click', select);
  plot.addEventListener('pointerdown', select);
  plot.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') select(e); });
}

function renderSplit(stats) {
  if (!stats.services || !stats.goodsSum) return '';
  // Малая, но ненулевая доля не должна выглядеть как ноль.
  const share = v => Math.max(Math.round(v * 100 / stats.spent), 1);
  return '<div class="stat"><h3>Товары и услуги</h3>' +
    `<div class="split" role="img" aria-label="Товары ${share(stats.goodsSum)}%, услуги ${share(stats.services)}%"><i class="a" style="flex:${stats.goodsSum}"></i><i class="b" style="flex:${stats.services}"></i></div>` +
    `<div class="legend"><button type="button" data-type="goods"><i class="a"></i><span>Товары<span class="chev">›</span></span><span class="v">${money(stats.goodsSum)}<span class="sans"> · ${share(stats.goodsSum)}%</span></span></button>` +
    `<button type="button" data-type="service"><i class="b"></i><span>Услуги<span class="chev">›</span></span><span class="v">${money(stats.services)}<span class="sans"> · ${share(stats.services)}%</span></span></button></div></div>`;
}

function renderTopRows(rows) {
  if (!rows.length) return '<div class="stat-note">Пока нет данных.</div>';
  const max = rows.reduce((m, x) => Math.max(m, x.amount), 0);
  // «Прочие» не раскрываются: это сумма многих мелких строк.
  return rows.map((x, i) => {
    const inner = `<div class="rank-h"><span>${esc(x.name)}${x.other ? '' : '<span class="chev">›</span>'}</span><span class="v">${money(x.amount)}</span></div>` +
      (rows.length > 1 ? `<div class="rank-bar"><i class="${x.other ? 'other' : ''}" style="width:${x.amount / max * 100}%"></i></div>` : '');
    return x.other ? `<div>${inner}</div>` : `<button type="button" data-top="${i}">${inner}</button>`;
  }).join('');
}

function renderStats(head, stats, emptyNote) {
  if (!stats.count) {
    $('r-stats').innerHTML = `${head}<div class="stat"><div class="stat-note">${emptyNote}</div></div>`;
    return;
  }
  $('r-stats').innerHTML = head + renderDays(stats) + renderSplit(stats) +
    '<div class="stat"><h3>Куда ушли деньги</h3><div class="chips" id="st-top"></div><div class="rank" id="st-rank"></div></div>';
  bindDays(stats);
  const drawTop = () => { $('st-rank').innerHTML = renderTopRows(stats.top[topView]); };
  chips($('st-top'), 'top', Object.entries(TOP_VIEWS), topView);
  $('st-top').onchange = e => { topView = e.target.value; drawTop(); };
  drawTop();
  $('st-rank').onclick = e => {
    const b = e.target.closest('[data-top]');
    if (b) openTop(stats.top[topView][Number(b.dataset.top)].name);
  };
  if ($('st-total')) $('st-total').onclick = () => openStatsList('Закупки', () => true);
  $('r-stats').querySelectorAll('[data-type]').forEach(b => {
    b.onclick = () => openStatsList(b.dataset.type === 'goods' ? 'Товары' : 'Услуги', p => (p.type || 'goods') === b.dataset.type);
  });
}

// Что сейчас выбрано в статистике: период или даты. Список за ними читает базу заново при возврате.
function statsScope() {
  if (statsRange.mode === 'period') {
    const { period } = report;
    return {
      label: `Период ${period.number}`,
      load: async () => (await withSuppliers((await periodSummary(period)).purchases)).filter(p => p.status === 'active'),
    };
  }
  const [from, to] = rangeDates();
  return { label: from === to ? dFull(from) : `${dFull(from)} — ${dFull(to)}`, load: () => purchasesBetween(from, to) };
}

function openStatsList(title, filter) {
  const { label, load } = statsScope();
  drill(() => openList(async () => {
    const list = (await load()).filter(filter);
    return {
      title,
      body: listBody({
        sub: `${label} · ${countLabel(list.length, 'закупка', 'закупки', 'закупок')}`,
        total: sumAmounts(list),
        ops: sortOps(await purchaseOps(list)),
        empty: 'Закупок нет.',
      }),
    };
  }));
}

// Поставщик открывает свою страницу, базар и товар — закупки за выбранное время.
async function openTop(name) {
  if (topView === 'suppliers') {
    const supplier = await db.suppliers.where('name').equals(name).first();
    if (supplier) drill(() => openSupplier(supplier.id));
    return;
  }
  if (topView === 'bazaars') {
    openStatsList(name, p => p.type !== 'service' && (p.place || 'Не указан') === name);
    return;
  }
  openStatsList(name, p => (p.items.length ? p.items.some(i => i.name === name) : (p.title || 'Без названия') === name));
}

/* Диапазон статистики: отчётный период или любые даты, в том числе через несколько периодов */

const STAT_MODES = { period: 'Период', day: 'День', week: 'Неделя', month: 'Месяц', custom: 'Даты' };
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
// moved — день, неделю или месяц листали ‹ ›. Пока не листали, диапазон идёт за сегодняшним днём:
// приложение живёт в памяти днями, и вчерашний «День» не должен прятать сегодняшние закупки.
const statsRange = { mode: 'period', anchor: null, moved: false, from: '', to: '' };
let statsDraw = 0;

const todayIso = () => nowLocal().slice(0, 10);

function rangeDates() {
  const { mode, anchor } = statsRange;
  if (mode === 'custom') return statsRange.from <= statsRange.to ? [statsRange.from, statsRange.to] : [statsRange.to, statsRange.from];
  if (mode === 'day') return [anchor, anchor];
  const date = dateOf(anchor);
  if (mode === 'week') {
    const monday = isoPlusDays(anchor, -((date.getDay() + 6) % 7));
    return [monday, isoPlusDays(monday, 6)];
  }
  return [isoDate(new Date(date.getFullYear(), date.getMonth(), 1)), isoDate(new Date(date.getFullYear(), date.getMonth() + 1, 0))];
}

function rangeLabel() {
  const [from, to] = rangeDates();
  if (statsRange.mode === 'day') return dFull(from);
  if (statsRange.mode === 'week') return `${dShort(from)} — ${dFull(to)}`;
  const date = dateOf(from);
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function stepRange(direction) {
  const { mode, anchor } = statsRange;
  if (mode === 'day') statsRange.anchor = isoPlusDays(anchor, direction);
  if (mode === 'week') statsRange.anchor = isoPlusDays(anchor, 7 * direction);
  if (mode === 'month') {
    const date = dateOf(anchor);
    statsRange.anchor = isoDate(new Date(date.getFullYear(), date.getMonth() + direction, 1));
  }
  // Вернулись к текущему дню, неделе или месяцу — снова идём за сегодняшним днём.
  statsRange.moved = rangeDates()[1] < todayIso();
  drawStats();
}

async function drawStats() {
  const draw = ++statsDraw;
  const { mode } = statsRange;
  $('r-range-nav').hidden = mode === 'period' || mode === 'custom';
  $('r-range-dates').hidden = mode !== 'custom';
  if (mode === 'period') {
    const r = report;
    renderStats(renderMeter(r), reportStats(r.active, r.period.opened, r.end), 'Закупок пока нет. Графики появятся после первой закупки.');
    if ($('st-meter')) $('st-meter').onclick = () => drill(() => openList(spentList(r.period.id)));
    return;
  }
  if (!statsRange.moved) statsRange.anchor = todayIso();
  const [from, to] = rangeDates();
  if (mode !== 'custom') {
    $('r-range-label').textContent = rangeLabel();
    $('r-next').disabled = to >= todayIso();
  }
  const active = await purchasesBetween(from, to);
  // Быстрое листание: ответ на прошлый запрос не должен затереть новый.
  if (draw !== statsDraw) return;
  const stats = reportStats(active, from, to);
  renderStats(stats.count ? renderRangeTotal(stats) : '', stats, 'За это время закупок нет.');
}

$('r-prev').onclick = () => stepRange(-1);
$('r-next').onclick = () => stepRange(1);
$('r-range').addEventListener('change', e => {
  statsRange.mode = e.target.value;
  statsRange.anchor = todayIso();
  statsRange.moved = false;
  if (statsRange.mode === 'custom' && !statsRange.from) {
    statsRange.from = isoPlusDays(todayIso(), -6);
    statsRange.to = todayIso();
    $('r-from').value = statsRange.from;
    $('r-to').value = statsRange.to;
  }
  drawStats();
});
['from', 'to'].forEach(key => $('r-' + key).addEventListener('change', e => {
  if (!e.target.value) return;
  statsRange[key] = e.target.value;
  drawStats();
}));

function applyReportView() {
  $('r-stats').hidden = reportView !== 'stats';
  $('r-filter').hidden = reportView !== 'stats';
  $('r-summary').hidden = reportView !== 'sum';
}

$('r-view').addEventListener('change', e => {
  reportView = e.target.value;
  applyReportView();
});

// Каждая строка расчёта раскрывается списком записей, из которых она сложилась.
// Строка с нулём ничего не говорит и в приложении не показывается (по просьбе пользователя); выдано и
// израсходовано — основа расчёта, они остаются и с нулём. В Excel и PDF строки прежние.
const SUM_KEEP_ZERO = ['issued', 'bought', 'spent'];

function renderReportSum(r) {
  const row = ({ key, label, value, sub, cls = '' }) =>
    `<button type="button" data-sum="${key}"><span>${sub ? `<span class="muted">${label}</span>` : label}</span><span class="v ${cls}">${money(value)}<span class="chev">›</span></span></button>`;
  return settlementRows(r).filter(x => x.value || SUM_KEEP_ZERO.includes(x.key)).map(row).join('') +
    `<div class="total"><span>${balanceLabel(r)}</span><span class="v ${r.balance < 0 ? 'bad' : ''}">${som(Math.abs(r.balance))}</span></div>` +
    (r.debtEnd ? row({ key: 'debtEnd', label: debtEndLabel(r), value: r.debtEnd, cls: 'warn' }) : '');
}

// Долг под остатком — на последний день отчёта, поэтому и список долгов открывается на этот день.
$('r-sum').addEventListener('click', e => {
  const b = e.target.closest('[data-sum]');
  if (!b) return;
  const key = b.dataset.sum;
  drill(() => openList(key === 'debtEnd' ? debtsList(report.period.closed ? report.end : null) : SUM_LISTS[key](report.period.id)));
});

let reportPeriod = null;   // период, который сейчас нарисован в Отчёте

async function renderReport(periodId) {
  const [periods, current] = await Promise.all([db.periods.toArray(), getCurrentPeriod()]);
  const period = periods.find(p => p.id === periodId) || current;
  reportPeriod = period || null;
  $('r-period-field').hidden = periods.length < 2;
  $('r-body').hidden = !period;
  if (!period) {
    $('r-status').textContent = '';
    $('r-sub').textContent = 'Отчёт появится после первой выдачи аванса.';
    $('r-notes').innerHTML = '';
    return;
  }

  const r = report = await buildReport(period);
  const closed = period.status === 'closed';
  // После загрузки архива номер периода может повториться: тогда различаем по датам.
  const repeated = number => periods.filter(p => p.number === number).length > 1;
  $('r-period').innerHTML = periods.slice().sort(byRecent).map(p => `<option value="${p.id}"${p.id === period.id ? ' selected' : ''}>${esc(p.number)}${repeated(p.number) ? `, с ${dFull(p.opened)}` : ''}</option>`).join('');
  $('r-status').textContent = (closed ? 'Закрыт' : 'Открыт') + (period.revision ? ` · редакция ${period.revision}` : '');
  $('r-sub').textContent = `${period.number} · ${dFull(period.opened)} — ${closed ? dFull(period.closed) : 'по сегодня'}${r.userName ? ' · ' + r.userName : ''}`;

  const notes = [];
  if (!r.userName) notes.push('<div class="note warn"><span>ФИО не указано. Заполните его в Настройках, оно попадёт в шапку отчёта.</span></div>');
  $('r-notes').innerHTML = notes.join('');

  chips($('r-range'), 'range', Object.entries(STAT_MODES), statsRange.mode);
  await drawStats();
  $('r-sum').innerHTML = renderReportSum(r);
  // Реестр — строками, как на главной: номер и дата, название, сумма видна сразу. Широкая таблица
  // на телефоне листалась вбок и прятала суммы, она осталась только в Excel и PDF (по просьбе пользователя).
  const registry = await purchaseOps(r.purchases);
  $('r-list').innerHTML = registry.length
    ? registry.map(renderOperation).join('') + `<div class="list-foot"><span>Итого без сторно</span><span class="v">${money(r.bought)}</span></div>`
    : '<div class="empty">Закупок в этом периоде нет.</div>';
}

// Вид отчёта и форма переоткрытия сбрасываются при каждом показе, даже если сам отчёт не перестраивался.
async function showReport(periodId) {
  await renderTab('report', periodId || '', () => renderReport(periodId));
  const period = reportPeriod;
  // Файлы в окне — другого периода: отправить их отсюда значило бы отправить не тот отчёт.
  if (!$('ready').hidden && readyPeriod && period && period.id !== readyPeriod) $('ready-close').click();
  const closed = !!period && period.status === 'closed';
  chips($('r-view'), 'rview', [['stats', 'Статистика'], ['sum', 'Итоги']], reportView);
  applyReportView();
  $('r-close').hidden = closed;
  // Сданный период удаляют сразу после закрытия: отсюда, не заходя в Настройки (по просьбе пользователя).
  $('r-reopen').innerHTML = closed
    ? '<button class="btn full" type="button" id="r-remove">Удалить закрытые периоды</button><button class="btn danger full" type="button" id="r-reopen-open">Переоткрыть период</button>'
    : '';
  if (closed) {
    $('r-remove').onclick = () => drill(openArchive);
    $('r-reopen-open').onclick = openReopen;
  }
  show('report', period ? () => showReport(period.id) : undefined);
}

$('r-period').onchange = e => showReport(Number(e.target.value));
$('r-send').onclick = e => sendAll(e.currentTarget);
$('r-xlsx').onclick = e => exportFile(e.currentTarget, () => reportXlsx(report));
$('r-pdf').onclick = e => exportFile(e.currentTarget, () => reportPdf(report));
$('r-photos').onclick = e => exportFile(e.currentTarget, () => photosPdf(report));

function openReopen() {
  const { period } = report;
  $('r-reopen').innerHTML =
    '<div class="field"><label class="label" for="r-reason">Причина переоткрытия</label><textarea class="input" id="r-reason" placeholder="Например, бухгалтерия нашла ошибку"></textarea></div>' +
    `<div class="btn-row"><button class="btn danger" type="button" id="r-reopen-do">Переоткрыть</button><button class="btn" type="button" id="r-reopen-cancel">Отмена</button></div>` +
    `<p class="muted hint">Отчёт получит пометку «редакция ${period.revision + 1}». Новые закупки попадут в этот период.</p>`;
  $('r-reason').focus();
  $('r-reopen-cancel').onclick = () => showReport(period.id);
  $('r-reopen-do').onclick = async e => {
    const reason = $('r-reason').value.trim();
    if (!reason) { toast('Укажите причину.'); $('r-reason').focus(); return; }
    e.currentTarget.disabled = true;
    try {
      await reopenPeriod(period.id, reason);
    } catch (err) {
      e.target.disabled = false;
      if (err instanceof PeriodOpenError) {
        toast('Сначала закройте текущий открытый период.');
      } else {
        console.error(err);
        toast('Не удалось переоткрыть период.');
      }
      return;
    }
    await showReport(period.id);
    toast(`Период ${period.number} переоткрыт`);
  };
}

/* Закрытие периода */

const closing = { backedUp: false, saving: false };

function updateCloseButton() {
  $('cl-do').disabled = !($('cl-check').checked && closing.backedUp);
}

// В новый период остаток не переходит, поэтому неполный возврат нельзя оставить незамеченным.
function updateReturnNote() {
  const left = report.balance - (parseMoney($('cl-ret').value) || 0);
  $('cl-left').innerHTML = left > 0
    ? `<div class="note warn"><span>На руках останется <b class="tnum">${money(left)} сом</b>. В новый период этот остаток не перейдёт, он будет только в отчёте этого периода.</span></div>`
    : '';
}

async function openClose() {
  const r = report;
  const available = r.balance;
  const debt = sumLeft(await getDebts());
  closing.backedUp = false;
  $('cl-sum').innerHTML =
    `<div><span>Выдано</span><span class="v">${money(r.issued)}</span></div>` +
    `<div><span>Израсходовано</span><span class="v">${money(r.spent)}</span></div>` +
    (r.returned ? `<div><span>Уже возвращено</span><span class="v">${money(r.returned)}</span></div>` : '') +
    `<div class="total"><span>${available < 0 ? 'Перерасход' : 'Остаток на руках'}</span><span class="v ${available < 0 ? 'bad' : ''}">${som(Math.abs(available))}</span></div>`;
  const notes = [];
  if (available < 0) notes.push(`<div class="note bad"><span>Перерасход <b class="tnum">${money(-available)} сом</b> будет зафиксирован в отчёте.</span></div>`);
  if (debt) notes.push(`<div class="note info"><span>Долг поставщикам <b class="tnum">${money(debt)} сом</b> не входит в остаток и после закрытия останется: погасить его можно из следующего аванса.</span></div>`);
  $('cl-notes').innerHTML = notes.join('');
  $('cl-ret').value = money(Math.max(available, 0));
  updateReturnNote();
  $('cl-check-l').textContent = `Бумажные документы (${r.docsCount} шт.) сданы в бухгалтерию`;
  $('cl-check').checked = false;
  $('cl-backup').textContent = 'Сохранить бэкап';
  $('cl-backup').disabled = false;
  updateCloseButton();
  show('close');
}

$('r-close').onclick = () => drill(openClose);
$('cl-check').onchange = updateCloseButton;
$('cl-ret').addEventListener('input', updateReturnNote);

$('cl-backup').onclick = async e => {
  const button = e.currentTarget;
  button.disabled = true;
  try {
    closing.backedUp = await makeBackup();
  } catch (err) {
    console.error(err);
    toast('Бэкап не создался. Попробуйте ещё раз.');
  }
  button.disabled = closing.backedUp;
  if (closing.backedUp) button.textContent = 'Бэкап сохранён ✓';
  updateCloseButton();
};

$('cl-do').onclick = async () => {
  if (closing.saving) return;
  const r = report;
  const ret = parseMoney($('cl-ret').value);
  if (ret === null) { toast('Введите сумму возврата.'); $('cl-ret').focus(); return; }
  if (ret > Math.max(r.balance, 0)) { toast('Возврат не может превышать остаток.'); $('cl-ret').focus(); return; }
  closing.saving = true;
  try {
    await closePeriod(r.period.id, ret);
  } catch (err) {
    console.error(err);
    toast('Период не закрылся. Попробуйте ещё раз.');
    return;
  } finally {
    closing.saving = false;
  }
  await showReport(r.period.id);
  toast(`Период ${r.period.number} закрыт`);
};

/* Настройки и справочники */

const dict = { kind: null, record: null, saving: false };

async function showMore() {
  await renderTab('more', '', renderMore);
  show('more');
}

async function renderMore() {
  const [userName, org, lastBackupAt, backupState, suppliers, bazaars, purchases, debts, photoSize, version, findPoints, closed] = await Promise.all([
    getSetting('userName'),
    getSetting('org'),
    getSetting('lastBackupAt'),
    backupAge(),
    db.suppliers.toArray(),
    db.bazaars.toArray(),
    db.purchases.where('status').equals('active').toArray(),
    getDebts(),
    Promise.all([db.photos, db.findPhotos, db.supplierPhotos].map(table => table.toArray())).then(lists => lists.flat().reduce((sum, p) => sum + p.blob.size, 0)),
    installedVersion(),
    db.finds.orderBy('supplierId').keys(),
    archivablePeriods(),
  ]);
  const closedCount = closed.periods.length ? await db.purchases.where('periodId').anyOf(closed.periods.map(p => p.id)).count() : 0;
  const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
  const bought = new Map();
  purchases.forEach(p => {
    const total = bought.get(p.supplierId) || { count: 0, sum: 0 };
    total.count += 1;
    total.sum += p.amount;
    bought.set(p.supplierId, total);
  });
  const owed = new Map();
  debts.forEach(d => owed.set(d.supplierId, (owed.get(d.supplierId) || 0) + d.left));
  const inBase = new Map();
  findPoints.forEach(id => inBase.set(id, (inBase.get(id) || 0) + 1));
  $('s-name').value = userName || '';
  $('s-org').value = org || '';
  $('s-backup-note').innerHTML = backupStatus(lastBackupAt, backupState);
  $('s-usage').textContent = `${photoSize ? `Фото занимают ${formatSize(photoSize)}` : 'Фото нет'}. Сданные периоды можно убрать с телефона, по желанию сохранив архив.`;
  $('s-archive-sub').textContent = archiveHint(closed, closedCount, debts);
  // Закрытых периодов нет — удалять нечего: красная строка со стрелкой выглядела бы доступным опасным действием.
  const nothingClosed = !closed.periods.length && !closed.kept.length;
  $('s-archive').disabled = nothingClosed;
  $('s-archive').querySelector('.t').classList.toggle('bad', !nothingClosed);
  $('s-version').textContent = `Версия ${version || 'не установлена'}. Обновления скачиваются сами, когда есть интернет.`;
  // Долг виден и в свёрнутом списке: перед поездкой на базар легко решить, что никому не должен.
  $('s-sup-n').innerHTML = `<span class="tnum">${suppliers.length}</span>${owed.size ? ` · <span class="debt">должен ${owed.size}</span>` : ''}<span class="chev" aria-hidden="true">›</span>`;
  $('s-baz-n').innerHTML = `<span class="tnum">${bazaars.length}</span><span class="chev" aria-hidden="true">›</span>`;
  $('s-sup-debt').innerHTML = owed.size
    ? `<button class="note warn" type="button" id="s-debts"><span>Должен ${countLabel(owed.size, 'поставщику', 'поставщикам', 'поставщикам')}</span><b class="tnum">${money(sumLeft(debts))}</b><span class="chev">›</span></button>`
    : '';
  $('s-baz').innerHTML = bazaars.sort(byName).map(b =>
    `<button class="item plain" type="button" data-dict="bazaar" data-id="${b.id}"><span class="t">${esc(b.name)}${b.active ? '' : '<span class="tag warn">архив</span>'}</span></button>`
  ).join('');
  // Имя — первой строкой во всю ширину, обрезаться может только оно; долг — справа отдельно, его не съедает многоточие.
  $('s-sup').innerHTML = suppliers.length
    ? suppliers.sort(byName).map(s => {
      const own = bought.get(s.id);
      const debt = owed.get(s.id) || 0;
      const facts = [
        own ? `${countLabel(own.count, 'закупка', 'закупки', 'закупок')} · ${money(own.sum)}` : 'нет закупок',
        ...(inBase.has(s.id) ? [`в базе ${inBase.get(s.id)}`] : []),
      ];
      return `<button class="item plain" type="button" data-open="supplier:${s.id}"><span class="body"><span class="t">${esc(s.name)}</span>` +
        `<span class="s tnum">${s.archived ? '<span class="tag warn">архив</span> ' : ''}${facts.join(' · ')}</span></span>` +
        `${debt ? `<span class="a debt"><small>долг</small>${money(debt)}</span>` : ''}</button>`;
    }).join('')
    : '<div class="empty">Появятся после первой закупки или записи в базу.</div>';
}

// Статус копии: когда пора сохранить (как напоминание на главной) — янтарной заметкой, иначе серым текстом.
function backupStatus(lastAt, age) {
  const where = 'Данные хранятся только на этом телефоне.';
  if (!age) return `<p class="muted hint">${lastAt ? `Последняя копия ${dFull(lastAt)}.` : 'Копия ещё не делалась.'} ${where}</p>`;
  const n = countLabel(age.count, 'закупка', 'закупки', 'закупок');
  const text = age.never ? `Копия ещё не делалась, записано ${n}.` : `Последняя копия ${dFull(lastAt)}, ${backupAgo(age.days)}, с тех пор ${n}.`;
  return age.due ? `<div class="note warn"><span>${text} ${where}</span></div>` : `<p class="muted hint">${text} ${where}</p>`;
}

// Что можно удалить сейчас и почему остальное остаётся: без захода на экран удаления.
function archiveHint({ periods, kept }, count, debts) {
  if (!periods.length && !kept.length) return 'Закрытых периодов нет.';
  const indebted = new Set(debts.map(d => d.periodId));
  const parts = [];
  if (periods.length) parts.push(`Можно ${periods.map(p => p.number).join(', ')}, ${countLabel(count, 'закупка', 'закупки', 'закупок')}.`);
  kept.forEach(p => parts.push(`${p.number} остаётся: ${indebted.has(p.id) ? 'долг не погашен' : 'погашение связывает его с другим периодом'}.`));
  return parts.join(' ');
}

/* Поставщики и базары свёрнуты (по просьбе пользователя): справочники меняются редко, а копия и архив нужны чаще.
   Раскрытое запоминается на этом телефоне, поэтому после «Назад» из поставщика список открыт и стоит на том же месте. */
const MORE_FOLDS_KEY = 'more-open';
const moreOpen = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(MORE_FOLDS_KEY));
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
})();

function paintFolds() {
  document.querySelectorAll('#v-more .fold-h').forEach(head => {
    const open = !!moreOpen[head.dataset.fold];
    head.setAttribute('aria-expanded', String(open));
    $(head.getAttribute('aria-controls')).hidden = !open;
  });
}

document.querySelectorAll('#v-more .fold-h').forEach(head => head.addEventListener('click', () => {
  moreOpen[head.dataset.fold] = !moreOpen[head.dataset.fold];
  try {
    localStorage.setItem(MORE_FOLDS_KEY, JSON.stringify(moreOpen));
  } catch {
    // Хранилище браузера недоступно: раскрытое просто не запомнится.
  }
  paintFolds();
}));
paintFolds();

$('s-sup-debt').addEventListener('click', e => {
  if (e.target.closest('#s-debts')) drill(() => openList(SUM_LISTS.debts()));
});

$('s-backup').onclick = e => runBackup(e.currentTarget, showMore);

/* Восстановление из бэкапа */

const restore = { backup: null, armedAt: 0, saving: false };

function resetRestoreConfirm() {
  restore.armedAt = 0;
  $('rs-do').textContent = 'Заменить все данные';
  $('rs-do').className = 'btn danger full';
}

$('s-restore').addEventListener('change', async e => {
  const file = takePickedFile(e.target);
  if (!file) return;
  let backup;
  try {
    backup = await readBackup(file);
  } catch (err) {
    if (!(err instanceof BackupError)) console.error(err);
    toast(err instanceof BackupError ? err.message : 'Не удалось прочитать файл бэкапа.');
    return;
  }
  const [periods, purchases, photos, finds] = await Promise.all([db.periods.count(), db.purchases.count(), db.photos.count(), db.finds.count()]);
  const row = (label, inFile, now) => textRow(label, `в копии ${inFile}, сейчас ${now}`);
  const { tables } = backup;
  restore.backup = backup;
  $('rs-sum').innerHTML =
    textRow('Копия от', `${dFull(backup.exportedAt)}, ${esc(backup.exportedAt.slice(11, 16))}`) +
    row('Периоды', tables.periods.length, periods) +
    row('Закупки', tables.purchases.length, purchases) +
    row('Фото', tables.photos.length, photos) +
    row('База товаров', tables.finds.length, finds);
  $('rs-backup').hidden = !purchases && !finds;
  $('rs-backup').textContent = 'Сначала сохранить текущие данные';
  resetRestoreConfirm();
  drill(() => show('restore'));
});

$('rs-backup').onclick = e => runBackup(e.currentTarget, async () => { $('rs-backup').textContent = 'Текущие данные сохранены ✓'; });

$('rs-do').onclick = async () => {
  if (restore.saving) return;
  const arm = () => {
    restore.armedAt = Date.now();
    $('rs-do').textContent = 'Нажмите ещё раз: данные будут заменены';
    $('rs-do').className = 'btn warnb full';
  };
  if (!pressedTwice(restore.armedAt, arm)) return;
  restore.saving = true;
  $('rs-do').disabled = true;
  try {
    await restoreAll(restore.backup.tables, restore.backup.exportedAt);
  } catch (err) {
    console.error(err);
    resetRestoreConfirm();
    toast('Восстановить не удалось. Текущие данные не изменились.');
    return;
  } finally {
    restore.saving = false;
    $('rs-do').disabled = false;
  }
  restore.backup = null;
  await showHome();
  toast('Данные восстановлены из копии');
};

/* Закрытые периоды: записи уходят из приложения, справочное остаётся (по просьбе пользователя).
   Архивный файл — по желанию: из него записи можно вернуть, а без него удаление не отменить. */

const formatSize = bytes => (bytes < 1048576 ? `${Math.max(Math.round(bytes / 1024), 1)} КБ` : `${(bytes / 1048576).toFixed(1).replace('.', ',')} МБ`);

// building — архив собирается; removing — записи удаляются. Пока идёт одно, второе недоступно:
// удаление посреди сборки дало бы неполный архив, который выглядел бы сохранённым.
const archive = { built: null, saved: false, building: false, removing: false, unpack: null };

async function openArchive() {
  const { periods, kept, purchases, photos, size } = await closedPeriodsData();
  archive.built = null;
  archive.saved = false;
  archive.building = false;
  archive.removing = false;
  $('ar-sum').innerHTML = textRow('Периоды', periods.length ? esc(periods.map(p => p.number).join(', ')) : 'нет') +
    textRow('Закупки', purchases.length) + textRow('Фото', photos.length ? `${photos.length} фото · ${formatSize(size)}` : 'нет');
  const notes = [];
  if (!periods.length && !kept.length) notes.push('<div class="note warn"><span>Закрытых периодов пока нет. Удалить можно только закрытый период.</span></div>');
  if (kept.length) notes.push(`<div class="note warn"><span>Остаются в приложении: ${esc(kept.map(p => p.number).join(', '))}. В них есть непогашенный долг или погашение, связанное с открытым периодом.</span></div>`);
  $('ar-note').innerHTML = notes.join('');
  ['ar-make-hint', 'ar-make', 'ar-remove'].forEach(id => { $(id).hidden = !periods.length; });
  $('ar-make').disabled = false;
  $('ar-make').textContent = 'Сначала сохранить архив';
  armRemovePeriods();
  show('archive', openArchive);
}

$('s-archive').onclick = () => drill(openArchive);

// Второе нажатие удаляет. С сохранённым архивом удаляются ровно те периоды, что в файле.
function armRemovePeriods() {
  const button = $('ar-remove');
  button.disabled = false;
  button.className = 'btn danger full';
  const confirmLabel = archive.saved ? 'Нажмите ещё раз: архив сохранён, удалить' : 'Нажмите ещё раз: удалить без архива';
  confirmTwice(button, 'Удалить записи', confirmLabel, async () => {
    if (archive.building) return;
    archive.removing = true;
    $('ar-make').disabled = true;
    let target = archive.saved ? archive.built : null;
    if (!target) {
      const { periods } = await archivablePeriods();
      target = { periodIds: periods.map(p => p.id), label: periods.map(p => p.number).join(', ') };
    }
    if (!target.periodIds.length) {
      archive.removing = false;
      await goBack();
      return;
    }
    try {
      await removeClosedPeriods(target.periodIds, { label: target.label, archived: archive.saved });
    } catch (err) {
      console.error(err);
      toast('Удалить не удалось. Записи не изменились.');
      archive.removing = false;
      $('ar-make').disabled = archive.saved;
      armRemovePeriods();
      return;
    }
    archive.removing = false;
    archive.built = null;
    archive.saved = false;
    await goBack();
    toast(`Удалены записи: ${target.label}. Поставщики, база и подсказки остались.`, 5000);
  });
}

$('ar-make').onclick = async () => {
  const button = $('ar-make');
  if (archive.removing || archive.building) return;
  const view = currentView;
  archive.building = true;
  button.disabled = true;
  // Взведённое «Удалить записи» снимается: после архива подтверждать заново, уже с другой подписью.
  $('ar-remove').disabled = true;
  $('ar-remove').textContent = 'Удалить записи';
  $('ar-remove').className = 'btn danger full';
  try {
    const built = archive.built || await buildArchive((i, n) => { button.textContent = `Сжатие фото ${i} из ${n}`; });
    archive.built = built;
    button.textContent = 'Проверка архива…';
    const check = await readArchive(built.file);
    if (check.tables.periods.length !== built.periodIds.length) throw new Error('Архив не совпал с данными');
    button.textContent = 'Сохраните файл';
    if (!(await deliverFile(built.file, { view }))) {
      button.textContent = 'Сохранить архив';
      button.disabled = false;
      return;
    }
  } catch (err) {
    console.error(err);
    toast('Архив не создался. Записи не изменились.');
    button.textContent = 'Сначала сохранить архив';
    button.disabled = false;
    return;
  } finally {
    archive.building = false;
    armRemovePeriods();
  }
  archive.saved = true;
  const { before, after } = archive.built;
  $('ar-note').insertAdjacentHTML('beforeend', `<div class="note info"><span>Архив создан${before ? `: фото ${formatSize(before)} → ${formatSize(after)}` : ''}. Убедитесь, что файл сохранён в «Файлах», и удаляйте записи.</span></div>`);
  button.textContent = 'Архив сохранён ✓';
  armRemovePeriods();
};

$('s-unarchive').addEventListener('change', async e => {
  const file = takePickedFile(e.target);
  if (!file) return;
  try {
    archive.unpack = await readArchive(file);
  } catch (err) {
    if (!(err instanceof BackupError)) console.error(err);
    toast(err instanceof BackupError ? err.message : 'Не удалось прочитать архив.');
    return;
  }
  const { tables, exportedAt } = archive.unpack;
  $('ua-sum').innerHTML = textRow('Архив от', esc(dFull(exportedAt))) +
    textRow('Периоды', esc(tables.periods.map(p => p.number).join(', '))) +
    textRow('Закупки', tables.purchases.length) + textRow('Фото', tables.photos.length);
  const overlaps = await countNumberOverlaps(tables.purchases);
  $('ua-note').innerHTML = overlaps
    ? `<div class="note warn"><span>Совпадают номера: ${overlaps} ${plural(overlaps, 'закупка', 'закупки', 'закупок')}. Архивные сохранят свои номера с чеков, отличить их можно по дате и периоду. Новые номера пойдут дальше.</span></div>`
    : '';
  $('ua-do').disabled = false;
  drill(() => show('unarchive'));
});

$('ua-do').onclick = async () => {
  const button = $('ua-do');
  if (button.disabled) return;
  button.disabled = true;
  const { tables } = archive.unpack;
  try {
    await mergeArchive(archive.unpack, tables.periods.map(p => p.number).join(', '));
  } catch (err) {
    if (!(err instanceof BackupError)) console.error(err);
    toast(err instanceof BackupError ? err.message : 'Архив не загрузился. Текущие записи не изменились.');
    button.disabled = false;
    return;
  }
  archive.unpack = null;
  await goBack();
  toast('Архив загружен');
};

/* Удаление всех записей: чистый старт после пробы */

let wiping = false;

async function openWipe() {
  const [periods, purchases, photos, debts, open] = await Promise.all([db.periods.count(), db.purchases.count(), db.photos.count(), getDebts(), getOpenPeriod()]);
  const { balance } = await periodSummary(open);
  const debt = sumLeft(debts);
  $('w-sum').innerHTML = sumRow('Периоды', periods) + sumRow('Закупки', purchases) + sumRow('Фото', photos) +
    (open ? sumRow(balance < 0 ? 'Перерасход открытого периода' : 'Остаток на руках', som(Math.abs(balance))) : '') +
    (debt ? sumRow('Долг поставщикам', som(debt)) : '');
  // Остаток и долг не хранятся, а считаются из записей: после удаления их в приложении не будет.
  $('w-note').innerHTML = (open && balance) || debt
    ? '<div class="note warn"><span>Остаток аванса и долг поставщикам считаются из записей и тоже пропадут из приложения. Сверьте их с бухгалтерией до удаления.</span></div>'
    : '';
  $('w-backup').textContent = 'Сначала сохранить копию';
  $('w-word').value = '';
  $('w-do').disabled = true;
  show('wipe');
}

$('s-wipe').onclick = () => drill(openWipe);
$('w-backup').onclick = e => runBackup(e.currentTarget, async () => { $('w-backup').textContent = 'Копия сохранена ✓'; });
$('w-word').addEventListener('input', e => {
  $('w-do').disabled = e.target.value.trim().toUpperCase() !== 'УДАЛИТЬ';
});

$('w-do').onclick = async () => {
  if (wiping) return;
  wiping = true;
  $('w-do').disabled = true;
  try {
    await wipeRecords();
  } catch (err) {
    console.error(err);
    toast('Удалить не удалось. Записи не изменились.');
    return;
  } finally {
    wiping = false;
  }
  form.lastSaved = null;
  base.last = null;
  await showHome();
  toast('Записи удалены. Поставщики, база и подсказки остались.', 5000);
};

$('s-name').onchange = e => setSetting('userName', e.target.value.trim());
$('s-org').onchange = async e => {
  const org = e.target.value.trim();
  if (org) await setSetting('org', org);
  else e.target.value = await getSetting('org');
};

function dictError(err) {
  if (err instanceof NameTakenError) return 'Такое название уже есть.';
  console.error(err);
  return 'Не сохранилось. Попробуйте ещё раз.';
}

$('s-addbaz').onclick = async () => {
  const name = $('s-newbaz').value.trim();
  if (!name) return;
  try {
    await addBazaar(name);
  } catch (err) {
    toast(dictError(err));
    return;
  }
  $('s-newbaz').value = '';
  await showMore();
  toast('Базар добавлен');
};

async function openDict(kind, id) {
  const supplier = kind === 'supplier';
  const record = await (supplier ? db.suppliers : db.bazaars).get(id);
  dict.kind = kind;
  dict.record = record;
  $('d-title').textContent = supplier ? 'Поставщик' : 'Базар';
  $('d-sup-fields').hidden = !supplier;
  $('d-name').enterKeyHint = supplier ? 'next' : 'done';
  $('d-name').value = record.name;
  $('d-place').value = record.place || '';
  $('d-phone').value = record.phone || '';
  $('d-comment').value = record.comment || '';
  $('d-hide').checked = supplier ? record.archived : !record.active;
  show('dict', () => openDict(kind, id));
}

// Enter в названии: у поставщика — к базару, у базара полей дальше нет, клавиатура убирается.
$('d-name').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if ($('d-sup-fields').hidden) $('d-name').blur();
  else $('d-place').focus();
});

$('s-baz').addEventListener('click', e => {
  const b = e.target.closest('[data-dict]');
  if (b) drill(() => openDict(b.dataset.dict, Number(b.dataset.id)));
});

async function submitDict() {
  if (dict.saving) return;
  const name = $('d-name').value.trim();
  if (!name) { toast('Укажите название.'); $('d-name').focus(); return; }
  const hide = $('d-hide').checked;
  dict.saving = true;
  try {
    if (dict.kind === 'supplier') {
      await saveSupplier(dict.record.id, {
        name,
        place: $('d-place').value.trim(),
        phone: $('d-phone').value.trim(),
        comment: $('d-comment').value.trim(),
        archived: hide,
      });
    } else {
      await saveBazaar(dict.record.id, { name, active: !hide });
    }
  } catch (err) {
    toast(dictError(err));
    return;
  } finally {
    dict.saving = false;
  }
  await goBack();
  toast('Сохранено');
}

$('d-save').onclick = submitDict;

/* Выдача аванса и возврат денег: одна форма, деньги идут в разные стороны */

const advForm = { mode: 'advance', balance: 0, range: null, saving: false };

async function openAdvance(mode) {
  const ret = mode === 'return';
  const today = todayIso();
  advForm.mode = mode;
  if (ret) {
    const period = await getOpenPeriod();
    advForm.balance = (await periodSummary(period)).balance;
    if (!period || advForm.balance <= 0) {
      toast(advForm.balance < 0 ? 'Сейчас перерасход: возвращать нечего.' : 'На руках ничего не осталось: возвращать нечего.');
      return;
    }
    advForm.range = [period.opened < today ? period.opened : today, today];
  }
  $('a-title').textContent = ret ? 'Возврат денег' : 'Выдача аванса';
  $('a-by-label').textContent = ret ? 'Кому вернул' : 'Кто выдал';
  $('a-comment-field').hidden = !ret;
  $('a-save').textContent = ret ? 'Сохранить возврат' : 'Добавить выдачу';
  $('a-note').innerHTML = ret ? `<div class="note info"><span>На руках <b class="tnum">${money(advForm.balance)} сом</b>. Вернуть можно не больше.</span></div>` : '';
  $('a-amount').value = '';
  $('a-by').value = 'Бухгалтерия';
  $('a-comment').value = '';
  [$('a-date').min, $('a-date').max] = ret ? advForm.range : ['', ''];
  $('a-date').value = today;
  chips($('a-method'), 'method', Object.entries(ret ? MONEY_METHOD : ADV_METHOD), 'cash');
  show('adv', () => openAdvance(mode));
}

async function submitAdvance() {
  if (advForm.saving) return;
  const ret = advForm.mode === 'return';
  const amount = parseMoney($('a-amount').value);
  const date = $('a-date').value || todayIso();
  if (!amount) { toast(ret ? 'Введите сумму возврата.' : 'Введите сумму аванса.'); $('a-amount').focus(); return; }
  if (ret && amount > advForm.balance) { toast(`Вернуть можно не больше ${money(advForm.balance)} сом.`); $('a-amount').focus(); return; }
  if (ret && (date < advForm.range[0] || date > advForm.range[1])) {
    toast(`Дата должна быть от ${dFull(advForm.range[0])} до ${dFull(advForm.range[1])}.`);
    $('a-date').focus();
    return;
  }

  advForm.saving = true;
  $('a-save').disabled = true;
  try {
    const who = $('a-by').value.trim() || '—';
    if (ret) await addReturn({ amount, method: radioVal('method'), to: who, dt: date + nowLocal().slice(10), comment: $('a-comment').value.trim() });
    else await addAdvance({ amount, method: radioVal('method'), by: who, date });
  } catch (err) {
    if (err instanceof LimitError) toast(`Вернуть можно не больше ${money(err.limit)} сом.`);
    else {
      console.error(err);
      toast(ret ? 'Возврат не сохранился. Попробуйте ещё раз.' : 'Выдача не сохранилась. Попробуйте ещё раз.');
    }
    return;
  } finally {
    advForm.saving = false;
    $('a-save').disabled = false;
  }

  await goBack();
  toast(ret ? `Возврат ${money(amount)} сом сохранён` : `Выдача ${money(amount)} сом добавлена`);
}

$('a-save').onclick = submitAdvance;

/* Запуск */

// Отладчик к телефону не подключить, поэтому на Android причина видна прямо на экране.
function errorDetails(reason) {
  const { name, message, stack } = Object(reason);
  const place = /(?:app|db|reports)\.js:\d+/.exec(stack || '');
  return [name, message || String(reason), place && place[0]].filter(Boolean).join(' · ').slice(0, 200);
}

window.addEventListener('unhandledrejection', e => {
  console.error(e.reason);
  if (ANDROID) toast(`Ошибка приложения: ${errorDetails(e.reason)}. Закройте его и откройте снова.`, 20000);
  else toast('Ошибка приложения. Закройте его и откройте снова.');
});

async function start() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(console.error);
  watchUpdates().catch(console.error);
  try {
    await db.open();
    await showHome();
  } catch (err) {
    console.error(err);
    $('h-notes').innerHTML = '<div class="note bad"><span>Не удалось открыть хранилище на этом устройстве. Данные недоступны.</span></div>';
    show('home');
  }
}

start();
