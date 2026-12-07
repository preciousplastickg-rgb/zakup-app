'use strict';
// Данные приложения: схема Dexie, запись операций, деньги и даты. Интерфейса здесь нет.

const db = new Dexie('zakup');

// Нумерация обнуляется в январе, поэтому номер уникален только в пределах года: &[year+no].
db.version(1).stores({
  periods: '++id, number, status',
  advances: '++id, periodId, date',
  purchases: '++id, &[year+no], periodId, dt, supplierId, purposeId, status',
  photos: '++id, purchaseId',
  suppliers: '++id, &name',
  purposes: '++id, &name',
  counters: '&key',
  auditLog: '++id, entity, entityId, at',
  settings: '&key',
});

const BAZAARS = ['Дордой', 'Ош базар', 'Аламедин', 'Орто-Сай', 'Мадина', 'АЮ Гранд'];

const seedBazaars = tx => tx.table('bazaars').bulkAdd(BAZAARS.map(name => ({ name, active: true })));

// До версии 2 закупка была только товаром и без наименования: оно бралось из комментария.
function migratePurchaseV2(purchase) {
  purchase.type = 'goods';
  purchase.goodsName = purchase.comment || '';
}

// Версия 2: тип закупки (товар или услуга), наименование и справочник базаров. Назначения убраны из приложения,
// но таблица и purposeId остаются: на них ссылаются старые записи журнала.
db.version(2).stores({ bazaars: '++id, &name' }).upgrade(async tx => {
  await seedBazaars(tx);
  await tx.table('purchases').toCollection().modify(migratePurchaseV2);
});

// Версия 3: номер уникален внутри периода, а не во всём году. Закупка из архива сохраняет номер,
// написанный на чеке, даже если такой уже выдан заново, например после удаления всех записей.
db.version(3).stores({ purchases: '++id, &[periodId+year+no], periodId, dt, supplierId, purposeId, status' });

// Возврат, который до версии 4 хранился в периоде: день закрытия, у переоткрытого периода — сегодня.
const closingReturn = p => ({
  periodId: p.id, dt: `${p.closed || nowLocal().slice(0, 10)}T23:59`, amount: p.ret, method: 'cash', to: 'Бухгалтерия', comment: 'При закрытии периода',
});

// Версия 4: долги поставщикам и возвраты денег. Возврат стал отдельной записью, а не полем периода:
// часть денег можно вернуть в любой день, а не только при закрытии.
db.version(4).stores({
  returns: '++id, periodId, dt',
  repayments: '++id, purchaseId, periodId, dt',
}).upgrade(async tx => {
  const periods = await tx.table('periods').toArray();
  await tx.table('returns').bulkAdd(periods.filter(p => p.ret > 0).map(closingReturn));
  await tx.table('periods').toCollection().modify(p => { delete p.ret; });
});

// То же для копий и архивов старых версий: они приходят обычными массивами.
function migrateTablesV4(tables) {
  tables.returns = tables.periods.filter(p => p.ret > 0).map((p, i) => ({ id: i + 1, ...closingReturn(p) }));
  tables.periods.forEach(p => { delete p.ret; });
  tables.repayments = [];
}

// Версия 5: индекс по оплате, чтобы долги находились без перебора всех закупок. Данные не меняются,
// поэтому upgrade не нужен: индекс по уже записанным закупкам IndexedDB строит сама.
db.version(5).stores({ purchases: '++id, &[periodId+year+no], periodId, dt, supplierId, purposeId, status, payment' });

// Версия 6: база товаров, увиденных на базаре: что, у какой точки и почём. Это справка, а не учёт:
// в остаток, отчёты и архив она не входит. Точка — запись в общем списке поставщиков.
db.version(6).stores({ finds: '++id, supplierId, at', findPhotos: '++id, findId' });

// Версия 7: снимки поставщика, которые остаются у него, когда их закупка уходит из приложения
// (удаление закрытых периодов, архив, удаление всех записей). Пока закупка в приложении, снимок лежит в photos.
db.version(7).stores({ supplierPhotos: '++id, supplierId' });

db.on('populate', tx => {
  seedBazaars(tx);
  tx.table('settings').add({ key: 'org', value: 'Азия Сталь' });
});

/* Деньги: целые тыйыны. Float не участвует ни при разборе, ни при выводе. */

// '1 250,50' → 125050. null, если строка не является суммой.
function parseMoney(text) {
  const m = /^(\d{1,10})(?:[.,](\d{0,2}))?$/.exec(String(text).replace(/\s/g, ''));
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}

// 125050 → '1 250,50' (неразрывный пробел), 125000 → '1 250'.
function money(tyiyn) {
  const abs = Math.abs(tyiyn);
  const frac = abs % 100;
  const whole = String((abs - frac) / 100).replace(/\B(?=(\d{3})+$)/g, ' ');
  return (tyiyn < 0 ? '−' : '') + whole + (frac ? ',' + String(frac).padStart(2, '0') : '');
}

// Количество: до 3 знаков после запятой. null, если строка не является числом.
function parseQty(text) {
  const m = /^(\d{1,6})(?:[.,](\d{0,3}))?$/.exec(String(text).replace(/\s/g, ''));
  return m ? Number(`${m[1]}.${m[2] || '0'}`) : null;
}

// Считается через целые тысячные: в float 1.005 * 100 = 100.49999…, и тыйын терялся бы.
const itemSum = (qty, price) => Math.round(Math.round(qty * 1000) * price / 1000);

/* Даты: только локальное время устройства. toISOString() дал бы UTC и сдвинул день и год. */

function nowLocal() {
  const d = new Date();
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

const purchaseCounterKey = year => `purchase-${year}`;

class NameTakenError extends Error {}
class PeriodOpenError extends Error {}
class BackupError extends Error {}
// Сумма больше допустимой: limit — сколько можно.
class LimitError extends Error {
  constructor(limit) {
    super('Сумма больше допустимой');
    this.limit = limit;
  }
}
class HasRepaymentsError extends Error {}

const BACKUP_MAX_DAYS = 7;
const BACKUP_MAX_PURCHASES = 20;

/* Чтение */

const getOpenPeriod = () => db.periods.where('status').equals('open').first();

// Новые периоды первыми: по дате открытия, а не по id — архив возвращает старые периоды с новыми id.
// В один день открытый период новее закрытого.
const byRecent = (a, b) => (b.opened || '').localeCompare(a.opened || '') || (b.closed || '9999').localeCompare(a.closed || '9999') || b.id - a.id;

// Открытый период, а если его нет — последний закрытый: главная показывает его итог.
async function getCurrentPeriod() {
  const open = await getOpenPeriod();
  return open || (await db.periods.toArray()).sort(byRecent)[0];
}

// Что куплено: позиции точнее наименования из формы, поэтому в списке и отчётах они важнее.
const purchaseTitle = p => (p.items.length ? p.items.map(i => i.name).join(', ') : p.goodsName);

// Действующие закупки, новые первыми: из них строятся подсказки и значения по умолчанию.
// Сторно обычно означает ошибку, поэтому оно сюда не входит.
// Фильтр после чтения, а не в запросе: Dexie с filter() идёт курсором по одной записи, это втрое медленнее.
const getRecentPurchases = async () => (await db.purchases.toCollection().reverse().toArray()).filter(p => p.status === 'active');

// Подсказки помнят и закупки, которых в приложении уже нет: от каждой в базе осталась запись с src
// (по строке на позицию). Из них собирается прежняя закупка: наименование, позиции с ценой, поставщик,
// базар, документ и оплата. У записей, оставшихся до версии 7, нет типа, документа и оплаты: это товар, остальное не известно.
async function getHintHistory() {
  const [purchases, finds] = await Promise.all([getRecentPurchases(), db.finds.toArray()]);
  const past = new Map();
  for (const f of finds) {
    if (!f.src) continue;
    if (!past.has(f.src)) {
      past.set(f.src, {
        supplierId: f.supplierId, type: f.type || 'goods', goodsName: f.goodsName || f.name, place: f.place,
        docType: f.doc, payment: f.pay, dt: f.at, items: [],
      });
    }
    if (f.price) past.get(f.src).items.push({ name: f.name, price: f.price, unit: f.unit || 'шт' });
  }
  return [...purchases, ...past.values()].sort((a, b) => b.dt.localeCompare(a.dt));
}

async function getSetting(key) {
  const row = await db.settings.get(key);
  return row ? row.value : undefined;
}

// Сколько дней и закупок с прошлой копии; null, пока закупок нет. Настройки показывают это всегда, главная — когда пора.
// Дни календарные, а не по 24 часа: копия вчера в 20:00 утром — «вчера», а не «сегодня». Date.UTC — без сдвига на перевод часов.
const calendarDay = iso => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
async function backupAge() {
  const [first, lastAt] = await Promise.all([db.purchases.orderBy('dt').first(), getSetting('lastBackupAt')]);
  if (!first) return null;
  const days = Math.round((calendarDay(nowLocal()) - calendarDay(lastAt || first.dt)) / 864e5);
  const count = await (lastAt ? db.purchases.where('dt').above(lastAt).count() : db.purchases.count());
  return { days, count, never: !lastAt, due: days > BACKUP_MAX_DAYS || count > BACKUP_MAX_PURCHASES };
}

// Напоминание о бэкапе: больше 7 дней или больше 20 закупок с прошлого раза. null, если пока рано.
async function backupReminder() {
  const age = await backupAge();
  return age && age.due ? age : null;
}

// Номер, который получит следующая закупка. Только для показа: выдаётся он в savePurchase.
async function peekPurchaseNo() {
  const row = await db.counters.get(purchaseCounterKey(Number(nowLocal().slice(0, 4))));
  return (row ? row.value : 0) + 1;
}

const sumAmounts = list => list.reduce((sum, x) => sum + x.amount, 0);

// Взятое в долг не тратит аванс: из него уходит только оплаченное сразу, остальное — позже, погашениями.
const debtOf = p => (p.status === 'active' && p.payment === 'debt' ? p.amount - p.paidNow : 0);
const sumDebts = list => list.reduce((sum, p) => sum + debtOf(p), 0);

// Остаток нигде не хранится и считается здесь:
// Σ выдач − (Σ активных закупок − их часть в долг + Σ погашений долга) − Σ возвратов.
// Вызывающая транзакция должна включать periods, advances, purchases, returns и repayments.
async function periodSummary(period) {
  const of = table => (period ? table.where('periodId').equals(period.id).toArray() : []);
  const [advances, purchases, returns, repayments] = await Promise.all([db.advances, db.purchases, db.returns, db.repayments].map(of));
  const active = purchases.filter(p => p.status === 'active');
  const issued = sumAmounts(advances);
  const bought = sumAmounts(active);
  const onDebt = sumDebts(active);
  const repaid = sumAmounts(repayments);
  const spent = bought - onDebt + repaid;
  const returned = sumAmounts(returns);
  return {
    advances,
    purchases,
    returns,
    repayments,
    issued,
    bought,
    onDebt,
    repaid,
    spent,
    returned,
    noDoc: sumAmounts(active.filter(p => p.docType === 'none')),
    count: active.length,
    balance: issued - spent - returned,
  };
}

const repaidFor = async purchaseId => sumAmounts(await db.repayments.where('purchaseId').equals(purchaseId).toArray());

// Непогашенные долги по всем периодам: закупки с погашениями и остатком долга left.
// until — день: долг на конец этого дня, без более поздних закупок и погашений.
async function getDebts(until = null) {
  const inTime = x => !until || x.dt.slice(0, 10) <= until;
  const purchases = await db.purchases.where('payment').equals('debt').filter(p => debtOf(p) > 0 && inTime(p)).toArray();
  const repayments = await db.repayments.where('purchaseId').anyOf(purchases.map(p => p.id)).filter(inTime).toArray();
  return purchases
    .map(p => {
      const own = repayments.filter(r => r.purchaseId === p.id);
      return { ...p, repayments: own, repaid: sumAmounts(own), left: debtOf(p) - sumAmounts(own) };
    })
    .filter(p => p.left > 0)
    .sort((a, b) => a.dt.localeCompare(b.dt));
}

const sumLeft = debts => debts.reduce((sum, d) => sum + d.left, 0);

/* Запись. Эти функции вызываются только внутри транзакции. */

async function nextCounter(key) {
  const row = await db.counters.get(key);
  const value = (row ? row.value : 0) + 1;
  await db.counters.put({ key, value });
  return value;
}

// Одновременно открыт один период. Новый создаётся при первой операции после закрытия прошлого.
async function ensureOpenPeriod(date) {
  const open = await getOpenPeriod();
  if (open) return open;
  const year = date.slice(0, 4);
  const seq = await nextCounter(`period-${year}`);
  const period = {
    number: `П-${year}-${String(seq).padStart(2, '0')}`,
    status: 'open',
    opened: date,
    closed: null,
    revision: 0,
  };
  period.id = await db.periods.add(period);
  return period;
}

async function findOrCreateSupplier(name, place, phone) {
  const known = await db.suppliers.where('name').equalsIgnoreCase(name).first();
  if (!known) return db.suppliers.add({ name, place, phone, comment: '', archived: false });
  const changes = {};
  if (place && !known.place) changes.place = place;
  if (phone) changes.phone = phone;
  await applyChanges(db.suppliers, 'supplier', known, changes);
  return known.id;
}

async function assertNameFree(table, name, id) {
  const twin = await table.where('name').equalsIgnoreCase(name).first();
  if (twin && twin.id !== id) throw new NameTakenError();
}

// Записывает только реально изменённые поля и каждое из них — в журнал.
async function applyChanges(table, entity, record, changes) {
  const diff = {};
  for (const [field, after] of Object.entries(changes)) {
    const before = record[field];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    diff[field] = after;
    await db.auditLog.add({ entity, entityId: record.id, field, before, after, at: nowLocal() });
  }
  if (Object.keys(diff).length) await table.update(record.id, diff);
}

// Закрытый период и сторнированная закупка не редактируются.
async function getEditablePurchase(id) {
  const purchase = await db.purchases.get(id);
  const period = await db.periods.get(purchase.periodId);
  if (purchase.status !== 'active' || period.status !== 'open') throw new Error('Закупка не редактируется');
  return purchase;
}

/* Операции */

function addAdvance({ amount, method, by, date }) {
  return db.transaction('rw', db.advances, db.periods, db.counters, async () => {
    const period = await ensureOpenPeriod(date);
    await db.advances.add({ periodId: period.id, date, amount, method, by, comment: '' });
  });
}

// Фото сжимается до вызова: внутри транзакции нельзя ждать ничего, кроме самой базы.
// photos: [{ kind: 'receipt' | 'goods' | 'supplier', blob }].
function savePurchase({ type, goodsName, amount, paidNow, supplierName, phone, place, docType, payment, comment }, photos) {
  const dt = nowLocal();
  const year = Number(dt.slice(0, 4));
  return db.transaction('rw', db.purchases, db.counters, db.photos, db.suppliers, db.periods, db.auditLog, async () => {
    const period = await ensureOpenPeriod(dt.slice(0, 10));
    const supplierId = await findOrCreateSupplier(supplierName, place, phone);
    const no = await nextCounter(purchaseCounterKey(year));
    const id = await db.purchases.add({
      year, no, periodId: period.id, dt, type, goodsName, supplierId, place, amount,
      payment, paidNow, docType, comment, items: [], status: 'active', stornoReason: null,
    });
    await db.photos.bulkAdd(photos.map(photo => ({ ...photo, purchaseId: id })));
    return { id, no, periodId: period.id };
  });
}

// Погашенное уже отдано поставщику: долг закупки не может стать меньше него.
async function assertDebtCovers(purchase, changes) {
  const repaid = await repaidFor(purchase.id);
  if (repaid && debtOf({ ...purchase, ...changes }) < repaid) throw new LimitError(repaid);
}

// date — только день, время покупки остаётся прежним.
function updatePurchase(id, { type, goodsName, date, amount, paidNow, supplierName, phone, place, docType, payment, comment }) {
  return db.transaction('rw', [db.purchases, db.periods, db.suppliers, db.repayments, db.auditLog], async () => {
    const purchase = await getEditablePurchase(id);
    const supplierId = await findOrCreateSupplier(supplierName, place, phone);
    const changes = { type, goodsName, dt: date + purchase.dt.slice(10), supplierId, place, docType, payment, comment };
    // У старых закупок поля нет: без долга оно не нужно и не должно засорять журнал.
    if (payment === 'debt' || purchase.payment === 'debt') changes.paidNow = payment === 'debt' ? paidNow : 0;
    // Сумма закупки с позициями считается только по ним.
    if (!purchase.items.length) changes.amount = amount;
    await assertDebtCovers(purchase, changes);
    await applyChanges(db.purchases, 'purchase', purchase, changes);
  });
}

// Пустой список убирает позиции, сумма закупки при этом остаётся прежней.
// У закупки в долг новая сумма меняет долг, а оплаченное сразу остаётся прежним.
function savePurchaseItems(id, items) {
  return db.transaction('rw', db.purchases, db.periods, db.repayments, db.auditLog, async () => {
    const purchase = await getEditablePurchase(id);
    const changes = { items };
    if (items.length) changes.amount = items.reduce((sum, item) => sum + item.sum, 0);
    await assertDebtCovers(purchase, changes);
    await applyChanges(db.purchases, 'purchase', purchase, changes);
  });
}

// Деньги за закупку уже отданы поставщику: сначала удаляются погашения.
async function assertNoRepayments(purchaseId) {
  if (await db.repayments.where('purchaseId').equals(purchaseId).count()) throw new HasRepaymentsError();
}

function stornoPurchase(id, reason) {
  return db.transaction('rw', db.purchases, db.periods, db.repayments, db.auditLog, async () => {
    const purchase = await getEditablePurchase(id);
    await assertNoRepayments(id);
    await applyChanges(db.purchases, 'purchase', purchase, { status: 'storno', stornoReason: reason });
  });
}

function saveSupplier(id, changes) {
  return db.transaction('rw', db.suppliers, db.auditLog, async () => {
    await assertNameFree(db.suppliers, changes.name, id);
    await applyChanges(db.suppliers, 'supplier', await db.suppliers.get(id), changes);
  });
}

function addBazaar(name) {
  return db.transaction('rw', db.bazaars, db.auditLog, async () => {
    await assertNameFree(db.bazaars, name);
    const id = await db.bazaars.add({ name, active: true });
    await db.auditLog.add({ entity: 'bazaar', entityId: id, field: 'name', before: null, after: name, at: nowLocal() });
  });
}

// В закупках базар хранится названием, поэтому переименование не меняет уже сданные отчёты.
function saveBazaar(id, changes) {
  return db.transaction('rw', db.bazaars, db.auditLog, async () => {
    await assertNameFree(db.bazaars, changes.name, id);
    await applyChanges(db.bazaars, 'bazaar', await db.bazaars.get(id), changes);
  });
}

// Снимки поставщика, новые первыми: в его закупках и оставшиеся от закупок, которых в приложении уже нет.
// { blob, at, purchase } — purchase есть только у снимка из закупки в приложении.
async function getSupplierPhotos(supplierId) {
  const purchases = await db.purchases.where('supplierId').equals(supplierId).toArray();
  const byId = new Map(purchases.map(p => [p.id, p]));
  const [photos, kept] = await Promise.all([
    db.photos.where('purchaseId').anyOf([...byId.keys()]).filter(p => p.kind === 'supplier').toArray(),
    db.supplierPhotos.where('supplierId').equals(supplierId).toArray(),
  ]);
  const shots = [
    ...photos.map(({ id, blob, purchaseId }) => ({ id, blob, at: byId.get(purchaseId).dt, purchase: byId.get(purchaseId) })),
    ...kept.map(({ id, blob, at }) => ({ id, blob, at })),
  ];
  return shots.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
}

// Фото сжимаются до вызова: внутри транзакции нельзя ждать ничего, кроме самой базы.

function addPhotos(purchaseId, kind, blobs) {
  return db.transaction('rw', db.purchases, db.periods, db.photos, db.auditLog, async () => {
    await getEditablePurchase(purchaseId);
    await db.photos.bulkAdd(blobs.map(blob => ({ purchaseId, kind, blob })));
    await db.auditLog.add({ entity: 'purchase', entityId: purchaseId, field: 'photoAdded', before: null, after: blobs.length, at: nowLocal() });
  });
}

function deletePhoto(id) {
  return db.transaction('rw', db.purchases, db.periods, db.photos, db.auditLog, async () => {
    const photo = await db.photos.get(id);
    await getEditablePurchase(photo.purchaseId);
    await db.photos.delete(id);
    await db.auditLog.add({ entity: 'purchase', entityId: photo.purchaseId, field: 'photoDeleted', before: 1, after: null, at: nowLocal() });
  });
}

// Удаление ошибочной записи. Номер не освобождается: он мог уже попасть на бумажный чек.
function deletePurchase(id) {
  return db.transaction('rw', [db.purchases, db.periods, db.photos, db.repayments, db.auditLog], async () => {
    const purchase = await db.purchases.get(id);
    const period = await db.periods.get(purchase.periodId);
    if (period.status !== 'open') throw new Error('Период закрыт');
    await assertNoRepayments(id);
    await db.photos.where('purchaseId').equals(id).delete();
    await db.purchases.delete(id);
    const label = `№${String(purchase.no).padStart(3, '0')} ${purchaseTitle(purchase)}, ${money(purchase.amount)} сом`;
    await db.auditLog.add({ entity: 'purchase', entityId: id, field: 'deleted', before: label, after: null, at: nowLocal() });
  });
}

async function deleteOpenRecord(table, entity, id, label) {
  const record = await table.get(id);
  const period = await db.periods.get(record.periodId);
  if (period.status !== 'open') throw new Error('Период закрыт');
  await table.delete(id);
  await db.auditLog.add({ entity, entityId: id, field: 'deleted', before: label(record), after: null, at: nowLocal() });
}

// Возврат денег бухгалтеру в любой день открытого периода. Вернуть можно не больше, чем на руках.
function addReturn({ amount, method, to, dt, comment }) {
  return db.transaction('rw', [db.periods, db.advances, db.purchases, db.returns, db.repayments], async () => {
    const period = await getOpenPeriod();
    const { balance } = await periodSummary(period);
    if (!period || amount > balance) throw new LimitError(Math.max(balance, 0));
    await db.returns.add({ periodId: period.id, dt, amount, method, to, comment });
  });
}

function deleteReturn(id) {
  return db.transaction('rw', db.returns, db.periods, db.auditLog, () =>
    deleteOpenRecord(db.returns, 'return', id, r => `${money(r.amount)} сом от ${r.dt.slice(0, 10)}`));
}

// Погашение идёт из аванса открытого периода, даже если долг взят в закрытом.
// Сумма раскладывается по закупкам со старой: так обычно и считают с поставщиком.
function repayDebts(purchaseIds, { amount, method, dt, comment }) {
  return db.transaction('rw', [db.purchases, db.repayments, db.periods, db.counters], async () => {
    const debts = [];
    for (const id of purchaseIds) {
      const purchase = await db.purchases.get(id);
      const left = purchase ? debtOf(purchase) - await repaidFor(id) : 0;
      if (left > 0) debts.push({ id, left, dt: purchase.dt });
    }
    const total = sumLeft(debts);
    if (amount > total) throw new LimitError(total);
    const period = await ensureOpenPeriod(dt.slice(0, 10));
    let rest = amount;
    for (const debt of debts.sort((a, b) => a.dt.localeCompare(b.dt))) {
      if (!rest) break;
      const part = Math.min(rest, debt.left);
      await db.repayments.add({ purchaseId: debt.id, periodId: period.id, dt, amount: part, method, comment });
      rest -= part;
    }
  });
}

function deleteRepayment(id) {
  return db.transaction('rw', db.repayments, db.periods, db.auditLog, () =>
    deleteOpenRecord(db.repayments, 'repayment', id, r => `${money(r.amount)} сом от ${r.dt.slice(0, 10)}`));
}

function deleteAdvance(id) {
  return db.transaction('rw', db.advances, db.periods, db.auditLog, async () => {
    const advance = await db.advances.get(id);
    const period = await db.periods.get(advance.periodId);
    if (period.status !== 'open') throw new Error('Период закрыт');
    await db.advances.delete(id);
    await db.auditLog.add({ entity: 'advance', entityId: id, field: 'deleted', before: `${money(advance.amount)} сом от ${advance.date}`, after: null, at: nowLocal() });
  });
}

// Записи журнала о закупках и периодах, которые уходят в архив или возвращаются из него.
function auditOf(purchaseIds, periodIds) {
  const purchases = new Set(purchaseIds);
  const periods = new Set(periodIds);
  return e => (e.entity === 'purchase' && purchases.has(e.entityId)) || (e.entity === 'period' && periods.has(e.entityId));
}

// Закупка в архивном файле узнаётся по году, номеру и времени: id при загрузке меняются.
const purchaseSrc = p => `${p.year}-${p.no}-${p.dt}`;

// Пока закупка в приложении, база показывает её сама. Уходя из приложения, купленный товар или услуга остаётся в базе
// обычной записью: по позиции с ценой за единицу, а без позиций — одной записью с суммой в комментарии.
// type, doc, pay и goodsName нужны подсказкам формы закупки: по ним она помнит то, чего в приложении уже нет.
function boughtFinds(p) {
  const type = p.type || 'goods';
  const common = { supplierId: p.supplierId, place: p.place, at: p.dt, src: purchaseSrc(p), type, goodsName: p.goodsName, doc: p.docType, pay: p.payment };
  const label = `${type === 'service' ? 'Услуга' : 'Куплено'}: №${String(p.no).padStart(3, '0')} от ${p.dt.slice(0, 10).split('-').reverse().join('.')}`;
  if (!p.items.length) return [{ ...common, name: p.goodsName, price: null, unit: '', comment: `${label} на ${money(p.amount)} сом` }];
  return p.items.map(i => ({
    ...common, name: i.name, price: i.price, unit: i.unit, comment: `${label}, ${String(i.qty).replace('.', ',')} ${i.unit} на ${money(i.sum)} сом`,
  }));
}

// Закупки уходят из приложения, а справка о них остаётся: купленное — в базе, снимки — у поставщика.
// Сторно обычно означает ошибку, поэтому в базу оно не идёт, а снимок поставщика остаётся и от него: это всё тот же поставщик.
// Вызывается внутри транзакции с finds, photos и supplierPhotos, до удаления закупок.
async function keepBought(purchases) {
  await db.finds.bulkAdd(purchases.filter(p => p.status === 'active').flatMap(boughtFinds));
  const byId = new Map(purchases.map(p => [p.id, p]));
  const shots = await db.photos.where('purchaseId').anyOf([...byId.keys()]).filter(photo => photo.kind === 'supplier').toArray();
  await db.supplierPhotos.bulkAdd(shots.map(({ blob, purchaseId }) => {
    const p = byId.get(purchaseId);
    return { supplierId: p.supplierId, blob, at: p.dt, src: purchaseSrc(p) };
  }));
}

// Закрытые периоды уходят из приложения: в архивный файл или насовсем. Поставщики, базары, база и подсказки остаются.
// Счётчики не трогаем: номера не должны повториться.
function removeClosedPeriods(periodIds, { label, archived }) {
  const tables = [db.periods, db.advances, db.purchases, db.photos, db.returns, db.repayments, db.auditLog, db.finds, db.supplierPhotos];
  return db.transaction('rw', tables, async () => {
    const periods = await db.periods.bulkGet(periodIds);
    if (periods.some(p => !p || p.status !== 'closed')) throw new Error('Убрать можно только закрытый период');
    const purchases = await db.purchases.where('periodId').anyOf(periodIds).toArray();
    const purchaseIds = purchases.map(p => p.id);
    await keepBought(purchases);
    await db.photos.where('purchaseId').anyOf(purchaseIds).delete();
    await db.auditLog.filter(auditOf(purchaseIds, periodIds)).delete();
    await db.purchases.where('periodId').anyOf(periodIds).delete();
    await db.advances.where('periodId').anyOf(periodIds).delete();
    await db.returns.where('periodId').anyOf(periodIds).delete();
    await db.repayments.where('periodId').anyOf(periodIds).delete();
    await db.periods.bulkDelete(periodIds);
    await db.auditLog.add(archived
      ? { entity: 'archive', entityId: 0, field: 'toArchive', before: null, after: label, at: nowLocal() }
      : { entity: 'periods', entityId: 0, field: 'removed', before: null, after: label, at: nowLocal() });
  });
}

async function raiseCounter(key, value) {
  const row = await db.counters.get(key);
  if (!row || row.value < value) await db.counters.put({ key, value });
}

// Сколько закупок архива получат номер, уже занятый в приложении: об этом предупреждаем до загрузки.
async function countNumberOverlaps(purchases) {
  const taken = new Set((await db.purchases.toArray()).map(p => `${p.year}-${p.no}`));
  return purchases.filter(p => taken.has(`${p.year}-${p.no}`)).length;
}

// Архив добавляется к текущим данным с новыми id, поставщики сопоставляются по имени.
function mergeArchive({ tables }, label) {
  const tableList = [db.periods, db.advances, db.purchases, db.photos, db.suppliers, db.returns, db.repayments, db.counters, db.auditLog, db.finds, db.findPhotos, db.supplierPhotos];
  return db.transaction('rw', tableList, async () => {
    const stripId = ({ id, ...record }) => record;
    // Закупки возвращаются со своими фото и снова видны в базе сами: записи и снимки поставщика,
    // оставленные за них при архивации, больше не нужны.
    const returning = new Set(tables.purchases.map(purchaseSrc));
    const stale = await db.finds.filter(f => !!f.src && returning.has(f.src)).primaryKeys();
    await db.findPhotos.where('findId').anyOf(stale).delete();
    await db.finds.bulkDelete(stale);
    await db.supplierPhotos.filter(s => returning.has(s.src)).delete();
    const periodIds = new Map();
    for (const period of tables.periods) {
      const same = await db.periods.where('number').equals(period.number).filter(p => p.opened === period.opened && p.closed === period.closed).first();
      if (same) throw new BackupError(`Период ${period.number} уже загружен.`);
      periodIds.set(period.id, await db.periods.add(stripId(period)));
    }
    const supplierIds = new Map();
    for (const supplier of tables.suppliers) {
      const known = await db.suppliers.where('name').equalsIgnoreCase(supplier.name).first();
      supplierIds.set(supplier.id, known ? known.id : await db.suppliers.add(stripId(supplier)));
    }
    for (const advance of tables.advances) await db.advances.add({ ...stripId(advance), periodId: periodIds.get(advance.periodId) });
    const purchaseIds = new Map();
    for (const purchase of tables.purchases) {
      purchaseIds.set(purchase.id, await db.purchases.add({ ...stripId(purchase), periodId: periodIds.get(purchase.periodId), supplierId: supplierIds.get(purchase.supplierId) }));
    }
    for (const photo of tables.photos) await db.photos.add({ ...stripId(photo), purchaseId: purchaseIds.get(photo.purchaseId) });
    for (const ret of tables.returns) await db.returns.add({ ...stripId(ret), periodId: periodIds.get(ret.periodId) });
    for (const r of tables.repayments) {
      await db.repayments.add({ ...stripId(r), periodId: periodIds.get(r.periodId), purchaseId: purchaseIds.get(r.purchaseId) });
    }
    for (const entry of tables.auditLog) {
      const ids = entry.entity === 'period' ? periodIds : purchaseIds;
      await db.auditLog.add({ ...stripId(entry), entityId: ids.get(entry.entityId) });
    }
    // Новые номера идут дальше архивных: совпадений больше не появится.
    for (const { year, no } of tables.purchases) await raiseCounter(purchaseCounterKey(year), no);
    for (const { number } of tables.periods) {
      const [, year, seq] = number.split('-');
      await raiseCounter(`period-${year}`, Number(seq));
    }
    await db.auditLog.add({ entity: 'archive', entityId: 0, field: 'fromArchive', before: null, after: label, at: nowLocal() });
  });
}

// Удаляются только учётные записи: периоды, выдачи, закупки с фото чеков и товара, возвраты, погашения, журнал.
// Нумерация начинается заново. Остаётся всё справочное: ФИО, организация, поставщики, базары, база товаров,
// а купленное переходит в базу и в подсказки, как при удалении закрытых периодов.
function wipeRecords() {
  const tables = [db.periods, db.advances, db.purchases, db.photos, db.returns, db.repayments, db.counters, db.auditLog];
  return db.transaction('rw', [...tables, db.finds, db.supplierPhotos, db.settings], async () => {
    await keepBought(await db.purchases.toArray());
    await Promise.all(tables.map(table => table.clear()));
    await db.settings.delete('lastBackupAt');
  });
}

/* База товаров с базара */

// Фото сжимаются до вызова. removePhotoIds — снимки, убранные в правке.
function saveFind(id, { name, price, unit, supplierName, phone, place, comment }, newBlobs, removePhotoIds = []) {
  return db.transaction('rw', db.finds, db.findPhotos, db.suppliers, db.auditLog, async () => {
    const supplierId = await findOrCreateSupplier(supplierName, place, phone);
    const record = { name, price, unit, supplierId, place, comment };
    if (id) await db.finds.update(id, { ...record, changed: nowLocal() });
    else id = await db.finds.add({ ...record, at: nowLocal() });
    await db.findPhotos.bulkDelete(removePhotoIds);
    await db.findPhotos.bulkAdd(newBlobs.map(blob => ({ findId: id, blob })));
    return id;
  });
}

function deleteFind(id) {
  return db.transaction('rw', db.finds, db.findPhotos, async () => {
    await db.findPhotos.where('findId').equals(id).delete();
    await db.finds.delete(id);
  });
}

const setSetting = (key, value) => db.settings.put({ key, value });

function openNewPeriod() {
  return db.transaction('rw', db.periods, db.counters, () => ensureOpenPeriod(nowLocal().slice(0, 10)));
}

// Возврат при закрытии — такая же запись, как возврат в середине периода.
function closePeriod(id, ret) {
  return db.transaction('rw', [db.periods, db.advances, db.purchases, db.returns, db.repayments, db.auditLog], async () => {
    const period = await db.periods.get(id);
    if (period.status !== 'open') throw new Error('Период уже закрыт');
    const { balance } = await periodSummary(period);
    if (ret > Math.max(balance, 0)) throw new LimitError(Math.max(balance, 0));
    const dt = nowLocal();
    if (ret) await db.returns.add({ periodId: id, dt, amount: ret, method: 'cash', to: 'Бухгалтерия', comment: 'При закрытии периода' });
    await applyChanges(db.periods, 'period', period, { status: 'closed', closed: dt.slice(0, 10) });
  });
}

// Открытым может быть только один период, поэтому при открытом переоткрыть нельзя.
function reopenPeriod(id, reason) {
  return db.transaction('rw', db.periods, db.auditLog, async () => {
    if (await getOpenPeriod()) throw new PeriodOpenError();
    const period = await db.periods.get(id);
    await applyChanges(db.periods, 'period', period, {
      status: 'open', closed: null, revision: period.revision + 1, reopenReason: reason,
    });
  });
}

// Полная замена без слияния. Любая ошибка откатывает всё целиком, и старые данные остаются.
function restoreAll(tables, exportedAt) {
  return db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear();
      await table.bulkAdd(tables[table.name]);
    }
    await setSetting('lastBackupAt', exportedAt);
  });
}
