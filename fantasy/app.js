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
  prev = false,
  limit = 35;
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
  sheet.close();
  profileId = "";
  tg?.BackButton.hide();
}
sheet.addEventListener("close", () => {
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
  pane = "pool";
  pos = "all";
  sort = "adr";
  q = "";
  prev = p === "stats";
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
    let before = r;
    data = next;
    r = data.room;
    drift = data.now * 1000 - Date.now();
    if (data.players) {
      players = data.players;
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
      if (profileId && sheet.open && before?.rev !== r?.rev) renderProfile();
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
    return `<div class="stack"><div class="hero"><div class="kicker">Madden 27 • Сезон ${data.season}</div><h1>Твоя лига MEGA</h1><p>Собери команду на драфте. Очки приносят матчи нашей франшизы.</p></div>${switcher()}<h3>Лидеры ADR</h3>${players
      .slice(0, 4)
      .map((p) => playerRow(p))
      .join("")}${sync}</div>`;
  const lobby = r.stage === "lobby";
  return `<div class="stack"><div class="hero"><div class="kicker">${phases[r.stage]} · ${r.members.length}/${r.n}</div><h1>${esc(r.name)}</h1>
 <p>Недели ${r.start}–${r.end} · 12 раундов · ${r.seconds} сек. на пик</p>
 ${data.admin ? btn("copy", "Код " + esc(code), "ghost slim") : ""}
 ${own() ? btn("notify", ic("bell") + (r.notify ? "Уведомления вкл." : "Уведомлять в ЛС"), "slim " + (r.notify ? "light" : "ghost")) : ""}</div>
 ${lobby && r.me < 0 ? btn("joinform:" + code, "Занять место", "main") : ""}
 ${data.admin ? controls() : ""}
 <div class="box stack"><h3>Участники</h3>${r.members.map((t, i) => `<div class="row"><b class="small">${i + 1}</b><span class="grow cut ${i === r.me ? "light" : ""}">${team(i)}${i === r.me ? " · вы" : ""}</span>${lobby && data.admin ? btn("remove:" + i, ic("close"), "plain", false, "Исключить") : !lobby ? btn("view:" + i, ic("next"), "plain") : ""}</div>`).join("") || empty("Пришлите код участникам")}</div>
 ${lobby && own() ? btn("leave", "Выйти из лиги", "danger") : ""}
 <details><summary>Как играть</summary><p>Драфт змейкой, первым ходит случайный участник. Старт — QB, два RB, два WR, TE и FLEX (RB/WR/TE). В запасе 5 мест. Лимиты на состав — 2 QB, 6 RB и 4 TE. Автопик берёт первого подходящего из очереди, затем по ADR. До матча комиссионер закрывает составы. Баллы идут за семерых стартовых по данным NeonSportz. При равенстве побед выше команда с большим числом очков, затем с меньшим числом пропущенных, затем по порядку драфта. Четвёрка лучших играет полуфинал и финал. В плей-офф ничья в пользу высшего посева.</p></details>${sync}</div>`;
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
     ["board", "Драфтборд"],
   ],
   pane,
 )}
 ${pane === "board" ? board() : pane === "queue" ? (r.queue?.length ? '<p class="small">При автопике приоритет сверху вниз</p>' + r.queue.map((id) => playerRow(by[id])).join("") : empty("Нажмите звезду рядом с игроком, чтобы поставить его в очередь.")) : picker()}`;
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
  points: "Фэнтези-очки",
  avg: "За игру",
  ovr: "Madden OVR",
  pass: "Ярды пасом",
  rush: "Ярды выносом",
  rec: "Ярды на приёме",
  catch: "Приёмы",
  td: "Тачдауны",
  it: "Перехваты QB",
};
function value(p) {
  let past = page !== "stats" || prev,
    points = past ? p.pts : p.current,
    g = past ? p.games : p.played,
    s = past ? p.stats : p.recent;
  if (sort === "ovr") return p.ovr;
  if (sort === "avg") return g ? points / g : null;
  if (sort === "points" || sort === "adr") return points;
  if (!s?.length) return null;
  return {
    pass: s[0],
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
    past = page !== "stats" || prev;
  const v = value(p),
    fp = ["adr", "points", "avg"].includes(sort);
  let sub = past ? avg(p.pts, p.games) : avg(p.current, p.played);
  const metric = slotName
    ? num(r.feed.scores?.[p.id] ?? 0)
    : fp
      ? num(v)
      : (v ?? "—");
  const secondary = slotName
    ? r.feed.opponents?.[p.team] ||
      (r.feed.total && r.feed.opponents ? "BYE" : "нед. " + r.week)
    : sort === "adr" || sort === "points"
      ? sub === "—"
        ? "дебют"
        : sub + " ср."
      : sort === "ovr"
        ? "OVR"
        : "ADR " + (p.adr ?? "—");
  let selected = chosen === p.id;
  return `<div class="player" ${selected ? 'style="background:#1b3c40"' : ""}><span class="rank">${slotName ? tag(slotName) : (index ?? p.adr ?? "–")}</span>
 ${btn("profile:" + p.id, face(p) + `<div class="grow"><div class="pname cut">${esc(p.name)}</div><div class="meta">${tag(p.pos)} ${esc(p.team)} ${p.injury ? ' <span class="danger">IR</span>' : ""}${p.inactive ? " · вне клуба" : !p.games ? " · NEW" : ""}</div></div>`, "grow")}
 <div class="points">${metric}<small>${esc(secondary)}</small></div>
 ${drafting ? btn("queue:" + p.id, ic("star"), "star " + (queued ? "chosen" : ""), false, queued ? "Убрать из очереди" : "В очередь") : slotName && r.me === teamView && openWeek() ? btn("swap:" + p.id, ic(selected ? "check" : "trade"), "star", false, "Заменить") : btn("profile:" + p.id, ic("next"), "star", false, "Профиль")}</div>`;
}
function picker() {
  return `<div class="filters">${["all", "QB", "RB", "WR", "TE"].map((k) => btn("pos:" + k, k === "all" ? "Все" : k, k + (pos === k ? " on" : ""))).join("")}${btn("search", ic("search"), "square", false, "Найти игрока")}</div>
 <input id="query" type="search" placeholder="Игрок или команда" style="margin:8px 0 0;display:${q ? "block" : "none"}" value="${esc(q)}">
 <div id="list">${rows()}</div>`;
}
function rows() {
  const k = q.trim().toLowerCase();
  let list = players.filter(
    (p) =>
      (pos === "all" || p.pos === pos) &&
      (!k || (p.name + " " + p.team).toLowerCase().includes(k)) &&
      ((page !== "draft" && pane !== "free") ||
        (owner(p.id) < 0 && !p.inactive)),
  );
  if (sort !== "adr")
    list.sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity));
  let headText = sort === "adr" ? "ADR" : "№",
    season = page === "stats" && !prev ? data.season : data.season - 1;
  return `<div class="phead"><span class="center">${headText}</span><span>Игрок · ${list.length}</span><span class="right">${["adr", "points", "avg"].includes(sort) ? "FP · S" + season : sort.toUpperCase()}</span></div>${
    list
      .slice(0, limit)
      .map((p, i) => playerRow(p, sort === "adr" ? null : i + 1))
      .join("") || empty("Нет игроков")
  }${list.length > limit ? btn("more", "Показать ещё", "full") : ""}`;
}
function stats() {
  return `<div class="between"><h2>Статистика</h2>${btn("rules", "Как считаем ADR", "plain small")}</div>
 ${tabs(
   "pane",
   [
     ["pool", "Все игроки"],
     ["free", "Свободные"],
   ],
   pane,
 )}
 <div class="actions" style="margin-bottom:12px">${sel("sort", Object.entries(sortLabels), sort)}${sel(
   "period",
   [
     [0, "Сезон " + data.season],
     [1, "Сезон " + (data.season - 1)],
   ],
   prev ? 1 : 0,
 )}</div>${picker()}`;
}
function roster() {
  const t = r.members[teamView];
  if (!t) return empty("Команды пока нет");
  const extras = own() && r.me === teamView && openWeek();
  const claims = r.claim
    ? `<p>+ ${esc(by[r.claim[0]].name)} / − ${esc(by[r.claim[1]].name)}</p>${btn("cancel", "Отменить заявку", "full slim")}`
    : "";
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
     ? `<div class="box stack"><div class="between"><b>Приоритет заявок №${r.priority.indexOf(r.me) + 1}</b>${btn("free", "Свободные", "primary slim")}</div>${claims}
 <small>${chosen ? "Теперь выберите второго игрока для перестановки" : "Сменить игрока — нажмите ⇄ в двух строках"}</small></div>`
     : ""
 }
 ${own() && openWeek() ? r.trades.map((x) => `<div class="box stack"><b>${team(x.src)} → ${team(x.dst)}</b><p>${esc(by[x.give].name)} на ${esc(by[x.get].name)}</p><div class="actions">${x.dst === r.me ? btn("accept:" + x.key, "Принять", "primary") : ""}${btn("reject:" + x.key, "Отменить")}</div></div>`).join("") : ""}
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
        `<div class="grow"><div class="cut">${esc(p.name)}</div><b class="light">${num(sc[p.id] || 0)}</b></div>`,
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
 ${history < 0 && r.stage !== "done" ? `<div class="center small">NeonSportz · ${r.feed.done || 0} из ${r.feed.total || "—"} матчей · ${r.feed.stamp ? new Date(r.feed.stamp * 1000).toLocaleTimeString("ru-RU") : ""}</div>` : ""}</div>
 <div>${Array.from({ length: 7 }, (_, i) => `<div class="lineup">${side(a, i)}<div class="center">${tag(slot(i))}</div>${side(b, i)}</div>`).join("")}</div>
 ${btn("page:roster", "Перейти к составу", "full")}</div>`;
}
function table() {
  return `<div class="stack"><h2>Таблица лиги</h2><div class="scroll"><table><tr><th>Команда</th><th>В–П–Н</th><th>Очки</th><th>Против</th></tr>
 ${r.table.map((row, i) => `<tr class="${row.team === r.me ? "light" : ""}"><td>${btn("view:" + row.team, i + 1 + ". " + team(row.team), "plain")}</td><td>${row.w}–${row.l}–${row.d}</td><td>${num(row.pf)}</td><td>${num(row.pa)}</td></tr>`).join("")}</table></div>
 <p class="small">Регулярка до ${r.end - 2}-й недели включительно. Финал — неделя ${r.end}.</p>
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
  if (profileTab !== "ratings" && logs[key] === undefined) {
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
  if (openWeek() && own() && i !== r.me && !p.inactive)
    actions = btn(
      "deal:" + p.id,
      i < 0 ? "Подать заявку" : "Предложить обмен",
      "main",
    );
  let name = p.name.split(" "),
    first = name.shift();
  modal(`<div class="portrait" data-no="${Number(p.no)}" style="--team:${colors[p.team] || "#344d82"}">${photo(p, "headshot")}
 <div class="ovr"><b>${p.ovr}</b> OVR</div>
 <h1>${esc(first)}<br>${esc(name.join(" "))}</h1><div class="meta"><img alt="" src="${esc(club(p))}">${esc(p.team)} · ${p.pos} · #${p.no} · ${ageText(p.age)}</div></div>
 <div class="pad" style="padding-top:0">
 <div class="between small"><span class="${i < 0 ? "light" : "blue"}">${p.inactive ? "Вне ростера" : i >= 0 ? "В составе · " + team(i) : r ? "Свободен" : "MEGA"}</span><span>${p.injury ? "Травма · " + p.injury + " нед." : "ADR #" + (adr ?? "—") + " · " + p.pos + " " + relative}${r?.adp?.[p.id] ? " · ADP " + r.adp[p.id] : ""}</span></div>
 ${tabs(
   "prof",
   [
     ["overview", "Обзор"],
     ["games", "Матчи"],
     ["ratings", "Рейтинги"],
   ],
   profileTab,
 )}
 ${
   profileTab === "ratings"
     ? attrs(p)
     : `<div class="stack"><div class="filters">${[false, true].map((v) => btn("year:" + Number(v), "Сезон " + (data.season - Number(v)), v === profilePrev ? "on" : "")).join("")}</div>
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
  if (e.target.id === "query") {
    q = e.target.value;
    limit = 35;
    $("#list").innerHTML = rows();
  }
});
document.addEventListener("change", (e) => {
  let x = e.target.value;
  switch (e.target.id) {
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
      break;
    case "period":
      prev = !!+x;
      if (!prev && sort === "adr") sort = "points";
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
          btn("create", "Создать", "main"),
      );
      return;
    case "create":
      return load("create", {
        name: $("#name").value,
        n: +$("#n").value,
        week: +$("#start").value,
        end: +$("#end").value,
        seconds: +$("#secs").value,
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
        "Сработает текущий порядок приоритета. Непринятые обмены будут отменены.",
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
    case "free":
      goto("stats");
      pane = "free";
      break;
    case "pane":
      pane = v;
      q = "";
      pos = "all";
      limit = 35;
      break;
    case "pos":
      pos = v;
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
      profilePrev = page === "draft" || (page === "stats" && prev);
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
    case "deal":
      popup(
        owner(v) < 0 ? "Заявка на игрока" : "Предложить обмен",
        "<h3>" +
          esc(by[v].name) +
          "</h3>" +
          field(
            "Кого отдать",
            sel(
              "give",
              own().roster.map((id) => [id, by[id].pos + " · " + by[id].name]),
            ),
          ) +
          btn("senddeal:" + v, "Отправить", "main"),
      );
      return;
    case "senddeal":
      return owner(v) < 0
        ? load("claim", { id: v, old: $("#give").value })
        : load("offer", { team: owner(v), give: $("#give").value, get: v });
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
