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
const slot = (i) => ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"][i] || "BN";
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
  chosen = "",
  teamView = -1,
  pairIndex = 0,
  history = -1,
  previousHTML = "";
const team = (i) => esc(r?.members[i]?.name ?? "—"),
  own = () => r?.members[r.me],
  owner = (id) => r?.members.findIndex((t) => t.roster.includes(id)) ?? -1;
const mine = () => r?.stage === "draft" && r.me === r.turn && r.deadline > 0;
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
    : r.week === r.end - 1 && r.n > 2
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
  if (!sheet.open) {
    sheet.showModal();
    sheet.scrollTop = 0;
    tg?.BackButton.show();
  }
}
function closeModal() {
  filterDraft = null;
  sheet.close();
  profileId = "";
  tg?.BackButton.hide();
}
sheet.addEventListener("close", () => {
  filterDraft = null;
  profileId = "";
  tg?.BackButton.hide();
});
tg?.BackButton.onClick(closeModal);
function popup(title, html) {
  profileId = "";
  modal(
    `<div class="pad stack"><h2 style="margin-right:35px">${title}</h2>${html}</div>`,
  );
}
async function api(action, params = {}) {
  const response = await fetch("api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram": tg?.initData || "",
    },
    body: JSON.stringify({
      action,
      code,
      cached: stamp,
      forecast_id: scout?.version,
      week: r?.week,
      rev: r?.rev,
      ...params,
    }),
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 170));
  return response.json();
}
function goto(p) {
  page = p;
  tablePane = "ranks";
  pane = "pool";
  pos = "all";
  sort = "adr";
  q = "";
  prev = true;
  criteria = {};
  depthPos = "all";
  limit = 35;
  chosen = "";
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
    let next = await api(action, params);
    if (seq !== polling) return;
    let before = r,
      beforeStamp = stamp;
    data = next;
    if (next.scout) scout = next.scout;
    r = data.room;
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
      chosen = "";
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
        (before?.rev !== r?.rev || (data.players && data.stamp !== beforeStamp))
      )
        renderProfile();
      if (filterDraft && sheet.open) previewCount();
    }
    if (action === "offer") say("Обмен предложен");
    if (action === "claim") say("Заявка сохранена");
    if (action === "sync") say("Обновление запрошено");
  } catch (e) {
    if (seq !== polling) return;
    if (!data.now)
      main.innerHTML =
        empty(esc(e.message)) + btn("retry", "Повторить", "full");
    else {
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
        page === k ? "on" : "",
      ),
    )
    .join("");
  if (nav.innerHTML !== html) nav.innerHTML = html;
  head.innerHTML = `<div class="brand">MEGA <b>FANTASY</b></div>${btn("switch", `<span class="cut">${r ? esc(r.name) : "Мои лиги"}</span>` + ic("down"), "cut")}`;
  let view = !data.stamp
    ? empty("Загружаем игроков MEGA…")
    : ({ home, draft, roster, game, stats, table }[page] || home)();
  if (data.error)
    view =
      `<p class="warn small">${esc(data.error)} • показаны сохранённые данные</p>` +
      view;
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
    main.innerHTML = view;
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
  const clock = $("#clock");
  if (!clock || !r) return;
  let seconds = r.deadline
    ? Math.max(0, Math.ceil(r.deadline - (Date.now() + drift) / 1000))
    : r.left;
  clock.textContent =
    String(Math.floor(seconds / 60)).padStart(2, "0") +
    ":" +
    String(seconds % 60).padStart(2, "0");
  clock.parentElement.style.setProperty(
    "--progress",
    (100 * seconds) / r.seconds + "%",
  );
  clock.className = "clock " + (seconds < 11 ? "danger" : "");
}
function switcher() {
  return `<div class="stack">${data.rooms.map((l) => btn("enter:" + l.code, `<div class="grow cut">${esc(l.name)}<small>Сезон ${l.season} · ${phases[l.stage]} · ${l.count}/${l.n}</small></div>${ic("next")}`, "full ghost")).join("")}
 ${btn("joinform", "Войти по коду", "main")}${data.admin ? btn("createform", ic("plus") + "Создать лигу", "full ghost") : ""}</div>`;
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
 <p>Недели ${r.start}–${r.end} · 12 раундов · ${r.seconds} сек. на пик</p>
 ${data.admin ? btn("copy", "Код " + esc(code), "ghost slim") : ""}
 ${own() ? btn("notify", ic("bell") + (r.notify ? "Уведомления вкл." : "Уведомлять в ЛС"), "slim " + (r.notify ? "light" : "ghost")) : ""}</div>
 ${seasonStrip(r)}${studioLinks()}
 ${lobby && r.me < 0 ? btn("joinform:" + code, "Занять место", "main") : ""}
 ${data.admin ? controls() : ""}
 <div class="box stack"><h3>Участники</h3>${r.members.map((t, i) => `<div class="row"><b class="small">${i + 1}</b><span class="grow cut ${i === r.me ? "light" : ""}">${team(i)}${i === r.me ? " · вы" : ""}</span>${lobby && data.admin ? btn("remove:" + i, ic("close"), "plain", false, "Исключить") : !lobby ? btn("view:" + i, ic("next"), "plain") : ""}</div>`).join("") || empty("Пришлите код участникам")}</div>
 ${lobby && own() ? btn("leave", "Выйти из лиги", "danger") : ""}
 <details><summary>Как играть</summary>
 <p><b>Драфт.</b> За 12 раундов каждый набирает 12 игроков. Порядок случайный, в каждом раунде он разворачивается. При тайм-ауте берётся первый подходящий игрок очереди, затем лучший доступный по ADR.</p>
 <p><b>Состав.</b> В старте QB, два RB, два WR, TE и FLEX (RB, WR или TE). Ещё пять мест в запасе. Лимиты на состав — 2 QB, 6 RB и 4 TE. Вручную выставьте старт до первого матча недели. Травма и BYE не вызывают замену.</p>
 <p><b>Свободные игроки.</b> На сезон даётся 100 виртуальных долларов FAAB. Одновременно можно подать пять закрытых заявок. Выигрывает наибольшая подходящая ставка. При равной ставке решает очередь. Её начальный порядок обратен драфту, после победы команда уходит в конец.</p>
 <p><b>Матчи.</b> Каждую неделю вы играете против одного соперника. Суммируются FP семёрки по статистике MEGA в NeonSportz. До первого матча комиссионер разбирает заявки и закрывает составы, после экспорта всех игр подтверждает итоги.</p>
 <p><b>Таблица.</b> За победу — 2 очка, за ничью — 1. При равенстве выше команда с большей суммой FP, затем с меньшим числом пропущенных, затем по порядку драфта.</p>
 <p><b>Плей-офф.</b> ${r.n > 2 ? `После недели ${r.end - 2} в полуфиналы выходят четыре лучших. На неделе ${r.end - 1} играют 1–4 и 2–3. Победители встречаются на неделе ${r.end}.` : `На неделе ${r.end} обе команды играют в финале.`} В каждом раунде один матч. При ничьей побеждает команда выше в таблице регулярки.</p></details>${sync}</div>`;
}
function controls() {
  let buttons = "";
  if (r.stage === "lobby")
    buttons = btn("start", "Начать драфт", "main", r.members.length !== r.n);
  if (r.stage === "draft")
    buttons = btn(
      r.deadline ? "pause" : "resume",
      r.deadline ? "Пауза" : "Продолжить",
      "full ghost",
    );
  if (r.stage === "season")
    buttons = openWeek()
      ? btn("waivers", "Разобрать заявки", "full ghost") +
        btn("lock", "Закрыть составы", "main")
      : btn(
          "finish",
          "Подтвердить итоги недели",
          "main",
          !(r.feed.done && r.feed.done === r.feed.total),
        );
  return buttons
    ? `<div class="box stack"><div class="kicker">Комиссионер</div>${buttons}<small>${r.feed.done || 0} из ${r.feed.total || "—"} игр · Неделя ${r.week}${r.feed.stamp ? " · " + new Date(1000 * r.feed.stamp).toLocaleTimeString("ru-RU") : ""}</small></div>`
    : "";
}
function draft() {
  const k = r.picks.length,
    n = r.n;
  const seats = Array.from({ length: Math.min(7, n * 12 - k) }, (_, j) => {
    const i = k + j,
      t = Math.floor(i / n) % 2 ? n - 1 - (i % n) : i % n;
    return `<div class="seat ${!j ? "active" : t === r.me ? "mine" : ""}"><div class="between small"><b class="${j ? "" : "light"}">${Math.floor(i / n) + 1}.${String((i % n) + 1).padStart(2, "0")}</b>${t === r.me ? "ВЫ" : ""}</div><div class="cut">${team(t)}</div></div>`;
  }).join("");
  const last = r.picks.at(-1);
  return `<div class="hero between"><div class="grow"><div class="kicker"><i class="dot"></i>Раунд ${Math.floor(k / n) + 1}/12 &nbsp; · &nbsp; Пик ${k + 1}</div>
 <h1 class="cut">${!r.deadline ? "Пауза" : mine() ? "Ваш ход" : team(r.turn)}</h1>
 <small class="cut" style="margin-top:7px;color:#bed3dd">${last ? "№" + k + " · " + esc(by[last.id].name) + " → " + team(last.team) : "Драфт змейкой · " + n + " команд"}</small></div>
 <div class="timer"><span id="clock" class="clock"></span></div></div><div class="strip">${seats}</div>
 ${tabs(
   "pane",
   [
     ["pool", "Игроки"],
     ["queue", "Очередь <em>" + (r.queue?.length || 0) + "</em>"],
     ["depth", "Деп-чарт"],
     ["board", "Пики"],
   ],
   pane,
 )}
 ${pane === "depth" ? depthView() : pane === "board" ? board() : pane === "queue" ? (r.queue?.length ? '<p class="small">При автопике приоритет сверху вниз</p>' + r.queue.map((id) => playerRow(by[id])).join("") : empty("Нажмите звезду рядом с игроком, чтобы поставить его в очередь.")) : picker()}`;
}
function board() {
  return `<div class="scroll"><table><thead><tr><th>R</th>${r.members.map((t, i) => `<th class="${i === r.me ? "light" : ""}">${team(i)}</th>`).join("")}</tr></thead><tbody>
 ${Array.from(
   { length: 12 },
   (_, i) =>
     `<tr><td>${i + 1}</td>${r.members
       .map((t, j) => {
         const k = i * r.n + (i % 2 ? r.n - 1 - j : j),
           pick = r.picks[k],
           p = by[pick?.id];
         return `<td>${p ? btn("profile:" + p.id, tag(p.pos) + esc(p.name) + (pick.auto ? " · A" : ""), "slim") : `<span class="${k === r.picks.length ? "light" : "small"}">${k === r.picks.length ? "● " : ""}${k + 1}</span>`}</td>`;
       })
       .join("")}</tr>`,
 ).join("")}</tbody></table></div><small>A · автоматический выбор</small>`;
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
function playerRow(p, index = null, slotName = "") {
  const queued = r?.queue?.includes(p.id),
    drafting = page === "draft" && own(),
    past = prev;
  const v = value(p),
    fp = ["adr", "points", "avg", "projection"].includes(sort);
  let sub = past ? avg(p.pts, p.games) : avg(p.current, p.played);
  const metric = slotName
    ? num(r.feed.scores?.[p.id] ?? 0)
    : fp
      ? num(v)
      : (v ?? "—");
  const secondary =
    sort === "projection"
      ? defense(p)
        ? "Защ. №" + defense(p).rank
        : teamOpp(p) || "—"
      : slotName
        ? r.feed.opponents?.[p.team] ||
          (r.feed.total && r.feed.opponents ? "BYE" : "нед. " + r.week)
        : sort === "adr" || sort === "points"
          ? sub === "—"
            ? "нет игр"
            : sub + " ср."
          : sort === "ovr"
            ? "OVR"
            : "ADR " + (p.adr ?? "—");
  let selected = chosen === p.id;
  return `<div class="player" ${selected ? 'style="background:#1b3c40"' : ""}><span class="rank">${slotName ? tag(slotName) : (index ?? p.adr ?? "–")}</span>
 ${btn("profile:" + p.id, face(p) + `<div class="grow"><div class="pname cut">${esc(p.name)}</div><div class="meta">${roleTag(p)} ${esc(p.team)} ${availability(p) || (p.pro === 0 ? " · NEW" : "")}</div></div>`, "grow")}
 <div class="points">${metric}<small>${esc(secondary)}</small></div>
 ${drafting ? btn("queue:" + p.id, ic("star"), "star " + (queued ? "chosen" : ""), false, queued ? "Убрать из очереди" : "В очередь") : slotName && r.me === teamView && canPlay() && openWeek() ? btn("swap:" + p.id, ic(selected ? "check" : "trade"), "star", false, "Заменить") : btn("profile:" + p.id, ic("next"), "star", false, "Профиль")}</div>`;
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
function roleTag(p) {
  const role = p.depth && !p.inactive && !out(p) ? p.pos + p.depth : p.pos;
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
function badges() {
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
 ${sel(
   "period",
   [
     [0, "Сезон " + data.season],
     [1, "Сезон " + (data.season - 1)],
   ],
   prev ? 1 : 0,
 )}</div></div>
 ${count ? badges() : ""}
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
  return `<div class="between"><h2>Игроки</h2>${btn("compare", "Сравнить · " + compareIds.length, "slim light")}${btn("rules", "ADR", "plain small")}</div>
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
  if (!teams.length || !teams.some((p) => p.depth))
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
  if (p.inactive || p.volume == null)
    return empty("Нет актуальных данных по клубу");
  return `<div class="stack"><div class="between"><div><b>${esc(p.clubName || p.team)} · прогноз</b><small>${volumePeriod()}</small></div>${btn("fullChart:" + p.team, "Весь клуб " + ic("next"), "slim light")}</div>
 ${depthBlock(p.team, p.pos, p.id)}<p class="small">${depthHint}</p></div>`;
}
function roster() {
  const t = r.members[teamView];
  if (!t) return empty("Команды пока нет");
  const extras = canPlay() && r.me === teamView && openWeek();
  let lines = t.roster
    .map(
      (p, i) =>
        `${i === 7 && r.stage !== "draft" ? '<div class="subhead">Запас</div>' : ""}${playerRow(by[p], null, r.stage === "draft" ? "#" + (i + 1) : slot(i))}`,
    )
    .join("");
  return `<div class="stack">${sel(
    "team",
    r.members.map((m, i) => [i, m.name]),
    teamView,
  )}
 <div class="between"><h2>${r.stage === "draft" ? "Выбрано " + t.roster.length + "/12" : labelWeek()}</h2><b class="light">${num(r.points[teamView])} FP</b></div>
 ${
   extras
     ? `<div class="box stack">${budgetPanel()}
 <small>${chosen ? "Теперь выберите второго игрока для перестановки" : "Сменить игрока — нажмите ⇄ в двух строках"}</small></div>`
     : ""
 }
 ${canPlay() && openWeek() ? tradeCards() + btn("market", "Витрина обменов", "full ghost") : ""}
 <div>${lines || empty("Состав появится после первых пиков")}</div></div>`;
}
function game() {
  let result = history < 0 ? r : r.results[history],
    pair = result.pairs[pairIndex] || result.pairs[0];
  if (!pair) return empty("Ждём начала сезона");
  let [a, b] = pair,
    points = result.points,
    lineups = result.lineups || r.members.map((t) => t.roster.slice(0, 7)),
    sc = result.scores || r.feed.scores || {};
  function side(i, j) {
    const p = by[lineups[i][j]];
    return btn(
      "profile:" + p.id,
      face(p) +
        `<div class="grow"><div class="cut">${esc(p.name)}</div><b class="light">${num(sc[p.id] || 0)}</b>${history < 0 && r.stage !== "done" ? "<small>Прогн. " + num(estimates(p)[0]) + "</small>" : ""}</div>`,
    );
  }
  return `<div class="stack">${r.stage === "done" ? `<div class="hero"><span class="kicker">Чемпион MEGA Fantasy</span><h1>${team(r.champion)}</h1></div>` : ""}
 <div class="actions">${sel("history", [...(r.stage !== "done" ? [[-1, labelWeek()]] : []), ...r.results.map((x, i) => [i, "Неделя " + x.week])], history < 0 && r.stage === "done" ? r.results.length - 1 : history)}
 ${
   result.pairs.length < 2
     ? ""
     : sel(
         "pair",
         result.pairs.map(([i, j], k) => [
           k,
           r.members[i].name + " vs " + r.members[j].name,
         ]),
         pairIndex,
       )
 }</div>
 <div class="hero stack"><div class="kicker center">${history >= 0 || r.stage === "done" ? "Итог" : r.locked ? "Составы закрыты" : "Составы открыты"}</div>
 <div class="match"><div><b class="cut" style="display:block">${team(a)}</b><div class="clock ${points[a] > points[b] ? "light" : ""}">${num(points[a])}</div></div><b class="small">VS</b><div><b class="cut" style="display:block">${team(b)}</b><div class="clock ${points[b] > points[a] ? "light" : ""}">${num(points[b])}</div></div></div>
 ${forecastMatch(a, b)}
 ${history < 0 && r.stage !== "done" ? `<div class="center small">NeonSportz · ${r.feed.done || 0} из ${r.feed.total || "—"} матчей · ${r.feed.stamp ? new Date(r.feed.stamp * 1000).toLocaleTimeString("ru-RU") : ""}</div>` : ""}</div>
 <div>${Array.from({ length: 7 }, (_, i) => `<div class="lineup">${side(a, i)}<div class="center">${tag(slot(i))}</div>${side(b, i)}</div>`).join("")}</div>
 ${r.results.length ? btn("weekly:" + (history < 0 ? r.results.length - 1 : history), "Отчёт · неделя " + r.results[history < 0 ? r.results.length - 1 : history].week, "full light") : ""}
 ${btn("page:roster", "Перейти к составу", "full")}</div>`;
}
function table() {
  const header = `<div class="between"><h2>Лига</h2>${btn("archive", "История и рекорды", "slim light")}</div>${tabs(
    "tabLeague",
    [
      ["ranks", "Таблица"],
      ["po", "Плей-офф"],
      ["max", "Max PF"],
      ["reports", "Итоги"],
    ],
    tablePane,
  )}`;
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
  return `${header}<div class="stack"><div class="scroll"><table><tr><th>Команда</th><th>В–П–Н</th><th>Очки</th><th>Против</th></tr>
 ${r.table.map((row, i) => `<tr class="${row.team === r.me ? "light" : ""}"><td>${btn("view:" + row.team, i + 1 + ". " + team(row.team), "plain")}</td><td>${row.w}–${row.l}–${row.d}</td><td>${num(row.pf)}</td><td>${num(row.pa)}</td></tr>`).join("")}</table></div>
 <p class="small">Регулярка до ${firstPO(r) - 1}-й недели. Плей-офф с ${firstPO(r)}-й. Финал — неделя ${r.end}.</p>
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
  if (own() && i < 0 && r.stage === "draft" && !p.inactive)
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
        mine() ? "Выбрать на драфте" : "Ждём вашего хода",
        "main",
        !mine(),
      );
  if (openWeek() && canPlay() && i === r.me)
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
    (i < 0 || r.pairs.flat().includes(i))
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
 <h1>${esc(first)}<br>${esc(name.join(" "))}</h1><div class="meta"><img alt="" src="${esc(club(p))}">${esc(p.team)} · ${p.pos}${!p.inactive && p.depth ? p.depth : ""} · #${p.no} · ${ageText(p.age)}</div></div>
 <div class="pad" style="padding-top:0">
 <div class="between small"><span class="${i < 0 ? "light" : "blue"}">${p.inactive ? "Вне ростера" : i >= 0 ? "В составе · " + team(i) : r ? "Свободен" : "MEGA"}</span><span class="right">${p.injury ? "Травма · " + p.injury + " нед." : availability(p) || "ADR №" + (adr ?? "—") + (adr ? " · №" + relative + " среди " + p.pos : "")}${r?.adp?.[p.id] ? " · ADP " + r.adp[p.id] : ""}</span></div>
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
function confirmOp(op, title, desc) {
  popup(title, "<p>" + desc + "</p>" + btn("ok:" + op, "Подтвердить", "main"));
}
document.addEventListener("input", (e) => {
  if (e.target.id === "compareQuery") compareSearch();
  if (e.target.id === "mockSearch") mockRows();
  if (["start", "end"].includes(e.target.id)) timePreview();
  if (e.target.id === "query") {
    q = e.target.value;
    limit = 35;
    $("#list").innerHTML = rows();
  }
});
document.addEventListener("change", (e) => {
  let x = e.target.value;
  if (filterDraft && e.target.id.startsWith("filter-")) {
    const id = e.target.id.slice(7);
    if (x) filterDraft[id] = x;
    else delete filterDraft[id];
    previewCount();
    return;
  }
  switch (e.target.id) {
    case "mockN":
      mockSeats();
      return;
    case "mockPos":
      mockRows();
      return;
    case "n":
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
      chosen = "";
      break;
    case "pair":
      pairIndex = +x;
      break;
    case "history":
      history = +x;
      pairIndex = 0;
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
              [30, 60, 90, 120].map((x) => [x, x + " сек."]),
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
    case "start":
      confirmOp(
        "start",
        "Начать драфт?",
        "Порядок участников определится случайно. Таймер запустится сразу.",
      );
      return;
    case "remove":
      confirmOp("remove:" + v, "Убрать команду?", team(+v));
      return;
    case "leave":
      confirmOp("leave", "Выйти из лиги?", esc(r.name));
      return;
    case "waivers":
      confirmOp(
        "waivers",
        "Обработать заявки?",
        "Сначала разберём самые высокие ставки. При равенстве решает приоритет. Непринятые обмены будут отменены.",
      );
      return;
    case "lock":
      confirmOp(
        "lock",
        "Закрыть составы?",
        "Изменения будут недоступны до следующей недели. Необработанные заявки и обмены сгорят.",
      );
      return;
    case "finish":
      confirmOp(
        "close",
        "Завершить неделю?",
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
    case "explainDepth":
      popup(
        "Как читается деп-чарт",
        `<p>${depthHint}</p><p>QB — попытки паса. RB — выносы и приёмы. WR и TE — приёмы. Цветная полоса показывает объём относительно лидера на позиции. Номер рядом с позицией — место в клубе. Игроки, занятые в Fantasy, сохраняют свои места в клубе.</p>`,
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
    case "profile":
      profileId = v;
      profileTab = "overview";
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
      return load("pick", { id: v, at: r.picks.length });
    case "swap":
      if (chosen && chosen !== v) {
        let a = chosen;
        chosen = "";
        return load("swap", { a, b: v });
      }
      chosen = chosen ? "" : v;
      break;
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
const canPlay = () => own() && r.pairs.some((pair) => pair.includes(r.me));
const listed = (p) => r?.members[owner(p.id)]?.block?.[p.id] !== undefined;
const numPct = (pf, m) =>
  m > 0 && pf >= 0 ? Math.round((pf * 100) / m) + "%" : "—";
const firstPO = (s) => s.end - (s.n > 2 ? 1 : 0);
function seasonStrip(s) {
  const po = firstPO(s);
  return `<div class="seasonline">${[["Регулярка", s.start + "–" + (po - 1), s.week < po], ...(s.n > 2 ? [["Полуфиналы", po, s.week === po]] : []), ["Финал", s.end, s.week === s.end]].map(([k, v, on]) => `<div class="${on ? "now" : ""}"><small>${k}</small><b>${v}</b></div>`).join("")}</div>`;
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
function forecastMatch(a, b) {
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
  return `<div class="projection"><div class="between"><b>${num(left.points)}</b>${btn("forecastHelp", "Прогноз FP", "plain small")}<b>${num(right.points)}</b></div>
 ${chance != null ? `<div class="odds"><i style="width:${chance}%"></i></div><div class="between small"><b class="light">${chance}%</b>Шанс победы · оценка<b class="blue">${right.chance}%</b></div>` : left.missing + right.missing ? "<small>Частичная сумма. Нет данных по части старта.</small>" : ""}</div>`;
}
function forecastHelp() {
  popup(
    "Прогноз на неделю",
    `<p>Учитываем очки текущего и прошлого сезонов, до трёх последних игр, изменение нагрузки и результаты соперника. Защита №1 пропускает меньше всех FP против данной позиции. До первых матчей прогноз опирается на прошлый сезон и роль.</p>
 <p>Доступно недель статистики до этого тура — ${scout?.samples ?? 0}. Шанс победы — приблизительная оценка по разнице прогнозов и разбросу очков. Сыгранные матчи входят в расчёт по факту.</p><p>Если данных мало, погрешность выше. Прочерк означает, что данных нет. На зачёт и старт прогноз не влияет.</p>`,
  );
}
function bracket() {
  const seeds = r.table.map((x) => x.team),
    po = firstPO(r),
    semis = r.results.find((x) => x.week === po),
    final = r.results.find((x) => x.week === r.end);
  const preview = r.week < po;
  const place = seeds.indexOf(r.me) + 1;
  const qualified = place > 0 && place <= Math.min(4, r.n);
  const position =
    r.me < 0 || !preview
      ? ""
      : `<div class="between"><b>Ваше место · ${place} из ${r.n}</b><span class="${qualified ? "light" : "warn"}">${qualified ? "В зоне плей-офф" : "Вне зоны плей-офф"}</span></div>`;
  function round(a, b, result) {
    return `<div class="box series">${[a, b].map((i) => `<div class="between ${result?.winners.includes(i) ? "light" : ""}"><span class="cut">${i == null ? "Победитель полуфинала" : seeds.indexOf(i) + 1 + ". " + team(i) + (i === r.me ? ' <b class="light">· вы</b>' : "")}</span><b>${i == null ? "" : result ? num(result.points[i]) : ""}</b></div>`).join("")}</div>`;
  }
  return `<div class="stack">${seasonStrip(r)}
 <p>${r.n > 2 ? `После закрытия недели ${po - 1} в полуфиналы выходят четыре лучших команды.` : "Обе команды играют финал."} При ничьей в ПО побеждает команда, которая выше в таблице регулярки.</p>
 ${position}
 ${preview ? '<div class="pill warn">Предварительная сетка по текущей таблице</div>' : ""}
 ${r.n > 2 ? `<h3>Полуфиналы · нед. ${po}</h3>${round(seeds[0], seeds[3], semis)}${round(seeds[1], seeds[2], semis)}` : ""}
 <h3>Финал · нед. ${r.end}</h3>${round(...(r.n === 2 ? [0, 1] : semis?.winners || [null, null]), final)}
 ${final ? `<h2 class="light">Чемпион · ${team(r.champion)}</h2>` : ""}</div>`;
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
 <div class="actions">${x.dst === r.me ? btn("accept:" + x.key, "Принять", "primary slim") + btn("counter:" + x.key, "Встречное", "slim") : ""}${btn("reject:" + x.key, "Отказ", "slim")}</div></div>`,
    )
    .join("");
}
function budgetPanel() {
  return `<div class="between"><div><b class="light">FAAB · $${own().budget ?? 100}</b><small>Приоритет №${r.priority.indexOf(r.me) + 1}</small></div>${btn("free", "Свободные", "primary slim")}</div>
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
      '<p class="small">Закрытые ставки до разбора. Списывается только выигравшая ставка. Если денег не хватит или игрок уже ушёл, заявка пропускается. При равенстве решает приоритет.</p>' +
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
      ? seasonStrip(s)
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
  const group = [...ids, p.id].map((x) => by[x].pos),
    count = (k) => group.filter((x) => x === k).length;
  return (
    count("QB") <= 2 &&
    count("RB") <= 6 &&
    count("TE") <= 4 &&
    group.length +
      Math.max(0, 1 - count("QB")) +
      Math.max(0, 2 - count("RB")) +
      Math.max(0, 2 - count("WR")) +
      Math.max(0, 1 - count("TE")) <=
      12
  );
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
    let candidates = [];
    for (const p of players) {
      if (!p.inactive && !m.picks.includes(p.id) && mockAllowed(ids, p))
        candidates.push(p);
      if (candidates.length >= 20) break;
    }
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
