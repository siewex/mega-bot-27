"use strict";
const $ = (s) => document.querySelector(s),
  main = $("#main"),
  nav = $("#nav"),
  sheet = $("#sheet"),
  head = $("#head");
const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();
tg?.setHeaderColor?.("#0c1220");
tg?.setBackgroundColor?.("#0c1220");
const icons = {
  room: "M3 21V5l9-3 9 3v16H3ZM8 8h1m6 0h1M8 12h1m6 0h1M10 21v-5h4v5",
  draft: "M8 3H4v18h16V3h-4M8 2h8v4H8zM8 12l3 3 5-6",
  roster:
    "M15 20v-2a6 6 0 00-12 0v2m6-10a4 4 0 100-8 4 4 0 000 8M16 3a4 4 0 010 7m2 3q4 1 4 7",
  stats: "M4 20v-6m7 6V4m7 16V9M2 21h20",
  table: "M8 3h8v6a4 4 0 01-8 0V3zm0 2H3q0 7 6 7m7-7h5q0 7-6 7m-3 1v6m-5 2h10",
  star: "m12 2 3 6.4 7 .9-5.1 5 1.3 7-6.2-3.4-6.2 3.4 1.3-7-5.1-5 7-.9Z",
  tune: "M3 6h4m4 0h10M3 18h10m4 0h4M7 3v6h4V3zM13 15v6h4v-6z",
  search: "M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-2 6 6 6",
  close: "m6 6 12 12M6 18 18 6",
  down: "m6 9 6 6 6-6",
  next: "m9 6 6 6-6 6",
  bell: "M4 17h16l-2-4V9a6 6 0 10-12 0v4zM10 21h4",
  trade: "M3 7h17l-4-4M21 17H4l4 4",
  game: "M3 5h18v14H3zM12 5v14M3 9h4v6H3m18-6h-4v6h4",
  plus: "M12 4v16M4 12h16",
  check: "M4 12l5 5L20 6",
  refresh: "M20 5v6h-6m6 0a8 8 0 10-1 6",
};
const ic = (k) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const btn = (op, html, cl = "", off = false, title = "") =>
  `<button data-op="${esc(op)}" class="${cl}" ${off ? "disabled" : ""} ${title ? 'aria-label="' + esc(title) + '"' : ""}>${html}</button>`;
const sel = (id, items, val) =>
  `<select id="${id}">${items.map(([v, name]) => `<option value="${esc(v)}" ${String(v) === String(val) ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
const field = (name, body) => `<label><small>${name}</small>${body}</label>`;
const num = (x) => (x == null ? "—" : (x / 100).toFixed(2).replace(".", ","));
const avg = (pts, g) => (g ? num(pts / g) : "—");
const tabs = (op, list, sel) =>
  `<div class="tabs">${list.map(([k, t]) => btn(op + ":" + k, t, sel === k ? "on" : "")).join("")}</div>`;
const empty = (t) => `<div class="empty">${t}</div>`;
const tag = (t) => `<span class="tag ${t}">${t}</span>`;
const metrics = (a) =>
  `<div class="metrics">${a.map(([v, k]) => `<div><b>${v ?? "—"}</b><small>${k}</small></div>`).join("")}</div>`;
const startingSlots = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];
const rosterSize = 12;
const slot = (i) => startingSlots[i] || "BN";
const phases = {
  lobby: "Сбор участников",
  draft: "Драфт",
  season: "Сезон",
  done: "Завершена",
};
const club = (p) => `${p.team === "AZ" ? "ARI" : p.team}.png`;
function photo(p, cls = "") {
  const url = p.photo
    ? "https://static.www.nfl.com/image/upload/" + p.photo
    : club(p);
  return `<img alt="" loading="lazy" referrerpolicy="no-referrer" class="${cls} ${p.photo ? "" : "club"}" src="${esc(url)}" data-team="${esc(club(p))}">`;
}
const face = (p) =>
  `<span class="face">${photo(p)}${p.photo ? `<img class="badge" alt="" src="${esc(club(p))}">` : ""}</span>`;
document.addEventListener(
  "error",
  (e) => {
    const i = e.target;
    if (i.dataset?.team && !i.classList.contains("fallback")) {
      i.classList.add("fallback");
      i.src = i.dataset.team;
      i.parentNode.querySelector(".badge")?.remove();
    }
  },
  true,
);
let data = {},
  r,
  players = [],
  by = {},
  code = "",
  page = "home",
  pane = "pool",
  pos = "all",
  q = "",
  sort = "adr",
  prev = true,
  limit = 35;
let criteria = {},
  depthTeam = "",
  depthPos = "all",
  filterDraft = null;
const positions = ["QB", "RB", "WR", "TE"];
const groupLabels = {
  QB: "Попытки паса",
  RB: "Выносы + приёмы",
  WR: "Приёмы",
  TE: "Приёмы",
};
let profileId = "",
  profileTab = "overview",
  profilePrev = false,
  logs = {},
  stamp = 0,
  drift = 0,
  waiting = false,
  polling = 0,
  toastTimer,
  teamView = -1,
  pairIndex = 0,
  history = -1,
  previousHTML = "";
const team = (i) => esc(r?.members[i]?.name ?? "—"),
  own = () => r?.members[r.me],
  owner = (id) => r?.members.findIndex((t) => t.roster.includes(id)) ?? -1;
const sleeping = () => Boolean(r?.pickClock?.wake);
const longPick = () => r?.pickClock?.limit >= 3600;
const currentPick = () => r.repickAt ?? r.picks.length;
const mine = () =>
  r?.stage === "draft" && r.me === r.turn && r.deadline > 0 && !sleeping();
const openWeek = () => r?.stage === "season" && !r.locked && !r.feed.done;
const ageText = (a) =>
  a +
  " " +
  (a % 10 === 1 && a !== 11
    ? "год"
    : a % 10 >= 2 && a % 10 <= 4 && !(a >= 12 && a <= 14)
      ? "года"
      : "лет");
const labelWeek = () =>
  r.week === r.end
    ? "Финал"
    : r.week === r.end - 2 && spots(r) > 4
      ? "Четвертьфинал"
      : r.week === r.end - 1 && spots(r) > 2
        ? "Полуфинал"
        : "Неделя " + r.week;
function say(t) {
  let msg = $("#toast");
  (sheet.open ? sheet : document.body).append(msg);
  msg.textContent = t;
  msg.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    msg.className = "";
  }, 3500);
}
function modal(html) {
  if (sheet.contains($("#toast"))) document.body.append($("#toast"));
  sheet.innerHTML = btn("close", ic("close"), "x", false, "Закрыть") + html;
  sheet.append(pickNews);
  if (!sheet.open) {
    sheet.showModal();
    sheet.scrollTop = 0;
    tg?.BackButton.show();
  }
}
function closeModal() {
  delete sheet.dataset.rev;
  filterDraft = null;
  if (sheet.contains(pickNews)) document.body.append(pickNews);
  sheet.close();
  profileId = "";
  tg?.BackButton.hide();
}
sheet.addEventListener("close", () => {
  if (sheet.open) return;
  if (sheet.contains($("#toast"))) document.body.append($("#toast"));
  if (sheet.contains(pickNews)) document.body.append(pickNews);
  sheet.replaceChildren();
  delete sheet.dataset.rev;
  filterDraft = null;
  profileId = "";
  tg?.BackButton.hide();
});
tg?.BackButton.onClick(closeModal);
function popup(title, html) {
  if (!sheet.open || !sheet.dataset.rev) sheet.dataset.rev = r?.rev ?? "";
  profileId = "";
  modal(
    `<div class="pad stack"><h2 style="margin-right:35px">${title}</h2>${html}</div>`,
  );
}
async function api(action, params = {}) {
  const response = await fetch(action === "avatar" ? "avatar" : "api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram": tg?.initData || "",
    },
    body: JSON.stringify({
      action,
      code,
      cached: stamp,
      draftLink:
        action === "state" && !data.now
          ? new URLSearchParams(location.search).get("draft")
          : undefined,
      forecast_id: scout?.version,
      badges: Object.keys(badges),
      powerStamp,
      week: r?.week,
      rev: r?.rev,
      ...params,
    }),
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 170));
  return response.json();
}
function goto(p) {
  if (
    r?.stage === "draft" &&
    ((page === "draft" && p === "roster") ||
      (page === "roster" && p === "draft"))
  ) {
    page = p;
    teamView = r.me >= 0 ? r.me : 0;
    window.scrollTo(0, 0);
    draw(true);
    return;
  }
  if (p === "commissioner") adminPane = "main";
  page = p;
  tablePane = "ranks";
  pane = "pool";
  pos = "all";
  sort = p === "stats" && r?.stage === "season" ? "projection" : "adr";
  q = "";
  prev = sort === "adr";
  criteria = {};
  depthPos = "all";
  limit = 35;
  teamView = r?.me >= 0 ? r.me : 0;
  pairIndex = Math.max(0, r?.pairs?.findIndex((x) => x.includes(r.me)) ?? 0);
  history = -1;
  window.scrollTo(0, 0);
  draw(true);
}
async function load(action = "state", params = {}) {
  if (waiting && action === "state") return;
  if (waiting && action !== "state") return say("Дождитесь ответа сервера");
  let seq = ++polling;
  if (action !== "state") waiting = true;
  try {
    if (
      sheet.open &&
      sheet.dataset.rev &&
      action !== "state" &&
      !["join", "create", "notify", "sync", "queue", "pick"].includes(action)
    )
      params.rev = +sheet.dataset.rev;
    let next = await api(action, params);
    if (seq !== polling) return;
    let before = r,
      beforeStamp = stamp;
    data = next;
    if (next.scout) scout = next.scout;
    r = data.room;
    const available = { ...badges, ...next.badges };
    badges = Object.fromEntries(
      (r?.members || [])
        .filter((m) => m.badge && available[m.badge])
        .map((m) => [m.badge, available[m.badge]]),
    );
    if (!r || before?.code !== r.code || next.powerStamp) powerWeek = 0;
    if (next.powerStamp || !r) {
      rankings = next.power || [];
      powerStamp = next.powerStamp || "";
    }
    drift = data.now * 1000 - Date.now();
    if (data.players) {
      players = data.players;
      compareIds = compareIds.filter((id) => players.some((p) => p.id === id));
      by = Object.fromEntries(players.map((p) => [p.id, p]));
      stamp = data.stamp;
    }
    code = r?.code || "";
    if (action !== "state") {
      closeModal();
      tg?.HapticFeedback?.impactOccurred("light");
    }
    if (
      before?.code !== r?.code ||
      before?.stage !== r?.stage ||
      before?.week !== r?.week
    ) {
      if (before?.code !== r?.code) training = null;
      closeModal();
      goto(
        !r
          ? "home"
          : r.stage === "draft"
            ? "draft"
            : r.stage === "lobby"
              ? "home"
              : "game",
      );
    } else {
      if (
        action === "state" &&
        r?.stage === "draft" &&
        before?.turn !== r?.turn &&
        mine()
      )
        tg?.HapticFeedback?.notificationOccurred("success");
      draw(action !== "state");
      if (
        profileId &&
        sheet.open &&
        (before?.rev !== r?.rev ||
          before?.pickClock?.wake !== r?.pickClock?.wake ||
          (data.players && data.stamp !== beforeStamp))
      )
        renderProfile();
      if (filterDraft && sheet.open) previewCount();
    }
    if (
      [
        "leagueName",
        "format",
        "order",
        "seconds",
        "renameTeam",
        "tradeRules",
        "balance",
        "access",
        "advanceMode",
        "draftBroadcast",
      ].includes(action)
    )
      say("Изменения сохранены");
    reportPicks(before);
    if (sheet.open && $("#draftManager") && +sheet.dataset.rev !== r?.rev) {
      closeModal();
      say("Драфт изменился. Откройте управление заново");
    }
    if (
      [
        "rewind",
        "undo",
        "reopenPick",
        "commissionPick",
        "editPick",
        "forcePick",
      ].includes(action) &&
      r.stage === "draft"
    )
      say(
        action === "reopenPick"
          ? "Ход возвращён. Нажмите «Продолжить»"
          : "Изменения сохранены. Драфт на паузе",
      );
    if (action === "swap") say("Состав обновлён");
    if (action === "waivers") await openWaivers("results");
    else if (
      sheet.open &&
      ($("#waiverBox")?.report || $("#waiverConfirm")) &&
      +sheet.dataset.rev < r?.rev
    )
      changedWaivers();
    if (
      sheet.open &&
      $("#swapPreview") &&
      (!openWeek() || +sheet.dataset.rev !== r.rev)
    ) {
      closeModal();
      say("Состав изменился. Проверьте его перед заменой");
    }
    if (action === "avatar")
      say(own()?.badge ? "Аватарка сохранена" : "Аватарка удалена");
    if (action === "cancelDraw") say("Жеребьёвка отменена");
    if (
      r?.stage === "lobby" &&
      r.lottery &&
      !sheet.open &&
      (before?.code !== r.code || before?.drawCount !== r.drawCount) &&
      data.now - r.lottery.at < 4 + r.lottery.slots.length * 1.65
    )
      showLottery();
    if (action === "offer") say("Обмен предложен");
    if (action === "claim") say("Заявка сохранена");
    if (action === "sync") say("Обновление запрошено");
    if (action === "plan")
      say(r.draftAt ? "Время драфта сохранено" : "Настройки сохранены");
  } catch (e) {
    if (seq !== polling) return;
    if (!data.now)
      main.innerHTML =
        empty(esc(e.message)) + btn("retry", "Повторить", "full");
    else {
      if (action !== "state" && e.message.startsWith("Данные изменились"))
        closeModal();
      say(e.message);
      if (action !== "state") setTimeout(() => load(), 50);
    }
  } finally {
    if (seq === polling) waiting = false;
  }
}
function draw(force = false) {
  const links = r
    ? [
        [
          r.stage === "draft" ? "draft" : r.stage === "lobby" ? "home" : "game",
          r.stage === "draft"
            ? "Драфт"
            : r.stage === "lobby"
              ? "Лобби"
              : "Матчи",
        ],
        ["roster", "Состав"],
        ["stats", "Игроки"],
        ["table", "Таблица"],
        ["home", "Лига"],
      ]
    : [
        ["home", "Лиги"],
        ["stats", "Игроки"],
      ];
  const menu = r?.stage === "lobby" ? links.slice(0, 3) : links;
  const html = menu
    .map(([k, t]) =>
      btn(
        "page:" + k,
        ic(k === "home" ? "room" : k) + t,
        page === k || (page === "commissioner" && k === "home") ? "on" : "",
      ),
    )
    .join("");
  if (nav.innerHTML !== html) nav.innerHTML = html;
  head.innerHTML = `<div class="brand">MEGA <b>FANTASY</b></div>${btn("switch", `<span class="cut">${r ? esc(r.name) : "Мои лиги"}</span>` + ic("down"), "cut")}`;
  let view = !data.stamp
    ? empty("Загружаем игроков MEGA…")
    : (
        { home, draft, roster, game, stats, table, commissioner }[page] || home
      )();
  if (data.error)
    view =
      `<p class="warn small">${esc(data.error)} • показаны сохранённые данные</p>` +
      view;
  $("#app").classList.toggle(
    "showRoster",
    page === "roster" && ["season", "done"].includes(r?.stage),
  );
  $("#app").classList.toggle(
    "drafting",
    page === "draft" && r?.stage === "draft",
  );
  if (force || previousHTML !== view) {
    if (
      !force &&
      !sheet.open &&
      ["INPUT", "SELECT"].includes(document.activeElement.tagName) &&
      page !== "draft"
    )
      return;
    const focus = $("#query") && document.activeElement === $("#query");
    const offsets = [
      ...main.querySelectorAll(".scroll,.tabs,.filters,.strip"),
    ].map((e) => e.scrollLeft);
    const oldBoard = $(".boardView");
    const prior =
      oldBoard && oldBoard.clientWidth
        ? {
            left: oldBoard.scrollLeft,
            top: oldBoard.scrollTop,
            slot: oldBoard.querySelector(".onClock")?.dataset.slot,
            height: oldBoard.clientHeight,
            open: !!oldBoard.closest("details[open]"),
          }
        : null;
    main.innerHTML = view;
    restoreBoard(prior);
    previousHTML = view;
    if (focus) $("#query")?.focus({ preventScroll: true });
    if (!force)
      main
        .querySelectorAll(".scroll,.tabs,.filters,.strip")
        .forEach((el, i) => (el.scrollLeft = offsets[i] || 0));
  }
  timer();
}
function timer() {
  lotteryTick();
  const countdown = $("#draftCountdown");
  if (countdown && r?.draftAt) {
    const seconds = Math.ceil(r.draftAt - (Date.now() + drift) / 1000);
    const days = Math.floor(seconds / 86400);
    countdown.textContent =
      seconds <= 0
        ? "Ожидаем старта"
        : (days ? days + " дн. " : "") +
          [
            Math.floor(seconds / 3600) % 24,
            Math.floor(seconds / 60) % 60,
            seconds % 60,
          ]
            .map((k) => String(k).padStart(2, "0"))
            .join(":");
  }
  const clock = $("#clock"),
    cell = $(".cellClock");
  if ((!clock && !cell) || !r) return;
  const state = r.pickClock;
  const now = Math.floor((Date.now() + drift) / 1000);
  const elapsed = Math.max(0, Math.min(now, state?.stop || now) - data.now);
  const seconds = !r.deadline
    ? r.left
    : state
      ? Math.max(0, state.remaining - (state.wake ? 0 : elapsed))
      : Math.max(0, r.deadline - now);
  const time =
    (longPick() ? Math.floor(seconds / 3600) + ":" : "") +
    [Math.floor(seconds / 60) % 60, seconds % 60].map(twoDigits).join(":");
  if (cell) cell.textContent = r.deadline && !sleeping() ? time : "Пауза";
  if (!clock) return;
  clock.textContent = time;
  clock.parentElement.style.setProperty(
    "--progress",
    Math.min(100, (100 * seconds) / (state?.limit || r.seconds)) + "%",
  );
  clock.className =
    "clock " + (r.deadline && !sleeping() && seconds < 11 ? "danger" : "");
}
function switcher() {
  return `<div class="stack">${data.rooms.map((l) => btn("enter:" + l.code, `<div class="grow cut">${esc(l.name)}<small>Сезон ${l.season} · ${phases[l.stage]} · ${l.count}/${l.n}</small></div>${ic("next")}`, "full ghost")).join("")}
 ${btn("joinform", "Войти по коду", "main")}${data.admin ? btn("createform", ic("plus") + "Создать лигу", "full ghost") : ""}</div>`;
}
function contact(i, quiet = false) {
  const m = r.members[i];
  if (!m) return "";
  if (m.bot)
    return quiet
      ? ""
      : '<small class="cpuTag">MEGA Bot · автоуправление</small>';
  if (!m.username)
    return quiet
      ? ""
      : "<small>" +
          (m.username == null
            ? "Логин появится после входа"
            : "Нет логина Telegram") +
          "</small>";
  if (!/^[a-zA-Z0-9_]{1,32}$/.test(m.username)) return "";
  return `<a class="handle cut" href="https://t.me/${m.username}" target="_blank" rel="noopener noreferrer">@${m.username}</a>`;
}
const readyCount = () =>
  r.members.filter((m) => m.ready).length + "/" + r.members.length;
function memberRows(manage = false) {
  return (
    r.members
      .map(
        (m, i) => `<div class="row managerRow">
    ${badge(i, 34)}<div class="grow"><b class="cut ${i === r.me ? "light" : ""}">${team(i)}${i === r.me ? " · вы" : ""}</b>${contact(i)}</div>
    ${r.stage === "lobby" ? (m.ready ? '<span class="tag" style="--pos:var(--teal)">Готов</span>' : '<span class="tag">Ждём</span>') : ""}
    ${manage && r.stage === "season" && !m.bot ? `<b class="light">$${m.budget}</b>` : ""}
    ${manage && !m.bot && r.stage !== "done" ? btn("manager:" + i, ic("tune"), "square ghost", false, "Управлять командой") : btn("view:" + i, ic("next"), "plain", false, "Состав")}
  </div>`,
      )
      .join("") || empty("Пока никто не вступил")
  );
}
let adminPane = "main",
  seatOrder = [];
function commissioner() {
  if (!r || !data.admin) return home();
  const lobby = r.stage === "lobby",
    live = r.stage === "season",
    finished = r.stage === "done",
    draftLive = r.stage === "draft";
  const item = (op, icon, name, detail) =>
    btn(
      op,
      ic(icon) +
        `<div class="grow"><b>${name}</b><small>${detail}</small></div>` +
        ic("next"),
      "adminItem",
    );
  const section = (label, body) =>
    `<div><div class="adminTitle">${label}</div><div class="adminGroup">${body}</div></div>`;
  const title = `<div class="stack"><div class="between">${btn("page:home", "‹ Лига", "slim ghost")}<strong>Комиссионер</strong>${btn("sync", ic("refresh"), "square ghost", data.syncing, "Обновить NeonSportz")}</div>
   <div class="hero adminHero"><span class="kicker">${phases[r.stage]} · S${r.season}</span><h2 class="cut">${esc(r.name)}</h2>
   <div class="trio"><span><strong>${r.members.length}/${r.n}</strong><small>Команды</small></span><span><strong>${lobby ? readyCount() : r.week}</strong><small>${lobby ? "Готовы" : "Неделя"}</small></span><span><strong>${spots(r)}</strong><small>Мест в ПО</small></span></div></div>
   ${tabs(
     "adminTab",
     [
       ["main", "Настройки"],
       ["people", "Команды"],
       ["audit", "Журнал"],
     ],
     adminPane,
   )}`;
  if (adminPane === "people")
    return (
      title +
      `<div class="box stack">${memberRows(true)}</div><p class="small">Нажмите на логин, чтобы написать в Telegram. Если участник ещё не открывал обновлённое приложение, логин появится при следующем входе.</p></div>`
    );
  if (adminPane === "audit")
    return (
      title +
      `<div class="box">${(r.audit || []).map(([time, who, msg]) => `<div class="auditEntry"><small>${new Date(time * 1000).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" })} МСК · ${esc(who)}</small><b>${esc(msg)}</b></div>`).join("") || empty("Пока нет записей. Новые действия появятся здесь.")}</div></div>`
    );
  if (finished)
    return (
      title +
      waiverEntry() +
      empty("Сезон завершён. Таблица и журнал доступны для просмотра.") +
      "</div>"
    );
  const auto = data.autoAdvance
    ? "После Advance в Madden"
    : "Ручное подтверждение";
  const general =
    item("leagueName", "room", "Название лиги", esc(r.name)) +
    (lobby
      ? item(
          "format",
          "table",
          "Формат лиги",
          `Недели ${r.start}–${r.end} · ПО ${spots(r)} · FAAB $${r.faab ?? 100}`,
        ) +
        item(
          "access",
          "roster",
          "Регистрация",
          r.lottery
            ? "Закрыта после жеребьёвки"
            : r.joinClosed
              ? "Закрыта"
              : "Открыта по коду",
        )
      : "");
  const draftOptions =
    (lobby
      ? item(
          "planForm",
          "bell",
          "Дата драфта и MEGA Bot",
          r.draftAt
            ? moscowParts(r.draftAt).join(" · ") + " МСК"
            : "Ручной запуск",
        ) +
        (r.lottery
          ? item(
              "viewLottery",
              "table",
              "Итоги жеребьёвки",
              "Раунд 1 · " + r.lottery.slots.length + " команд",
            ) +
            item(
              "cancelDraw",
              "close",
              "Отменить жеребьёвку",
              "Вернуть прежние настройки",
            )
          : item(
              "drawForm",
              "star",
              "Жеребьёвка драфта",
              "Разыграть первый раунд",
            ) +
            item(
              "order",
              "draft",
              "Порядок выбора",
              r.fixedOrder ? "Задан вручную" : "Случайный при старте",
            ))
      : "") +
    item(
      "seconds",
      "tune",
      "Время на выбор",
      limitText(r.seconds) + (r.night ? " · " + nightText(r.night) : ""),
    ) +
    item(
      "draftBroadcast",
      "bell",
      "Пики в Telegram",
      !r.draftChatReady
        ? "Чат не настроен"
        : r.draftBroadcast === false
          ? "Публикации выключены"
          : "Пики и упоминания включены",
    );
  const rules =
    item("advanceMode", "refresh", "Переход недели", auto) +
    item(
      "tradeRules",
      "trade",
      "Обмены",
      r.tradeStop
        ? "Приостановлены"
        : `До недели ${r.tradeUntil ?? r.end} включительно`,
    );
  const draftActions = draftLive
    ? `<div class="box stack"><div class="between"><div><small>${r.repickAt != null ? "Повторный пик" : "Выбор"} ${pickLabel(currentPick())} · ${!r.deadline ? "Ручная пауза" : sleeping() ? "Ночная пауза" : "Идёт драфт"}</small><b>${team(r.turn)}</b></div><b id="clock"></b></div>
   <div class="actions">${btn(r.deadline ? "pause" : "resume", r.deadline ? "Пауза" : "Продолжить", "primary slim")}${btn("extend", longPick() ? "+15 мин" : "+30 сек.", "slim ghost")}</div>
   ${btn("assignPlayer", ic("roster") + "Выбрать за команду", "full assignPick", !!r.deadline || sleeping())}
   <div class="actions">${btn("manageBoard", "Исправить пик", "slim ghost", !!r.deadline || !r.picks.length || r.repickAt != null)}${btn("forcePick", "Автопик", "slim ghost", !!r.deadline || sleeping())}</div>
   ${
     r.repickAt != null
       ? `<small>Остальные пики сохранены. После повторного выбора вернёмся к пику ${pickLabel(r.picks.length)} с оставшимся временем.</small>`
       : r.deadline
         ? "<small>Поставьте драфт на паузу, чтобы выбрать за участника, исправить один пик или откатить несколько.</small>"
         : `${r.picks.some((p) => !r.members[p.team].bot) ? btn("undo", "Отменить последний пик", "slim plain danger") : ""}<small>После изменений нажмите «Продолжить». После последнего пика начнётся сезон.</small>`
   }
   </div>`
    : "";
  const weekActions = live
    ? `${waiverEntry()}${advanceStatus()}${controls()}
    <div class="between">${r.manualLock === r.week && !r.feed.done && !r.advanceTo && !r.advanceEvent ? btn("unlock", "Открыть составы", "slim light") : ""}</div>`
    : "";
  return (
    title +
    draftActions +
    weekActions +
    section("Лига", general) +
    (lobby || draftLive ? section("Драфт", draftOptions) : "") +
    section("Сезон", rules) +
    (lobby ? controls() : "") +
    "</div>"
  );
}
const intBox = (id, val, lo, hi) =>
  `<input type="number" step="1" id="${id}" min="${lo}" max="${hi}" inputmode="numeric" value="${val}">`;
const yesNo = (id, v, yes = "Да", no = "Нет") =>
  sel(
    id,
    [
      [1, yes],
      [0, no],
    ],
    Number(!!v),
  );
const numInput = (id) =>
  $("#" + id).value === "" ? null : Number($("#" + id).value);
function formatForm() {
  popup(
    "Формат лиги",
    `<div class="actions">${field(
      "Мест",
      sel(
        "cap",
        [2, 4, 6, 8, 10, 12, 14, 16]
          .filter((n) => n >= r.members.length)
          .map((n) => [n, n]),
        r.n,
      ),
    )}${field("В плей-офф", '<div id="spotsBox"></div>')}</div>
  <div class="actions">${field("Первая неделя", intBox("fromWeek", r.start, 1, 16))}${field("Неделя финала", intBox("endWeek", r.end, 3, 18))}</div>
  <div id="calendar"></div>
  ${field("При нечётном числе участников", yesNo("addBot", r.fillBot, "Добавить MEGA Bot", "Ждать ещё одного"))}
  <div class="actions">${field("Минимум людей", '<div id="minBox"></div>')}${field("Бюджет FAAB", intBox("money", r.faab ?? 100, 0, 1000))}</div>
  <small>После старта драфта эти настройки фиксируются. Авто — четыре места в плей-офф или два при двух командах.</small>
  ${btn("saveFormat", "Сохранить", "main")}`,
  );
  recalcFormat(true);
}
function recalcFormat(rebuild = false) {
  const n = +$("#cap").value,
    fill = $("#addBot").value === "1";
  if (rebuild) {
    const prev = +($("#poCount")?.value ?? r.playoffTeams ?? 0);
    $("#spotsBox").innerHTML = sel(
      "poCount",
      [0, 2, 4, 6, 8].filter((x) => x <= n).map((x) => [x, x || "Авто"]),
      prev <= n ? prev : 0,
    );
  }
  const playoffTeams = +$("#poCount").value,
    start = +$("#fromWeek").value,
    end = +$("#endWeek").value;
  const choices = Array.from({ length: n }, (_, i) => i + 1).filter(
    (x) =>
      x <= n - Number(fill) &&
      x >= (n === 2 && fill ? 1 : 2) &&
      (fill || x % 2 === 0) &&
      x + (x % 2) >= playoffTeams,
  );
  const old = +($("#minimum")?.value ?? r.minHumans ?? r.n);
  $("#minBox").innerHTML = sel(
    "minimum",
    choices.map((n) => [n, n]),
    choices.includes(old) ? old : choices.at(-1),
  );
  const rules = { n, playoffTeams, start, end };
  const valid =
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 1 &&
    start <= 16 &&
    end <= 18 &&
    end - start >= 2 &&
    firstPO(rules) > start;
  $("#calendar").innerHTML = valid
    ? seasonStrip(rules)
    : '<small class="warn">Нужны минимум три недели и хотя бы один тур до плей-офф.</small>';
  sheet.querySelector('[data-op="saveFormat"]').disabled = !valid;
}
function orderForm() {
  seatOrder = r.members.map((_, i) => i);
  popup(
    "Порядок драфта",
    yesNo("fixed", r.fixedOrder, "Задать вручную", "Случайный при старте") +
      '<div id="seatList"></div><small>Змейка сохраняется. При ручном порядке новые участники и MEGA Bot добавляются в конец первого раунда.</small>' +
      btn("saveOrder", "Сохранить", "main"),
  );
  showSeats();
}
function showSeats() {
  $("#seatList").innerHTML =
    $("#fixed").value === "1"
      ? seatOrder
          .map(
            (id, i) =>
              `<div class="row seatRow"><b class="light">${i + 1}</b><span class="grow cut">${team(id)}</span>${btn("up:" + i, "↑", "slim", !i, "Выше")}${btn("down:" + i, "↓", "slim", i === seatOrder.length - 1, "Ниже")}</div>`,
          )
          .join("") || empty("Сначала пригласите участников")
      : "";
}
function managerForm(i) {
  const t = r.members[i];
  popup(
    "Управление командой",
    contact(i) +
      field(
        "Название команды",
        `<input id="teamName" maxlength="28" value="${esc(t.name)}">`,
      ) +
      btn("saveTeam:" + i, "Переименовать", "full light") +
      (r.stage === "lobby"
        ? btn("remove:" + i, "Исключить из лобби", "full danger")
        : "") +
      (r.stage === "season"
        ? `<div class="adminTitle">Бюджет FAAB</div>${field("Новый остаток · сейчас $" + t.budget, intBox("cash", t.budget, 0, 1000))}<input id="why" maxlength="100" placeholder="Причина для журнала">${btn("saveBalance:" + i, "Изменить остаток", "full")}<small>Все заявки доступны в разделе «Вейверы».</small>`
        : ""),
  );
}
function leagueWeek() {
  const pair = r.pairs.find((x) => x.includes(r.me)),
    other = pair?.find((x) => x !== r.me);
  const event = r.advanceTo || r.advanceEvent;
  return `<div class="leagueWeek">
    <div class="between"><b>${labelWeek()}</b><span>${openWeek() ? "Составы открыты" : "Составы закрыты"}</span></div>
    ${btn("page:game", (other != null ? badge(other, 30) : ic("game")) + `<div class="grow cut">${other != null ? "Матч против " + team(other) : own()?.bye ? "Вы в полуфинале" : "Матчи недели"}</div>${ic("next")}`, "weekMatch full")}
    <div class="between"><span>${r.feed.done || 0} из ${r.feed.total || "—"} матчей Madden</span><span class="${event ? "warn" : "light"}">${event ? "Advance получен" : data.autoAdvance ? "Автопереход" : "Ручной переход"}</span></div>
    ${event ? `<small>${esc(r.waitingFor || "Проверяем данные NeonSportz")}</small>` : ""}
   </div>`;
}
function home() {
  const sync = `<div class="between"><div><small>NeonSportz · MEGA · Сезон ${data.season}</small><small>${data.syncing ? "Обновляем…" : new Date(stamp * 1000).toLocaleString("ru-RU")}</small></div>${data.admin ? btn("sync", ic("refresh"), "square", data.syncing, "Обновить") : ""}</div>`;
  if (!r)
    return `<div class="stack"><div class="hero"><div class="kicker">Madden 27 • Сезон ${data.season}</div><h1>Твоя лига MEGA</h1><p>Собери команду на драфте. Очки приносят матчи нашей франшизы.</p></div>${switcher()}${studioLinks()}<h3>Лидеры ADR</h3>${players
      .slice(0, 4)
      .map((p) => playerRow(p))
      .join("")}${sync}</div>`;
  const lobby = r.stage === "lobby";
  return `<div class="stack"><div class="hero"><div class="kicker">${phases[r.stage]} · ${r.members.length}/${r.n}</div><h1>${esc(r.name)}</h1>
 ${r.stage === "season" ? leagueWeek() : r.stage === "done" ? `<p>Чемпион · ${team(r.champion)}</p>` : `<p>Недели ${r.start}–${r.end} · 12 раундов · ${limitText(r.seconds)} на пик</p>`}
 ${data.admin ? btn("copy", "Код " + esc(code), "ghost slim") : ""}
 ${own() ? btn("notify", ic("bell") + (r.notify ? "Уведомления вкл." : "Уведомлять в ЛС"), "slim " + (r.notify ? "light" : "ghost")) : ""}</div>
 ${data.admin ? btn("page:commissioner", ic("tune") + '<span class="grow">Панель комиссионера</span>' + ic("next"), "adminEntry full") : ""}
 ${waiverEntry()}
 ${r.lottery ? btn("viewLottery", ic("star") + '<span class="grow">Жеребьёвка · первый раунд</span>' + ic("next"), "full drawLink") : ""}
 ${lobby ? draftCard() : ""}
 ${own() && r.stage !== "done" ? btn("avatar", badge(r.me, 38) + '<span class="grow cut">' + team(r.me) + "<small>" + (own().badge ? "Изменить аватарку" : "Поставить аватарку") + "</small></span>" + ic("next"), "full avatarBtn") : ""}
 ${seasonStrip(r)}${rankings.length ? btn("openPower", ic("stats") + '<span class="grow cut">Power Rankings<small>Неделя ' + rankings.at(-1).week + " · " + (own() ? "Ваше место — " + rankings.at(-1).rows.find((x) => x.team === r.me).rank : "№1 · " + team(rankings.at(-1).rows[0].team)) + "</small></span>" + ic("next"), "full avatarBtn") : ""}${studioLinks()}
 ${lobby && r.me < 0 ? (r.joinClosed ? '<small class="warn">Регистрация закрыта</small>' : btn("joinform:" + code, "Занять место", "main")) : ""}
 ${data.admin ? controls() : ""}
 <div class="box stack"><div class="between"><h3>Участники</h3>${lobby && r.joinClosed ? '<small class="warn">Регистрация закрыта</small>' : ""}</div>${memberRows()}</div>
 ${lobby && own() ? btn("leave", "Выйти из лиги", "danger") : ""}
 <details><summary>Как играть</summary>
 <p><b>Драфт.</b> За 12 раундов каждый набирает 12 игроков. ${r.lottery ? "Порядок определила жеребьёвка" : r.fixedOrder ? "Порядок задан комиссионером" : "Порядок случайный"}. В каждом раунде он разворачивается. Автопик закрывает 1 QB, 2 RB, 2 WR и 1 TE, затем FLEX и запас. Среди подходящих игроков в приоритете ваша очередь, затем ADR с поправкой на состав.</p>
 <p><b>Состав.</b> В старте QB, два RB, два WR, TE и FLEX (RB, WR или TE). Ещё пять мест в запасе. Лимиты на состав — 2 QB, 6 RB и 4 TE. Вручную выставьте старт до первого матча недели. Травма и BYE не вызывают замену.</p>
 <p><b>Свободные игроки.</b> Бюджет на сезон · $${r.faab ?? 100} FAAB. Одновременно можно подать пять заявок. ${waiverPrivacy()} Выигрывает наибольшая подходящая ставка. При равной ставке решает очередь. Её начальный порядок обратен драфту, после победы команда уходит в конец.</p>
 <p><b>Матчи.</b> В регулярке каждую неделю вы играете против одного соперника. Суммируются FP семёрки по статистике MEGA в NeonSportz. До первого матча комиссионер разбирает заявки и закрывает составы. ${data.autoAdvance ? "После Advance и загрузки результатов бот подводит итоги автоматически." : "После экспорта всех игр комиссионер подтверждает итоги."}</p>
 <p><b>Таблица.</b> За победу — 2 очка, за ничью — 1. При равенстве выше команда с большей суммой FP, затем с меньшим числом пропущенных, затем по порядку драфта.</p>
 <p><b>Плей-офф.</b> ${playoffText()} В каждом раунде один матч. При ничьей побеждает команда выше в таблице регулярки.</p></details>${sync}</div>`;
}
const moscowParts = (ts) =>
  new Date((ts + 3 * 3600) * 1000).toISOString().slice(0, 16).split("T");
const twoDigits = (n) => String(n).padStart(2, "0");
const limitText = (limit) =>
  limit >= 3600 ? limit / 3600 + " ч" : limit + " сек.";
const minuteText = (m) =>
  twoDigits(Math.floor(m / 60)) + ":" + twoDigits(m % 60);
const nightText = (times) => times.map(minuteText).join("–") + " МСК";
function paceForm() {
  const long = r.seconds >= 3600;
  const [start, end] = r.night ?? [0, 540];
  const choices = [
    [0, "Быстрый · секунды"],
    ...[2, 4, 6, 8, 12].map((h) => [h * 3600, "Долгий · " + h + " ч на пик"]),
  ];
  popup(
    "Время на выбор",
    field("Режим драфта", sel("pace", choices, long ? r.seconds : 0)) +
      `<div id="shortSettings">${field("От 15 до 180 секунд", intBox("turnLimit", long ? 60 : r.seconds, 15, 180))}</div>
    <div id="slowSettings">
    ${field("Ночная пауза", yesNo("quietMode", !long || !!r.night, "Включена", "Без паузы"))}
    <div id="nightFields" class="planTimes">
       ${field("Пауза с · МСК", '<input type="time" id="quietStart" value="' + minuteText(start) + '">')}
       ${field("До · МСК", '<input type="time" id="quietEnd" value="' + minuteText(end) + '">')}
    </div>
    <div class="slowInfo">
      <b>${ic("bell")} Уведомления в Telegram</b>
      <small>В начале хода и за час до конца. Участникам нужно включить уведомления в лиге.</small>
      <small id="quietHint">Ночью таймер стоит. Утром отсчёт продолжится с оставшегося времени.</small>
      <small>Если время вышло, бот выберет игрока из очереди или по ADR.</small>
    </div></div>` +
      (r.stage === "draft"
        ? "<small>Изменения вступят в силу со следующего пика.</small>"
        : "") +
      btn("saveSeconds", "Сохранить", "main"),
  );
  updatePace();
}
function updatePace() {
  const long = !!numInput("pace");
  $("#shortSettings").hidden = long;
  $("#slowSettings").hidden = !long;
  $("#nightFields").hidden = $("#quietHint").hidden = !numInput("quietMode");
  const from = $("#quietStart").value,
    to = $("#quietEnd").value;
  if (from && to)
    $("#quietHint").textContent =
      `С ${from} до ${to} МСК таймер стоит. После паузы отсчёт продолжится с оставшегося времени.`;
}
function savePace() {
  const limit = numInput("pace");
  if (!limit) return load("seconds", { seconds: numInput("turnLimit") });
  let night = null;
  if (numInput("quietMode")) {
    night = ["quietStart", "quietEnd"].map(
      (id) => $("#" + id).valueAsNumber / 60000,
    );
    if (!night.every(Number.isInteger))
      return say("Укажите начало и конец паузы");
    if (night[0] === night[1])
      return say("Укажите разное время или отключите паузу");
  }
  return load("seconds", { seconds: limit, night });
}
function slowStatus() {
  const { wake, night, limit } = r.pickClock;
  const due = r.deadline ? moscowParts(r.deadline) : null;
  const line = !due
    ? "Таймер остановлен вручную"
    : wake
      ? "Продолжим в " + moscowParts(wake)[1] + " МСК"
      : "Автопик " +
        due[0].slice(5).split("-").reverse().join(".") +
        " в " +
        due[1] +
        " МСК";
  const detail =
    wake || !due
      ? "Ход · " + team(r.turn)
      : limitText(limit) +
        " на пик" +
        (night ? " · Пауза " + night.map(minuteText).join("–") : "");
  return `<div class="slowStatus between">
    <div class="grow cut"><b>${line}</b><small class="cut">${detail}</small></div>
    ${own() ? btn("draftDM", ic("bell") + (r.notify ? "ЛС вкл." : "Включить ЛС"), "slim " + (r.notify ? "light" : "ghost")) : ""}
   </div>`;
}
function draftPreview(fill = r.fillBot, min = r.minHumans ?? r.n) {
  const n = r.members.length,
    odd = n % 2;
  if (n < min) return "Нужно ещё участников · " + (min - n);
  if (odd && !fill) return "Нужен ещё один участник или бот";
  return odd ? n + " + MEGA Bot · всего " + (n + 1) : n + " команд · без бота";
}
function draftCard() {
  const at = r.draftAt;
  const [day, time] = at ? moscowParts(at) : ["", ""];
  return `<section class="box stack draftDate">
  <div class="between"><b class="kicker">Драфт</b>${data.admin ? btn("planForm", at ? "Изменить" : "Настроить драфт", "slim light") : ""}</div>
  ${at ? `<div><h2>${day.split("-").reverse().join(".")} · ${time} МСК</h2><strong id="draftCountdown"></strong></div>` : "<b>Старт по команде комиссионера</b>"}
  <div><b>${draftPreview()}</b><small>Минимум участников · ${r.minHumans ?? r.n} · ${r.fillBot ? "Бот при нечётном числе" : "Без бота"}</small></div>
  ${r.members.length ? `<div class="between"><b>Готовы · ${readyCount()}</b>${own() ? btn("ready", own().ready ? "Снять отметку" : "Готов к драфту", own().ready ? "slim ghost" : "slim primary") : ""}</div><small>Отметка для связи. На старт драфта не влияет.</small>` : ""}
  ${r.seconds >= 3600 ? `<div class="slowInfo"><b>${limitText(r.seconds)} на пик · ${r.night ? "пауза " + nightText(r.night) : "без паузы"}</b><small>Бот напишет в начале хода и за час до автопика. Отправьте /start боту в личку и включите уведомления в лобби.</small></div>` : ""}
  ${r.draftIssue ? `<small class="warn">${esc(r.draftIssue)}</small>` : ""}
  </section>`;
}
function planForm() {
  const [day, time] = r.draftAt ? moscowParts(r.draftAt) : ["", ""];
  popup(
    "Настройки драфта",
    field(
      "Старт",
      sel(
        "draftMode",
        [
          ["manual", "Вручную"],
          ["auto", "По расписанию"],
        ],
        r.draftAt ? "auto" : "manual",
      ),
    ) +
      `<div id="draftDateFields" class="planTimes">${field("Дата", '<input type="date" id="draftDay" value="' + day + '">')}${field("Время · МСК", '<input type="time" id="draftTime" value="' + time + '">')}</div>` +
      field(
        "Если участников нечётное число",
        sel(
          "draftBot",
          [
            [0, "Ждать ещё одного"],
            [1, "Добавить MEGA Bot"],
          ],
          Number(!!r.fillBot),
        ),
      ) +
      '<div id="minimumField"></div><div class="box" id="draftPreview"></div>' +
      '<small id="draftExplain"></small>' +
      btn("savePlan", "Сохранить", "main") +
      (r.draftAt ? btn("unschedule", "Отменить автозапуск", "ghost full") : ""),
  );
  refreshPlan(true);
  if (r.lottery) {
    $("#draftBot").disabled = true;
    $("#draftMin").disabled = true;
    $("#draftExplain").textContent =
      "Жеребьёвка зафиксировала состав участников. Дату драфта можно изменить.";
  }
}
function refreshPlan(initial = false) {
  const fill = $("#draftBot").value === "1",
    schedule = $("#draftMode").value === "auto";
  $("#draftDateFields").hidden = !schedule;
  if (initial || !$("#draftMin")) {
    const min = Math.max(
      fill && r.n === 2 ? 1 : 2,
      (r.playoffTeams || 0) - Number(fill),
    );
    const choices = Array.from(
      { length: r.n - min + 1 - Number(fill) },
      (_, i) => min + i,
    ).filter((n) => fill || n % 2 === 0);
    $("#minimumField").innerHTML = field(
      "Минимум участников без учёта бота",
      sel(
        "draftMin",
        choices.map((n) => [n, n]),
        initial ? (r.minHumans ?? r.n) : fill ? r.n - 1 : r.n,
      ),
    );
  }
  const min = +$("#draftMin").value;
  $("#draftPreview").innerHTML =
    "<small>Если начать сейчас</small><b>" + draftPreview(fill, min) + "</b>";
  $("#draftExplain").textContent =
    (schedule
      ? "Драфт начнётся в назначенное время или позже, когда соберётся нужное число участников и NeonSportz подтвердит расписание. "
      : "") +
    (min < r.n ? "Размер лиги определится при старте. " : "") +
    (fill
      ? "MEGA Bot занимает одно место, выбирает по ADR и выставляет старт по прогнозам. В обменах и торгах FAAB он не участвует."
      : "");
}
function savePlan() {
  let at = 0;
  if ($("#draftMode").value === "auto") {
    const day = $("#draftDay").value,
      time = $("#draftTime").value;
    if (!day || !time) return say("Укажите дату и время по Москве");
    at = Date.parse(day + "T" + time + "+03:00") / 1000;
    if (!Number.isInteger(at) || at <= (Date.now() + drift) / 1000)
      return say("Укажите время в будущем по Москве");
  }
  return load("plan", {
    draftAt: at,
    fillBot: $("#draftBot").value === "1",
    minHumans: +$("#draftMin").value,
  });
}
function advanceStatus() {
  if (!data.autoAdvance || r.stage !== "season") return "";
  const pending = r.advanceTo || r.advanceEvent;
  const outcome =
    r.week === r.end ? "определит чемпиона" : "откроет неделю " + (r.week + 1);
  const status = pending
    ? r.waitingFor || "проверяем данные NeonSportz"
    : "после Advance в Madden и загрузки статистики бот " + outcome;
  return `<div class="box"><b class="${pending ? "warn" : "light"}">${pending ? "Advance получен" : "Автопереход включён"}</b><small>Неделя ${r.week} · ${esc(status)}</small></div>`;
}
function controls() {
  let buttons = "";
  if (r.stage === "lobby")
    buttons = btn(
      "start",
      r.draftAt ? "Начать сейчас" : "Начать драфт",
      r.draftAt ? "full ghost" : "main",
      r.members.length < (r.minHumans ?? r.n) ||
        (r.members.length % 2 && !r.fillBot),
    );
  if (r.stage === "draft")
    buttons = btn(
      r.deadline ? "pause" : "resume",
      r.deadline ? "Пауза" : "Продолжить",
      "full ghost",
    );
  if (r.stage === "season")
    buttons = openWeek()
      ? btn("lock", "Закрыть составы", "main")
      : btn(
          "finish",
          data.autoAdvance ? "Подтвердить вручную" : "Подтвердить итоги недели",
          data.autoAdvance ? "full ghost" : "main",
          !(r.feed.done && r.feed.done === r.feed.total),
        );
  return buttons
    ? `<div class="box stack"><div class="kicker">Комиссионер</div>${buttons}<small>${r.feed.done || 0} из ${r.feed.total || "—"} игр · Неделя ${r.week}${r.feed.stamp ? " · " + new Date(1000 * r.feed.stamp).toLocaleTimeString("ru-RU") : ""}</small></div>`
    : "";
}
function draft() {
  const k = currentPick(),
    n = r.n,
    retry = r.repickAt != null;
  const seats = Array.from(
    { length: Math.min(7, n * 12 - r.picks.length + Number(retry)) },
    (_, j) => {
      const i = retry && j ? r.picks.length + j - 1 : k + j,
        t = Math.floor(i / n) % 2 ? n - 1 - (i % n) : i % n;
      return `<div class="seat ${!j ? "active" : t === r.me ? "mine" : ""}"><div class="between small"><b class="${j ? "" : "light"}">${pickLabel(i)}</b>${t === r.me ? "ВЫ" : ""}</div><div class="cut">${badge(t, 18)} ${team(t)}</div></div>`;
    },
  ).join("");
  const last = r.picks.at(-1),
    expanded = pane === "board";
  const recent = retry
    ? "Повторный выбор · далее " + pickLabel(r.picks.length)
    : last
      ? "№" + k + " · " + esc(by[last.id].name) + " → " + team(last.team)
      : "Драфт змейкой · " + n + " команд";
  const tools = tabs(
    "pane",
    [
      ["pool", "Игроки"],
      ["queue", "Очередь <em>" + (r.queue?.length || 0) + "</em>"],
      ["depth", "Деп-чарт"],
      ["board", "Пики"],
    ],
    pane,
  );
  const list = expanded
    ? ""
    : pane === "depth"
      ? depthView()
      : pane === "queue"
        ? `<p class="small autoGuide">Сначала старт, затем FLEX и запас. Очередь идёт сверху вниз среди нужных позиций. Второго QB автопик возьмёт только в запас. На всю команду максимум 2 QB.</p>` +
          (r.queue?.length
            ? r.queue.map((id) => playerRow(by[id])).join("")
            : empty(
                "Нажмите звезду рядом с игроком, чтобы поставить его в очередь.",
              ))
        : picker();
  return `<div class="draftRoom ${expanded ? "bigBoard" : ""}">
  <div class="hero between draftHead ${longPick() ? "slowHead" : ""} ${sleeping() && r.deadline ? "asleep" : ""}">
   <div class="grow draftTitle">
    <div><div class="kicker"><i class="dot"></i>Раунд ${Math.floor(k / n) + 1}/12 &nbsp; · &nbsp; Пик ${k + 1}</div>
    <h1 class="cut">${!r.deadline ? "Пауза" : sleeping() ? "Ночная пауза" : mine() ? "Ваш ход" : team(r.turn)}</h1></div>
    <small class="cut draftLast">${recent}</small>
   </div>
   <div class="timer"><span id="clock" class="clock"></span></div>
   ${longPick() ? slowStatus() : ""}
  </div>
  <div class="strip">${seats}</div>
  ${board()}
  <div class="draftTabs">${own() ? draftShortcut() : ""}${tools}</div>
  ${expanded ? "" : '<div class="draftPool">' + list + "</div>" + draftSide()}
  </div>`;
}
// Mirror engine.arrange on a copy. During the draft the server stores pick order.
function draftLayout(ids) {
  const rest = [...ids];
  const starters = startingSlots.map((name) => {
    const index = rest.findIndex((id) => fitsPosition(by[id], name));
    return index < 0 ? null : rest.splice(index, 1)[0];
  });
  const slots = [...starters, ...rest];
  while (slots.length < rosterSize) slots.push(null);
  const missing = startingSlots.filter((_, i) => !starters[i]);
  const needs = [...new Set(missing)]
    .map((name) => {
      const n = missing.filter((x) => x === name).length;
      return (n > 1 ? n + " " : "") + name;
    })
    .join(" · ");
  return {
    slots,
    needs,
    filled: startingSlots.length - missing.length,
    bench: rest.length,
  };
}
function draftFit(ids, p, at = null) {
  const limit = { QB: 2, RB: 6, TE: 4 }[p.pos];
  if (limit && ids.filter((id) => by[id].pos === p.pos).length >= limit)
    return { error: "Уже достигнут лимит · " + limit + " " + p.pos };
  // A corrected slot keeps its original round in the roster, as on the server.
  const projected = [...ids];
  projected.splice(at == null ? ids.length : Math.floor(at / r.n), 0, p.id);
  const layout = draftLayout(projected);
  if (layout.bench > rosterSize - startingSlots.length)
    return { error: "Оставьте место в старте · " + draftLayout(ids).needs };
  const key = slot(layout.slots.indexOf(p.id));
  return { label: key === "BN" ? "Запас" : "Старт · " + key };
}
function draftShortcut() {
  const m = own();
  const plan = draftLayout(m.roster);
  return btn(
    "page:roster",
    `${ic("roster")}<span class="grow"><b>Мой состав <strong>${m.roster.length}/12</strong></b>
    <small>${plan.needs ? "В старт нужны · " + plan.needs : "Старт собран · Запас " + plan.bench + "/5"}</small></span>${ic("next")}`,
    "draftShortcut",
  );
}
function draftSide() {
  if (!own()) return "";
  return `<aside class="draftSide">${draftShortcut()}${draftSlots(r.me, draftLayout(own().roster))}</aside>`;
}
function draftSlots(index, plan) {
  const entries = new Map(r.picks.map((pick, k) => [pick.id, k]));
  const row = (id, i) => {
    const key = slot(i),
      reserve = key === "BN";
    const place = `<span class="slotFlag ${key}">${reserve ? "ЗАП" : key}</span>`;
    if (!id) {
      const canChoose = index === r.me && index >= 0;
      const text =
        key === "FLEX" ? "RB, WR или TE" : reserve ? "Любая позиция" : key;
      const content =
        place +
        `<span class="grow">${canChoose ? (reserve ? "Подобрать в запас" : "Подобрать " + text) : "Свободно · " + text}</span>`;
      return canChoose
        ? btn(
            "findSlot:" + (reserve ? "all" : key),
            content + ic("plus"),
            "slotEmpty",
          )
        : `<div class="slotEmpty">${content}</div>`;
    }
    const p = by[id],
      k = entries.get(id);
    const pickText =
      k === undefined
        ? ""
        : (r.picks[k].auto ? "Автопик " : "Пик ") + pickLabel(k);
    const role = depthRole(p);
    const clubRole = role ? roleTag(p) : '<span class="missingRole">—</span>';
    return `<div class="slotTaken">
      ${btn("profile:" + id, place + face(p) + `<span class="grow"><b>${esc(p.name)}</b><small>${esc(p.team)} · ${pickText} ${availability(p)}</small></span>`, "slotProfile")}
      ${btn("playerDepth:" + id, clubRole + ic("next"), "slotDepth", false, "Деп-чарт · " + p.name + " · " + p.team + " · " + (role || "нет прогноза"))}
    </div>`;
  };
  return plan.slots
    .map((id, i) => {
      const heading =
        i === 0
          ? "Старт · " + plan.filled + "/7"
          : i === startingSlots.length
            ? "Запас · " + plan.bench + "/5"
            : "";
      return (
        (heading
          ? `<div class="slotHeading between"><b>${heading}</b>${btn("explainDepth", "Деп-чарт " + ic("down"), "plain", false, "Как читать деп-чарт")}</div>`
          : "") + row(id, i)
      );
    })
    .join("");
}
function draftRoster(t) {
  const plan = draftLayout(t.roster);
  const ownTeam = teamView === r.me;
  const live = !r.deadline
    ? "Пауза"
    : sleeping()
      ? "Ночная пауза"
      : mine()
        ? "Ваш ход"
        : "Ход · " + team(r.turn);
  return `<div class="draftRoster">
    ${btn("page:draft", ic("next") + '<b>К драфту</b><span class="grow cut">' + live + '</span><span id="clock"></span>', "backToDraft" + (mine() ? " active" : ""))}
    <div class="hero rosterSummary">
      <div class="between">${badge(teamView, 40)}
        <div class="grow"><label class="teamPicker"><b class="cut">${team(teamView)}</b>${ic("down")}
        ${sel(
          "team",
          r.members.map((m, i) => [i, m.name + (i === r.me ? " · Вы" : "")]),
          teamView,
        )}</label>${contact(teamView, true)}</div>
        <strong>${t.roster.length}<span>/12</span></strong>
      </div>
      <div class="rosterMeter" aria-hidden="true">${plan.slots.map((id, i) => `<i class="${id ? by[id].pos : ""}" title="${slot(i)}"></i>`).join("")}</div>
      <b class="rosterNeed">${plan.needs ? "В старт нужны · " + plan.needs : "Старт собран"}</b>
      <small>FLEX — ещё один RB, WR или TE. В запасе 5 мест.</small>
      <small>Максимум на всю команду · 2 QB, 6 RB и 4 TE.</small>
    </div>
    <div class="between rosterGuide"><span>Слева — место в Fantasy. Справа — прогноз роли в клубе. Нажмите на роль, чтобы увидеть конкурентов.</span>
       ${!ownTeam && own() ? btn("page:roster", "Мой состав", "slim light") : btn("slotHelp", "Правила", "slim light")}</div>
    ${draftSlots(teamView, plan)}
    <p class="small">Игроки распределены по порядку пиков. После драфта можно изменить старт до блокировки составов.</p>
    ${ownTeam ? btn("avatar", "Изменить аватарку", "full ghost") : ""}
    </div>`;
}
function pickLabel(k) {
  return Math.floor(k / r.n) + 1 + "." + String((k % r.n) + 1).padStart(2, "0");
}
function draftPhoto(p) {
  // Avoid decoding full-size portraits for up to 192 slots.
  const source = p.photo?.replace(
    "f_auto,q_auto/",
    "f_auto,q_auto,w_160,c_limit/",
  );
  const portrait = photo({ ...p, photo: source }, "pickPhoto");
  if (!source) return portrait;
  return (
    `<img alt="" class="pendingLogo" loading="lazy" src="${esc(club(p))}">` +
    portrait
  );
}
document.addEventListener(
  "load",
  (e) => {
    const img = e.target;
    if (
      img.classList?.contains("pickPhoto") &&
      img.previousElementSibling?.classList.contains("pendingLogo")
    )
      img.previousElementSibling.remove();
  },
  true,
);
function pickTile(round, col) {
  const k = round * r.n + (round % 2 ? r.n - 1 - col : col),
    pick = r.picks[k],
    p = by[pick?.id];
  const label = pickLabel(k),
    mark = col === r.me ? "data-mine" : "";
  const arrow =
    k === r.n * 12 - 1 ? "" : (k + 1) % r.n === 0 ? "↓" : round % 2 ? "←" : "→";
  const num = `<span class="pickNo">${label}</span>`;
  const direction = `<span class="pickDir" aria-hidden="true">${arrow}</span>`;
  if (!p) {
    const live = k === currentPick() && r.stage === "draft";
    return `<div class="pickTile ${live ? "onClock" : "vacant"}" data-slot="${k}" ${mark} ${live ? 'aria-current="step"' : ""}>${num}${direction}${live ? '<strong class="cellClock"></strong>' : ""}</div>`;
  }
  const short = p.name.replace(/^(\S)\S*\s+/u, "$1. ");
  return `<button type="button" class="pickTile selectedPick ${p.pos}" data-op="profile:${esc(p.id)}" data-slot="${k}" ${mark} aria-label="${esc([label, r.members[col].name, p.name, p.pos, p.team, pick.auto ? "автопик" : pick.commissioner ? "выбор комиссионера" : ""].join(" "))}">
   <b class="pickName">${esc(short)}</b>${num}
   <span class="pickClub"><b>${esc(r.stage === "draft" ? depthRole(p) || p.pos : p.pos)}</b> · ${esc(p.team)}</span>
   ${direction}${pick.auto ? '<span class="pickAuto">АВТО</span>' : pick.commissioner ? '<span class="pickAuto">КОМ</span>' : ""}${draftPhoto(p)}
  </button>`;
}
function board() {
  const live = r.stage === "draft";
  const headers = r.members
    .map(
      (
        m,
        i,
      ) => `<div class="pickTeam ${i === r.me ? "mySeat" : ""} ${live && r.turn === i ? "teamUp" : ""}">
    ${badge(i, 31)}<b class="cut">${team(i)}</b></div>`,
    )
    .join("");
  return `<section class="pickBoard">
  <div class="boardTools">
   <div class="draftKey">${positions.map((pos) => `<span class="${pos}">${pos}</span>`).join("")}</div>
   <div class="row">
   ${own() ? btn("boardMine", "Мой столбец", "plain slim") : ""}
   ${live ? btn("boardNow", "К ходу", "slim ghost") : ""}
   </div>
  </div>
  <div class="boardView" tabindex="0" aria-label="Пики всех команд по раундам" style="--columns:${r.n}">
    ${headers}
    ${Array.from({ length: 12 }, (_, i) => r.members.map((_, j) => pickTile(i, j)).join("")).join("")}
  </div></section>`;
}
// Keep the names visible while following the active pick inside the board only.
function locatePick(mine = false, animate = true) {
  const box = $(".boardView");
  if (!box?.clientWidth) return;
  const target =
    box.querySelector(".onClock") || box.querySelector(".pickTile");
  const column = mine ? box.querySelector(".mySeat") : target;
  if (!target || !column) return;
  if (mine) {
    box.classList.add("calloutMine");
    setTimeout(() => box.classList.remove("calloutMine"), 1500);
  }
  const bar = box.querySelector(".pickTeam").offsetHeight;
  const gap = parseFloat(getComputedStyle(box).columnGap);
  const step = target.offsetWidth + gap;
  const left =
    column.offsetLeft -
    Math.floor(((box.clientWidth + gap) / step - 1) / 2 + 0.02) * step;
  const row = target.offsetHeight + gap;
  const top =
    target.offsetTop -
    bar -
    gap -
    Math.max(0, Math.floor((box.clientHeight - bar - row) / row / 2)) * row;
  box.scrollTo({
    left,
    top,
    behavior: animate && !reduceMotion.matches ? "smooth" : "instant",
  });
}
function restoreBoard(prior) {
  const box = $(".boardView");
  if (!box) return;
  if (prior) {
    box.scrollLeft = prior.left;
    box.scrollTop = prior.top;
    if (prior.open && box.closest("details"))
      box.closest("details").open = true;
  }
  const current = box.querySelector(".onClock");
  if (
    !current ||
    !box.clientWidth ||
    (prior?.slot === current.dataset.slot && prior.height === box.clientHeight)
  )
    return;
  const hidden =
    current.offsetLeft < box.scrollLeft ||
    current.offsetLeft + current.offsetWidth >
      box.scrollLeft + box.clientWidth ||
    current.offsetTop <
      box.scrollTop + box.querySelector(".pickTeam").offsetHeight ||
    current.offsetTop + current.offsetHeight > box.scrollTop + box.clientHeight;
  if (hidden || !prior) locatePick(false, !!prior);
}
let boardWidth = innerWidth;
window.addEventListener("resize", () => {
  if (boardWidth === innerWidth) return;
  boardWidth = innerWidth;
  if ($(".draftRoom .onClock")) locatePick(false, false);
});
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const pickNews = document.createElement("aside");
pickNews.className = "pickNews";
pickNews.setAttribute("role", "status");
pickNews.setAttribute("aria-live", "polite");
pickNews.setAttribute("aria-atomic", "true");
document.body.append(pickNews);
let pickEvents = [],
  pickHandle = 0;
function clearPickNews() {
  clearTimeout(pickHandle);
  pickHandle = 0;
  pickEvents = [];
  pickNews.replaceChildren();
}
function showNextPick() {
  pickHandle = 0;
  pickNews.replaceChildren();
  if (!pickEvents.length) return;
  const k = pickEvents.shift(),
    pick = r.picks[k],
    p = by[pick?.id];
  if (!p) return clearPickNews();
  const ms = pickEvents.length > 2 ? 850 : pickEvents.length ? 1350 : 2150;
  const card = main.querySelector(`.selectedPick[data-slot="${k}"]`);
  if (card) card.classList.add("pickArrived");
  const who = team(pick.team);
  pickNews.innerHTML = `<div class="newsCard ${p.pos}" style="--life:${ms}ms">
    <div class="newsNumber"><b>${pickLabel(k)}</b><span>${esc(depthRole(p) || p.pos)}</span></div>
    <div class="newsCopy">
    <span class="newsFlag">${pick.auto ? "Автопик" : pick.commissioner ? "Комиссар" : pick.team === r.me ? "Ваш выбор" : "Пик"} №${k + 1} · ${esc(p.team)}</span>
    <strong class="cut">${esc(p.name)}</strong>
    <div>${badge(pick.team, 18)}<span class="cut">${who}</span></div>
    </div>${draftPhoto(p)}
    </div>`;
  pickHandle = setTimeout(showNextPick, ms);
}
function reportPicks(before) {
  if (!r || before?.code !== r.code || document.hidden) {
    clearPickNews();
    return;
  }
  if (!["lobby", "draft"].includes(before.stage)) return;
  // A single-slot correction must not replay all the subsequent selections.
  if (before.picks.some((p, i) => p.id !== r.picks[i]?.id)) clearPickNews();
  r.picks.forEach((p, i) => {
    if (p.id && p.id !== before.picks[i]?.id) pickEvents.push(i);
  });
  if (!pickHandle && pickEvents.length) showNextPick();
}
const sortLabels = {
  adr: "ADR",
  projection: "Прогноз FP",
  points: "Фэнтези-очки",
  avg: "За игру",
  ovr: "Madden OVR",
  speed: "Скорость",
  volume: "Нагрузка в клубе",
  games: "Матчи",
  att: "Попытки выноса",
  pass: "Ярды пасом",
  rush: "Ярды выносом",
  rec: "Ярды на приёме",
  catch: "Приёмы",
  td: "Тачдауны",
  it: "Перехваты QB",
};
function value(p) {
  let past = prev,
    points = past ? p.pts : p.current,
    g = past ? p.games : p.played,
    s = past ? p.stats : p.recent;
  if (sort === "projection") return estimates(p)[0];
  if (sort === "ovr") return p.ovr;
  if (sort === "speed") return p.ratings?.[0];
  if (sort === "volume") return p.volume3 ?? p.volume;
  if (sort === "games") return g;
  if (sort === "avg") return g ? points / g : null;
  if (sort === "points" || sort === "adr") return points;
  if (!s?.length) return null;
  return {
    pass: s[0],
    att: s[3],
    rush: s[4],
    rec: s[7],
    catch: s[6],
    td: s[1] + s[5] + s[8],
    it: s[2],
  }[sort];
}
function playerRow(p, index = null) {
  const queued = r?.queue?.includes(p.id),
    drafting = page === "draft" && own();
  const v = value(p),
    fp = ["adr", "points", "avg", "projection"].includes(sort);
  const sub = prev ? avg(p.pts, p.games) : avg(p.current, p.played);
  const metric = fp ? num(v) : (v ?? "—");
  const projected = sort === "projection",
    listing = page === "stats" && r?.stage === "season";
  const secondary = projected
    ? defense(p)
      ? "Защ. №" + defense(p).rank
      : teamOpp(p) || "—"
    : sort === "adr" || sort === "points"
      ? sub === "—"
        ? "нет игр"
        : sub + " ср."
      : sort === "ovr"
        ? "OVR"
        : "ADR " + (p.adr ?? "—");
  const blocked = drafting && draftFit(own().roster, p).error;
  const i = listing ? owner(p.id) : -1;
  const status =
    availability(p) ||
    (blocked
      ? '<span class="warn">Лимит</span>'
      : listing && estimates(p)[3] === "bye"
        ? '<span class="warn">BYE</span>'
        : listing && pane !== "free"
          ? `<span class="cut ${i < 0 ? "light" : ""}">${i < 0 ? "Свободен" : i === r.me ? "У меня" : team(i)}</span>`
          : listing && projected
            ? esc(teamOpp(p))
            : p.pro === 0
              ? " · NEW"
              : "");
  return `<div class="player"><span class="rank">${index ?? p.adr ?? "–"}</span>
 ${btn("profile:" + p.id, face(p) + `<div class="grow"><div class="pname cut">${esc(p.name)}</div><div class="meta">${roleTag(p)} ${esc(p.team)} ${status}</div></div>`, "grow")}
 <div class="points ${projected ? "light" : ""}">${metric}<small>${esc(secondary)}</small></div>
 ${drafting ? btn("queue:" + p.id, ic("star"), "star " + (queued ? "chosen" : ""), false, queued ? "Убрать из очереди" : "В очередь") : btn("profile:" + p.id, ic("next"), "star", false, "Профиль")}</div>`;
}
const headerLabels = {
  projection: "Прогноз",
  ovr: "OVR",
  speed: "SPD",
  volume: "Объём",
  games: "Игры",
  att: "Выносы",
  pass: "Пас · ярд",
  rush: "Бег · ярд",
  rec: "Лов · ярд",
  catch: "Приёмы",
  td: "TD",
  it: "INT",
};
const fitsPosition = (p, key) =>
  key === "all" ||
  (key === "FLEX" ? ["RB", "WR", "TE"].includes(p.pos) : p.pos === key);
const out = (p) => p.injury > 0 || p.ir || p.suspended;
function availability(p) {
  const label = p.inactive
    ? "Вне клуба"
    : p.suspended
      ? "Отстр."
      : p.ir
        ? "IR"
        : p.injury > 0
          ? "Травма"
          : "";
  return label ? `<span class="danger">${label}</span>` : "";
}
const depthRole = (p) =>
  p.depth && !p.inactive && !out(p) ? p.pos + p.depth : "";
function roleTag(p) {
  const role = depthRole(p) || p.pos;
  return `<span class="tag ${p.pos}" title="Ориентировочная роль в клубе">${role}</span>`;
}
const clubList = () =>
  Array.from(
    new Map(
      players.filter((p) => !p.inactive).map((p) => [p.team, p]),
    ).values(),
  ).sort((a, b) => a.team.localeCompare(b.team));
function clubOptions() {
  return clubList().map((p) => [
    p.team,
    p.team + " · " + (p.clubName || p.city || p.team),
  ]);
}
function slotTabs(op, current, flex = false) {
  return `<div class="filters positionTabs">${["all", ...positions, ...(flex ? ["FLEX"] : [])].map((k) => btn(op + ":" + k, k === "all" ? "Все" : k, k + (current === k ? " on" : ""))).join("")}</div>`;
}
const hasSchedule = () =>
  Boolean(r?.feed?.total && Object.keys(r.feed.opponents || {}).length);
const normalizeQuery = (v) =>
  String(v || "")
    .toLowerCase()
    .replace(/['’.\s-]+/g, "");
function filterOptions() {
  const divisions = [
    ...new Set(players.map((p) => p.division).filter(Boolean)),
  ].sort();
  const minimum = (values, suffix = "") =>
    values.map((v) => [String(v), v + "+ " + suffix]);
  return {
    club: ["Клуб MEGA", clubOptions()],
    division: [
      "Конференция / дивизион",
      ["AFC", "NFC", ...divisions].map((x) => [x, x]),
    ],
    role: [
      "Роль в клубе",
      [
        ["first", "№1 на позиции"],
        ["second", "№2 на позиции"],
        ["pair", "Топ-2"],
        ["other", "№3 и ниже"],
      ],
    ],
    health: [
      "Доступность",
      [
        ["ready", "Без ограничений"],
        ["hurt", "Травма или IR"],
        ["out", "Отстранён"],
      ],
    ],
    experience: [
      "Опыт",
      [
        ["new", "Новички"],
        ["young", "Первые 2 сезона"],
        ["vet", "3+ сезона"],
      ],
    ],
    age: [
      "Возраст",
      [
        ["23", "До 23 включ."],
        ["25", "До 25 включ."],
        ["26", "26–29 лет"],
        ["30", "30+ лет"],
      ],
    ],
    ovr: ["Рейтинг Madden", minimum([65, 70, 75, 80, 85, 90, 95], "OVR")],
    speed: ["Скорость", minimum([80, 85, 90, 92, 95, 97], "SPD")],
    games: ["Игр за сезон", minimum([1, 2, 3, 5, 8, 10, 15], "игр")],
    avg: ["Очков за игру", minimum([5, 10, 15, 20, 25, 30], "FP")],
    ...(data.current
      ? {
          volume: [
            "Нагрузка в клубе",
            minimum([1, 5, 10, 20, 30, 50, 80], "действий"),
          ],
        }
      : {}),
    ...(hasSchedule()
      ? {
          match: [
            "Неделя " + r.week,
            [
              ["playing", "Есть матч"],
              ["bye", "Выходной · BYE"],
            ],
          ],
        }
      : {}),
    ...(page === "stats" && r && pane !== "free" && own()
      ? {
          owned: [
            "В Fantasy",
            [
              ["mine", "Мой состав"],
              ["taken", "У соперника"],
              ["free", "Свободные"],
            ],
          ],
        }
      : {}),
    ...(r?.stage === "draft" && own()
      ? {
          star: [
            "Очередь",
            [
              ["yes", "Только отмеченные"],
              ["no", "Без отмеченных"],
            ],
          ],
        }
      : {}),
  };
}
function filterList(f = criteria) {
  const query = normalizeQuery(q);
  return players.filter((p) => {
    const games = prev ? p.games : p.played,
      score = prev ? p.pts : p.current;
    if (pane === "watch" && !watchIds().includes(p.id)) return false;
    if (!fitsPosition(p, pos)) return false;
    if (
      query &&
      !normalizeQuery(
        [p.name, p.team, p.city, p.clubName, p.team === "AZ" ? "ARI" : ""].join(
          " ",
        ),
      ).includes(query)
    )
      return false;
    if (
      (page === "draft" || pane === "free") &&
      (owner(p.id) >= 0 || p.inactive)
    )
      return false;
    if (f.club && f.club !== p.team) return false;
    if (f.division && !p.division?.startsWith(f.division)) return false;
    if (
      f.role &&
      (p.inactive ||
        !p.depth ||
        !{
          first: p.depth === 1,
          second: p.depth === 2,
          pair: p.depth <= 2,
          other: p.depth >= 3,
        }[f.role])
    )
      return false;
    if (
      f.health &&
      (p.inactive ||
        !{ ready: !out(p), hurt: p.injury > 0 || p.ir, out: p.suspended }[
          f.health
        ])
    )
      return false;
    if (
      f.experience &&
      (p.pro == null ||
        !{ new: p.pro === 0, young: p.pro <= 1, vet: p.pro >= 2 }[f.experience])
    )
      return false;
    if (
      f.age &&
      !(f.age === "30"
        ? p.age >= 30
        : f.age === "26"
          ? p.age >= 26 && p.age <= 29
          : p.age <= +f.age)
    )
      return false;
    if (f.ovr && !(p.ovr >= +f.ovr)) return false;
    if (f.speed && !(p.ratings?.[0] >= +f.speed)) return false;
    if (f.games && !(games >= +f.games)) return false;
    if (f.volume && (p.inactive || !((p.volume3 ?? p.volume) >= +f.volume)))
      return false;
    if (f.avg && (!games || score == null || score < +f.avg * games * 100))
      return false;
    if (
      f.match &&
      hasSchedule() &&
      Boolean(r.feed.opponents[p.team]) !== (f.match === "playing")
    )
      return false;
    if (f.owned && pane !== "free" && own()) {
      const i = owner(p.id);
      if (
        !{
          mine: i === r.me,
          taken: i >= 0 && i !== r.me,
          free: i < 0 && !p.inactive,
        }[f.owned]
      )
        return false;
    }
    if (f.star && Boolean(r?.queue?.includes(p.id)) !== (f.star === "yes"))
      return false;
    return true;
  });
}
function previewCount() {
  const el = $("#applyFilters");
  if (el) el.textContent = "Показать · " + filterList(filterDraft).length;
}
function filterSheet() {
  const fields = filterOptions();
  filterDraft = { ...criteria };
  const controls = Object.entries(fields)
    .map(([k, [name, options]]) =>
      field(
        name,
        sel("filter-" + k, [["", "Все"], ...options], criteria[k] || ""),
      ),
    )
    .join("");
  profileId = "";
  modal(`<div class="pad stack filterBody"><h2>Фильтры</h2>
 <div class="small">${pos === "all" ? "Все позиции" : pos} · Сезон ${data.season - Number(prev)} · Роль по текущему составу</div>
 <div class="filterGrid">${controls}</div><p class="small">Сезон влияет на число матчей и средние очки. Нагрузка — ${volumePeriod().toLowerCase()}. Для QB считаем попытки паса, для RB выносы и приёмы, для WR и TE приёмы.</p></div>
 <div class="pickbar">${btn("filterReset", "Сбросить", "ghost")}<button class="main" data-op="filterApply" id="applyFilters"></button></div>`);
  previewCount();
}
function filterBadges() {
  const fields = filterOptions();
  return `<div class="chips">${Object.entries(criteria)
    .map(([k, v]) => {
      const text = fields[k]?.[1].find(([value]) => value === v)?.[1];
      return text
        ? btn("removeFilter:" + k, esc(text) + ic("close"), "slim")
        : "";
    })
    .join("")}</div>`;
}
function picker() {
  const count = Object.keys(criteria).length;
  return `<div class="stack pickTools">
 <div class="row"><label class="find grow">${btn("search", ic("search"), "plain", false, "Найти игрока")}<input id="query" type="search" aria-label="Игрок или команда" placeholder="Игрок или клуб" value="${esc(q)}"></label>
 ${btn("filters", ic("tune") + "Фильтры" + (count ? " · " + count : ""), "filterButton" + (count ? " primary" : ""))}</div>
 ${slotTabs("pos", pos, true)}
 <div class="actions ordering">${sel("sort", Object.entries(sortLabels), sort)}
 ${
   sort === "projection"
     ? btn(
         "forecastHelp",
         "Неделя " + (scout?.week ?? "—") + " · FP",
         "ghost weekHelp",
       )
     : sel(
         "period",
         [
           [0, "Сезон " + data.season],
           [1, "Сезон " + (data.season - 1)],
         ],
         prev ? 1 : 0,
       )
 }</div></div>
 ${count ? filterBadges() : ""}
 <div id="list">${rows()}</div>`;
}
function rows() {
  const list = filterList();
  if (sort !== "adr")
    list.sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity));
  const stat = headerLabels[sort] || "FP · S" + (data.season - Number(prev));
  return `<div class="phead"><span class="center">${sort === "adr" ? "ADR" : "№"}</span><span>Игрок · ${list.length}</span><span class="right">${stat}</span></div>
 ${sort === "volume" ? '<p class="small">' + volumePeriod() + " · " + (groupLabels[pos] || "По роли в клубе") + "</p>" : ""}
 ${
   list
     .slice(0, limit)
     .map((p, i) => playerRow(p, sort === "adr" ? null : i + 1))
     .join("") ||
   empty("Никого не нашли") +
     btn("clearList", "Сбросить фильтры и поиск", "full")
 }
 ${list.length > limit ? btn("more", "Показать ещё", "full") : ""}`;
}
function stats() {
  return `<div class="between"><h2>Игроки</h2>${btn("compare", compareIds.length ? "Сравнить · " + compareIds.length : "Сравнить", "slim light")}${btn("rules", "ADR", "plain small")}</div>
 ${tabs("pane", [["pool", "Все"], ["free", "Свободные"], ["watch", "Избранное"], ["depth", "Деп-чарт"], ...(r?.stage === "season" ? [["market", "Обмены"]] : [])], pane)}
 ${pane === "depth" ? depthView() : pane === "market" ? marketList() : pane === "watch" && !watchIds().length ? empty("Нажмите «Следить» в профиле игрока. Список сохранится во всех лигах.") : picker()}`;
}
function volumePeriod() {
  const week = Math.min(18, data.current);
  if (!week) return "До начала регулярки · по OVR";
  if (!players.some((p) => !p.inactive && p.volume3 != null))
    return "За сезон " + data.season;
  return `Сезон ${data.season} · ${week === 1 ? "неделя 1" : "недели " + Math.max(1, week - 2) + "–" + week}`;
}
const depthHint =
  "Сначала сравниваем действия за нынешний клуб в последние три недели регулярки, включая текущую. При равенстве смотрим весь сезон, затем OVR. Если нет данных за три недели, берём сезон. Травмированные и отстранённые идут отдельно. Это прогноз, тренер может выставить другой состав.";
function depthBlock(abbr, role, selected = "") {
  const group = players
    .filter((p) => p.team === abbr && p.pos === role && !p.inactive)
    .sort((a, b) => (a.depth ?? 999) - (b.depth ?? 999) || b.ovr - a.ovr);
  if (!group.length) return "";
  const peak = Math.max(1, ...group.map((p) => p.volume3 ?? p.volume ?? 0));
  const any = group.some((p) => (p.volume3 || p.volume) > 0);
  return `<section class="depthGroup ${role}">
 <div class="depthHead"><b>${role}</b><span>${any ? groupLabels[role] : "Без действий · по OVR"}</span><span>OVR</span></div>
 ${group
   .map((p) => {
     const x = p.volume3 ?? p.volume;
     const i = owner(p.id);
     const status =
       availability(p) ||
       (r && r.stage !== "lobby"
         ? i < 0
           ? "Свободен"
           : i === r.me
             ? '<span class="light">Мой состав</span>'
             : team(i)
         : "");
     return btn(
       "profile:" + p.id,
       `<div class="orderNum">${roleTag(p)}</div>${face(p)}
 <div class="grow cut"><div class="cut pname">${esc(p.name)}</div>
 <div class="clubNote cut">${status || "#" + p.no + " · " + ageText(p.age)}</div>
 <div class="spark"><i style="width:${(100 * (x || 0)) / peak}%"></i></div></div>
 <b class="usage">${x ?? "—"}</b><span class="rate">${p.ovr ?? "—"}</span>`,
       "depthRow" + (selected === p.id ? " selected" : ""),
     );
   })
   .join("")}</section>`;
}
function depthView() {
  const teams = clubList();
  if (!teams.length || !players.some((p) => depthRole(p)))
    return empty("Нет данных по ролям. Дождитесь обновления ростеров.");
  const current =
    teams.find((p) => p.team === depthTeam) ||
    teams.find((p) => p.team === "KC") ||
    teams[0];
  depthTeam = current.team;
  const opp = hasSchedule()
    ? " · Нед. " + r.week + " " + esc(r.feed.opponents[depthTeam] || "BYE")
    : "";
  return `<div class="stack">
 <div class="clubTop hero"><img src="${esc(club(current))}" alt=""><div class="grow">
 <div class="kicker">${esc(current.division || "MEGA")}${opp}</div>
 <label class="teamPicker"><b class="cut">${esc([current.city, current.clubName].filter(Boolean).join(" ") || depthTeam)}</b>${ic("down")}${sel("depthTeam", clubOptions(), depthTeam)}</label>
 </div>${btn("cycleTeam:-1", ic("next"), "square ghost backwards", false, "Предыдущий клуб")}${btn("cycleTeam:1", ic("next"), "square ghost", false, "Следующий клуб")}</div>
 <div class="between"><div><b>Прогноз по позициям</b><small>${volumePeriod()}</small></div>${btn("explainDepth", "Как считаем", "plain light small")}</div>
 ${slotTabs("depthPos", depthPos)}
 ${
   positions
     .filter((k) => depthPos === "all" || k === depthPos)
     .map((k) => depthBlock(depthTeam, k))
     .join("") || empty("На этой позиции нет игроков")
 }</div>`;
}
function depthProfile(p) {
  if (p.inactive || (p.volume == null && !p.depth))
    return empty("Нет актуальных данных по клубу");
  return `<div class="stack"><div class="between"><div><b>${esc(p.clubName || p.team)} · прогноз</b><small>${volumePeriod()}</small></div>${btn("fullChart:" + p.team, "Весь клуб " + ic("next"), "slim light")}</div>
 <div class="small">${depthRole(p) ? `${roleTag(p)} ${esc(p.name)} · №${p.depth} среди ${p.pos} в ${esc(p.team)}` : "Место в клубе пока не оценено"}</div>
 ${depthBlock(p.team, p.pos, p.id)}<p class="small">${depthHint}</p></div>`;
}
// Match the scoring rules in analytics.outlook: a final without a stat line is
// a real zero. Until then, a missing score is distinct from a recorded zero.
function weekLine(p) {
  const [projection, , , status] = estimates(p);
  const opponent = r.feed.opponents?.[p.team] || teamOpp(p);
  const final = r.stage === "done";
  const scores = (final ? r.results.at(-1)?.scores : r.feed.scores) || {};
  const recorded =
    scores[p.id] != null ||
    r.feed.finished?.includes(p.team) ||
    (opponent && r.feed.total && r.feed.done === r.feed.total);
  const bye = status === "bye" || (hasSchedule() && !opponent && !p.inactive);
  const unavailable =
    !recorded && (p.inactive || out(p) || status === "out" || bye);
  const matchup = unavailable
    ? availability(p) ||
      '<span class="warn">' + (bye ? "BYE" : "Вне игры") + "</span>"
    : esc(opponent || "—");
  return {
    projection: final ? null : projection,
    actual: recorded ? (scores[p.id] ?? 0) : null,
    unavailable,
    matchup,
  };
}
function weekSummary(i) {
  const ids = r.members[i].roster.slice(0, startingSlots.length);
  const lines = ids.map((id) => weekLine(by[id]));
  const played = lines.filter((x) => x.actual != null).length;
  const missing = lines.filter(
    (x) => x.actual == null && x.projection == null,
  ).length;
  const outlook = r.outlook?.[i];
  const known = lines.length - missing;
  const estimates = lines.filter((x) => x.projection != null);
  const inactive = ids.filter((id, j) => lines[j].unavailable);
  return {
    played,
    missing,
    inactive,
    raw: estimates.length
      ? estimates.reduce((n, x) => n + x.projection, 0)
      : null,
    unestimated: lines.length - estimates.length,
    actual: played || r.stage === "done" ? r.points[i] : null,
    projected:
      known && r.stage === "season"
        ? (outlook?.points ??
          lines.reduce((v, x) => v + (x.actual ?? x.projection ?? 0), 0))
        : null,
  };
}
function seasonRow(p, index, editable) {
  const { actual, projection, matchup, unavailable } = weekLine(p);
  const done = r.stage === "done";
  const assigned = slot(index);
  const profile = `<span class="slotName">${tag(assigned)}</span>${face(p)}
    <span class="grow"><span class="pname">${esc(p.name)}</span><span class="meta">${roleTag(p)} ${esc(p.team)} <span class="opp">${matchup}</span></span></span>`;
  return `<div class="seasonRow totalsGrid${unavailable && index < 7 ? " unavailable" : ""}" data-player="${esc(p.id)}">
    ${btn("profile:" + p.id, profile, "rowProfile")}
    ${done ? "" : `<b class="rowProjection ${projection == null || unavailable ? "muted" : ""}">${num(projection)}</b>`}
    <b class="rowActual ${actual == null ? "muted" : actual < 0 ? "danger" : ""}">${num(actual)}</b>
    ${editable ? btn("swap:" + p.id, ic("trade"), "moveBtn", false, "Заменить · " + p.name) : ""}</div>`;
}
function seasonGroup(ids, offset, editable) {
  const start = offset === 0;
  const live = r.stage === "season";
  return `<section class="seasonGroup${editable ? " editable" : ""}${live ? "" : " finalScores"}">
    <div class="groupLabels totalsGrid"><b>${start ? "Старт" : "Запас"} <span>${ids.length}${start ? "" : " · вне зачёта"}</span></b>
    ${live ? btn("forecastHelp", "Прогноз", "plain", false, "Как считаем прогноз FP") : ""}<span>Факт</span>${editable ? "<span></span>" : ""}</div>
    ${ids.map((id, i) => seasonRow(by[id], i + offset, editable)).join("")}</section>`;
}
function rosterOverview(t, editable) {
  const ownTeam = r.me === teamView;
  const live = r.stage === "season";
  const { played, projected, actual, inactive, raw, unestimated, missing } =
    weekSummary(teamView);
  const liveTotal =
    live &&
    played > 0 &&
    played < 7 &&
    !missing &&
    r.feed.done !== r.feed.total;
  const alert = inactive
    .map((id) => {
      const p = by[id],
        label = `<span class="cut">${esc(p.name)} · ${weekLine(p).matchup}</span>`;
      return editable
        ? btn(
            "swap:" + id,
            label + "Заменить" + ic("next"),
            "lineupAlert",
            false,
            "Заменить " + p.name,
          )
        : `<div class="lineupAlert">${label}</div>`;
    })
    .join("");
  const playing = r.pairs.some((pair) => pair.includes(teamView));
  const status = t.bye
    ? "Сразу в полуфинале"
    : !live
      ? "Сезон завершён"
      : !playing
        ? "Вне плей-офф"
        : openWeek()
          ? "Состав открыт"
          : "Состав закрыт";
  return `<div class="hero weekCard">
    <div class="row rosterHead">${badge(teamView, 42)}
      <div class="grow"><label class="teamPicker"><b class="cut">${team(teamView)}</b>${ic("down")}
      ${sel(
        "team",
        r.members.map((m, i) => [i, m.name + (i === r.me ? " · Вы" : "")]),
        teamView,
      )}</label>${contact(teamView, true)}</div>
      ${ownTeam && live ? btn("avatar", "Аватарка", "slim ghost") : !ownTeam && own() ? btn("view:" + r.me, "Мой состав", "slim ghost") : ""}</div>
    <div class="between weekState"><b>${labelWeek()}</b><span class="${editable ? "light" : ""}">${status}</span></div>
    <div class="weekFigures">
      ${live ? btn("forecastHelp", `<span>Прогноз · FP</span><strong class="light">${num(raw)}</strong>`, "weeklyProjection", false, "Прогноз старта " + num(raw) + " FP. Как считаем") : ""}
      <div><span>Факт · FP</span><strong class="weeklyActual">${num(actual)}</strong></div>
      ${live ? `<div><span>Сыграли</span><strong>${played}<em> / 7</em></strong></div>` : ""}</div>
    ${liveTotal ? `<div class="between liveTotal"><span>Ожидаемый итог с учётом сыгранных матчей</span><b>${num(projected)} FP</b></div>` : ""}
    ${live && unestimated ? `<small class="warn">${raw == null ? "Пока нет прогноза по старту." : "Неполный прогноз. Без оценки в старте — " + unestimated + "."}</small>` : ""}
    ${live ? alert : ""}
    </div>`;
}
function roster() {
  const t = r.members[teamView];
  if (!t) return empty("Команды пока нет");
  if (r.stage === "draft") return draftRoster(t);
  const picker = sel(
    "team",
    r.members.map((m, i) => [i, m.name]),
    teamView,
  );
  if (r.stage === "lobby")
    return `<div class="stack">${picker}<div class="row rosterHead">${badge(teamView, 44)}<div class="grow">${contact(teamView)}</div>${teamView === r.me ? btn("avatar", "Аватарка", "slim ghost") : ""}</div>${empty("Состав появится после первых пиков")}</div>`;
  const editable = canPlay() && teamView === r.me && openWeek();
  const market = canPlay() && openWeek();
  return `<div class="seasonRoster">
   <aside class="stack">${rosterOverview(t, editable)}
   ${market ? `<div class="rosterActions stack">${editable ? budgetPanel() : btn("free", "Свободные", "slim primary")}${tradeCards()}</div>` : ""}</aside>
   <div class="seasonLists">
   ${seasonGroup(t.roster.slice(0, 7), 0, editable)}
   ${seasonGroup(t.roster.slice(7), 7, editable)}
   ${editable ? '<small class="changeTip">Нажмите ⇄ рядом с игроком, чтобы посмотреть варианты замены.</small>' : ""}
   </div></div>`;
}
function swapSheet(id) {
  if (!openWeek() || !canPlay() || teamView !== r.me) return;
  const ids = own().roster,
    i = ids.indexOf(id);
  if (i < 0) return;
  const p = by[id],
    current = weekLine(p);
  const fits = (p, k) => k >= 7 || fitsPosition(p, slot(k));
  const choices = ids
    .flatMap((other, j) => {
      const target = by[other];
      if (i === j || !fits(p, j) || !fits(target, i)) return [];
      const line = weekLine(target);
      const change = i < 7 !== j < 7;
      const delta =
        change && current.projection != null && line.projection != null
          ? (i < 7 ? 1 : -1) * (line.projection - current.projection)
          : null;
      return [{ target, line, j, change, delta }];
    })
    .sort(
      (a, b) =>
        Number(b.change) - Number(a.change) ||
        (b.delta ?? -Infinity) - (a.delta ?? -Infinity),
    );
  const rows = choices
    .map(({ target, line, j, change, delta }) => {
      const plus = delta > 0 ? "+" : "";
      const note = change
        ? delta == null
          ? "Нет прогноза"
          : plus + num(delta) + " FP"
        : "Без изменения";
      return btn(
        "moveTo:" + id + ":" + target.id,
        `${tag(slot(j))}<span class="grow"><b>${esc(target.name)}</b><small>${esc(target.team)} · ${line.matchup} · ${num(line.projection)} FP</small></span><span class="delta ${delta > 0 ? "light" : delta < 0 ? "danger" : ""}">${note}<small>${change ? (i < 7 ? "В старт" : "В запас") : "Поменять"}</small></span>`,
        "swapTarget",
      );
    })
    .join("");
  popup(
    "Замена",
    `<div id="swapPreview" class="stack">
    <div class="hero row">${face(p)}<div class="grow"><b>${esc(p.name)}</b><small>${slot(i)} · ${esc(p.team)} · ${current.matchup}</small></div><b class="light">${num(current.projection)} FP</b></div>
    ${choices.length ? "<p>Справа показано изменение прогноза старта. Нажмите на игрока, чтобы поменять их местами.</p>" : "<p>В составе нет подходящей замены на эту позицию.</p>"}
    <div>${rows}</div>
    ${btn("close", "Отмена", "ghost")}</div>`,
  );
}
function game() {
  const live = history < 0 && r.stage === "season";
  const result =
    history >= 0
      ? r.results[history]
      : r.stage === "done"
        ? r.results.at(-1)
        : r;
  const pair = result.pairs[pairIndex] || result.pairs[0];
  if (!pair) return empty("Ждём начала сезона");
  const [a, b] = pair,
    lineups = result.lineups || r.members.map((t) => t.roster.slice(0, 7));
  const finished = !live || (r.feed.total > 0 && r.feed.done === r.feed.total);
  const summary = live ? { [a]: weekSummary(a), [b]: weekSummary(b) } : {};
  const ahead =
    live &&
    !finished &&
    !r.feed.done &&
    !summary[a].played &&
    !summary[b].played;
  const shown = (i) =>
    ahead ? summary[i].projected : live ? summary[i].actual : result.points[i];
  const title = ahead
    ? "Прогноз · FP"
    : finished
      ? "Итог · FP"
      : "Набрано · FP";
  function clubScore(i, other) {
    const n = shown(i),
      lead = n != null && (ahead || n > (shown(other) ?? 0));
    return `<div>${btn("view:" + i, badge(i, 42) + `<b>${team(i)}</b>`, "scoreTeam", false, "Текущий состав · " + r.members[i].name)}
    <div class="clock ${lead ? "light" : ""}">${num(n)}</div>${contact(i, true)}</div>`;
  }
  function side(i, j) {
    const p = by[lineups[i][j]];
    const { actual, projection, matchup } = live
      ? weekLine(p)
      : { actual: result.scores?.[p.id] ?? 0 };
    const label = live ? `<small>${esc(p.team)} · ${matchup}</small>` : "";
    const score = live
      ? `<span class="gameFP"><b class="light">${num(projection)}</b><span>${num(actual)}</span></span>`
      : `<b class="light">${num(actual)}</b>`;
    return btn(
      "profile:" + p.id,
      face(p) +
        `<div class="grow"><div class="gameName">${esc(p.name)}</div>${label}${score}</div>`,
      "",
      false,
      p.name +
        " · " +
        (live ? "прогноз " + num(projection) + " · " : "") +
        "факт " +
        num(actual),
    );
  }
  return `<div class="stack">${r.stage === "done" ? `<div class="hero"><span class="kicker">Чемпион MEGA Fantasy</span><h1>${team(r.champion)}</h1></div>` : ""}
   ${live && own()?.bye ? '<div class="box light">Вы пропускаете этот раунд. Ваша команда уже в полуфинале.</div>' : ""}
   <div class="actions matchSelect">${sel("history", [...(r.stage !== "done" ? [[-1, labelWeek()]] : []), ...r.results.map((x, i) => [i, "Неделя " + x.week]).reverse()], history < 0 && r.stage === "done" ? r.results.length - 1 : history)}
   ${
     result.pairs.length < 2
       ? ""
       : `<label class="matchPicker">${pair.includes(r.me) ? "Мой матч" : "Матч " + (pairIndex + 1) + " из " + result.pairs.length}${ic("down")}${sel(
           "pair",
           result.pairs.map(([i, j], k) => [
             k,
             r.members[i].name + " vs " + r.members[j].name,
           ]),
           pairIndex,
         )}</label>`
   }</div>
   <div class="hero stack matchCard"><div class="between"><b class="kicker">${title}</b><small>${live ? (openWeek() ? "Составы открыты" : "Составы закрыты") : "Неделя " + result.week}</small></div>
    <div class="match">${clubScore(a, b)}<b class="small">VS</b>${clubScore(b, a)}</div>
    ${forecastMatch(a, b, ahead, summary)}
    ${live ? `<div class="center small">NeonSportz · ${r.feed.done || 0} из ${r.feed.total || "—"} матчей · ${r.feed.stamp ? new Date(r.feed.stamp * 1000).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "—"}</div>` : ""}</div>
    <div>${live ? `<div class="matchLabels">${btn("forecastHelp", "Прогноз", "plain light")}<span>Факт</span></div>` : ""}
    ${Array.from({ length: 7 }, (_, i) => `<div class="lineup">${side(a, i)}<div class="center">${tag(slot(i))}</div>${side(b, i)}</div>`).join("")}</div>
    ${r.results.length ? btn("weekly:" + (history < 0 ? r.results.length - 1 : history), "Отчёт · неделя " + r.results[history < 0 ? r.results.length - 1 : history].week, "full light") : ""}
    ${btn("page:roster", "Перейти к составу", "full")}</div>`;
}
function table() {
  const header = `<div class="between"><h2>Турнирная таблица</h2>${btn("archive", "История", "slim light", false, "История и рекорды")}</div>${tabs(
    "tabLeague",
    [
      ["ranks", "Таблица"],
      ["power", "Power"],
      ["po", "Плей-офф"],
      ["max", "Max PF"],
      ["reports", "Итоги"],
    ],
    tablePane,
  )}`;
  if (tablePane === "power") return header + powerPage();
  if (tablePane !== "ranks")
    return (
      header +
      (tablePane === "po"
        ? bracket()
        : tablePane === "max"
          ? efficiency()
          : r.results.length
            ? `<div class="stack">${[...r.results]
                .reverse()
                .map((x) =>
                  btn(
                    "weekly:" + r.results.indexOf(x),
                    "Неделя " + x.week + " · " + (x.awards?.[0]?.[0] || "Итог"),
                    "full",
                  ),
                )
                .join("")}</div>`
            : empty("Итоги появятся после первой недели"))
    );
  const po = spots(r),
    place = r.table.findIndex((t) => t.team === r.me) + 1;
  const started = !!r.results.length,
    final = r.week >= firstPO(r);
  const info =
    !place || !started
      ? `Плей-офф с ${firstPO(r)}-й недели`
      : final
        ? place <= po
          ? "Вышли в плей-офф"
          : "Не вышли в плей-офф"
        : place <= po
          ? "В зоне плей-офф"
          : "Вне зоны плей-офф";
  return `${header}<div class="stack">
   ${btn("tabLeague:po", `<div class="grow cut">${place && started ? "Ваше место · " + place + " из " + r.n : "Мест в плей-офф · " + po}<small class="${started && place > po ? "warn" : "light"}">${info}</small></div><b>Сетка</b>${ic("next")}`, "hero full rankSummary")}
   <div class="scroll"><table class="standings"><tr><th>Команда</th><th>В–П–Н</th><th>Очки</th><th>Против</th></tr>
 ${r.table.map((row, i) => `${i === po && started ? `<tr class="qualification"><td colspan="4">Граница плей-офф · топ-${po}</td></tr>` : ""}<tr class="${row.team === r.me ? "myStanding light" : ""}"><td>${btn("view:" + row.team, `<span>${i + 1}</span>${badge(row.team, 23)}<b>${team(row.team)}</b>`, "plain")}</td><td>${row.w}–${row.l}–${row.d}</td><td>${num(row.pf)}</td><td>${num(row.pa)}</td></tr>`).join("")}</table></div>
 <p class="small">Регулярка до ${firstPO(r) - 1}-й недели. Плей-офф с ${firstPO(r)}-й. Финал — неделя ${r.end}.</p>
 ${waiverEntry()}
 ${r.picks.length ? "<details><summary>Драфтборд</summary>" + board() + "</details>" : ""}<h3>Сделки</h3>${r.log.map((x) => `<div class="box">${esc(x)}</div>`).join("") || empty("Пока нет сделок")}</div>`;
}
const colors = {
  NYJ: "#006b51",
  MIA: "#01828a",
  KC: "#ae152f",
  ATL: "#a12136",
  DET: "#086caa",
  JAX: "#006574",
  BUF: "#254ea9",
  CHI: "#aa4c1c",
  SF: "#a72b39",
  BAL: "#4b357c",
  PHI: "#006465",
  GB: "#205745",
  MIN: "#614395",
  CIN: "#b94d1f",
};
function details(p) {
  const lines = profilePrev ? p.stats : p.recent;
  if (!lines?.length) return empty("За этот сезон матчей пока нет");
  const stats = [
    ["Ярды пасом", 0],
    ["Пасовые тачдауны", 1],
    ["Перехваты", 2],
    ["Попытки выноса", 3],
    ["Ярды выносом", 4],
    ["Тачдауны выносом", 5],
    ["Приёмы", 6],
    ["Ярды на приёме", 7],
    ["Тачдауны на приёме", 8],
  ];
  return `<div class="stack">${stats
    .filter(([_, i]) => (p.pos === "QB" ? i < 6 : i > 2 || lines[i]))
    .map(
      ([k, i]) =>
        `<div class="between"><span class="summary">${k}</span><b>${lines[i]}</b></div>`,
    )
    .join("")}</div>`;
}
function attrs(p) {
  let keys = [
    "Скорость",
    "Ускорение",
    "Ловкость",
    "Сила",
    "Чтение игры",
    "Выносливость",
    ...(p.pos === "QB"
      ? ["Сила броска", "Короткий пас", "Средний пас", "Дальний пас"]
      : p.pos === "RB"
        ? ["Контроль мяча", "Выход из захвата", "Финты", "Ловля"]
        : ["Ловля", "Ловля в контакте", "Выход с линии", "Прыжок"]),
  ];
  return `<div class="stack"><div class="between"><h3>Madden 27</h3><span class="warn">${p.ovr} OVR</span></div>${keys.map((k, i) => `<div class="row"><span class="summary" style="width:44%">${k}</span><span class="bar"><i style="width:${Number(p.ratings[i]) || 0}%"></i></span><b>${p.ratings[i] ?? "—"}</b></div>`).join("")}<small>Текущие характеристики Madden. Не влияют на ADR.</small></div>`;
}
function graph(lines) {
  if (!lines) return empty("Загружаем игры…");
  if (lines.error) return `<p class="small">${esc(lines.error)}</p>`;
  if (!lines.length) return empty("Нет матчей в регулярке");
  const max = Math.max(1, ...lines.map((x) => Math.abs(x.pts)));
  return `<div class="box"><div class="between"><b>Очки по неделям</b><span id="barstat" class="light">${num(lines.at(-1).pts)} FP</span></div>
 <div class="chart">${Array.from(
   { length: Math.max(1, ...lines.map((x) => x.week)) },
   (_, j) => {
     const x = lines.find((x) => x.week === j + 1);
     return btn(
       "bar:" + (j + 1) + ":" + (x?.pts ?? ""),
       `<i style="height:${x ? Math.max(3, Math.round((73 * Math.abs(x.pts)) / max)) : 2}px;${!x ? "background:#43516b" : x.pts < 0 ? "background:#ff789b" : ""}"></i><small>${j + 1}</small>`,
       "",
       false,
       "Неделя " + (j + 1),
     );
   },
 ).join("")}</div></div>`;
}
function gamelog(p, lines) {
  if (!lines?.length) return graph(lines);
  const keys = p.pos === "QB" ? [0, 1, 2, 4, 5] : [3, 4, 5, 6, 7, 8],
    names = [
      "Пас, ярд",
      "TD",
      "INT",
      "Вынос",
      "Ярд",
      "TD",
      "Приём",
      "Ярд",
      "TD",
    ];
  return `<div class="scroll"><table><tr><th>Нед.</th><th>Матч</th><th>FP</th>${keys.map((k) => "<th>" + names[k] + "</th>").join("")}</tr>
 ${[...lines]
   .reverse()
   .map(
     (x) =>
       `<tr><td>${x.week}</td><td>${esc(x.opp || "—")}<small>${esc(x.score)}</small></td><td class="light">${num(x.pts)}</td>${keys.map((k) => "<td>" + x.stats[k] + "</td>").join("")}</tr>`,
   )
   .join("")}</table></div>`;
}
function renderProfile() {
  const p = by[profileId];
  if (!p) return;
  let prevPts = profilePrev ? p.pts : p.current,
    g = profilePrev ? p.games : p.played,
    adr = p.adr,
    relative = adr
      ? players.filter((x) => x.pos === p.pos && x.adr && x.adr <= adr).length
      : "—";
  let key = p.id + "/" + data.season + "/" + profilePrev;
  if (["overview", "games"].includes(profileTab) && logs[key] === undefined) {
    logs[key] = false;
    api("profile", { season: data.season, id: p.id, previous: profilePrev })
      .then((v) => (logs[key] = v))
      .catch((e) => (logs[key] = { error: e.message }))
      .finally(() => {
        if (sheet.open && profileId === p.id) renderProfile();
      });
  }
  let i = owner(p.id),
    queued = r?.queue?.includes(p.id),
    actions = "";
  let fit = null;
  if (own() && i < 0 && r.stage === "draft" && !p.inactive) {
    fit = draftFit(own().roster, p, r.turn === r.me ? r.repickAt : null);
    actions =
      btn(
        "queue:" + p.id,
        ic("star"),
        "square " + (queued ? "chosen" : ""),
        false,
        "В очередь",
      ) +
      btn(
        "pick:" + p.id,
        fit.error
          ? "Пик недоступен"
          : mine()
            ? "Выбрать на драфте"
            : sleeping()
              ? "Ночная пауза"
              : "Ждём вашего хода",
        "main",
        !mine() || !!fit.error,
      );
  }
  if (
    openWeek() &&
    canPlay() &&
    i === r.me &&
    (r.trading !== false || listed(p))
  )
    actions = btn(
      (listed(p) ? "unlist:" : "tradeBlock:") + p.id,
      listed(p) ? "Снять с обмена" : "Выставить на обмен",
      "main",
    );
  if (
    openWeek() &&
    canPlay() &&
    i !== r.me &&
    !p.inactive &&
    (i < 0 ||
      (r.trading !== false &&
        !r.members[i].bot &&
        (r.members[i].bye || r.pairs.flat().includes(i))))
  )
    actions = btn(
      "deal:" + p.id,
      i < 0 ? "Подать заявку" : "Предложить обмен",
      "main",
    );
  let name = p.name.split(" "),
    first = name.shift();
  modal(`<div class="portrait" data-no="${Number(p.no)}" style="--team:${colors[p.team] || "#344d82"}">${photo(p, "headshot")}
 <div class="ovr"><b>${p.ovr}</b> OVR</div>
 <h1>${esc(first)}<br>${esc(name.join(" "))}</h1><div class="meta"><img alt="" src="${esc(club(p))}">${esc(p.team)} · ${esc(depthRole(p) || p.pos)} · #${p.no} · ${ageText(p.age)}</div></div>
 <div class="pad" style="padding-top:0">
 <div class="between small"><span class="${i < 0 ? "light" : "blue"}">${p.inactive ? "Вне ростера" : i >= 0 ? "В составе · " + team(i) : r ? "Свободен" : "MEGA"}</span><span class="right">${p.injury ? "Травма · " + p.injury + " нед." : availability(p) || "ADR №" + (adr ?? "—") + (adr ? " · №" + relative + " среди " + p.pos : "")}${r?.adp?.[p.id] ? " · ADP " + r.adp[p.id] : ""}</span></div>
 ${fit ? `<p class="draftFit ${fit.error ? "warn" : "light"}">${fit.error ? esc(fit.error) : "После выбора в Fantasy · " + fit.label}</p>` : ""}
 ${extraButtons(p)}
 ${tabs(
   "prof",
   [
     ["overview", "Обзор"],
     ["games", "Матчи"],
     ["ratings", "Рейтинги"],
     ["depth", "Деп-чарт"],
   ],
   profileTab,
 )}
 ${
   profileTab === "depth"
     ? depthProfile(p)
     : profileTab === "ratings"
       ? attrs(p)
       : `<div class="stack">${profileTab === "overview" ? matchupInfo(p) : ""}<div class="filters">${[false, true].map((v) => btn("year:" + Number(v), "Сезон " + (data.season - Number(v)), v === profilePrev ? "on" : "")).join("")}</div>
 ${metrics([
   [num(prevPts), "Очки FP"],
   [avg(prevPts, g), "За игру"],
   [g, "Игр"],
   [
     (profilePrev ? p.stats : p.recent)?.length
       ? [1, 5, 8].reduce(
           (a, k) => a + (profilePrev ? p.stats : p.recent)[k],
           0,
         )
       : "—",
     "Тачдауны",
   ],
 ])}
 ${profileTab === "overview" ? graph(logs[key]) + details(p) : gamelog(p, logs[key])}</div>`
 }</div>
 ${actions ? '<div class="pickbar">' + actions + "</div>" : ""}`);
}
function draftManager(title, body) {
  popup(title, `<div class="stack" id="draftManager">${body}</div>`);
  sheet.scrollTop = 0;
}
function pickInfo(k) {
  const x = r.picks[k],
    p = by[x.id];
  return `<span class="pickIndex">${pickLabel(k)}<small>№${k + 1}</small></span>
    <span class="grow cut">${esc(p.name)}<small class="cut">${team(x.team)}${x.auto ? " · Авто" : x.commissioner ? " · Ком." : ""}</small></span>${roleTag(p)}`;
}
function pickSummary(k) {
  return `<div class="hero row">${pickInfo(k)}</div>`;
}
function pickTarget(at) {
  const i = at < 0 ? r.turn : r.picks[at].team;
  const ids = r.members[i].roster.filter((x) => x !== r.picks[at]?.id);
  return { i, ids };
}
function openPickList(at) {
  const previous = at === "history";
  let info = "";
  if (!previous) {
    const { i, ids } = pickTarget(at);
    const needs = draftLayout(ids).needs;
    info = `<div class="hero stack"><div class="row">${badge(i, 32)}<b class="cut">${team(i)}</b><b class="light">${pickLabel(at < 0 ? currentPick() : at)}</b></div>
      ${at < 0 ? "" : `<small>Заменяем · ${esc(by[r.picks[at].id].name)}</small>`}
      <small>${ids.length}/12 · ${needs ? "Нужны в старт · " + needs : "Старт собран"} · QB ${ids.filter((x) => by[x].pos === "QB").length}/2</small></div>`;
  }
  const filters = previous
    ? [["", "Все команды"], ...r.members.map((m, i) => [i, m.name])]
    : [["", "Все позиции"], ...positions.map((p) => [p, p])];
  draftManager(
    previous
      ? "Исправить пик"
      : at < 0
        ? "Выбрать за команду"
        : "Заменить игрока",
    info +
      `<div class="pickSearch"><input type="search" id="pickSearch" aria-label="Поиск" placeholder="${previous ? "Пик или игрок" : "Игрок или клуб"}">${sel("pickFilter", filters, "")}</div>
    <div class="adminChoices" id="pickList" data-at="${at}"></div>` +
      (previous
        ? "<small>Выберите пик, чтобы посмотреть варианты исправления.</small>"
        : at < 0
          ? ""
          : btn("pickHistory:" + at, "Назад", "plain slim")),
  );
  renderAdminChoices();
}
function renderAdminChoices() {
  const list = $("#pickList"),
    mode = list.dataset.at,
    filter = $("#pickFilter").value,
    q = normalizeQuery($("#pickSearch").value);
  let rows = [];
  if (mode === "history") {
    for (let k = r.picks.length - 1; k >= 0; k--) {
      const x = r.picks[k],
        p = by[x.id];
      if (!p || (filter !== "" && x.team !== +filter)) continue;
      if (
        q &&
        ![
          p.name,
          p.team,
          r.members[x.team].name,
          pickLabel(k),
          "№" + (k + 1),
        ].some((t) => normalizeQuery(t).includes(q))
      )
        continue;
      rows.push(
        btn("pickHistory:" + k, pickInfo(k) + ic("next"), "pickChoice"),
      );
    }
  } else {
    const { ids } = pickTarget(+mode);
    const fit = {};
    for (const p of players) {
      if (p.inactive || owner(p.id) >= 0 || (filter && p.pos !== filter))
        continue;
      if (
        q &&
        !normalizeQuery([p.name, p.team, p.clubName, p.pos].join(" ")).includes(
          q,
        )
      )
        continue;
      const f = (fit[p.pos] ??= draftFit(
        ids,
        p,
        +mode < 0 ? r.repickAt : +mode,
      ));
      rows.push(
        btn(
          "selectCandidate:" + mode + ":" + p.id,
          `${roleTag(p)}<span class="grow cut">${esc(p.name)}<small class="cut">${esc(p.team)} · ADR ${p.adr ?? "—"}</small></span><small class="pickFit">${f.error || f.label}</small>`,
          "pickChoice",
          !!f.error,
        ),
      );
    }
  }
  list.innerHTML =
    rows.join("") || empty("Никого не нашли. Измените поиск или фильтр.");
  list.scrollTop = 0;
}
function pickHistory(at) {
  draftManager(
    "Пик " + pickLabel(at),
    pickSummary(at) +
      btn("assignPlayer:" + at, "Заменить игрока", "primary") +
      btn("askReturn:" + at, "Вернуть ход команде", "ghost") +
      "<small>Оба варианта сохранят остальные пики и время текущего хода.</small>" +
      btn("askRewind:" + at, "Откатить с этого пика", "ghost danger") +
      "<small>Отменит выбранный пик и все последующие. Сначала покажем список.</small>" +
      btn("manageBoard", "Ко всем пикам", "plain slim"),
  );
}
function confirmCorrection(at, rewind) {
  const i = r.picks[at].team,
    count = r.picks.length - at;
  const undoList = rewind
    ? `<div class="warn">Пиков к отмене — ${count}. Все игроки ниже вернутся в пул.</div>
    <div class="adminChoices previewPicks">${r.picks
      .slice(at)
      .map((_, k) => `<div class="pickChoice">${pickInfo(at + k)}</div>`)
      .join("")}</div>`
    : pickSummary(at) +
      `<p>Игрок вернётся в пул. Команда ${team(i)} получит полное время на повторный выбор. Затем продолжим с пика ${pickLabel(r.picks.length)} с оставшимся временем.</p>`;
  draftManager(
    rewind ? "Откатить с " + pickLabel(at) + "?" : "Повторить один пик?",
    undoList +
      `<small>Драфт останется на паузе. ${rewind ? "Следующий ход · " + team(i) : "Все остальные пики сохранятся."}</small>` +
      btn(
        (rewind ? "applyRewind:" : "applyReturn:") + at,
        rewind ? "Отменить пики · " + count : "Вернуть ход",
        rewind ? "ghost danger" : "primary",
      ) +
      btn("pickHistory:" + at, "Назад", "plain slim"),
  );
}
function confirmPlayer(at, id) {
  const { i, ids } = pickTarget(at),
    p = by[id],
    editing = at >= 0;
  const isLast = !editing && currentPick() === r.n * rosterSize - 1;
  draftManager(
    editing ? "Подтвердить замену" : "Подтвердить выбор",
    `<div class="hero stack"><div class="row">${badge(i, 32)}<b class="grow cut">${team(i)}</b><b class="light">${pickLabel(editing ? at : currentPick())}</b></div>
      ${editing ? "<small>В пул · " + esc(by[r.picks[at].id].name) + "</small>" : ""}
      <div class="row">${face(p)}<b class="grow cut">${esc(p.name)}<small>${esc(p.team)} · ${draftFit(ids, p, editing ? at : r.repickAt).label}</small></b>${roleTag(p)}</div></div>
      <small>${editing ? "Заменится только этот пик. Остальные пики и таймер сохранятся." : isLast ? "Это последний пик. Драфт завершится." : "Драфт останется на паузе, если все составы ещё не заполнены."}</small>` +
      btn(
        "commitCandidate:" + at + ":" + id,
        editing ? "Заменить игрока" : "Подтвердить пик",
        "primary",
      ) +
      btn("assignPlayer:" + at, "Назад", "plain slim"),
  );
}
function confirmOp(op, title, desc) {
  popup(title, "<p>" + desc + "</p>" + btn("ok:" + op, "Подтвердить", "main"));
}
document.addEventListener("input", (e) => {
  if (["fromWeek", "endWeek"].includes(e.target.id)) recalcFormat();
  if (e.target.id === "compareQuery") compareSearch();
  if (e.target.id === "mockSearch") mockRows();
  if (e.target.id === "pickSearch") renderAdminChoices();
  if (e.target.id === "waiverSearch") waiverRows();
  if (["start", "end"].includes(e.target.id)) timePreview();
  if (e.target.id === "query") {
    q = e.target.value;
    limit = 35;
    $("#list").innerHTML = rows();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "powerPeriod") {
    powerWeek = Number(e.target.value);
    draw(true);
    return;
  }
  let x = e.target.value;
  if (filterDraft && e.target.id.startsWith("filter-")) {
    const id = e.target.id.slice(7);
    if (x) filterDraft[id] = x;
    else delete filterDraft[id];
    previewCount();
    return;
  }
  switch (e.target.id) {
    case "cap":
    case "poCount":
    case "addBot":
      recalcFormat(e.target.id === "cap");
      return;
    case "fixed":
      showSeats();
      return;
    case "draftBot":
      $("#minimumField").innerHTML = "";
      refreshPlan();
      return;
    case "pace":
    case "quietMode":
    case "quietStart":
    case "quietEnd":
      updatePace();
      return;
    case "draftMin":
    case "draftMode":
      refreshPlan();
      return;
    case "waiverWeek":
    case "waiverTeam":
      return waiverRows();
    case "pickFilter":
      return renderAdminChoices();
    case "mockN":
      mockSeats();
      return;
    case "mockPos":
      mockRows();
      return;
    case "n":
    case "secs":
      timePreview();
      return;
    case "give":
    case "give2":
    case "take":
    case "take2":
      if ($("#dropInfo")) dropInfo();
      return;
    case "depthTeam":
      depthTeam = x;
      break;
    case "team":
      teamView = +x;
      break;
    case "pair":
      pairIndex = +x;
      break;
    case "history":
      {
        const previous = history < 0 ? r : r.results[history];
        const pair = previous.pairs[pairIndex] || [];
        const follow = pair.includes(r.me) ? r.me : pair[0];
        history = +x;
        const viewed = history < 0 ? r : r.results[history];
        pairIndex = Math.max(
          0,
          viewed.pairs.findIndex((p) => p.includes(follow)),
        );
      }
      break;
    case "sort":
      sort = x;
      if (sort === "adr") prev = true;
      if (["volume", "projection"].includes(sort)) prev = false;
      break;
    case "period":
      prev = !!+x;
      if (!prev && sort === "adr") sort = "points";
      if (prev && ["volume", "projection"].includes(sort)) sort = "points";
      break;
    default:
      return;
  }
  draw(true);
});
document.addEventListener("click", async (e) => {
  const handle = e.target.closest("a.handle");
  if (handle && tg?.openTelegramLink) {
    try {
      tg.openTelegramLink(handle.href);
      e.preventDefault();
      return;
    } catch {
      /* Leave the regular t.me link available on older clients. */
    }
  }
  const button = e.target.closest("button[data-op]");
  if (!button || button.disabled) return;
  const [op, v, w] = button.dataset.op.split(":");
  switch (op) {
    case "page":
      goto(v);
      return;
    case "switch":
      popup("Мои лиги", switcher());
      return;
    case "enter":
      closeModal();
      await load("state", { code: v });
      return;
    case "retry":
      return load();
    case "copy":
      try {
        await navigator.clipboard.writeText(code);
        say("Код скопирован");
      } catch {
        say(code);
      }
      return;
    case "joinform":
      popup(
        "Войти в лигу",
        field(
          "Код приглашения",
          `<input id="code" maxlength="10" value="${esc(v || "")}">`,
        ) +
          field(
            "Название команды",
            '<input id="name" maxlength="28" placeholder="Например, Moscow Foxes">',
          ) +
          btn("join", "Войти", "main"),
      );
      return;
    case "join":
      return load("join", { code: $("#code").value, name: $("#name").value });
    case "createform":
      popup(
        "Новая лига",
        field(
          "Название лиги",
          '<input id="name" maxlength="28" value="MEGA East">',
        ) +
          '<div class="actions">' +
          field(
            "Команд",
            sel(
              "n",
              [2, 4, 6, 8, 10, 12, 14, 16].map((x) => [x, x]),
              16,
            ),
          ) +
          field(
            "Время на пик",
            sel(
              "secs",
              [30, 60, 90, 120, 14400].map((x) => [x, limitText(x)]),
              60,
            ),
          ) +
          "</div>" +
          '<div class="actions">' +
          field(
            "Первая неделя",
            `<input id="start" type="number" min="1" max="16" value="${data.current + 1}">`,
          ) +
          field(
            "Финал",
            '<input id="end" type="number" min="3" max="18" value="18">',
          ) +
          '</div><p class="small">Начните с ещё не сыгранной недели. Комиссионер может присоединиться отдельно.</p>' +
          '<div id="timing"></div>' +
          oldSeasons() +
          btn("create", "Создать", "main"),
      );
      timePreview();
      return;
    case "create":
      return load("create", {
        name: $("#name").value,
        n: +$("#n").value,
        week: +$("#start").value,
        end: +$("#end").value,
        seconds: +$("#secs").value,
        previousRoom: $("#previousRoom")?.value || "",
      });
    case "close":
      closeModal();
      return;
    case "ready":
      return load("ready", { ready: !own().ready, draftAt: r.draftAt || 0 });
    case "adminTab":
      adminPane = v;
      break;
    case "leagueName":
      popup(
        "Название лиги",
        `<input id="leagueTitle" maxlength="28" value="${esc(r.name)}">` +
          btn("saveName", "Сохранить", "main"),
      );
      return;
    case "saveName":
      return load("leagueName", { name: $("#leagueTitle").value });
    case "manager":
      managerForm(+v);
      return;
    case "saveTeam":
      return load("renameTeam", { team: +v, name: $("#teamName").value });
    case "saveBalance":
      return load("balance", {
        team: +v,
        amount: numInput("cash"),
        reason: $("#why").value,
      });
    case "format":
      if (r.lottery)
        return say("Для смены формата сначала отмените жеребьёвку");
      formatForm();
      return;
    case "saveFormat":
      return load("format", {
        n: numInput("cap"),
        start: numInput("fromWeek"),
        end: numInput("endWeek"),
        playoffTeams: numInput("poCount"),
        minHumans: numInput("minimum"),
        fillBot: !!numInput("addBot"),
        faab: numInput("money"),
      });
    case "access":
      if (r.lottery) return say("Для регистрации сначала отмените жеребьёвку");
      popup(
        "Регистрация",
        field(
          "Вступление по коду",
          yesNo("joinState", !r.joinClosed, "Разрешить", "Приостановить"),
        ) +
          "<small>Текущие участники сохранят места.</small>" +
          btn("saveAccess", "Сохранить", "main"),
      );
      return;
    case "saveAccess":
      return load("access", { enabled: !!numInput("joinState") });
    case "draftBroadcast":
      popup(
        "Пики в Telegram",
        r.draftChatReady
          ? field(
              "Публикации этой лиги",
              yesNo(
                "chatPicks",
                r.draftBroadcast !== false,
                "Включены",
                "Выключены",
              ),
            ) +
              '<div class="slowInfo"><b>🏈 ' +
              esc(r.name) +
              " · Драфт</b><small>1.01 · Kazan Wolves<br>→ Breece Hall · RB · NYJ</small><small>👉 @coach, твой ход! 1.02 · Miami Heat</small></div>" +
              "<small>Пример сообщения. Бот покажет в чате новые пики и отметит следующего участника. Личные напоминания настраиваются отдельно.</small>" +
              btn("saveBroadcast", "Сохранить", "main")
          : "<p>Отправьте /id в нужной группе. В BotHost укажите её chat_id в FANTASY_DRAFT_CHAT_ID и перезапустите бота.</p><small>Если это поле пустое, бот использует FANTASY_CHAT_ID. Для публикаций нужна возможность писать в чат.</small>",
      );
      return;
    case "saveBroadcast":
      return load("draftBroadcast", { enabled: !!numInput("chatPicks") });
    case "advanceMode":
      popup(
        "Переход недели",
        data.autoAvailable === false
          ? "<p>Автопереход выключен в настройках сервера. Для включения уберите FANTASY_AUTO_ADVANCE=0 и перезапустите бота.</p>"
          : field(
              "Для этой лиги",
              yesNo(
                "advancePref",
                data.autoAdvance,
                "Автоматически",
                "Вручную",
              ),
            ) +
              "<p>После включения бот проверит NeonSportz и закроет прошедшие недели с полной статистикой. Закрытые результаты фиксируются.</p>" +
              btn("saveAdvance", "Сохранить", "main"),
      );
      return;
    case "saveAdvance":
      return load("advanceMode", { enabled: !!numInput("advancePref") });
    case "tradeRules":
      popup(
        "Обмены",
        field(
          "Приём и создание предложений",
          yesNo("enableTrades", !r.tradeStop, "Разрешить", "Приостановить"),
        ) +
          field(
            "Последняя неделя обменов включительно",
            sel(
              "tradeDeadline",
              Array.from({ length: r.end - r.start + 1 }, (_, i) => [
                i + r.start,
                "Неделя " + (i + r.start),
              ]),
              r.tradeUntil ?? r.end,
            ),
          ) +
          "<small>Приостановка сохраняет открытые предложения до блокировки составов или разбора заявок. На FAAB это не влияет.</small>" +
          btn("saveTrades", "Сохранить", "main"),
      );
      return;
    case "saveTrades":
      return load("tradeRules", {
        enabled: !!numInput("enableTrades"),
        until: numInput("tradeDeadline"),
      });
    case "seconds":
      return paceForm();
    case "saveSeconds":
      return savePace();
    case "draftDM":
      return confirmOp(
        "notify",
        r.notify ? "Отключить уведомления?" : "Включить уведомления?",
        r.notify
          ? "Личные уведомления этой лиги будут отключены."
          : "Сначала отправьте боту /start в личку. Он напишет в начале вашего хода и за час до автопика. Вы также получите уведомления лиги.",
      );
    case "order":
      orderForm();
      return;
    case "up":
    case "down": {
      const a = +v,
        b = a + (op === "up" ? -1 : 1);
      if (b >= 0 && b < seatOrder.length)
        [seatOrder[a], seatOrder[b]] = [seatOrder[b], seatOrder[a]];
      showSeats();
      return;
    }
    case "saveOrder":
      return load("order", { order: seatOrder, fixed: !!numInput("fixed") });
    case "extend":
      return load("extend");
    case "manageBoard":
      return openPickList("history");
    case "pickHistory":
      return pickHistory(+v);
    case "askReturn":
    case "askRewind":
      return confirmCorrection(+v, op === "askRewind");
    case "applyReturn":
    case "applyRewind":
      return load(op === "applyRewind" ? "rewind" : "reopenPick", {
        at: +v,
        expectedId: r.picks[+v].id,
      });
    case "assignPlayer":
      return openPickList(v == null ? -1 : +v);
    case "selectCandidate":
      return confirmPlayer(+v, w);
    case "commitCandidate":
      return +v < 0
        ? load("commissionPick", { at: currentPick(), team: r.turn, id: w })
        : load("editPick", { at: +v, expectedId: r.picks[+v].id, id: w });
    case "forcePick":
      confirmOp(
        op,
        "Сделать автопик?",
        team(r.turn) +
          " получит игрока по потребностям состава. Сначала обязательные позиции, затем FLEX и запас. Последний ход завершит драфт.",
      );
      return;
    case "undo": {
      const last = [...r.picks].reverse().find((p) => !r.members[p.team].bot);
      if (last)
        confirmOp(
          op,
          "Вернуть ход?",
          team(last.team) +
            " снова выберет игрока. " +
            esc(by[last.id].name) +
            " и последующие пики MEGA Bot вернутся в пул. Драфт останется на паузе.",
        );
      return;
    }
    case "unlock":
      confirmOp(
        op,
        "Открыть составы?",
        "Убедитесь, что никто ещё не начал игру. Ранее отменённые заявки и предложения восстановить нельзя.",
      );
      return;
    case "planForm":
      planForm();
      return;
    case "savePlan":
      return savePlan();
    case "unschedule":
      return load("plan", {
        draftAt: 0,
        fillBot: !!r.fillBot,
        minHumans: r.minHumans ?? r.n,
      });
    case "start":
      confirmOp(
        "start",
        "Начать драфт?",
        draftPreview() +
          ". Подтвердили готовность · " +
          readyCount() +
          (r.lottery
            ? ". Первый раунд по итогам жеребьёвки."
            : r.fixedOrder
              ? ". Порядок задан вручную. Таймер запустится сразу."
              : ". Порядок участников определится случайно. Таймер запустится сразу."),
      );
      return;
    case "remove":
      confirmOp(
        "remove:" + v,
        "Убрать команду?",
        team(+v) + (r.lottery ? " · Жеребьёвка будет отменена." : ""),
      );
      return;
    case "leave":
      confirmOp(
        "leave",
        "Выйти из лиги?",
        esc(r.name) + (r.lottery ? " · Жеребьёвка будет отменена." : ""),
      );
      return;
    case "waivers":
      return openWaivers(v);
    case "waiverTab":
      return waiverTab(v);
    case "waiverConfirm":
      return waiverConfirm();
    case "lock":
      popup(
        "Закрыть составы?",
        `<p>Изменения будут недоступны до следующей недели. Открытые обмены будут отменены.</p>
         ${r.bidCount ? `<p class="warn">Необработанных заявок FAAB — ${r.bidCount}. При закрытии они будут сняты без списания.</p>${btn("waivers:pending", "Посмотреть заявки", "ghost full")}` : ""}
         ${btn("ok:lock", "Подтвердить закрытие", "main")}`,
      );
      return;
    case "finish":
      confirmOp(
        "close",
        "Завершить неделю?",
        (r.waitingFor ? "Внимание, " + esc(r.waitingFor) + ". " : "") +
          "Очки зафиксируются в истории, изменения в Neon больше не повлияют на результат.",
      );
      return;
    case "ok":
      return load(v, w ? { team: Number(w) } : {});
    case "view":
      goto("roster");
      teamView = +v;
      break;
    case "market":
      goto("stats");
      pane = "market";
      break;
    case "free":
      goto("stats");
      pane = "free";
      break;
    case "boardMine":
      return locatePick(true);
    case "boardNow":
      return locatePick();
    case "pane":
      pane = v;
      if (v === "depth" && criteria.club) depthTeam = criteria.club;
      if (v === "free") delete criteria.owned;
      break;
    case "depthPos":
      depthPos = v;
      break;
    case "cycleTeam": {
      const clubs = clubList();
      depthTeam =
        clubs[
          (clubs.findIndex((x) => x.team === depthTeam) +
            Number(v) +
            clubs.length) %
            clubs.length
        ].team;
      break;
    }
    case "fullChart":
      closeModal();
      if (page !== "draft" && page !== "stats") goto("stats");
      depthTeam = v;
      depthPos = "all";
      pane = "depth";
      window.scrollTo(0, 0);
      break;
    case "findSlot":
      if (r?.stage !== "draft" || !own()) return;
      if (page !== "draft") goto("draft");
      pane = "pool";
      q = "";
      criteria = {};
      pos = v;
      limit = 35;
      draw(true);
      if (innerWidth >= 900)
        $(".draftTabs")?.scrollIntoView({ block: "start" });
      else window.scrollTo(0, 0);
      return;
    case "slotHelp":
      return popup(
        "Как собрать состав",
        "<p><b>12 игроков, 12 раундов.</b> В старте 1 QB, 2 RB, 2 WR, 1 TE и ещё один RB, WR или TE на FLEX. Пять остальных игроков в запасе.</p>" +
          "<p>Кикеров и защиту не выбираем. На весь состав максимум 2 QB, 6 RB и 4 TE. Отдельного лимита WR нет. Оставьте место для всех стартовых позиций.</p>" +
          "<p>Нажмите на свободное место, чтобы найти кандидатов, или на имя выбранного игрока, чтобы открыть его профиль.</p>",
      );
    case "explainDepth":
      popup(
        "Как читается деп-чарт",
        `<p><b>RB2</b> — второй среди бегущих своего клуба по прогнозу. Роль в клубе не зависит от того, поставите вы игрока в старт Fantasy или в запас. Прочерк означает, что прогноза нет.</p><p>${depthHint}</p><p>QB — попытки паса. RB — выносы и приёмы. WR и TE — приёмы. Цветная полоса показывает объём относительно лидера на позиции. Номер рядом с позицией — место в клубе. Игроки, занятые в Fantasy, сохраняют свои места в клубе.</p>`,
      );
      return;
    case "pos":
      pos = v;
      limit = 35;
      break;
    case "filters":
      filterSheet();
      return;
    case "filterReset":
      filterDraft = {};
      sheet.querySelectorAll("select").forEach((s) => (s.value = ""));
      previewCount();
      return;
    case "filterApply":
      criteria = { ...filterDraft };
      limit = 35;
      closeModal();
      break;
    case "removeFilter":
      delete criteria[v];
      limit = 35;
      break;
    case "clearList":
      q = "";
      pos = "all";
      criteria = {};
      limit = 35;
      break;
    case "more":
      limit += 40;
      $("#list").innerHTML = rows();
      return;
    case "search":
      $("#query").style.display = "block";
      $("#query").focus();
      return;
    case "playerDepth":
    case "profile":
      profileId = v;
      profileTab = op === "playerDepth" ? "depth" : "overview";
      profilePrev =
        pane !== "depth" && (page === "draft" || page === "stats") && prev;
      sheet.scrollTop = 0;
      renderProfile();
      return;
    case "prof":
      profileTab = v;
      renderProfile();
      return;
    case "year":
      profilePrev = !!+v;
      renderProfile();
      return;
    case "bar":
      $("#barstat").textContent =
        "Нед. " + v + " · " + (w ? num(+w) + " FP" : "—");
      return;
    case "queue":
      return load("queue", { id: v });
    case "pick":
      return load("pick", { id: v, at: currentPick() });
    case "swap":
      return swapSheet(v);
    case "moveTo":
      return load("swap", { a: v, b: w });
    case "mockSetup":
      mockSetup();
      return;
    case "mockResume":
      renderMock();
      return;
    case "mockStart": {
      const n = +$("#mockN").value,
        style = $("#mockStyle").value;
      training = {
        teams: Array.from({ length: n }, () => []),
        me: +$("#mockSeat").value,
        picks: [],
        styles: Array.from({ length: n }, (_, i) =>
          style === "mix" ? ["RB", "QB", "WR", "adr"][i % 4] : style,
        ),
      };
      trainPick();
      return;
    }
    case "train":
      trainPick(v);
      return;
    case "forecastHelp":
      forecastHelp();
      return;
    case "compare":
      compareWindow();
      return;
    case "compareToggle":
    case "compAdd":
    case "compDel": {
      if (compareIds.includes(v))
        compareIds = compareIds.filter((k) => k !== v);
      else if (compareIds.length === 3)
        return say("В сравнении уже три игрока");
      else compareIds.push(v);
      if (op === "compareToggle" && compareIds.length < 2) {
        renderProfile();
        say(
          compareIds.length
            ? "Выберите второго игрока для сравнения"
            : "Сравнение очищено",
        );
        return;
      }
      compareWindow();
      return;
    }
    case "favorite": {
      try {
        const next = await api("watch", { id: v, season: data.season });
        data.watch = next.watch;
        if (profileId === v && sheet.open) renderProfile();
        draw(true);
        say(
          watchIds().includes(v)
            ? "Добавлен в избранное"
            : "Убран из избранного",
        );
      } catch (e) {
        say(e.message);
      }
      return;
    }
    case "favorites":
      closeModal();
      goto("stats");
      pane = "watch";
      break;
    case "viewLottery":
      return showLottery();
    case "drawForm":
      return lotteryConfirm();
    case "lottery":
      return load("lottery");
    case "cancelDraw":
      return confirmOp(
        "cancelDraw",
        "Отменить жеребьёвку?",
        "Результат сбросится. Вернутся прежние настройки регистрации и порядка выбора. Если назначен автозапуск, он останется активным.",
      );
    case "skipDraw":
      $("#lotteryStage").dataset.start = 0;
      return lotteryTick();
    case "replayDraw":
      return showLottery(true);
    case "avatar":
      return avatarForm();
    case "chooseAvatar":
      return $("#badgeFile").click();
    case "saveAvatar":
      return load("avatar", {
        photo: $("#cropImage").toDataURL("image/jpeg", 0.88).split(",")[1],
      });
    case "removeAvatar":
      return load("avatar", { photo: null });
    case "openPower":
      goto("table");
      powerWeek = 0;
      tablePane = "power";
      break;
    case "powerRules":
      return powerRules();
    case "powerInfo":
      return powerInfo(+v);
    case "viewPower":
      closeModal();
      goto("roster");
      teamView = +v;
      break;
    case "tabLeague":
      tablePane = v;
      break;
    case "weekly":
      popup("Отчёт", recap(r.results[+v]));
      return;
    case "archive":
      return archive();
    case "tradeBlock":
      popup(
        "Выставить на обмен",
        `<h3>${namesOf(v)}</h3><input id="note" maxlength="100" placeholder="Например, ищу WR или TE">` +
          btn("listPlayer:" + v, "Выставить", "main"),
      );
      return;
    case "listPlayer":
      return load("block", { id: v, note: $("#note").value });
    case "unlist":
      return load("block", { id: v, remove: true });
    case "deal":
      dealWindow(v);
      return;
    case "cancelBid":
      return load("cancel", { id: v });
    case "senddeal":
      if (!$("#bid").value || !$("#bid").checkValidity())
        return say("Проверьте сумму ставки");
      return load("claim", {
        id: v,
        old: $("#give").value,
        bid: +$("#bid").value,
      });
    case "makeOffer":
      return load("offer", {
        team: +v,
        give: chosenSide("give"),
        get: chosenSide("take"),
        counter: w,
        drop: $("#drop")?.value || null,
      });
    case "counter": {
      const deal = r.trades.find((t) => t.key === v);
      if (deal) tradeWindow(deal.src, idsOf(deal.get), idsOf(deal.give), v);
      return;
    }
    case "accept":
    case "reject":
      return load(op, { key: v });
    case "rules":
      popup(
        "Рейтинг ADR",
        "<p>Место среди доступных игроков по сумме фэнтези-очков за прошлую регулярку MEGA. При равной сумме выше тот, кто набрал её за меньше игр. Без статистики — в конце списка.</p><p>OVR — рейтинг Madden. ADP — средний номер пика в завершённых драфтах этого сезона с тем же размером лиги, включая автопики.</p>",
      );
      return;
    case "sync":
    case "pause":
    case "resume":
    case "notify":
    case "cancel":
      return load(op);
    default:
      return;
  }
  draw(true);
});

let scout = null,
  compareIds = [],
  training = null,
  tablePane = "ranks";
const watchIds = () => data.watch || [];
const estimates = (p) =>
  scout?.estimates?.[p.id] || [null, null, [], "unknown"];
const teamOpp = (p) => scout?.opponents?.[p.team] || "";
const defense = (p) => scout?.ranks?.[p.pos]?.[teamOpp(p).split(" ").at(-1)];
const canPlay = () =>
  own() && (own().bye || r.pairs.some((pair) => pair.includes(r.me)));
const listed = (p) => r?.members[owner(p.id)]?.block?.[p.id] !== undefined;
const numPct = (pf, m) =>
  m > 0 && pf >= 0 ? Math.round((pf * 100) / m) + "%" : "—";
const spots = (s) => s.playoffTeams || Math.min(s.n, 4);
const firstPO = (s) => s.end - (spots(s) > 4 ? 2 : spots(s) > 2 ? 1 : 0);
function playoffText() {
  const n = spots(r),
    po = firstPO(r);
  const explain =
    n === 6
      ? " Два лидера проходят сразу в полуфинал."
      : n === 4
        ? " В полуфиналах играют 1–4 и 2–3."
        : n === 2
          ? " Две лучшие команды играют в финале."
          : "";
  return `После недели ${po - 1} в плей-офф выходят ${n} ${n <= 4 ? "команды" : "команд"}.${explain} Финал на неделе ${r.end}.`;
}
function seasonStrip(s) {
  const n = spots(s),
    po = firstPO(s);
  const dates = [
    [
      "Регулярка",
      s.start == po - 1 ? s.start : s.start + "–" + (po - 1),
      s.week < po,
    ],
    ...(n > 4 ? [["1/4 финала", po, s.week === po]] : []),
    ...(n > 2
      ? [[n > 4 ? "1/2 финала" : "Полуфиналы", s.end - 1, s.week === s.end - 1]]
      : []),
    ["Финал", s.end, s.week === s.end],
  ];
  return `<div class="seasonline">${dates.map(([k, v, on]) => `<div class="${on ? "now" : ""}"><small>${k}</small><b>${v}</b></div>`).join("")}</div>`;
}
function matchupInfo(p) {
  const opp = teamOpp(p),
    def = defense(p),
    [pts, dev, form, status] = estimates(p);
  const rank = def?.rank;
  const caption =
    status === "bye"
      ? "BYE"
      : status === "out"
        ? "Вне игры"
        : esc(opp || "Нет расписания");
  return `<div class="insight"><div class="between"><b>Неделя ${scout?.week ?? "—"} · ${caption}</b>${btn("forecastHelp", "Как считаем", "plain light small")}</div>
 <div class="trio"><span><strong class="light">${num(pts)}</strong><small>Прогноз FP</small></span><span><strong class="${rank <= 8 ? "danger" : rank >= 25 ? "light" : ""}">${rank ? "№" + rank : "—"}</strong><small>Защита vs ${p.pos}</small></span><span><strong>${num(def?.avg)}</strong><small>FP за матч · ${def?.games || 0} игр</small></span></div>
 ${form.length ? `<div class="small">Последние игры · ${form.map(num).join(" / ")} FP</div>` : ""}</div>`;
}
function extraButtons(p) {
  return `<div class="actions personal">${btn("favorite:" + p.id, ic("star") + (watchIds().includes(p.id) ? "В избранном" : "Следить"), watchIds().includes(p.id) ? "slim chosen" : "slim")}
 ${btn("compareToggle:" + p.id, compareIds.includes(p.id) ? "Убрать из сравнения" : "Сравнить", "slim")}
 ${compareIds.length ? btn("compare", "К сравнению · " + compareIds.length, "slim light") : ""}</div>`;
}
function compareWindow() {
  compareIds = compareIds.filter((k) => by[k]);
  popup(
    "Сравнение",
    `<div class="stack"><div class="row"><input type="search" id="compareQuery" placeholder="Найти игрока" autocomplete="off"></div><div id="compareHits"></div><div id="comparison">${comparison()}</div></div>`,
  );
}
function comparison() {
  const ps = compareIds.map((id) => by[id]).filter(Boolean);
  if (!ps.length) return empty("Выберите до трёх игроков по имени или клубу.");
  const fields = [
    ["Роль", (p) => p.pos + (p.depth || "")],
    ["ADR", (p) => (p.adr ? "№" + p.adr : "—")],
    ["OVR", (p) => p.ovr],
    ["FP · S" + (data.season - 1), (p) => num(p.pts)],
    ["Ср. · S" + (data.season - 1), (p) => avg(p.pts, p.games)],
    ["FP · S" + data.season, (p) => num(p.current)],
    ["Ср. · S" + data.season, (p) => avg(p.current, p.played)],
    ["Форма", (p) => estimates(p)[2].map(num).join("<br>") || "—"],
    ["Разброс", (p) => num(estimates(p)[1])],
    [
      "Соперник",
      (p) => esc(teamOpp(p) || (estimates(p)[3] === "bye" ? "BYE" : "—")),
    ],
    ["Защита", (p) => (defense(p) ? "№" + defense(p).rank : "—")],
    ["Прогноз", (p) => num(estimates(p)[0])],
  ];
  return `<div class="scroll"><table class="comparison"><tr><th></th>${ps.map((p) => `<th>${btn("compDel:" + p.id, face(p) + esc(p.name) + ic("close"), "plain")}</th>`).join("")}</tr>
 ${fields.map(([name, render]) => `<tr><td>${name}</td>${ps.map((p) => `<td>${render(p)}</td>`).join("")}</tr>`).join("")}</table></div><p class="small">Форма — до трёх прошлых игр. Разброс — стандартное отклонение FP. Чем меньше, тем стабильнее. Нажмите на имя, чтобы убрать игрока.</p>`;
}
function compareSearch() {
  const input = $("#compareQuery"),
    term = normalizeQuery(input.value);
  $("#compareHits").innerHTML = term
    ? players
        .filter(
          (p) =>
            !compareIds.includes(p.id) &&
            !p.inactive &&
            normalizeQuery(p.name + p.team).includes(term),
        )
        .slice(0, 4)
        .map((p) =>
          btn(
            "compAdd:" + p.id,
            tag(p.pos) + esc(p.name) + " · " + esc(p.team),
            "slim full",
          ),
        )
        .join("") || empty("Никого не нашли")
    : "";
}
function forecastMatch(a, b, ahead, summary) {
  if (
    history >= 0 ||
    r.stage !== "season" ||
    !r.outlook?.length ||
    (r.feed.done && r.feed.done === r.feed.total)
  )
    return "";
  const left = r.outlook[a],
    right = r.outlook[b],
    chance = left.chance;
  return `<div class="projection">
   ${ahead ? "" : `<div class="between"><b class="light">${num(summary[a].projected)}</b>${btn("forecastHelp", "Ожидаемый итог · FP", "plain small")}<b class="light">${num(summary[b].projected)}</b></div>`}
   ${chance != null ? `<div class="odds"><i style="width:${chance}%"></i></div><div class="between small"><b class="light">${chance}%</b>${btn("forecastHelp", "Шанс победы", "plain small")}<b class="blue">${right.chance}%</b></div>` : left.missing + right.missing ? "<small>Прогноз неполный. Для части игроков нет данных.</small>" : ""}</div>`;
}
function forecastHelp() {
  popup(
    "Прогноз на неделю",
    `<p>Прогноз — сумма оценок семи игроков старта. В ожидаемом итоге для сыгравших берём фактические очки, для остальных — прогноз. Прочерк в графе «Факт» означает, что результата пока нет.</p><p>Учитываем очки текущего и прошлого сезонов, до трёх последних игр, изменение нагрузки и результаты соперника. Защита №1 пропускает меньше всех FP против данной позиции. До первых матчей прогноз опирается на прошлый сезон и роль.</p>
 <p>Доступно недель статистики до этого тура — ${scout?.samples ?? 0}. Шанс победы — приблизительная оценка по разнице прогнозов и разбросу очков. Сыгранные матчи входят в расчёт по факту.</p><p>Если данных мало, погрешность выше. Прочерк означает, что данных нет. На зачёт и старт прогноз не влияет.</p>`,
  );
}
function bracket() {
  const seeds = r.table.map((x) => x.team),
    po = firstPO(r),
    n = spots(r),
    preview = r.week < po;
  const place = seeds.indexOf(r.me) + 1,
    qualified = place > 0 && place <= n;
  const position =
    !place || !preview
      ? ""
      : `<div class="between"><b>Ваше место · ${place} из ${r.n}</b><span class="${qualified ? "light" : "warn"}">${qualified ? "В зоне плей-офф" : "Вне зоны плей-офф"}</span></div>`;
  function round(week, title, initial, count) {
    const x = r.results.find((item) => item.week === week),
      current = r.stage === "season" && r.week === week;
    const pairs =
      x?.pairs ||
      (current ? r.pairs : initial) ||
      Array.from({ length: count }, () => [null, null]);
    return `<h3>${title} · нед. ${week}</h3>${pairs.map((pair) => `<div class="box series">${pair.map((i) => `<div class="between ${x?.winners.includes(i) ? "light" : ""}"><span class="cut">${i == null ? "Соперник определится позже" : seeds.indexOf(i) + 1 + ". " + team(i) + (i === r.me ? ' <b class="light">· вы</b>' : "")}</span><b>${i == null ? "" : x ? num(x.points[i]) : current ? num(r.points[i]) : ""}</b></div>`).join("")}</div>`).join("")}`;
  }
  const first = n === 6 ? seeds.slice(2, n) : seeds.slice(0, n);
  const pairs = Array.from({ length: Math.floor(first.length / 2) }, (_, i) => [
    first[i],
    first.at(-i - 1),
  ]);
  return `<div class="stack">${seasonStrip(r)}<p>${playoffText()} ${n > 4 ? "В полуфинале лучший по посеву играет с худшим из оставшихся. " : ""}При ничьей побеждает команда выше в таблице регулярки.</p>
  ${position}${preview ? '<div class="pill warn">Предварительная сетка по текущей таблице</div>' : ""}
  ${n === 6 ? `<div class="box"><small>Сразу в полуфинале</small>${team(seeds[0])} · ${team(seeds[1])}</div>` : ""}
  ${n > 4 ? round(po, "Четвертьфиналы", pairs, n === 6 ? 2 : 4) : ""}
  ${n > 2 ? round(r.end - 1, "Полуфиналы", n === 4 ? pairs : null, 2) : ""}
  ${round(r.end, "Финал", n === 2 ? pairs : null, 1)}
  ${r.stage === "done" ? `<h2 class="light">Чемпион · ${team(r.champion)}</h2>` : ""}</div>`;
}
function efficiency() {
  const results = r.results.filter((x) => x.maximum);
  if (!results.length)
    return empty(
      "Показатели появятся после первой недели с сохранённой скамейкой.",
    );
  const rows = r.members
    .map((_, i) => {
      const games = results.filter(
          (x) => x.maximum[i] != null && x.pairs.flat().includes(i),
        ),
        score = games.reduce((t, x) => t + x.points[i], 0),
        max = games.reduce((t, x) => t + x.maximum[i], 0);
      return {
        i,
        score,
        max,
        n: games.length,
        rate: max > 0 ? score / max : -1,
      };
    })
    .sort((a, b) => b.rate - a.rate);
  return `<div class="stack"><div class="scroll"><table><tr><th>Команда</th><th>FP</th><th>Max PF</th><th>КПД</th></tr>${rows.map((x) => `<tr><td>${team(x.i)}<small>Игр · ${x.n}</small></td><td>${num(x.score)}</td><td>${num(x.max)}</td><td class="light">${numPct(x.score, x.max)}</td></tr>`).join("")}</table></div>
 <p class="small">Max PF — лучший допустимый старт из вашего состава по итогам недели. Учитываются только игры с полными данными о составе и позициях. Фактический результат остаётся в зачёте.</p></div>`;
}
function recap(x) {
  if (!x) return empty("Отчёт появится после подтверждения недели.");
  let i = r.me;
  return `<div class="stack"><div class="hero"><div class="kicker">MEGA Fantasy · Неделя ${x.week}</div><h2>Итоги недели</h2></div>
 ${x.awards?.map(([label, who, value]) => `<div class="between award"><div class="grow"><small>${esc(label)}</small><b>${esc(who)}</b></div><strong class="light">${esc(value)}</strong></div>`).join("") || "Архивная неделя без наград"}
 ${
   x.maximum?.[i] != null && x.pairs.flat().includes(i)
     ? `<div class="box stack"><h3>${team(i)} · ${numPct(x.points[i], x.maximum[i])}</h3>
 ${metrics([
   [num(x.points[i]), "Старт"],
   [num(x.maximum[i]), "Max PF"],
   [num(x.maximum[i] - x.points[i]), "Упущено"],
 ])}
 <details><summary>Оптимальный состав</summary>${x.optimal[i].map((id, j) => `<div class="between award">${tag(slot(j))} <span class="grow">${esc(by[id].name)}${x.lineups[i].includes(id) ? "" : " · запас"}</span><b>${num(x.scores[id])}</b></div>`).join("")}</details></div>`
     : ""
 }</div>`;
}
async function archive() {
  const id = code;
  popup("История лиги", '<div id="archive">Загружаем…</div>');
  try {
    const x = await api("records");
    if (!sheet.open || !$("#archive") || code !== id) return;
    $("#archive").innerHTML =
      `<div class="stack">${x.champions.map(([s, t]) => `<div class="hero"><small>Чемпион ${esc(s)}</small><h2>${esc(t)}</h2></div>`).join("")}
 ${x.leaders.map(([k, t, n, w]) => `<div class="between award"><div class="grow"><small>${esc(k)} · ${esc(w)}</small>${esc(t)}</div><b class="light">${esc(n)}</b></div>`).join("") || empty("Пока нет закрытых недель")}
 <h3>Все сезоны · включая ПО</h3>${x.alltime.map((t) => `<div class="between"><b class="grow cut">${esc(t.name)}</b>${t.w}–${t.l}–${t.d}<span class="light">${num(t.pf)}</span></div>`).join("")}
 <h3>Личные встречи</h3>${x.meetings.map(([a, b, w, l, d]) => `<div class="between"><span>${esc(a)} — ${esc(b)}</span><b>${w}–${l}–${d}</b></div>`).join("")}
 <small>Драфт оценивается по среднему Max PF первоначального состава за регулярку. Выгода обмена — разница суммарных FP полученных и отданных игроков после сделки.</small></div>`;
  } catch (e) {
    if ($("#archive")) $("#archive").textContent = e.message;
  }
}

function marketList() {
  if (r?.trading === false)
    return empty("Обмены закрыты. Свободные игроки доступны через FAAB.");
  const available = players.filter((p) => listed(p));
  return `<div class="stack"><p class="small">Выставить игрока можно через профиль в своём составе.</p>
 ${
   available
     .map(
       (
         p,
       ) => `<div class="box stack">${btn("profile:" + p.id, face(p) + `<div class="grow cut">${esc(p.name)}<small>${team(owner(p.id))} · ${p.pos} · ${esc(p.team)}</small></div>` + ic("next"), "plain full")}
 <p>${esc(r.members[owner(p.id)].block[p.id] || "Слушаю предложения")}</p></div>`,
     )
     .join("") || empty("Пока никто не выставлен на обмен.")
 }</div>`;
}
const idsOf = (v) => (Array.isArray(v) ? v : [v]);
const namesOf = (v) =>
  idsOf(v)
    .map((id) => esc(by[id].name))
    .join(" + ");
const optionsFor = (ids) =>
  ids.map((id) => [id, by[id].pos + " · " + by[id].name]);
function tradeCards() {
  return r.trades
    .map(
      (x) => `<div class="box stack">
 <div><small>${team(x.src)} отдаёт</small><b>${namesOf(x.give)}</b></div>
 <div><small>${team(x.dst)} отдаёт</small><b>${namesOf(x.get)}</b></div>
 ${x.drop ? `<span class="warn">Отчисление · ${namesOf(x.drop)}</span>` : ""}
 <div class="actions">${x.dst === r.me && r.trading !== false ? btn("accept:" + x.key, "Принять", "primary slim") + btn("counter:" + x.key, "Встречное", "slim") : ""}${btn("reject:" + x.key, "Отказ", "slim")}</div></div>`,
    )
    .join("");
}
function waiverEntry() {
  if (!["season", "done"].includes(r.stage)) return "";
  const n = data.admin ? r.bidCount : r.bids?.length;
  const note = n
    ? (data.admin ? "На рассмотрении · " : "Мои заявки · ") + n
    : "Итоги и история ставок";
  return btn(
    "waivers",
    ic("trade") +
      `<span class="grow cut">Вейверы · FAAB<small>${note}</small></span>` +
      ic("next"),
    "full avatarBtn waiverLink",
  );
}

async function openWaivers(tab) {
  const league = code;
  popup(
    "Вейверы · FAAB",
    '<div id="waiverBox" class="stack">Загружаем заявки…</div>',
  );
  sheet.scrollTop = 0;
  const box = $("#waiverBox");
  try {
    const report = await api("waiverReport");
    if (
      sheet.open &&
      box === $("#waiverBox") &&
      code === league &&
      report.rev > r.rev
    )
      await load();
    if (!sheet.open || box !== $("#waiverBox") || league !== code) return;
    if (report.week !== r.week || report.rev < r.rev) return changedWaivers();
    sheet.dataset.rev = report.rev;
    box.report = report;
    waiverTab(tab || (report.active.length ? "pending" : "results"));
  } catch (e) {
    if (box.isConnected)
      box.innerHTML = `<p>${esc(e.message)}</p>${btn("waivers", "Попробовать снова", "ghost")}`;
  }
}
function changedWaivers() {
  popup(
    "Список изменился",
    "<p>Получены новые данные лиги. Обновите заявки перед обработкой.</p>" +
      btn("waivers", "Обновить список", "primary"),
  );
}
function waiverTab(tab) {
  const box = $("#waiverBox"),
    report = box.report;
  const { active, batches, legacy } = report,
    pending = tab === "pending";
  const weeks = [
    ...new Set([
      ...batches.map((x) => x.week),
      ...legacy.map((x) => Number(x.match(/^Нед\. (\d+)/)?.[1])),
    ]),
  ].sort((a, b) => b - a);
  const title = data.admin ? "Заявки" : "Мои заявки";
  const help = data.admin
    ? "Вам видны все ставки лиги."
    : "До обработки видны ваши заявки. В итогах — ваши ставки и все победители.";
  const options = [
    ["", "Все команды"],
    ...r.members.map((m, i) => [i, m.name]),
  ];
  box.dataset.tab = tab;
  box.innerHTML = `<div class="waiverTabs">${tabs(
    "waiverTab",
    [
      ["pending", title + " · " + active.length],
      ["results", "Итоги"],
    ],
    tab,
  )}
    ${btn("waivers:" + tab, ic("refresh"), "plain", false, "Обновить список")}</div>
    <small>${help} ${r.waiverChatReady ? "После разбора все ставки попадут в группу Telegram." : data.admin ? "Чтобы публиковать итоги в группе, задайте FANTASY_WAIVER_CHAT_ID в BotHost." : ""}</small>
    ${pending ? `<div class="between"><b>Неделя ${report.week}</b><small>${openWeek() ? "Приём открыт" : "Приём закрыт"}</small></div>` : ""}
    ${
      (pending ? active.length : batches.length || legacy.length)
        ? `<div class="waiverFilters">
       ${!pending ? sel("waiverWeek", [["", "Все недели"], ...weeks.map((w) => [w, "Неделя " + w])], "") : ""}
       ${!pending || data.admin ? sel("waiverTeam", options, "") : ""}
       <input id="waiverSearch" type="search" aria-label="Поиск по игроку или команде" placeholder="Игрок, команда или логин">
     </div>`
        : ""
    }
    <div id="waiverRows" class="stack"></div>
    ${pending && data.admin && active.length && openWeek() ? `<div class="waiverFooter">${btn("waiverConfirm", "Обработать все заявки · " + active.length, "main")}</div>` : ""}`;
  waiverRows();
  sheet.scrollTop = 0;
}
function waiverPrivacy() {
  return r.waiverChatReady
    ? "До разбора все ставки видят только комиссионеры. После разбора бот опубликует в группе названия команд и суммы всех ставок, включая проигравшие."
    : "Комиссионеры видят все ставки. В приложении остальные участники видят свои заявки и победителей после разбора.";
}
function waiverConfirm() {
  const report = $("#waiverBox").report;
  if (
    !data.admin ||
    !report.active.length ||
    !openWeek() ||
    r.rev !== report.rev
  )
    return changedWaivers();
  const teams = new Set(report.active.map((x) => x.team)).size;
  popup(
    "Обработать все заявки?",
    `<div class="stack" id="waiverConfirm">
    <div class="hero"><b>Неделя ${report.week} · ${report.active.length} заявок</b><small>Команд участвует · ${teams}</small></div>
    <p>Будут обработаны все заявки, включая скрытые фильтрами. При равной ставке решает приоритет на момент выбора. После победы команда уходит в конец очереди.</p>
    ${r.waiverChatReady ? "<p><b>В группу Telegram уйдут итоги и все ставки</b>, включая проигравшие. Остатки бюджетов и заявки на отчисление в пост не попадут.</p>" : "<p>Публикация в группе Telegram отключена.</p>"}
    <p class="warn">Открытые предложения обмена будут отменены.</p>
    ${btn("ok:waivers", "Подтвердить разбор", "main")}${btn("waivers:pending", "Назад к заявкам", "ghost")}</div>`,
  );
  sheet.scrollTop = 0;
}
const waiverPlayer = (id) => by[id]?.name || "Игрок №" + id;
function waiverBid(row, winner) {
  const { status, bid, team: i, name, drop, priority, budget, left } = row;
  const won = status === "won",
    miss = status === "tie" || status === "outbid";
  const why = {
    won: "Получил игрока",
    outbid: "Перебили ставку",
    tie: "Равная ставка · уступил по очереди",
    taken: "Игрок уже в составе другой команды",
    budget: "Не хватило бюджета",
    eliminated: "Команда выбыла",
    dropped: "Игрок на отчисление уже ушёл",
    locked: "Составы закрылись до разбора",
    trade: "Отменена после обмена",
    invalid: row.reason || "Состав изменился",
  };
  const handle = r.members[i]?.username;
  const owner = handle ? "@" + esc(handle) : "";
  const priorityNote =
    priority != null && (!status || won || status === "tie")
      ? (status ? " · " : "") + "Приоритет №" + priority
      : "";
  const cost =
    budget != null ? `FAAB $${budget}${won ? " → $" + left : ""}` : "";
  const explanation =
    miss && winner ? ` · ${esc(winner.name)} ($${winner.bid})` : "";
  const dropLabel = drop
    ? (won
        ? "Отчислен · "
        : status
          ? "В заявке на отчисление · "
          : "На отчисление · ") + esc(waiverPlayer(drop))
    : "Свободное место";
  return `<div class="waiverBid ${won ? "won" : ""}">
    <div class="row">${badge(i, 26)}<div class="grow"><b>${esc(name)}</b>${owner ? `<small>${owner}</small>` : ""}</div><strong>$${bid}</strong></div>
    <div class="bidStatus ${won ? "light" : status ? "warn" : ""}">${status ? esc(why[status]) + explanation : ""}${priorityNote}</div>
    <small>${dropLabel}</small>${cost ? `<small>${cost}</small>` : ""}</div>`;
}
function waiverRows() {
  const box = $("#waiverBox"),
    report = box.report,
    pending = box.dataset.tab === "pending";
  const week = $("#waiverWeek")?.value || "",
    club = $("#waiverTeam")?.value || "",
    query = normalizeQuery($("#waiverSearch")?.value);
  const matches = (row) =>
    (!club || row.team === +club) &&
    (!query ||
      [
        row.name,
        r.members[row.team]?.name,
        "@" + (r.members[row.team]?.username || ""),
        waiverPlayer(row.id),
        row.drop && waiverPlayer(row.drop),
      ].some((x) => x && normalizeQuery(x).includes(query)));
  const batches = pending
    ? [{ week: report.week, rows: report.active }]
    : report.batches;
  const html = [];
  for (const batch of batches) {
    if (week && batch.week !== +week) continue;
    const rows = batch.rows.filter(matches);
    if (!rows.length) continue;
    const groups = new Map(),
      winners = new Map();
    for (const row of batch.rows)
      if (row.status === "won") winners.set(row.id, row);
    for (const row of rows) {
      if (!groups.has(row.id)) groups.set(row.id, []);
      groups.get(row.id).push(row);
    }
    const wins = rows.filter((x) => x.status === "won");
    const timestamp = batch.stamp
      ? new Date(batch.stamp * 1000).toLocaleString("ru-RU", {
          timeZone: "Europe/Moscow",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }) + " МСК"
      : "";
    const type = { run: "Разбор", trade: "Обмен", locked: "Закрытие составов" }[
      batch.kind
    ];
    const totals = pending
      ? `Заявок · ${rows.length}　Игроков · ${groups.size}`
      : batch.kind === "run"
        ? `${data.admin ? "Заявок · " + rows.length + "　" : ""}Выиграно · ${wins.length}　Списано · $${wins.reduce((n, x) => n + x.bid, 0)}`
        : `Снято заявок · ${rows.length}`;
    html.push(`<section class="stack waiverBatch">
      ${pending ? "" : `<div class="between"><b>Неделя ${batch.week} · ${type}</b><small>${timestamp}</small></div>`}
      <div class="bidTotals">${totals}</div>
      ${[...groups.entries()]
        .map(([id, bids]) => {
          const p = by[id];
          return `<div class="waiverGroup"><div class="row waiverPlayer">${p ? face(p) : ""}<div class="grow"><b>${esc(waiverPlayer(id))}</b>${p ? `<small>${esc(p.pos)} · ${esc(p.team)}</small>` : ""}</div>${data.admin ? `<small>Ставок · ${bids.length}</small>` : ""}</div>
          ${bids.map((row) => waiverBid(row, winners.get(id))).join("")}</div>`;
        })
        .join("")}</section>`);
  }
  if (!pending) {
    const legacy = report.legacy.filter(
      (line) =>
        (!week || line.startsWith("Нед. " + week + " ")) &&
        (!club || line.includes(" · " + r.members[+club].name + " • + ")) &&
        normalizeQuery(line).includes(query),
    );
    if (legacy.length)
      html.push(
        `<section class="stack"><b>До обновления</b><small>Сохранились только выигравшие ставки.</small>${legacy.map((line) => `<div class="box">${esc(line)}</div>`).join("")}</section>`,
      );
  }
  $("#waiverRows").innerHTML =
    html.join("") ||
    empty(
      query || week || club
        ? "Нет совпадений. Измените поиск или фильтры."
        : pending
          ? "Сейчас нет активных заявок."
          : "Итогов пока нет.",
    );
}

function budgetPanel() {
  return `<div class="budgetTools">
    <div><b>FAAB · $${own().budget ?? 100}</b><small>Приоритет №${r.priority.indexOf(r.me) + 1}</small></div>
    ${btn("free", "Свободные", "primary slim")}${r.trading === false ? '<small class="warn">Обмены закрыты</small>' : btn("market", "Обмены", "slim ghost")}</div>
 ${(r.bids || []).map(([id, old, bid]) => `<div class="row"><div class="grow">+ ${namesOf(id)}<small>${old ? "− " + namesOf(old) : "Свободное место"}</small></div>${btn("deal:" + id, "$" + bid, "slim light")}${btn("cancelBid:" + id, ic("close"), "plain", false, "Отменить")}</div>`).join("")}
 ${own().roster.length < 12 ? '<small class="warn">Есть место. Подайте заявку без отчисления.</small>' : ""}`;
}
function dealWindow(id) {
  if (owner(id) >= 0) return tradeWindow(owner(id), [], [id]);
  const existing = (r.bids || []).find((x) => x[0] === id);
  popup(
    "Заявка на игрока",
    "<h3>" +
      namesOf(id) +
      "</h3>" +
      field(
        "Ставка · осталось $" + (own().budget ?? 100),
        `<input type="number" id="bid" min="0" max="${own().budget ?? 100}" step="1" value="${existing?.[2] ?? 0}">`,
      ) +
      field(
        "Кого отчислить",
        sel(
          "give",
          [
            ...(own().roster.length < 12 ? [["", "Свободное место"]] : []),
            ...optionsFor(own().roster),
          ],
          existing?.[1],
        ),
      ) +
      `<p class="small">${waiverPrivacy()} Деньги списываются только за выигранные заявки. Если денег не хватит или игрок уже ушёл, заявка пропускается. При равенстве решает приоритет.</p>` +
      btn("senddeal:" + id, "Сохранить заявку", "main"),
  );
}
function tradeWindow(i, give, get, key = "") {
  const side = (prefix, label, ids, selected) =>
    `<div class="stack">${field(label, sel(prefix, optionsFor(ids), selected[0]))}${sel(prefix + "2", [["", "Без второго игрока"], ...optionsFor(ids)], selected[1])}</div>`;
  popup(
    key ? "Встречное предложение" : "Обмен с " + team(i),
    side("give", "Вы отдаёте", own().roster, give) +
      side("take", "Вы получаете", r.members[i].roster, get) +
      '<div id="dropInfo"></div><p class="small">После сделки проверьте старт. При обмене 2 на 1 свободное место заполняется через FAAB. Новое предложение этому менеджеру заменит предыдущее.</p>' +
      btn("makeOffer:" + i + ":" + key, "Предложить обмен", "main"),
  );
  $("#dropInfo").dataset.team = i;
  dropInfo();
}
const chosenSide = (k) =>
  [$("#" + k).value, $("#" + k + "2").value].filter(Boolean);
function dropInfo() {
  const drop = $("#dropInfo"),
    i = +drop.dataset.team,
    a = chosenSide("give"),
    b = chosenSide("take");
  const idx =
    own().roster.length - a.length + b.length > 12
      ? r.me
      : r.members[i].roster.length - b.length + a.length > 12
        ? i
        : null;
  drop.innerHTML =
    idx == null
      ? ""
      : field(
          "Отчисление у " + team(idx) + " при согласии",
          sel("drop", [
            ["", "Выберите игрока"],
            ...optionsFor(
              r.members[idx].roster.filter(
                (id) => !a.includes(id) && !b.includes(id),
              ),
            ),
          ]),
        );
}
function timePreview() {
  if (!$("#end")) return;
  const s = {
    start: Number($("#start").value),
    n: Number($("#n").value),
    end: Number($("#end").value),
  };
  $("#timing").innerHTML =
    s.end >= s.start + 2 && s.end <= 18
      ? (+$("#secs").value === 14400
          ? '<p class="small light">Пауза с 00:00 до 09:00 МСК. Время можно изменить в панели комиссионера.</p>'
          : "") + seasonStrip(s)
      : '<small class="warn">Нужны минимум три недели</small>';
}
function oldSeasons() {
  const previous = data.rooms.filter(
    (x) => x.stage === "done" && x.season < data.season,
  );
  return previous.length
    ? field(
        "Включить историю прошлой лиги",
        sel("previousRoom", [
          ["", "Новая история"],
          ...previous.map((x) => [x.code, x.name + " · S" + x.season]),
        ]),
      )
    : "";
}
function studioLinks() {
  return `<div class="actions hubLinks">${btn("mockSetup", "Тренировка", "slim light")}${btn("compare", "Сравнение", "slim")}${btn("favorites", "Избранное", "slim")}</div>`;
}
function mockSetup() {
  popup(
    "Тренировочный драфт",
    "<p>Отдельная тренировка с виртуальными соперниками. Ваши выборы не попадают в лигу и ADP.</p>" +
      field(
        "Менеджеров",
        sel(
          "mockN",
          [2, 4, 6, 8, 10, 12, 14, 16].map((k) => [k, k]),
          r?.n || 8,
        ),
      ) +
      field("Ваш номер", '<div id="mockSeats"></div>') +
      field(
        "Стратегия соперников",
        sel("mockStyle", [
          ["mix", "Разные стратегии"],
          ["QB", "Ранний QB"],
          ["RB", "Упор на RB"],
          ["WR", "Упор на WR"],
          ["adr", "По ADR"],
        ]),
      ) +
      btn("mockStart", training ? "Начать заново" : "Начать драфт", "main") +
      (training ? btn("mockResume", "Вернуться к тренировке", "ghost") : ""),
  );
  mockSeats();
}
function mockSeats() {
  $("#mockSeats").innerHTML = sel(
    "mockSeat",
    Array.from({ length: +$("#mockN").value }, (_, i) => [i, "№" + (i + 1)]),
  );
}
function mockAllowed(ids, p) {
  return !draftFit(ids, p).error;
}
function mockCandidates(ids, taken, n) {
  // Match engine.auto_pick: the practice room has no private queues.
  const need = { QB: 1, RB: 2, WR: 2, TE: 1 };
  const counts = Object.fromEntries(
    positions.map((pos) => [pos, ids.filter((x) => by[x].pos === pos).length]),
  );
  const flexOpen = ["RB", "WR", "TE"].every((pos) => counts[pos] <= need[pos]);
  const weights = {};
  let tier = Infinity,
    candidates = [];
  for (const [index, p] of players.entries()) {
    if (p.inactive || taken.has(p.id)) continue;
    const pos = p.pos,
      c = counts[pos];
    if (!(pos in weights)) {
      const cost =
        pos === "QB"
          ? rosterSize * c
          : pos === "TE"
            ? 3 * c
            : 0.5 * c + 1.5 * Math.max(0, c - 2);
      weights[pos] = {
        stage: c < need[pos] ? 0 : flexOpen && pos !== "QB" ? 1 : 2,
        cost: n * cost,
        ok: mockAllowed(ids, p),
      };
    }
    const w = weights[pos];
    if (!w.ok || w.stage > tier) continue;
    if (w.stage < tier) {
      tier = w.stage;
      candidates = [];
    }
    candidates.push({ p, rank: (p.adr ?? index + 1) + w.cost });
  }
  return candidates
    .sort(
      (a, b) =>
        Number(a.p.adr == null) - Number(b.p.adr == null) || a.rank - b.rank,
    )
    .slice(0, 20)
    .map((x) => x.p);
}
function mockTurn(m) {
  const i = m.picks.length,
    n = m.teams.length;
  return Math.floor(i / n) % 2 ? n - (i % n) - 1 : i % n;
}
function trainPick(id) {
  const m = training,
    n = m.teams.length;
  if (id) {
    if (
      mockTurn(m) !== m.me ||
      m.picks.length >= 12 * n ||
      m.picks.includes(id) ||
      !mockAllowed(m.teams[m.me], by[id])
    )
      return;
    m.teams[m.me].push(id);
    m.picks.push(id);
  }
  while (m.picks.length < 12 * n && mockTurn(m) !== m.me) {
    const i = mockTurn(m),
      ids = m.teams[i],
      style = m.styles[i];
    const candidates = mockCandidates(ids, new Set(m.picks), n);
    let pick = candidates[0];
    if (style !== "adr") {
      const priority = candidates.filter(
        (p) =>
          p.pos === style &&
          ids.filter((x) => by[x].pos === style).length <
            (style === "QB" ? 1 : 3),
      );
      const options = priority.length ? priority : candidates;
      pick = options[Math.floor(Math.random() * Math.min(3, options.length))];
    }
    if (!pick) return say("Недостаточно игроков в пуле");
    ids.push(pick.id);
    m.picks.push(pick.id);
  }
  renderMock();
}
function mockBest(team) {
  const group = team
    .map((id) => by[id])
    .sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0));
  return positions.flatMap((k) =>
    group.filter((x) => x.pos === k).slice(0, ["WR", "RB"].includes(k) ? 2 : 1),
  );
}
function mockResult(ids) {
  const starters = mockBest(ids);
  const flex = ids
    .map((id) => by[id])
    .filter((p) => p.pos !== "QB" && !starters.includes(p))
    .sort((a, b) => (b.pts || 0) - (a.pts || 0))[0];
  return [...starters, flex].reduce((t, p) => t + (p.pts || 0), 0);
}
function renderMock() {
  const m = training,
    n = m.teams.length,
    k = m.picks.length,
    finish = k === n * 12,
    ids = m.teams[m.me],
    last = m.picks.at(-1);
  let results = "";
  if (finish) {
    const scores = m.teams.map(mockResult);
    results = `<div class="box"><h2 class="light">Место ${1 + scores.filter((x) => x > scores[m.me]).length} из ${n}</h2><p>${num(scores[m.me])} FP · сумма семи лучших по позициям за прошлую регулярку. Игроки без истории дают 0.</p></div>`;
  }
  popup(
    "Тренировка · " +
      (finish ? "итоги" : "раунд " + (Math.floor(k / n) + 1) + " из 12"),
    `<div class="hero"><b>${finish ? "Драфт завершён" : "Ваш ход №" + (k + 1)} · Место ${m.me + 1}</b><small>${last ? "Последний пик · " + namesOf(last) : "Драфт змейкой"}</small></div>
 ${results}<details ${finish ? "open" : ""}><summary>Мой состав · ${ids.length}/12</summary>${ids.map((x) => `<div class="between award">${tag(by[x].pos)}${namesOf(x)}<small>№${m.picks.indexOf(x) + 1}</small></div>`).join("")}</details>
 ${
   finish
     ? btn("mockSetup", "Ещё один драфт", "main")
     : `<div class="actions"><input id="mockSearch" type="search" placeholder="Поиск"><div>${sel(
         "mockPos",
         ["Все", ...positions].map((k) => [k, k]),
       )}</div></div><div id="mockList"></div>`
 }`,
  );
  sheet.scrollTop = 0;
  if (!finish) mockRows();
}
function mockRows() {
  const m = training,
    role = $("#mockPos").value,
    term = normalizeQuery($("#mockSearch").value);
  $("#mockList").innerHTML =
    players
      .filter(
        (p) =>
          !p.inactive &&
          !m.picks.includes(p.id) &&
          (role === "Все" || p.pos === role) &&
          normalizeQuery(p.name + p.team).includes(term) &&
          mockAllowed(m.teams[m.me], p),
      )
      .slice(0, 45)
      .map((p) =>
        btn(
          "train:" + p.id,
          face(p) +
            `<div class="grow cut">${esc(p.name)}<small>${p.pos} · ${esc(p.team)} · ADR ${p.adr ?? "—"}</small></div><span class="light">Выбрать</span>`,
          "full plain award",
        ),
      )
      .join("") ||
    empty("Нет подходящих игроков. Проверьте позицию и свободные места.");
}

let badges = {},
  rankings = [],
  powerStamp = "",
  powerWeek = 0;
function badge(i, size = 36) {
  const m = r.members[i] || { name: "MEGA Bot", bot: true };
  const image = badges[m.badge];
  const initials = m.bot
    ? "MB"
    : m.name
        .split(" ")
        .slice(0, 2)
        .map((p) => Array.from(p)[0])
        .join("")
        .toUpperCase();
  const tone = Array.from(m.name).reduce(
    (a, c) => (a * 31 + c.codePointAt(0)) % 360,
    0,
  );
  return `<span aria-hidden="true" class="teamBadge" style="--diameter:${size}px;--tone:${tone}">${image ? `<img alt="" src="data:image/jpeg;base64,${image}">` : esc(initials)}</span>`;
}
function avatarForm() {
  if (!own() || r.stage === "done") return;
  popup(
    "Аватарка команды",
    `
    <div class="avatarPreview">${badge(r.me, 116)}<b>${team(r.me)}</b></div>
    <input id="badgeFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>
    ${btn("chooseAvatar", "Выбрать фото", "full ghost")}
    <small>JPG, PNG или WebP до 12 МБ. Участники лиги и комиссионеры увидят только обрезанное фото.</small>
    <div id="cropPanel" hidden><canvas id="cropImage" width="256" height="256"></canvas>
    <label>Масштаб<input id="cropScale" type="range" min="1" max="4" value="1" step="0.01"></label>
    <small>Перетащите фото внутри круга, чтобы выбрать фрагмент.</small>
    ${btn("saveAvatar", "Сохранить аватарку", "main")}</div>
    ${own().badge ? btn("removeAvatar", "Убрать аватарку", "plain danger") : ""}`,
  );
  const input = $("#badgeFile"),
    canvas = $("#cropImage"),
    panel = $("#cropPanel"),
    scale = $("#cropScale");
  let source,
    start,
    x = 0,
    y = 0,
    seq = 0;
  function paint() {
    if (!source) return;
    const k =
      (256 * Math.max(1, +scale.value)) / Math.min(source.width, source.height);
    const w = source.width * k,
      h = source.height * k;
    x = Math.max(128 - w / 2, Math.min(w / 2 - 128, x));
    y = Math.max(128 - h / 2, Math.min(h / 2 - 128, y));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#111e35";
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(source, 128 + x - w / 2, 128 + y - h / 2, w, h);
  }
  input.onchange = () => {
    const file = input.files[0];
    if (!file) return;
    const job = ++seq;
    input.value = "";
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 12 * 1024 * 1024
    )
      return say("Выберите JPG, PNG или WebP до 12 МБ");
    const reader = new FileReader(),
      img = new Image();
    reader.onerror = img.onerror = () => {
      if (job === seq && input.isConnected) say("Не удалось открыть фото");
    };
    img.onload = () => {
      if (job !== seq || !sheet.open || !input.isConnected) return;
      if (
        img.width * img.height > 50_000_000 ||
        !Math.min(img.width, img.height)
      )
        return say("Выберите фото меньшего размера");
      source = img;
      x = y = 0;
      scale.value = 1;
      panel.hidden = false;
      $(".avatarPreview").hidden = true;
      paint();
    };
    reader.onload = () => {
      if (job === seq) img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };
  scale.oninput = paint;
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    start = { x, y, px: e.clientX, py: e.clientY, id: e.pointerId };
  };
  canvas.onpointermove = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const ratio = 256 / canvas.clientWidth;
    x = start.x + (e.clientX - start.px) * ratio;
    y = start.y + (e.clientY - start.py) * ratio;
    paint();
  };
  canvas.onlostpointercapture = () => {
    start = null;
  };
}
function lotteryConfirm() {
  if (r.lottery) return showLottery();
  const ok =
    r.members.length >= (r.minHumans ?? r.n) &&
    (r.members.length % 2 === 0 || r.fillBot);
  popup(
    "Жеребьёвка драфта",
    `<div class="lotteryBanner"><span class="kicker">MEGA • Draft Lottery</span><h2>${draftPreview()}</h2></div>
  <p>${ok ? "У всех одинаковые шансы на первый пик. Регистрация закроется. Сервер определит порядок один раз. Вся лига увидит результаты от последнего места до первого." : "Соберите минимум участников. Если вас нечётное число, включите MEGA Bot в настройках драфта."}</p>
  ${ok ? "<small>Драфт идёт змейкой. Жеребьёвка не меняет время запуска. Отмена будет видна в журнале.</small>" : ""}
  ${btn("lottery", "Провести жеребьёвку", "main", !ok)}`,
  );
}
const drawName = (i) => (i === -1 ? "MEGA Bot" : team(i));
function showLottery(replay = false) {
  if (!r?.lottery) return;
  popup("Жеребьёвка", `<div id="lotteryStage"></div>`);
  const el = $("#lotteryStage");
  el.dataset.draw = r.drawCount;
  el.dataset.start = replay ? Date.now() + drift : r.lottery.at * 1000;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches && !replay)
    el.dataset.start = 0;
  lotteryTick();
}
function lotteryTick() {
  const el = sheet.open && $("#lotteryStage");
  if (!el) return;
  if (!r?.lottery || +el.dataset.draw !== r.drawCount) {
    closeModal();
    return;
  }
  const slots = r.lottery.slots,
    n = slots.length;
  const elapsed = Math.max(
    Number(el.dataset.elapsed || 0),
    Date.now() + drift - Number(el.dataset.start),
  );
  el.dataset.elapsed = elapsed;
  const shown = Math.min(
    n,
    Math.max(0, 1 + Math.floor((elapsed - 4000) / 1650)),
  );
  const step = shown || -Math.ceil((4000 - elapsed) / 1000);
  if (+el.dataset.step === step) return;
  el.dataset.step = step;
  const seat = n - shown,
    id = slots[seat],
    done = shown === n;
  const mine = slots.indexOf(r.me);
  if (
    shown &&
    r.me >= 0 &&
    id === r.me &&
    +el.dataset.start &&
    elapsed < 4000 + n * 1650
  )
    tg?.HapticFeedback?.notificationOccurred("success");
  el.innerHTML = `<div class="lotteryBanner ${done ? "winner" : ""}">
      <div class="between"><span class="kicker">MEGA • Draft Lottery</span><small>№${r.drawCount} · ${shown}/${n}</small></div>
      ${
        shown
          ? `<div class="drawSpot"><div class="slotNo">#${seat + 1}</div>${badge(id, 68)}</div>
      <h2 class="cut">${drawName(id)}</h2><small>${done ? "Первый выбор на драфте" : "Раунд 1 · выбор №" + (seat + 1)}</small>`
          : `<div class="drawSpot slotNo">${-step}</div><h2>Начинаем с конца</h2><small>Первый пик узнаем последним</small>`
      }
      <div class="drawMeter"><div style="width:${(100 * shown) / n}%"></div></div></div>
      <div class="between drawButtons"><b>${r.me >= 0 && mine >= seat ? "Ваш пик · №" + (mine + 1) : "Порядок первого раунда"}</b>${btn(done ? "replayDraw" : "skipDraw", done ? "Повтор" : "К итогам", "slim ghost")}</div>
      <div class="drawList">${slots.map((t, i) => `<div class="row ${i === seat ? "now" : ""}"><b>${i + 1}</b>${i >= seat ? badge(t, 30) + '<b class="grow cut">' + drawName(t) + "</b>" + (r.me >= 0 && r.me === t ? '<span class="light">Вы</span>' : "") : '<span class="masked"></span>'}</div>`).join("")}</div>`;
}
function powerPage() {
  const intro = `<div class="between"><h2>Power Rankings</h2>${btn("powerRules", "Как считаем", "slim light")}</div>`;
  if (!rankings.length)
    return (
      intro +
      empty("Рейтинг силы появится после закрытия первой недели регулярки.")
    );
  const snapshot =
      rankings.find((x) => x.week === powerWeek) || rankings.at(-1),
    rows = snapshot.rows;
  const leader = rows[0];
  const most = [...rows].sort((a, b) => b.move - a.move)[0];
  return `<div class="stack">${intro}
  ${sel(
    "powerPeriod",
    [...rankings]
      .reverse()
      .map((x) => [
        x.week,
        "Неделя " + x.week + (x === rankings.at(-1) ? " · последняя" : ""),
      ]),
    snapshot.week,
  )}
  <div class="hero powerHero">
  <span class="kicker">${rows[1]?.rank === 1 ? "Делит первое место" : "Лидер рейтинга"} · Неделя ${snapshot.week}</span>
  <div class="row">${badge(leader.team, 54)}<div class="grow cut"><h2 class="cut">${team(leader.team)}</h2><small>${num(leader.avg)} FP за игру</small></div><strong>${powerNum(leader.score)}</strong></div>
  ${most.move > 0 ? `<div class="powerJump cut">↑ ${most.move} · ${team(most.team)} — рывок недели</div>` : ""}</div>
  <div class="powerList">
   ${rows.map((x) => btn("powerInfo:" + x.team, `<b>${x.rank}</b>${badge(x.team)}<div class="grow cut"><b class="cut">${team(x.team)}${x.team === r.me ? " · вы" : ""}</b><div class="powerTrack"><div style="width:${x.score}%"></div></div></div><span class="move ${x.move > 0 ? "light" : x.move < 0 ? "danger" : ""}">${x.move ? (x.move > 0 ? "↑" : "↓") + Math.abs(x.move) : "—"}</span><b>${powerNum(x.score)}</b>`, "powerRow" + (x.team === r.me ? " ownRow" : ""))).join("")}
  </div>
  <small>Нажмите на команду, чтобы увидеть расчёт и историю мест. Стрелки показывают изменение за неделю. В плей-офф рейтинг сохраняется на уровне конца регулярки.</small></div>`;
}
const powerNum = (n) => n.toFixed(1).replace(".", ",");
function powerInfo(i) {
  const curr = rankings.find((x) => x.week === powerWeek) || rankings.at(-1);
  const row = curr.rows.find((x) => x.team === i);
  const trend = rankings
    .filter((x) => x.week <= curr.week)
    .map((x) => [x.week, x.rows.find((y) => y.team === i).rank]);
  popup(
    "Рейтинг силы",
    `<div class="row">${badge(i, 54)}<div class="grow cut"><h2 class="cut">${team(i)}</h2><small>№${row.rank} · Неделя ${curr.week} · ${powerNum(row.score)} из 100</small></div></div>
  <div class="box stack">${[
    ["Против всей лиги", row.field, 50],
    ["Форма", row.form, 30],
    ["Победы в матчах", row.record, 20],
  ]
    .map(
      ([key, val, w]) =>
        `<div><div class="between"><b>${key}</b><span>${powerNum(val)}% × ${w}%</span></div><div class="powerTrack"><div style="width:${val}%"></div></div></div>`,
    )
    .join("")}</div>
  <b>Место после каждого тура</b><div class="powerTrend">${trend.map(([week, rank]) => `<span><b>${rank}</b><i style="height:${Math.round((70 * (r.n - rank + 1)) / r.n)}px"></i><small>${week}</small></span>`).join("")}</div>
  ${btn("viewPower:" + i, "Открыть состав", "main")}`,
  );
}
function powerRules() {
  popup(
    "Как считаем рейтинг",
    `<p>Считаем по закрытым неделям регулярки Fantasy. Рейтинг от 0 до 100 показывает силу команды независимо от места в таблице и не влияет на посев.</p>
  <p><b>50% · Против всей лиги.</b> Сравниваем ваши очки за каждую неделю с очками каждой другой команды. Например, если вы обошли шесть из семи соперников, за неделю это 85,7%.</p>
  <p><b>30% · Форма.</b> То же сравнение за три последних тура. Последний весит втрое больше первого. Если сыграно два тура, веса равны 1 и 2.</p>
  <p><b>20% · Победы в матчах.</b> Доля побед над соперниками по календарю. Везде ничья даёт половину победы.</p>
  <small>При равном рейтинге выше команда с большей суммой FP, при полном равенстве команды делят место. OVR игроков не учитывается.</small>`,
  );
}
let lastPoll = 0,
  checking = false;
async function loop() {
  const period =
    r?.stage === "draft"
      ? 1800
      : r?.stage === "lobby" || data.syncing
        ? 3500
        : 14500;
  if (checking || document.hidden || Date.now() - lastPoll < period) return;
  checking = true;
  lastPoll = Date.now();
  try {
    await load();
  } finally {
    checking = false;
  }
}
setInterval(loop, 500);
setInterval(timer, 300);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) load();
});
loop();
