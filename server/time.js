#!/usr/bin/env node
/* SkyNew — серверное время и календарные ключи (Москва, UTC+3).
 *
 * В Москве нет перехода на летнее время, поэтому смещение фиксированное:
 * UTC+3. Ключи детерминированные и не зависят от TZ процесса/ОС.
 *
 *   serverNow()          — текущее время в мс (Date.now(), точка подмены в тестах)
 *   serverDayKey(ms)     — 'YYYY-MM-DD' по московской дате
 *   serverWeekKey(ms)    — ISO-неделя по московской дате: 'YYYY-Www'
 *                          (например '2026-W51'; неделя начинается в понедельник,
 *                          год — по ISO-неделе четверга)
 */
'use strict';

const MSK_OFFSET_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

function safeMs(ms) {
  const n = ms == null ? NaN : Number(ms);
  return Number.isFinite(n) ? n : Date.now();
}

/* Date, сдвинутый на московское время: читаем его через getUTC*(). */
function moscowDate(ms) {
  return new Date(safeMs(ms) + MSK_OFFSET_MS);
}

function serverNow() {
  return Date.now();
}

function serverDayKey(ms) {
  return moscowDate(ms).toISOString().slice(0, 10);
}

/* ISO-8601 неделя (понедельник — первый день): год и номер недели
   определяются по четвергу той же недели. */
function serverWeekKey(ms) {
  const d = moscowDate(ms);
  const day = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  const thursday = new Date(Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 4 - day
  ));
  const year = thursday.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1);
  const week = Math.ceil((((thursday.getTime() - yearStart) / DAY_MS) + 1) / 7);
  return year + '-W' + String(week).padStart(2, '0');
}

module.exports = {
  MSK_OFFSET_MS,
  serverNow,
  serverDayKey,
  serverWeekKey
};
