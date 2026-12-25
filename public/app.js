const socket = window.io();
const screens = {
  home: document.querySelector("#home-screen"),
  lobby: document.querySelector("#lobby-screen"),
  game: document.querySelector("#game-screen")
};
const refs = {
  createForm: document.querySelector("#create-form"),
  joinForm: document.querySelector("#join-form"),
  category: document.querySelector("#category"),
  wordCount: document.querySelector("#word-count"),
  joinCode: document.querySelector("#join-code"),
  lobbyCode: document.querySelector("#lobby-code"),
  lobbySettings: document.querySelector("#lobby-settings"),
  teamList: document.querySelector("#team-list"),
  teamCount: document.querySelector("#team-count"),
  teamsHint: document.querySelector("#teams-hint"),
  startHint: document.querySelector("#start-hint"),
  startGame: document.querySelector("#start-game"),
  addTeamForm: document.querySelector("#add-team-form"),
  gameCode: document.querySelector("#game-code"),
  phasePill: document.querySelector("#phase-pill"),
  turnLabel: document.querySelector("#turn-label"),
  turnTeam: document.querySelector("#turn-team"),
  timerValue: document.querySelector("#timer-value"),
  timerProgress: document.querySelector("#timer-progress"),
  currentWord: document.querySelector("#current-word"),
  wordKicker: document.querySelector("#word-kicker"),
  playMessage: document.querySelector("#play-message"),
  answerControls: document.querySelector("#answer-controls"),
  waitingOverlay: document.querySelector("#waiting-overlay"),
  waitingTitle: document.querySelector("#waiting-title"),
  waitingDescription: document.querySelector("#waiting-description"),
  finishedOverlay: document.querySelector("#finished-overlay"),
  remainingCount: document.querySelector("#remaining-count"),
  scoreboard: document.querySelector("#scoreboard"),
  scorePhase: document.querySelector("#score-phase"),
  scoreRemaining: document.querySelector("#score-remaining"),
  toast: document.querySelector("#toast")
};

let credentials = null;
let currentState = null;
let toastTimeout = null;
let touchStart = null;
let previousWordId = null;
let activeScreen = "home";

function showScreen(name) {
  if (name === activeScreen) return;
  activeScreen = name;
  Object.entries(screens).forEach(([key, screen]) => screen.classList.toggle("hidden", key !== name));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function notify(message) {
  refs.toast.textContent = message;
  refs.toast.classList.add("visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => refs.toast.classList.remove("visible"), 3200);
}

function saveCredentials(value) {
  credentials = { ...credentials, ...value };
  if (!value.hostToken) delete credentials.hostToken;
  localStorage.setItem("timesdown-session", JSON.stringify(credentials));
}

function categoryCapacity() {
  const catalog = window.wordCatalog || {};
  const value = catalog[refs.category.value];
  return value?.count || 100;
}

function updateWordMaximum() {
  const max = categoryCapacity();
  refs.wordCount.max = String(max);
  if (Number(refs.wordCount.value) > max) refs.wordCount.value = String(max);
}

function renderLobby(state) {
  refs.lobbyCode.textContent = state.code;
  refs.teamCount.textContent = String(state.teams.length);
  refs.lobbySettings.innerHTML = "";
  [
    ["PALABRAS", state.settings.wordCount],
    ["RONDA", `${state.settings.roundSeconds} s`],
    ["CATEGORÍA", state.settings.categoryLabel],
    ["MODO", state.mode === "same_device" ? "Un móvil" : "Por equipos"]
  ].forEach(([label, value]) => {
    const chip = document.createElement("span");
    chip.className = "info-chip";
    chip.innerHTML = `<b>${escapeHTML(String(value))}</b> ${label}`;
    refs.lobbySettings.append(chip);
  });
  refs.teamList.replaceChildren();
  state.teams.forEach((team, index) => {
    const item = document.createElement("div");
    item.className = "team-item";
    const avatar = document.createElement("span");
    avatar.className = "team-avatar";
    avatar.textContent = String(index + 1).padStart(2, "0");
    const name = document.createElement("span");
    name.className = "team-name";
    name.textContent = team.name;
    item.append(avatar, name);
    if (state.mode === "same_device" && state.host && index > 0) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-team";
      remove.setAttribute("aria-label", `Quitar ${team.name}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => socket.emit("removeTeam", { teamId: team.id }));
      item.append(remove);
    } else {
      const connected = document.createElement("span");
      connected.className = "connected-label";
      connected.textContent = state.mode === "same_device" || team.id === credentials?.teamId ? "Listo" : "Conectado";
      item.append(connected);
    }
    refs.teamList.append(item);
  });
  const enoughTeams = state.teams.length >= 2;
  refs.teamsHint.textContent = enoughTeams ? "¡Todos listos para jugar!" : "Esperando a los demás…";
  refs.startHint.textContent = enoughTeams ? "Tres fases. Las mismas palabras. ¡A por todas!" : "Se necesitan al menos dos equipos para empezar.";
  refs.startGame.disabled = !state.host || !enoughTeams;
  refs.startGame.classList.toggle("hidden", !state.host);
  refs.addTeamForm.classList.toggle("hidden", !(state.host && state.mode === "same_device"));
  showScreen("lobby");
}

function renderGame(state) {
  refs.gameCode.textContent = state.code;
  refs.phasePill.textContent = `FASE ${state.phase} DE 3`;
  refs.turnTeam.textContent = state.turnTeamName || "—";
  refs.turnLabel.textContent = state.mode === "same_device" ? "LE TOCA A" : "TURNO DE";
  refs.timerValue.textContent = String(state.secondsLeft);
  const duration = state.settings.roundSeconds;
  const offset = 327 * (1 - Math.min(1, state.secondsLeft / duration));
  refs.timerProgress.style.strokeDashoffset = String(offset);
  refs.timerProgress.classList.toggle("urgent", state.secondsLeft <= 10);
  refs.remainingCount.textContent = String(state.remainingCount);
  refs.scorePhase.textContent = String(state.phase);
  refs.scoreRemaining.textContent = String(state.remainingCount);
  const scores = [...state.teams].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "es"));
  refs.scoreboard.replaceChildren();
  scores.forEach((team, index) => {
    const row = document.createElement("div");
    row.className = "score-row";
    const rank = document.createElement("span");
    rank.className = "score-rank";
    rank.textContent = `${index + 1}.`;
    const details = document.createElement("span");
    details.className = "score-team";
    const name = document.createElement("strong");
    name.textContent = team.name;
    const phaseScore = document.createElement("small");
    phaseScore.className = "score-detail";
    phaseScore.textContent = `F1 ${team.phaseScores[0]} · F2 ${team.phaseScores[1]} · F3 ${team.phaseScores[2]}`;
    details.append(name, phaseScore);
    const points = document.createElement("span");
    points.className = "score-points";
    points.textContent = String(team.score);
    row.append(rank, details, points);
    refs.scoreboard.append(row);
  });
  const canPlay = state.status === "playing" &&
    (state.mode === "same_device" || state.turnTeamId === credentials?.teamId);
  refs.waitingOverlay.classList.toggle("hidden", canPlay || state.status === "finished");
  refs.answerControls.classList.toggle("hidden", !canPlay || state.status === "finished");
  refs.currentWord.classList.toggle("hidden", !canPlay || state.status === "finished");
  refs.wordKicker.classList.toggle("hidden", !canPlay || state.status === "finished");
  refs.playMessage.classList.toggle("hidden", !canPlay || state.status === "finished");
  if (!canPlay && state.status !== "finished") {
    refs.waitingTitle.textContent = state.mode === "same_device" ? `Turno de ${state.turnTeamName}` : "Turno de otro equipo";
    refs.waitingDescription.textContent = state.mode === "same_device"
      ? "Pasa el móvil al equipo y que empiece a describir."
      : `La palabra aparecerá cuando le toque a ${state.turnTeamName}.`;
  }
  if (canPlay && state.currentWord) {
    refs.currentWord.textContent = state.currentWord;
    refs.playMessage.textContent = state.mode === "same_device"
      ? `Describe la palabra para ${state.turnTeamName}.`
      : "Describe la palabra a tu equipo.";
    if (previousWordId !== state.wordId) {
      refs.currentWord.animate([{ opacity: .3, transform: "translateY(5px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 180 });
      previousWordId = state.wordId;
    }
  }
  refs.finishedOverlay.classList.toggle("hidden", state.status !== "finished");
  if (state.status === "finished") {
    refs.turnLabel.textContent = "RESULTADO FINAL";
    refs.turnTeam.textContent = scores[0]?.name || "";
    refs.timerValue.textContent = "✓";
    refs.timerProgress.style.strokeDashoffset = "0";
  }
  showScreen("game");
}

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function submitAnswer(correct) {
  if (currentState?.status === "playing" && currentState.wordId !== null) {
    socket.emit("answer", { correct, wordId: currentState.wordId });
  }
}

refs.createForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(refs.createForm);
  socket.emit("createGame", {
    teamName: String(form.get("teamName")),
    mode: String(form.get("mode")),
    category: String(form.get("category")),
    roundSeconds: Number(form.get("roundSeconds")),
    wordCount: Number(form.get("wordCount"))
  });
});

refs.joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(refs.joinForm);
  socket.emit("joinGame", {
    code: String(form.get("code")).trim().toUpperCase(),
    teamName: String(form.get("teamName"))
  });
});

refs.addTeamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = refs.addTeamForm.elements.name;
  socket.emit("addTeam", { name: input.value });
  input.value = "";
});

refs.startGame.addEventListener("click", () => socket.emit("startGame"));
document.querySelector("#correct-button").addEventListener("click", () => submitAnswer(true));
document.querySelector("#wrong-button").addEventListener("click", () => submitAnswer(false));
document.querySelector("#leave-lobby").addEventListener("click", () => {
  showScreen("home");
  notify("Sigues conectado a la sala. Puedes volver a ella.");
});
document.querySelector("#copy-code").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(refs.lobbyCode.textContent);
    notify("Código copiado.");
  } catch {
    notify(`Código de partida: ${refs.lobbyCode.textContent}`);
  }
});
document.querySelector("#show-scoreboard").addEventListener("click", () => {
  document.querySelector(".scoreboard-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelector("#final-score").addEventListener("click", () => {
  refs.finishedOverlay.classList.add("hidden");
  document.querySelector(".scoreboard-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});
refs.category.addEventListener("change", updateWordMaximum);
refs.joinCode.addEventListener("input", () => {
  refs.joinCode.value = refs.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
});

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight") submitAnswer(true);
  if (event.key === "ArrowLeft") submitAnswer(false);
});
document.querySelector("#play-area").addEventListener("touchstart", (event) => {
  if (event.changedTouches.length === 1) touchStart = event.changedTouches[0].clientX;
}, { passive: true });
document.querySelector("#play-area").addEventListener("touchend", (event) => {
  if (touchStart === null || event.changedTouches.length !== 1) return;
  const distance = event.changedTouches[0].clientX - touchStart;
  touchStart = null;
  if (Math.abs(distance) > 65) submitAnswer(distance > 0);
}, { passive: true });

socket.on("catalog", (catalog) => {
  window.wordCatalog = catalog;
  updateWordMaximum();
});
socket.on("credentials", (value) => {
  saveCredentials(value);
});
socket.on("state", (state) => {
  currentState = state;
  if (state.status === "waiting") renderLobby(state);
  else renderGame(state);
});
socket.on("errorMessage", notify);
socket.on("connect", () => {
  try {
    const saved = JSON.parse(localStorage.getItem("timesdown-session") || "null");
    if (saved?.code && saved?.token) {
      credentials = saved;
      socket.emit("resumeGame", saved);
    }
  } catch {
    localStorage.removeItem("timesdown-session");
  }
});
socket.on("connect_error", () => notify("No se pudo conectar al servidor. Comprueba tu conexión."));
