import { generateBracket, getChampion, getStandings, recordScore, scheduleMatch } from "./tournament.mjs";

const STORAGE_KEY = "fieldhouse-tournament-v1";
const elements = {
  notice: document.querySelector("#notice"),
  teamCount: document.querySelector("#team-count"),
  matchCount: document.querySelector("#match-count"),
  matchTotal: document.querySelector("#match-total"),
  championName: document.querySelector("#champion-name"),
  teamPill: document.querySelector("#team-pill"),
  teamForm: document.querySelector("#team-form"),
  teamName: document.querySelector("#team-name"),
  teamsList: document.querySelector("#teams-list"),
  tournamentName: document.querySelector("#tournament-name"),
  generateButton: document.querySelector("#generate-button"),
  resetButton: document.querySelector("#reset-button"),
  activeTitle: document.querySelector("#active-title"),
  bracketState: document.querySelector("#bracket-state"),
  emptyBracket: document.querySelector("#empty-bracket"),
  bracketBoard: document.querySelector("#bracket-board"),
  standingsEmpty: document.querySelector("#standings-empty"),
  standingsWrap: document.querySelector("#standings-table-wrap"),
};

function emptyState() {
  return { name: "", teams: [], rounds: null, activeView: "bracket" };
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return emptyState();
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed.teams) || (parsed.rounds !== null && !Array.isArray(parsed.rounds))) {
      throw new Error("Saved tournament data has an unexpected format.");
    }
    return { ...emptyState(), ...parsed };
  } catch (error) {
    showNotice(`Saved tournament could not be loaded: ${error.message}`, "error");
    return emptyState();
  }
}

let state = loadState();

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function showNotice(message, type = "success") {
  elements.notice.textContent = message;
  elements.notice.className = `notice ${type}`;
  elements.notice.hidden = false;
}

function clearNotice() {
  elements.notice.hidden = true;
  elements.notice.textContent = "";
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    showNotice(`Your changes could not be saved in this browser: ${error.message}`, "error");
  }
}

function teamName(teamId) {
  return state.teams.find((team) => team.id === teamId)?.name ?? "TBD";
}

function getMatchCounts() {
  if (!state.rounds) return { complete: 0, total: 0, remaining: 0 };
  const matches = state.rounds.flat().filter((match) => match.status !== "bye" && match.status !== "dormant");
  return {
    complete: matches.filter((match) => match.status === "completed").length,
    total: matches.length,
    remaining: matches.filter((match) => match.status !== "completed").length,
  };
}

function renderTeams() {
  const locked = Boolean(state.rounds);
  elements.teamName.disabled = locked;
  elements.teamForm.querySelector("button").disabled = locked;
  elements.teamPill.textContent = String(state.teams.length);
  elements.teamsList.innerHTML = state.teams.length
    ? state.teams.map((team, index) => `
        <div class="team-row">
          <span class="seed-number">${String(index + 1).padStart(2, "0")}</span>
          <span class="team-row-name">${escapeHtml(team.name)}</span>
          ${locked ? "" : `<button class="remove-team" type="button" data-remove-team="${escapeHtml(team.id)}" aria-label="Remove ${escapeHtml(team.name)}">×</button>`}
        </div>`).join("")
    : '<p class="list-empty">Your teams will show up here.</p>';
  elements.generateButton.disabled = state.teams.length < 2;
  elements.generateButton.textContent = state.rounds ? "Bracket generated ✓" : "Generate bracket ↗";
  elements.generateButton.disabled = state.rounds !== null || state.teams.length < 2;
  elements.resetButton.hidden = !state.rounds;
}

function matchStatusText(match) {
  if (match.status === "completed") return "FINAL";
  if (match.status === "bye") return "BYE";
  if (match.status === "waiting") return "AWAITING TEAMS";
  return "UPCOMING";
}

function matchCard(match) {
  const isBye = match.status === "bye" || match.status === "dormant";
  const canScore = match.status === "pending" || match.status === "completed";
  const scoreA = match.scoreA ?? "";
  const scoreB = match.scoreB ?? "";
  const resultLine = match.status === "completed"
    ? `<div class="result-line"><span>Winner</span><strong>${escapeHtml(teamName(match.winnerId))}</strong></div>`
    : "";
  return `
    <article class="match-card ${match.status === "completed" ? "is-complete" : ""} ${match.status === "bye" ? "is-bye" : ""}" data-match-id="${escapeHtml(match.id)}">
      <div class="match-topline">
        <span class="match-number">MATCH ${String(match.matchIndex + 1).padStart(2, "0")}</span>
        <span class="match-status status-${match.status}">${matchStatusText(match)}</span>
      </div>
      <div class="team-score ${match.winnerId === match.teamA && match.status === "completed" ? "winner" : ""}">
        <span class="team-name">${escapeHtml(teamName(match.teamA))}</span>
        ${match.status === "completed" ? `<strong class="score-number">${match.scoreA}</strong>` : ""}
      </div>
      <div class="team-score ${match.winnerId === match.teamB && match.status === "completed" ? "winner" : ""}">
        <span class="team-name">${escapeHtml(teamName(match.teamB))}</span>
        ${match.status === "completed" ? `<strong class="score-number">${match.scoreB}</strong>` : ""}
      </div>
      ${resultLine}
      ${!isBye ? `
        <form class="schedule-form" data-schedule-match="${escapeHtml(match.id)}">
          <label class="field-label" for="date-${escapeHtml(match.id)}">DATE &amp; TIME</label>
          <input id="date-${escapeHtml(match.id)}" name="scheduledAt" type="datetime-local" value="${escapeHtml(match.scheduledAt)}">
          <label class="field-label" for="venue-${escapeHtml(match.id)}">VENUE</label>
          <input id="venue-${escapeHtml(match.id)}" name="venue" maxlength="48" placeholder="Add a court or field" value="${escapeHtml(match.venue)}">
          <button class="small-button" type="submit">${match.scheduledAt || match.venue ? "Update schedule" : "Save schedule"}</button>
        </form>` : ""}
      ${canScore ? `
        <form class="score-form" data-score-match="${escapeHtml(match.id)}">
          <label class="field-label">RECORD SCORE</label>
          <div class="score-inputs">
            <label class="sr-only" for="score-a-${escapeHtml(match.id)}">${escapeHtml(teamName(match.teamA))} score</label>
            <input id="score-a-${escapeHtml(match.id)}" name="scoreA" type="number" min="0" step="1" value="${scoreA}" required>
            <span>—</span>
            <label class="sr-only" for="score-b-${escapeHtml(match.id)}">${escapeHtml(teamName(match.teamB))} score</label>
            <input id="score-b-${escapeHtml(match.id)}" name="scoreB" type="number" min="0" step="1" value="${scoreB}" required>
          </div>
          <button class="small-button result-button" type="submit">${match.status === "completed" ? "Update result" : "Save result"}</button>
        </form>` : ""}
    </article>`;
}

function renderBracket() {
  const hasBracket = Boolean(state.rounds);
  elements.emptyBracket.hidden = hasBracket;
  elements.bracketBoard.hidden = !hasBracket;
  if (!hasBracket) {
    elements.bracketBoard.innerHTML = "";
    return;
  }
  elements.bracketBoard.innerHTML = state.rounds.map((round, roundIndex) => `
    <section class="round-column">
      <div class="round-heading">
        <span class="round-number">ROUND ${String(roundIndex + 1).padStart(2, "0")}</span>
        <h3>${roundIndex === state.rounds.length - 1 ? "Championship" : round.length === 1 ? "Final" : round.length === 2 ? "Semi-finals" : `Round ${roundIndex + 1}`}</h3>
      </div>
      <div class="round-matches">${round.map(matchCard).join("")}</div>
    </section>`).join("");
}

function renderStandings() {
  const hasBracket = Boolean(state.rounds);
  const rows = hasBracket ? getStandings(state.teams, state.rounds) : [];
  elements.standingsEmpty.hidden = rows.length > 0;
  elements.standingsWrap.hidden = rows.length === 0;
  if (!rows.length) {
    elements.standingsWrap.innerHTML = "";
    return;
  }
  elements.standingsWrap.innerHTML = `
    <div class="table-scroll">
      <table class="standings-table">
        <thead><tr><th>POS</th><th>TEAM</th><th>W</th><th>L</th><th>PF</th><th>PA</th><th>DIFF</th></tr></thead>
        <tbody>${rows.map((row) => {
          const difference = row.pointsFor - row.pointsAgainst;
          const placement = row.rank === 1 ? "CHAMPION" : row.rank ? `PLACE ${row.rank}` : "IN CONTENTION";
          return `<tr>
            <td><span class="place-badge ${row.rank === 1 ? "first-place" : ""}">${row.rank ?? "—"}</span></td>
            <td><strong>${escapeHtml(row.teamName)}</strong><span class="placement">${placement}</span></td>
            <td>${row.wins}</td><td>${row.losses}</td><td>${row.pointsFor}</td><td>${row.pointsAgainst}</td>
            <td class="${difference > 0 ? "positive" : difference < 0 ? "negative" : ""}">${difference > 0 ? "+" : ""}${difference}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>
    <p class="standings-note">Placement is determined by the round a team exits. Point differential breaks ties within a placement.</p>`;
}

function render() {
  elements.teamCount.textContent = String(state.teams.length);
  elements.tournamentName.value = state.name;
  elements.activeTitle.textContent = state.name || "Your bracket";
  renderTeams();
  renderBracket();
  renderStandings();
  const counts = getMatchCounts();
  elements.matchCount.textContent = String(counts.complete);
  elements.matchTotal.textContent = counts.total ? `of ${counts.total} matches played` : "no bracket yet";
  elements.championName.textContent = getChampion(state.teams, state.rounds ?? [])?.name ?? "—";
  elements.bracketState.textContent = !state.rounds ? "SETUP" : getChampion(state.teams, state.rounds) ? "COMPLETE" : `${counts.remaining} TO PLAY`;
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.view === state.activeView));
  document.querySelector("#bracket-view").hidden = state.activeView !== "bracket";
  document.querySelector("#standings-view").hidden = state.activeView !== "standings";
}

elements.teamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = elements.teamName.value.trim();
  if (!name) return;
  if (state.teams.some((team) => team.name.localeCompare(name, undefined, { sensitivity: "base" }) === 0)) {
    showNotice("That team is already registered.", "error");
    return;
  }
  state.teams.push({ id: crypto.randomUUID(), name });
  elements.teamName.value = "";
  clearNotice();
  persist();
  render();
});

elements.teamsList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-team]");
  if (!button || state.rounds) return;
  state.teams = state.teams.filter((team) => team.id !== button.dataset.removeTeam);
  persist();
  render();
});

elements.tournamentName.addEventListener("input", () => {
  state.name = elements.tournamentName.value.trim();
  elements.activeTitle.textContent = state.name || "Your bracket";
  persist();
});

elements.generateButton.addEventListener("click", () => {
  try {
    state.rounds = generateBracket(state.teams);
    state.name = elements.tournamentName.value.trim() || "Weekend Cup";
    state.activeView = "bracket";
    clearNotice();
    persist();
    render();
    showNotice("Your bracket is ready. Set match times and record results as you go.");
  } catch (error) {
    showNotice(error.message, "error");
  }
});

elements.resetButton.addEventListener("click", () => {
  if (!window.confirm("Reset this bracket and remove all match schedules and results? Your teams will stay registered.")) return;
  state.rounds = null;
  state.activeView = "bracket";
  persist();
  render();
  showNotice("Bracket reset. You can generate a fresh tournament with the same teams.");
});

document.querySelector(".tabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-view]");
  if (!tab) return;
  state.activeView = tab.dataset.view;
  render();
});

elements.bracketBoard.addEventListener("submit", (event) => {
  const scoreForm = event.target.closest("[data-score-match]");
  const scheduleForm = event.target.closest("[data-schedule-match]");
  if (!scoreForm && !scheduleForm) return;
  event.preventDefault();
  const formData = new FormData(event.target);
  try {
    if (scoreForm) {
      recordScore(
        state.rounds,
        scoreForm.dataset.scoreMatch,
        Number(formData.get("scoreA")),
        Number(formData.get("scoreB")),
      );
      showNotice("Result saved and winning team advanced.");
    } else {
      scheduleMatch(
        state.rounds,
        scheduleForm.dataset.scheduleMatch,
        String(formData.get("scheduledAt") ?? ""),
        String(formData.get("venue") ?? ""),
      );
      showNotice("Match schedule saved.");
    }
    persist();
    render();
  } catch (error) {
    showNotice(error.message, "error");
  }
});

render();
