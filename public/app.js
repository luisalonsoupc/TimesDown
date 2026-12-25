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
  availableGames: document.querySelector("#available-games"),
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
  turnReadyScreen: document.querySelector("#turn-ready-screen"),
  readyPhase: document.querySelector("#ready-phase"),
  phaseAnnouncement: document.querySelector("#phase-announcement"),
  phaseAnnouncementTitle: document.querySelector("#phase-announcement-title"),
  phaseAnnouncementText: document.querySelector("#phase-announcement-text"),
  readyTeam: document.querySelector("#ready-team"),
  readyMessage: document.querySelector("#ready-message"),
  readyScoreboard: document.querySelector("#ready-scoreboard"),
  nextTurnButton: document.querySelector("#next-turn-button"),
  readyWaitingNote: document.querySelector("#ready-waiting-note"),
  readyExitButton: document.querySelector("#ready-exit-button"),
  playLayout: document.querySelector("#play-layout"),
  pauseButton: document.querySelector("#pause-button"),
  pausedOverlay: document.querySelector("#paused-overlay"),
  resumeTurnButton: document.querySelector("#resume-turn-button"),
  pausedWaitingNote: document.querySelector("#paused-waiting-note"),
  exitGameButton: document.querySelector("#exit-game-button"),
  pausedExitButton: document.querySelector("#paused-exit-button"),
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
  if (name !== "game") document.body.classList.remove("shared-play");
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
  document.body.classList.remove("shared-play");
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
  renderScoreboard(refs.scoreboard, scores);
  renderScoreboard(refs.readyScoreboard, scores);
  const isReady = state.status === "playing" && state.turnStatus === "ready";
  const isActive = state.status === "playing" && state.turnStatus === "active";
  const isPaused = state.status === "playing" && state.turnStatus === "paused";
  const isFinished = state.status === "finished";
  const canPlay = isActive &&
    (state.mode === "same_device" || state.turnTeamId === credentials?.teamId);
  const canResume = isPaused && state.canResumeTurn;
  refs.turnReadyScreen.classList.toggle("hidden", !isReady);
  refs.playLayout.classList.toggle("hidden", !(isActive || isPaused || isFinished));
  refs.playLayout.classList.toggle("finished-game", isFinished);
  refs.turnReadyScreen.classList.toggle("same-device-ready", state.mode === "same_device");
  refs.readyPhase.textContent = String(state.phase);
  refs.readyTeam.textContent = state.turnTeamName || "—";
  const phaseAnnouncement = isReady ? state.phaseAnnouncement : null;
  refs.phaseAnnouncement.classList.toggle("hidden", !phaseAnnouncement);
  if (phaseAnnouncement) {
    refs.phaseAnnouncementTitle.textContent = `¡Fase ${phaseAnnouncement.completedPhase} completada!`;
    refs.phaseAnnouncementText.textContent = `La fase ${phaseAnnouncement.nextPhase} empieza con las mismas ${phaseAnnouncement.wordCount} palabras, en un orden aleatorio diferente.`;
  }
  refs.nextTurnButton.classList.toggle("hidden", !state.canStartTurn);
  refs.readyWaitingNote.classList.toggle("hidden", state.canStartTurn);
  refs.readyMessage.textContent = state.mode === "same_device"
    ? `Pasa el móvil a ${state.turnTeamName}. Cuando estéis listos, empezad el turno.`
    : state.canStartTurn
      ? "Cuando vuestro equipo esté listo, pulsad para empezar."
      : `Esperad: ${state.turnTeamName} debe pulsar «Siguiente turno» en su móvil.`;
  refs.waitingOverlay.classList.toggle("hidden", !isActive || canPlay);
  refs.pausedOverlay.classList.toggle("hidden", !isPaused);
  refs.resumeTurnButton.classList.toggle("hidden", !canResume);
  refs.pausedWaitingNote.classList.toggle("hidden", canResume);
  refs.pauseButton.classList.toggle("hidden", !canPlay);
  refs.answerControls.classList.toggle("hidden", !canPlay);
  refs.currentWord.classList.toggle("hidden", !canPlay);
  refs.wordKicker.classList.toggle("hidden", !canPlay);
  refs.playMessage.classList.toggle("hidden", !canPlay);
  if (!canPlay && isActive) {
    refs.waitingTitle.textContent = `Turno de ${state.turnTeamName}`;
    refs.waitingDescription.textContent = "La palabra aparecerá cuando empiece el turno.";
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
  } else {
    refs.currentWord.textContent = "";
  }
  refs.finishedOverlay.classList.toggle("hidden", !isFinished);
  document.body.classList.toggle("shared-play", state.mode === "same_device" && (isActive || isPaused));
  if (isFinished) {
    refs.turnLabel.textContent = "RESULTADO FINAL";
    refs.turnTeam.textContent = scores[0]?.name || "";
    refs.timerValue.textContent = "✓";
    refs.timerProgress.style.strokeDashoffset = "0";
  }
  showScreen("game");
}

function renderScoreboard(container, teams) {
  container.replaceChildren();
  teams.forEach((team, index) => {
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
    container.append(row);
  });
}

function renderAvailableGames(games) {
  refs.availableGames.replaceChildren();
  const prompt = document.createElement("option");
  prompt.value = "";
  prompt.textContent = games.length ? "Selecciona una partida abierta…" : "No hay partidas abiertas ahora";
  refs.availableGames.append(prompt);
  games.forEach((game) => {
    const option = document.createElement("option");
    option.value = game.code;
    option.textContent = `${game.code} · ${game.teamCount} equipos · ${game.categoryLabel}`;
    refs.availableGames.append(option);
  });
  refs.availableGames.disabled = games.length === 0;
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

refs.availableGames.addEventListener("change", () => {
  refs.joinCode.value = refs.availableGames.value;
});

refs.addTeamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = refs.addTeamForm.elements.name;
  socket.emit("addTeam", { name: input.value });
  input.value = "";
});

refs.startGame.addEventListener("click", () => socket.emit("startGame"));
refs.nextTurnButton.addEventListener("click", () => socket.emit("startTurn"));
refs.pauseButton.addEventListener("click", () => socket.emit("pauseTurn"));
refs.resumeTurnButton.addEventListener("click", () => socket.emit("resumeTurn"));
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
document.querySelector("#final-score").addEventListener("click", () => {
  refs.finishedOverlay.classList.add("hidden");
  document.querySelector(".scoreboard-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelector("#finished-exit-button").addEventListener("click", exitCurrentGame);
function exitCurrentGame() {
  if (!window.confirm("¿Seguro que quieres salir de la partida y volver al inicio?")) return;
  socket.emit("leaveGame");
  localStorage.removeItem("timesdown-session");
  credentials = null;
  currentState = null;
  refs.joinForm.reset();
  document.body.classList.remove("shared-play");
  showScreen("home");
  notify("Has salido de la partida.");
}
refs.exitGameButton.addEventListener("click", exitCurrentGame);
refs.pausedExitButton.addEventListener("click", exitCurrentGame);
refs.readyExitButton.addEventListener("click", exitCurrentGame);
refs.category.addEventListener("change", updateWordMaximum);
refs.joinCode.addEventListener("input", () => {
  refs.joinCode.value = refs.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  refs.availableGames.value = "";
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
socket.on("gameList", renderAvailableGames);
socket.on("leftGame", () => {
  credentials = null;
  currentState = null;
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
  socket.emit("listGames");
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
